// Timers captured before tests can install fake ones, and helpers every command module uses.
// Captured before tests can install fake timers.
export const realSetTimeout = globalThis.setTimeout.bind(globalThis);
export const realSetImmediate = globalThis.setImmediate.bind(globalThis);
export const realNow = performance.now.bind(performance);
export const sleep = (ms: number) => new Promise<void>((done) => realSetTimeout(done, ms));

// A browser-mode action is an RPC round trip to the provider, so the page's
// pending microtasks and a few macrotasks settle before the action resolves.
// In process the action resolves at once; yield one real macrotask to match.
export function providerLatency() {
  return new Promise<void>((done) => realSetTimeout(done, 0));
}

/** Thrown by an action or command that needs a real browser (screenshots, touch input). */
export class NeedsBrowserError extends Error {
  constructor(what: string) {
    super(`[native-dom] ${what} needs a real browser (not available in native-dom)`);
    this.name = "NeedsBrowserError";
  }
}

interface NativeWindowApi {
  setWindowSize(size: { width: number; height: number }): void;
  settings: { device?: Record<string, unknown> };
}

/**
 * native-dom's window API (viewport size, device settings) on the current
 * window. The Vitest global reaches native-dom's own window only through
 * document._associatedWindow.
 */
export function nativeWindowApi(): NativeWindowApi | undefined {
  const key = Symbol.for("nativeDom.happyDOM");
  const win = (globalThis as any).window;
  return win?.[key] ?? win?.document?._associatedWindow?.[key];
}
