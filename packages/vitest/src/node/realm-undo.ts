// Undoes what a file's realm left on the objects every realm in the worker shares: its
// listeners on `process` and on host emitters stored there (signal-exit 3's emitter), and the
// properties it defined or replaced on `process`, `fs` and the worker's global (graceful-fs's
// `fs.close` and queue, signal-exit's `process.emit` and `reallyExit`). Each of those keeps the
// realm alive until the worker exits, and a later file runs into the finished file's code.
// Ownership is the realm's own `Function.prototype` or `Object.prototype` in a short prototype
// walk, as in realm-retention.ts, so nothing is captured while the file runs.

const { types } = process.getBuiltinModule("node:util") as typeof import("node:util");
// Taken before any realm runs: a dependency may replace process's or EventEmitter's methods.
const { EventEmitter } = process.getBuiltinModule("node:events") as typeof import("node:events");
const { eventNames, rawListeners, removeListener } = EventEmitter.prototype;
const { defineProperty, deleteProperty, getOwnPropertyDescriptor, getPrototypeOf, ownKeys } =
  Reflect;
const workerGlobal = globalThis;

/** Undoes the finished realm's changes to shared host objects; run after the VM's teardown. */
export interface RealmUndo {
  undo(): { listeners: number; properties: number };
}

// Object values are held weakly: Vitest's per-file process.exit, which the next file's setup
// still finds, holds the previous file's state and with it that file's realm.
type Weak<T> = T extends object ? WeakRef<T> : T;
type Held = Omit<PropertyDescriptor, "value" | "get" | "set"> & {
  value?: unknown;
  get?: Weak<() => unknown>;
  set?: Weak<(value: unknown) => void>;
};
type Snapshot = Map<string | symbol, Held>;

const hold = (value: unknown) =>
  value !== null && (typeof value === "object" || typeof value === "function")
    ? new WeakRef(value)
    : value;
const held = (value: unknown) => (value instanceof WeakRef ? value.deref() : value);

function revive(property: Held): PropertyDescriptor | undefined {
  const descriptor: PropertyDescriptor = {
    configurable: property.configurable,
    enumerable: property.enumerable
  };
  if ("value" in property) {
    descriptor.value = held(property.value);
    descriptor.writable = property.writable;
    return descriptor.value === undefined && property.value !== undefined ? undefined : descriptor;
  }
  descriptor.get = held(property.get) as PropertyDescriptor["get"];
  descriptor.set = held(property.set) as PropertyDescriptor["set"];
  if ((!descriptor.get && property.get) || (!descriptor.set && property.set)) return undefined;
  return descriptor;
}

/** The worker's objects every realm reaches, in the order the undo restores them. */
function sharedObjects(): object[] {
  return [process, process.getBuiltinModule("node:fs"), workerGlobal];
}

function snapshot(
  object: object,
  lazy: ReadonlySet<string | symbol>,
  skipped: Set<string | symbol>
): Snapshot {
  const properties: Snapshot = new Map();
  for (const key of ownKeys(object)) {
    if (object === workerGlobal && lazy.has(key)) {
      skipped.add(key);
      continue;
    }
    const descriptor = getOwnPropertyDescriptor(object, key);
    if (!descriptor) continue;
    const property: Held = {
      configurable: descriptor.configurable,
      enumerable: descriptor.enumerable
    };
    if ("value" in descriptor) {
      property.value = hold(descriptor.value);
      property.writable = descriptor.writable;
    } else {
      property.get = hold(descriptor.get) as Held["get"];
      property.set = hold(descriptor.set) as Held["set"];
    }
    properties.set(key, property);
  }
  return properties;
}

/**
 * Takes the shared objects' properties; call before the realm's code runs. Those of Node's
 * `lazyGlobals` the worker's global has then are left alone: reading one's descriptor loads its
 * module. A realm that adds one (CloseEvent before Node 26) is still undone.
 */
export function trackRealmUndo(
  global: typeof globalThis,
  lazyGlobals: ReadonlySet<string | symbol>
): RealmUndo {
  let objects = sharedObjects();
  const skipped = new Set<string | symbol>();
  let snapshots = objects.map((object) => snapshot(object, lazyGlobals, skipped));
  const prototypes = [global.Function.prototype, global.Object.prototype];
  const owns = (value: unknown): boolean => {
    if (value === null || (typeof value !== "object" && typeof value !== "function")) {
      return false;
    }
    let current: object | null = value;
    for (let depth = 0; current && depth < 8; depth++) {
      if (types.isProxy(current)) return false;
      if (current === prototypes[0] || current === prototypes[1]) return true;
      current = getPrototypeOf(current);
    }
    return false;
  };
  return {
    undo() {
      let properties = 0;
      const emitters = new Set<object>([process]);
      objects.forEach((object, index) => {
        const before = snapshots[index]!;
        for (const key of ownKeys(object)) {
          if (object === workerGlobal && skipped.has(key)) continue;
          try {
            const now = getOwnPropertyDescriptor(object, key);
            if (!now) continue;
            if (!owns(now.value) && !owns(now.get) && !owns(now.set)) {
              // signal-exit 3 keeps its callbacks on a host emitter it stores on process.
              const value = now.value as unknown;
              if (
                object === process &&
                typeof value === "object" &&
                value !== null &&
                !types.isProxy(value) &&
                value instanceof EventEmitter
              ) {
                emitters.add(value);
              }
              continue;
            }
            const property = before.get(key);
            const previous = property && revive(property);
            // A value collected since the setup can't be put back.
            if (property && !previous) continue;
            if (previous ? defineProperty(object, key, previous) : deleteProperty(object, key)) {
              properties++;
            } else if (previous && "value" in previous && now.writable) {
              (object as Record<string | symbol, unknown>)[key] = previous.value;
              properties++;
            }
          } catch {}
        }
      });
      objects = [];
      snapshots = [];
      let listeners = 0;
      // After the properties, so removing a listener doesn't go through a realm's emit.
      for (const emitter of emitters) listeners += removeOwnedListeners(emitter, owns);
      return { listeners, properties };
    }
  };
}

function removeOwnedListeners(emitter: object, owns: (value: unknown) => boolean): number {
  let removed = 0;
  let events: (string | symbol)[];
  try {
    events = eventNames.call(emitter);
  } catch {
    return 0;
  }
  // The realm's removeListener listeners go first, so removing the rest doesn't call them.
  // Removing one of them still calls the realm's others.
  const order = events.includes("removeListener")
    ? ["removeListener", ...events.filter((event) => event !== "removeListener")]
    : events;
  for (const event of order) {
    let raws: unknown[];
    try {
      raws = rawListeners.call(emitter, event);
    } catch {
      continue;
    }
    for (const raw of raws) {
      try {
        if (types.isProxy(raw)) continue;
        // A once() wrapper is Node's; the callback it wraps is its listener property.
        const callback = owns(raw)
          ? raw
          : (getOwnPropertyDescriptor(raw as object, "listener")?.value as unknown);
        if (types.isProxy(callback) || !owns(callback)) continue;
        removeListener.call(emitter, event, raw as (...args: unknown[]) => void);
        removed++;
      } catch {}
    }
  }
  return removed;
}
