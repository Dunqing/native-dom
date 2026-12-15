// The host's timers and task scheduling, captured before a window replaces the globals.

export const hostSetTimeout = globalThis.setTimeout.bind(globalThis);
export const hostClearTimeout = globalThis.clearTimeout.bind(globalThis);
export const hostSetInterval = globalThis.setInterval.bind(globalThis);
export const hostClearInterval = globalThis.clearInterval.bind(globalThis);
// Whether a setTimeout is a fake clock's: @sinonjs/fake-timers, which Vitest's and Jest's
// default fake timers use, marks the functions it installs with their clock.
export function isFakeTimer(setTimeout: unknown): boolean {
  return (setTimeout as { clock?: unknown }).clock !== undefined;
}
/** A host timer's integer id: Node's Timeout converts to it, browsers return it. */
export function timerId(handle: unknown): number {
  return typeof handle === "number" ? handle : Number(handle);
}

// Host timers are separate from page timers. Node's bundled undici calls the global
// setTimeout and setInterval, which test environments make the window's, and calls
// unref() and refresh() on the Timeout it gets back. undici installed from npm does the
// same, and a suite can make its Agent the global dispatcher, behind the window's fetch
// too. Its timers outlive the window: a closed window skips its timers' callbacks, which
// would stop undici's process-wide timer tick for every later window, and counts them as
// pending work. With integer ids, the window's fetch also runs undici without timers
// (window-options.ts), and this gives integer-unsafe callers such as WebSocket's connect
// timeout and HTTP/2 sessions a Timeout. These are the names of the callbacks undici
// passes, each with the name of the function that schedules it (undici 6 to 8, bundled in
// Node 22 to 26 or from npm; the last four are undici 8's HTTP/2 session timers), so a
// page timer pays one Map lookup. A match is confirmed by the scheduling frame, the first
// caller outside native-dom and outside node_modules packages other than undici (a spy
// around the global): it must be in Node's bundled undici or an npm undici package, or be
// the function undici schedules that callback from, for a copy of undici elsewhere (a
// framework's vendored one). A user callback undici runs (a MockAgent reply, a body
// listener) is the scheduling frame of its own timers, which stay page timers.
const hostTimerSchedulers = new Map([
  ["onTick", "refreshTimeout"],
  ["onParserTimeout", "setTimeout"],
  ["onHttp2SendPing", "connectH2"],
  ["onNoStreamsTimeout", "setNoStreamsTimeout"],
  ["onHttp2ProbeTimeout", "probeHttp2Session"],
  ["onHttp2SessionIdleTimeout", "setHttp2IdleTimeout"]
]);
const hostTimerCallerPrefix = "node:internal/deps/undici/";
// A path (CommonJS) or file URL (ESM) inside an npm undici package, on any platform.
const npmUndiciCallerPattern = /[\\/]node_modules[\\/]undici[\\/]/;
const nodeModulesCallerPattern = /[\\/]node_modules[\\/]/;
const hostTimerStackHolder: { stack?: unknown } = {};

export function isHostTimerCall(handler: unknown): boolean {
  const scheduler =
    typeof handler === "function" ? hostTimerSchedulers.get(handler.name) : undefined;
  if (scheduler === undefined) {
    return false;
  }
  const errorConstructor = Error as ErrorConstructor & {
    prepareStackTrace?: (error: Error, frames: NodeJS.CallSite[]) => unknown;
  };
  const prepare = errorConstructor.prepareStackTrace;
  const limit = Error.stackTraceLimit;
  // A few frames: wrappers (a spy) may sit between the window's method and the caller.
  Error.stackTraceLimit = 8;
  errorConstructor.prepareStackTrace = (_, frames) => {
    // The first frame is the window's method, in this file.
    const ownFile = frames[0]?.getFileName();
    for (const frame of frames) {
      const file = frame.getFileName();
      if (file === undefined || file === null || file === ownFile) {
        continue;
      }
      if (
        file.startsWith(hostTimerCallerPrefix) ||
        npmUndiciCallerPattern.test(file) ||
        frame.getFunctionName() === scheduler
      ) {
        return true;
      }
      if (!nodeModulesCallerPattern.test(file)) {
        return false;
      }
    }
    return false;
  };
  try {
    Error.captureStackTrace(hostTimerStackHolder, isHostTimerCall);
    return hostTimerStackHolder.stack === true;
  } finally {
    hostTimerStackHolder.stack = undefined;
    errorConstructor.prepareStackTrace = prepare;
    Error.stackTraceLimit = limit;
  }
}
export const hostQueueMicrotask = globalThis.queueMicrotask.bind(globalThis);
// After the current task and its microtasks and ticks, before any timer (when the host
// has setImmediate).
export const hostSetImmediate: (callback: () => void) => void =
  typeof globalThis.setImmediate === "function"
    ? globalThis.setImmediate.bind(globalThis)
    : (callback) => hostSetTimeout(callback, 0);

// Captured at load, so a test's fake timers can't hold a rendering step back.
const hostNextTick =
  typeof process === "object" && typeof process?.nextTick === "function"
    ? process.nextTick.bind(process)
    : null;

/**
 * Runs `next` after a microtask checkpoint: once the microtasks queued so far, and those they
 * queue, have run, as browsers run one after each observer callback. Node runs its tick queue
 * only once the microtask queue is empty, so a tick queued from a microtask waits for all of
 * it, and still runs before any other task.
 */
export function afterMicrotaskCheckpoint(next: () => void): void {
  hostQueueMicrotask(hostNextTick === null ? next : () => hostNextTick(next));
}

// Idle callbacks follow whatever global timers are installed when they are
// requested, which are fake timers while a test has them on.
export function idleSetTimeout(callback: () => void, delay: number): unknown {
  return globalThis.setTimeout(callback, delay);
}
export function idleClearTimeout(handle: unknown): void {
  globalThis.clearTimeout(handle as Parameters<typeof globalThis.clearTimeout>[0]);
}
export function idleScheduleTask(callback: () => void): () => void {
  const handle = idleSetTimeout(callback, 0);
  return () => idleClearTimeout(handle);
}
/**
 * Runs `callback` on a later macrotask through the host's own timers, so that
 * fake timers installed by tests do not hold it back. A zero-delay timeout
 * rather than setImmediate: Node runs timeouts of equal delay in the order
 * they were set, so a page's `setTimeout(fn, 0)` set before the callback was
 * scheduled still runs first, as it does before an animation frame in
 * browsers.
 */
export function hostScheduleTask(callback: () => void): () => void {
  const handle = hostSetTimeout(callback, 0);
  return () => hostClearTimeout(handle);
}
export type TimerHandle = ReturnType<typeof globalThis.setTimeout>;
