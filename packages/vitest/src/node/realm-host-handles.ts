// Host objects a realm's code makes that outlive the realm. Node's BroadcastChannel holds its
// MessagePort open until close(), and undici's Request registers a FinalizationRegistry cell
// whose held value keeps the request's signal (and every realm listener on it) alive until
// the request is collected, which those listeners prevent. Either one pins the whole realm.
// So does a process listener a dependency adds and never removes (Emscripten's
// uncaughtException and unhandledRejection handlers, signal-exit's SIGHUP listener), and it
// also handles later files' errors. Teardown removes the realm's process listeners for every
// event, after the leftover detector has reported them (docs/design/realm-mode.md).
//
// Why native-dom removes dependency listeners: a forked pool gives each file a process that
// exits, so forks never inherit them; a realm worker would both keep the finished realm alive
// and run the dependency's handler for later files' events (real suites hit this with
// opus-recorder's uncaughtException/unhandledRejection handlers and n8n's setup listener).
// Ownership is tested by the listener's function prototype chain, which covers any dependency
// or project code; callbacks Node creates itself (events.once, proxies) can't be attributed
// and stay, with the warning pointing at the source instead. The scan is about 10 us on a
// clean teardown.

import type { RealmRuntime } from "./realm.js";

const { types } = process.getBuiltinModule("node:util") as typeof import("node:util");
// Taken before any realm runs: a dependency may replace process's or EventEmitter's methods.
const { eventNames, rawListeners, removeListener } = (
  process.getBuiltinModule("node:events") as typeof import("node:events")
).EventEmitter.prototype;

// Taken before any realm runs, for the same reason.
const { addEventListener: addListener, removeEventListener } = EventTarget.prototype;

type Ctor = abstract new (...args: never[]) => object;

export interface RealmHostHandles {
  /** Closes the realm's channels and drops realm listeners from its abort signals. */
  release(): { channels: number; listeners: number };
  /** Removes the realm's listeners for process events; run after the VM's teardown. */
  releaseProcessListeners(): number;
}

function keepTimeoutAlive() {}

// Node 22's AbortSignal.any() puts a composite in its process-wide gcPersistentSignals set when a
// source is a timeout or the composite gets an abort listener. When another source aborts the
// composite, Node runs only its abort steps and never deletes it from the set, so the composite
// stays for the life of the worker with its listeners and its reason. A default AbortError keeps
// its unformatted stack, whose frames hold the realm's functions. Removing the last abort
// listener of a composite that has sources deletes it from the set, aborted or not.
function dropPersistent() {}

// Node keeps a source's composites as weak references in a set under a private symbol. This
// finds composites the realm made through the host's any(), such as signal.constructor.any().
function addDependents(signal: AbortSignal, into: Set<AbortSignal>): void {
  for (const key of Object.getOwnPropertySymbols(signal)) {
    if (key.description !== "kDependantSignals") continue;
    const refs: unknown = Reflect.get(signal, key);
    if (!types.isSet(refs)) continue;
    for (const ref of refs as Set<WeakRef<AbortSignal>>) {
      const dependent = ref.deref();
      if (dependent) into.add(dependent);
    }
  }
}

function trackSignals(Host: typeof AbortSignal) {
  const Signal = Object.defineProperties(
    Host.bind(undefined),
    Object.getOwnPropertyDescriptors(Host)
  );
  let timeouts: WeakRef<AbortSignal>[] | undefined = [];
  let composites: WeakRef<AbortSignal>[] | undefined = [];
  const made = (signal: AbortSignal, list: WeakRef<AbortSignal>[] | undefined) => {
    Object.defineProperty(signal, "constructor", {
      value: Signal,
      writable: true,
      configurable: true
    });
    list?.push(new WeakRef(signal));
    return signal;
  };
  Object.assign(Signal, {
    timeout(delay: number) {
      return made(Host.timeout(delay), timeouts);
    },
    any(signals: AbortSignal[]) {
      return made(Host.any(signals), composites);
    }
  });
  return {
    Signal,
    take() {
      const taken = { timeouts: timeouts ?? [], composites: composites ?? [] };
      timeouts = composites = undefined;
      return taken;
    }
  };
}

function ownsListener(listener: unknown, RealmObject: ObjectConstructor): boolean {
  try {
    return (
      listener instanceof RealmObject ||
      (Object.getPrototypeOf(listener) === null &&
        Object.getOwnPropertyDescriptor(listener, "handleEvent")?.value instanceof RealmObject)
    );
  } catch {
    return false;
  }
}

function removeRealmListeners(
  target: EventTarget,
  type: string,
  callbacks: ReturnType<typeof import("node:events").getEventListeners>,
  RealmObject: ObjectConstructor
): number {
  let removed = 0;
  for (const listener of callbacks) {
    if (!ownsListener(listener, RealmObject)) continue;
    target.removeEventListener(type, listener as EventListener);
    target.removeEventListener(type, listener as EventListener, { capture: true });
    removed++;
  }
  return removed;
}

export function trackRealmHostHandles(
  global: typeof globalThis,
  runtime: RealmRuntime
): RealmHostHandles {
  const channels = new Set<{ close(): void }>();
  const ports: WeakRef<MessagePort>[] = [];
  const signals: WeakRef<AbortSignal>[] = [];
  const wrap = (
    name: "BroadcastChannel" | "MessageChannel" | "AbortController" | "Request",
    made: (value: object) => void
  ) => {
    const Host = global[name] as Ctor | undefined;
    if (typeof Host !== "function") return;
    // A proxy keeps Host.prototype, so instanceof still matches objects the host makes.
    const Tracked: Ctor = new Proxy(Host, {
      construct(target, args, newTarget): object {
        const value = Reflect.construct(
          target,
          args,
          newTarget === Tracked ? target : newTarget
        ) as object;
        made(value);
        return value;
      }
    });
    Object.defineProperty(global, name, { value: Tracked, writable: true, configurable: true });
  };
  wrap("BroadcastChannel", (value) => channels.add(value as { close(): void }));
  const trackPort = (port: MessagePort) => ports.push(new WeakRef(port));
  runtime.trackTransferredPorts(trackPort);
  wrap("MessageChannel", (value) => {
    const { port1, port2 } = value as MessageChannel;
    trackPort(port1);
    trackPort(port2);
  });
  wrap("AbortController", (value) => signals.push(new WeakRef((value as AbortController).signal)));
  wrap("Request", (value) => signals.push(new WeakRef((value as Request).signal)));
  const RealmObject = global.Object;
  const tracked = trackSignals(global.AbortSignal);
  Object.defineProperty(global, "AbortSignal", {
    value: tracked.Signal,
    writable: true,
    configurable: true
  });
  return {
    release() {
      let closed = 0;
      for (const channel of channels) {
        try {
          channel.close();
          closed++;
        } catch {}
      }
      channels.clear();
      const events = process.getBuiltinModule("node:events") as typeof import("node:events");
      for (const ref of ports) {
        const port = ref.deref();
        if (!port) continue;
        try {
          if (port.onmessage instanceof RealmObject) port.onmessage = null;
          if (port.onmessageerror instanceof RealmObject) port.onmessageerror = null;
          for (const type of ["close", "message", "messageerror"]) {
            removeRealmListeners(port, type, events.getEventListeners(port, type), RealmObject);
          }
        } catch {}
        try {
          port.close();
        } catch {}
      }
      ports.length = 0;
      let listeners = 0;
      const { timeouts, composites: made } = tracked.take();
      const composites = new Set<AbortSignal>();
      for (const ref of made) {
        const signal = ref.deref();
        if (signal) composites.add(signal);
      }
      for (const ref of signals) {
        const signal = ref.deref();
        if (!signal) continue;
        runtime.releaseControllerSignal(signal);
        for (const listener of events.getEventListeners(signal, "abort")) {
          signal.removeEventListener("abort", listener as EventListener);
          listeners++;
        }
        addDependents(signal, composites);
      }
      signals.length = 0;
      for (const ref of timeouts) {
        const signal = ref.deref();
        if (!signal) continue;
        addDependents(signal, composites);
        try {
          if (signal.onabort instanceof RealmObject) signal.onabort = null;
          const callbacks = events.getEventListeners(signal, "abort");
          const removed = removeRealmListeners(signal, "abort", callbacks, RealmObject);
          listeners += removed;
          if (removed && removed === callbacks.length && !signal.aborted) {
            signal.addEventListener("abort", keepTimeoutAlive, { once: true });
          }
        } catch {}
      }
      for (const signal of composites) {
        try {
          if (signal.onabort instanceof RealmObject) signal.onabort = null;
          const callbacks = events.getEventListeners(signal, "abort");
          listeners += removeRealmListeners(signal, "abort", callbacks, RealmObject);
          // Deletes the composite from Node's set unless other listeners remain.
          addListener.call(signal, "abort", dropPersistent);
          removeEventListener.call(signal, "abort", dropPersistent);
        } catch {}
      }
      return { channels: closed, listeners };
    },
    releaseProcessListeners() {
      let removed = 0;
      try {
        const events = eventNames.call(process);
        // Removing a listener emits "removeListener". Drop the realm's removeListener
        // listeners first so removing the others doesn't call them; with two or more, removing
        // the first still notifies the rest synchronously (Node offers no silent removal).
        const order = events.includes("removeListener")
          ? ["removeListener", ...events.filter((event) => event !== "removeListener")]
          : events;
        for (const event of order) {
          for (const raw of rawListeners.call(process, event)) {
            try {
              if (types.isProxy(raw)) continue;
              // A once() wrapper is Node's; the callback it wraps is its listener property.
              const callback = ownsListener(raw, RealmObject)
                ? raw
                : Object.getOwnPropertyDescriptor(raw, "listener")?.value;
              if (types.isProxy(callback) || !ownsListener(callback, RealmObject)) continue;
              removeListener.call(process, event, raw as (...args: unknown[]) => void);
              removed++;
            } catch {}
          }
        }
      } catch {}
      return removed;
    }
  };
}
