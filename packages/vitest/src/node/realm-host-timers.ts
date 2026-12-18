// Clears Node timers a finished realm scheduled through `node:timers`. A realm's global
// setTimeout is native-dom's window timer, which closes with the window, but code that imports
// Node's timers (setTimeout, setInterval, setImmediate) schedules on the worker's own event
// loop. A timer from a finished file then runs during a later file and, until it fires, its
// callback keeps the finished realm in memory. The wrappers record only timers whose callback
// is a function of a realm whose setup hasn't torn down yet; its teardown clears them.
// docs/design/realm-mode.md, "Process state".
//
// Why keep the wrapper even though no real-suite leak warning we traced was caused by timers
// (those were process listeners/process.emit and V8's cross-context Object.create map cache): a
// leftover node:timers interval can keep firing through later files and retain the finished
// realm until the worker retires, and forks would stop it by exiting. Tracking only
// realm-owned callbacks keeps host timers untouched; the per-call cost is small (0.04 us for a
// host callback, 0.32 us for a realm callback against about 58 ms of work per file), and a
// timer call made through a saved original reference or node:timers/promises is out of reach,
// as the docs note.

import { watchSharedObject } from "./realm-shared-objects.js";

const { types } = process.getBuiltinModule("node:util") as typeof import("node:util");

type TimerClear = (handle: unknown) => void;

interface TrackedTimer {
  // A pending timer is held by Node's timer list, so the handle stays alive to clear.
  handle: WeakRef<object>;
  clear: TimerClear;
}

interface RealmTimers {
  timers: TrackedTimer[];
  closed: boolean;
}

// A realm's Function.prototype and Object.prototype map to its timers. WeakMap keys don't keep
// the finished realm alive.
const realmTimers = new WeakMap<object, RealmTimers>();

function ownerOf(callback: unknown): RealmTimers | undefined {
  if (typeof callback !== "function" || types.isProxy(callback)) return undefined;
  let current: object | null;
  try {
    current = Object.getPrototypeOf(callback) as object | null;
  } catch {
    return undefined;
  }
  for (let depth = 0; current && depth < 4; depth++) {
    if (types.isProxy(current)) return undefined;
    const owner = realmTimers.get(current);
    if (owner !== undefined) return owner;
    current = Object.getPrototypeOf(current) as object | null;
  }
  return undefined;
}

let installed = false;
// Node wrappers by timer name, so realm.ts can recognize one assigned back to the realm's
// global setImmediate as Node's own.
const wrappers = new WeakMap<Function, string>();

/** Whether `value` is the `node:timers` wrapper this module installed for `name`. */
export function isTimerWrapper(value: unknown, name: string): boolean {
  return typeof value === "function" && wrappers.get(value) === name;
}

function install(): void {
  if (installed) return;
  installed = true;
  const timers = process.getBuiltinModule("node:timers") as typeof import("node:timers");
  const {
    setTimeout: hostSetTimeout,
    clearTimeout: hostClearTimeout,
    setInterval: hostSetInterval,
    clearInterval: hostClearInterval,
    setImmediate: hostSetImmediate,
    clearImmediate: hostClearImmediate
  } = timers;
  const replace = (
    name: "setTimeout" | "setInterval" | "setImmediate",
    original: (...args: unknown[]) => unknown,
    clear: TimerClear
  ) => {
    const wrapped = function (this: unknown, ...args: unknown[]): unknown {
      const owner = ownerOf(args[0]);
      if (owner === undefined) return Reflect.apply(original, this, args);
      const handle: unknown = Reflect.apply(original, this, args);
      if (typeof handle === "object" && handle !== null) {
        // A timer queued by a finished realm's leftover code never runs either.
        if (owner.closed) clear(handle);
        else owner.timers.push({ handle: new WeakRef(handle), clear });
      }
      return handle;
    };
    // Keep own properties such as util.promisify's custom symbol getter on setTimeout.
    Object.defineProperties(wrapped, Object.getOwnPropertyDescriptors(original));
    wrappers.set(wrapped, name);
    const descriptor = Object.getOwnPropertyDescriptor(timers, name);
    Object.defineProperty(timers, name, { ...descriptor, value: wrapped });
  };
  replace(
    "setTimeout",
    hostSetTimeout as (...args: unknown[]) => unknown,
    hostClearTimeout as TimerClear
  );
  replace(
    "setInterval",
    hostSetInterval as (...args: unknown[]) => unknown,
    hostClearInterval as TimerClear
  );
  replace(
    "setImmediate",
    hostSetImmediate as unknown as (...args: unknown[]) => unknown,
    hostClearImmediate as TimerClear
  );
  // A file can replace or delete these exports; put the wrappers back at teardown.
  watchSharedObject(timers);
}

/**
 * Starts recording the Node timers a realm's code schedules, and returns the function that
 * clears the ones still pending, for its teardown. Call once the realm's context exists and
 * before its code runs.
 */
export function trackRealmTimers(global: object): () => number {
  install();
  const functionPrototype = (global as { Function?: FunctionConstructor }).Function?.prototype;
  const objectPrototype = (global as { Object?: ObjectConstructor }).Object?.prototype;
  if (functionPrototype === undefined || objectPrototype === undefined) return () => 0;
  const owner: RealmTimers = { timers: [], closed: false };
  realmTimers.set(functionPrototype, owner);
  realmTimers.set(objectPrototype, owner);
  return () => {
    owner.closed = true;
    let cleared = 0;
    for (const timer of owner.timers) {
      const handle = timer.handle.deref();
      if (handle === undefined) continue;
      try {
        timer.clear(handle);
        cleared++;
      } catch {
        // A handle that won't clear is already gone or not Node's.
      }
    }
    owner.timers = [];
    return cleared;
  };
}
