// Puts back members a finished realm-mode file added to or replaced on objects the worker
// shares with every realm it runs: the worker's `process` and `node:fs`, Buffer and the typed
// array constructors and prototypes, `util.inspect.defaultOptions`, and EventEmitter and its
// listener limit. A realm has its own globals, but these are the worker's, so a polyfill or a
// test that patches them reaches the next file of the worker (docs/design/realm-mode.md,
// "Process state"). Descriptors are compared with a snapshot taken once, before any realm
// runs; putting a member back runs none of the file's code.
//
// Why this belongs to native-dom rather than to each dependency: realmPool() and the vm pools
// reuse one worker process for many files, while Vitest's forks isolate files by exiting the
// process. A dependency that patches a shared host object on import or per file (graceful-fs
// replaces process.cwd/chdir and fs.close/closeSync, polyfills and test setups touch Buffer,
// typed arrays, util.inspect.defaultOptions or EventEmitter.defaultMaxListeners) would
// otherwise leave its patched functions, and the realm closures they can capture, on the next
// file; projects don't see this on forks and can't reasonably be asked to audit every
// dependency for it. Restoring descriptors generically is cheap (about 22 us per clean file,
// 29 us dirty) and safe because it runs none of the file's code. The NATIVE_DOM_REALM_LEFTOVER
// warning still names the code that patched them, so projects can stop doing so; members that
// can't be restored safely (non-configurable or throwing accessors) are skipped and reported.

/** Own-property keys: strings and symbols. */
export type SharedKey = string | symbol;

/** A setting behind an accessor, whose descriptor never changes: read and written by hand. */
export interface WatchedValue {
  get(): unknown;
  set(value: unknown): void;
}

interface WatchedObject {
  object: object;
  descriptors: Map<SharedKey, PropertyDescriptor>;
}

function sameDescriptor(a: PropertyDescriptor, b: PropertyDescriptor): boolean {
  return (
    Object.is(a.value, b.value) &&
    a.get === b.get &&
    a.set === b.set &&
    a.writable === b.writable &&
    a.enumerable === b.enumerable &&
    a.configurable === b.configurable
  );
}

/**
 * Records the own properties of `objects` and the values of `values` now, and returns the
 * function that puts them back: added properties deleted, removed or changed ones redefined,
 * changed values written. A member a file made non-configurable can't be put back, and a
 * throwing getter or setter is skipped; neither fails the teardown. Returns how many members
 * it restored.
 */
export function createSharedStateRestore(
  objects: readonly object[],
  values: readonly WatchedValue[] = [],
  skipped: ReadonlyMap<object, ReadonlySet<SharedKey>> = new Map()
): () => number {
  const watched: WatchedObject[] = objects.map((object) => {
    const descriptors = new Map<SharedKey, PropertyDescriptor>();
    const ignore = skipped.get(object);
    for (const key of Reflect.ownKeys(object)) {
      if (ignore?.has(key)) continue;
      const descriptor = Reflect.getOwnPropertyDescriptor(object, key);
      if (descriptor !== undefined) descriptors.set(key, descriptor);
    }
    return { object, descriptors };
  });
  const recorded = values.map((value) => {
    try {
      return value.get();
    } catch {
      return undefined;
    }
  });
  return () => {
    let restored = 0;
    for (const { object, descriptors } of watched) {
      const ignore = skipped.get(object);
      for (const key of Reflect.ownKeys(object)) {
        if (descriptors.has(key) || ignore?.has(key)) continue;
        try {
          if (Reflect.deleteProperty(object, key)) restored++;
        } catch {
          // Non-configurable: can't be removed.
        }
      }
      for (const [key, descriptor] of descriptors) {
        const current = Reflect.getOwnPropertyDescriptor(object, key);
        if (current !== undefined && sameDescriptor(current, descriptor)) continue;
        try {
          if (Reflect.defineProperty(object, key, descriptor)) restored++;
        } catch {
          // Non-configurable, or a proxy that refuses: left as the file made it.
        }
      }
    }
    for (let index = 0; index < values.length; index++) {
      const value = values[index]!;
      try {
        if (!Object.is(value.get(), recorded[index])) {
          value.set(recorded[index]);
          restored++;
        }
      } catch {
        // A setting that would not take the old value stays as it is.
      }
    }
    return restored;
  };
}

// The worker's objects, taken before any realm runs (a file may replace them, and the
// snapshot has to be of the originals).
const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
const util = process.getBuiltinModule("node:util") as typeof import("node:util");
const events = process.getBuiltinModule("node:events") as typeof import("node:events");
const { Buffer } = process.getBuiltinModule("node:buffer") as typeof import("node:buffer");
const TypedArray = Object.getPrototypeOf(Uint8Array) as { prototype: object };
const inspectOptions = util.inspect.defaultOptions;
const sharedObjects: object[] = [
  process,
  fs,
  Buffer,
  Buffer.prototype,
  Uint8Array,
  Uint8Array.prototype,
  TypedArray,
  TypedArray.prototype,
  ArrayBuffer,
  ArrayBuffer.prototype,
  inspectOptions,
  events.EventEmitter,
  events.EventEmitter.prototype
];
const restore = createSharedStateRestore(
  sharedObjects,
  [
    {
      get: () => util.inspect.defaultOptions,
      set: (value) => {
        util.inspect.defaultOptions = value as typeof util.inspect.defaultOptions;
      }
    },
    {
      get: () => events.EventEmitter.defaultMaxListeners,
      set: (value) => {
        events.EventEmitter.defaultMaxListeners = value as number;
      }
    }
  ],
  // Host state on process that changes on purpose:
  // - `exit`: Vitest installs its own guard for every file; restoring the original would
  //   let a late callback exit the worker between files.
  // - `emit`: native-dom wraps it once per worker to route unhandled rejections to their
  //   realm (installRejectionHook); restoreRejectionHook() puts that wrapper back after a
  //   file replaces or deletes it.
  // - EventEmitter's bookkeeping is updated by every process.on/off and has to match the
  //   listeners; putting an older count back would corrupt the worker's emitter.
  new Map([
    [process, new Set<SharedKey>(["exit", "emit", "_events", "_eventsCount", "_maxListeners"])]
  ])
);

const extraRestores: (() => number)[] = [];

/** Snapshots another object the worker shares, once its worker-owned members are in place and
 * before any realm runs: for an object a module wraps after this one loads (node:timers). */
export function watchSharedObject(object: object): void {
  extraRestores.push(createSharedStateRestore([object]));
}

/** Puts the worker's shared objects back as they were when they were snapshotted. */
export function restoreSharedObjects(): number {
  let restored = restore();
  for (const extra of extraRestores) restored += extra();
  return restored;
}
