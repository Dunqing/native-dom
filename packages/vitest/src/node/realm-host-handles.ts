// Host objects a realm's code makes that outlive the realm. Node's BroadcastChannel holds its
// MessagePort open until close(), and undici's Request registers a FinalizationRegistry cell
// whose held value keeps the request's signal (and every realm listener on it) alive until
// the request is collected, which those listeners prevent. Either one pins the whole realm.
// So does a process error listener a dependency adds and never removes (Emscripten's
// uncaughtException and unhandledRejection handlers), and it also handles later files' errors.

import type { RealmRuntime } from "./realm.js";

const { types } = process.getBuiltinModule("node:util") as typeof import("node:util");
// Taken before any realm runs: a dependency may replace process's or EventEmitter's methods.
const { rawListeners, removeListener } = (
  process.getBuiltinModule("node:events") as typeof import("node:events")
).EventEmitter.prototype;

type Ctor = abstract new (...args: never[]) => object;

export interface RealmHostHandles {
  /** Closes the realm's channels and drops realm listeners from its abort signals. */
  release(): { channels: number; listeners: number };
  /** Removes the realm's listeners for process error events; run after the VM's teardown. */
  releaseProcessListeners(): number;
}

/** The process events that report errors; a finished file's listener would get later files'. */
export const processErrorEvents = [
  "uncaughtException",
  "uncaughtExceptionMonitor",
  "unhandledRejection",
  "rejectionHandled"
] as const;

function keepTimeoutAlive() {}

function trackTimeouts(Host: typeof AbortSignal) {
  const Signal = Object.defineProperties(
    Host.bind(undefined),
    Object.getOwnPropertyDescriptors(Host)
  );
  let pending: WeakRef<AbortSignal>[] | undefined = [];
  Object.assign(Signal, {
    timeout(delay: number) {
      const signal = Host.timeout(delay);
      Object.defineProperty(signal, "constructor", {
        value: Signal,
        writable: true,
        configurable: true
      });
      pending?.push(new WeakRef(signal));
      return signal;
    }
  });
  return {
    Signal,
    take() {
      const signals = pending;
      pending = undefined;
      return signals ?? [];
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
  const timeouts = trackTimeouts(global.AbortSignal);
  Object.defineProperty(global, "AbortSignal", {
    value: timeouts.Signal,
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
      for (const ref of signals) {
        const signal = ref.deref();
        if (!signal) continue;
        runtime.releaseControllerSignal(signal);
        for (const listener of events.getEventListeners(signal, "abort")) {
          signal.removeEventListener("abort", listener as EventListener);
          listeners++;
        }
      }
      signals.length = 0;
      for (const ref of timeouts.take()) {
        const signal = ref.deref();
        if (!signal) continue;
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
      return { channels: closed, listeners };
    },
    releaseProcessListeners() {
      let removed = 0;
      for (const event of processErrorEvents) {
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
      return removed;
    }
  };
}
