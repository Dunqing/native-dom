// Timers captured before tests can install fake ones, and helpers every command module uses.
export const realSetTimeout = globalThis.setTimeout.bind(globalThis);
export const realSetImmediate = globalThis.setImmediate.bind(globalThis);
export const realNow = performance.now.bind(performance);
export const sleep = (ms: number) => new Promise<void>((done) => realSetTimeout(done, ms));
/**
 * Lets the microtasks queued so far run, and those they queue a few levels deep, as
 * Chromium's microtask checkpoint does once an input event's listeners return, before
 * its default action. Not a task: no timer or other task runs first.
 */
export async function microtaskCheckpoint(): Promise<void> {
  for (let level = 0; level < 8; level++) await undefined;
}
/** Resolves in a real task of its own, after the tasks queued before it. */
export const nextTask = () => new Promise<void>((done) => realSetImmediate(done));

/**
 * Waits before retry `attempt` + 1 of an action, as Playwright's retries do (0, 20, 100,
 * 100, then 500 ms), but not past `deadline`.
 */
export function retryWait(attempt: number, deadline: number): Promise<void> {
  return sleep(Math.min(RETRY_DELAYS[attempt] ?? 500, Math.max(0, deadline - realNow())));
}
const RETRY_DELAYS = [0, 20, 100, 100];

/**
 * Fires a bubbling, composed input event, then a bubbling change event, as a user edit does.
 * Untrusted, as Playwright's selectOption(), setInputFiles() and fill() of a date, color or
 * range input dispatch them from its injected script (checked in Chromium 158).
 */
export function fireInputAndChange(target: Element): void {
  const EventCtor = (globalThis as any).Event;
  target.dispatchEvent(new EventCtor("input", { bubbles: true, composed: true }));
  target.dispatchEvent(new EventCtor("change", { bubbles: true }));
}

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
