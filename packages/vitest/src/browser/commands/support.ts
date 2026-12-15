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
export async function microtaskCheckpoint(levels = 8): Promise<void> {
  for (let level = 0; level < levels; level++) await undefined;
}
/** Resolves in a real task of its own, after the tasks queued before it. */
export const nextTask = () => new Promise<void>((done) => realSetImmediate(done));

/**
 * Resolves after the page's timers that are already due have run. An action reaches
 * Chromium as an RPC, so the page's event loop runs them while the call is in flight.
 * One immediate can still run before the event loop's next timers phase. A second one,
 * queued from the first, runs only after it.
 */
export async function afterDueTimers(): Promise<void> {
  await nextTask();
  await nextTask();
}

/**
 * The page's turn between two key events of one keyboard() or type() call. Vitest's
 * Playwright provider sends each keydown and keyup as an RPC of its own, and the page
 * can run its tasks while one is in flight: a caret move's selectionchange and a timer
 * a keydown listener set run before the keyup in about half of the presses, and after
 * it otherwise (Chromium 158, Playwright 1.66). The provider always lets them run
 * first, close to the keydown as in Chromium. A real 1 ms timer: the runtime queues those tasks on Node timers clamped to 1 ms,
 * and a timer that falls due by then runs first. bits-ui's pin input reads the caret
 * in a 10 ms timer that otherwise raced the selectionchange. Inside the action's input
 * turn, so another action's events still can't run in between.
 */
export const keyEventGap = () => new Promise<void>((done) => realSetTimeout(done, 1));

/**
 * An input action's place in the input queue (inputAction, inputTurn). Chromium
 * dispatches input from one queue, and Playwright sends an action's move, press and
 * release together, so the events of actions sent at once (under Promise.all) never
 * interleave, and of two that can act at once, the one sent first acts first (checked
 * in Chromium 158 with Playwright 1.66).
 */
export interface InputTicket {
  /** Marks the action as looking for its target, or as ready for its input. */
  start(): void;
  /** Resolves on start(), or when the action ends without starting. */
  readonly started: Promise<void>;
  /** Resolves when the action ends. */
  readonly settled: Promise<void>;
}
// The tickets of the actions that haven't ended, in the order they were sent.
const openTickets = new Set<InputTicket>();
let inputBusy: Promise<void> | null = null;

/**
 * Runs `action` with a ticket taken now, so call it before the action's first await.
 * The action starts once the page's timers already due have run: an action reaches
 * Chromium as an RPC, and the page's event loop runs them while the call is in
 * flight, before the action looks for its target.
 */
export async function inputAction<T>(action: (ticket: InputTicket) => Promise<T>): Promise<T> {
  let start!: () => void;
  let settle!: () => void;
  const ticket: InputTicket = {
    started: new Promise<void>((done) => (start = done)),
    settled: new Promise<void>((done) => (settle = done)),
    start: () => start()
  };
  openTickets.add(ticket);
  try {
    await afterDueTimers();
    return await action(ticket);
  } finally {
    openTickets.delete(ticket);
    start();
    settle();
  }
}

/**
 * Runs `events`, an action's input events, once no other action's events are running.
 * Once per action, not per event, as Playwright's actions reach the page: a task per
 * key event kept Vuetify's browser suite about 130 MB higher at its peak. An action
 * sent earlier goes first once it can act: this one waits until it is looking for its
 * target, then gives it a task to find it. One that waits longer lets later ones act,
 * as Playwright's would. In Chromium the order holds for actions that take the same
 * round trips (a forced click skips Playwright's stability checks and can overtake
 * one sent before it).
 */
export async function inputTurn<T>(ticket: InputTicket, events: () => Promise<T>): Promise<T> {
  ticket.start();
  for (const open of openTickets) {
    if (open === ticket) break;
    await Promise.race([open.settled, open.started]);
    await Promise.race([open.settled, nextTask()]);
  }
  while (inputBusy) await inputBusy;
  let release!: () => void;
  inputBusy = new Promise<void>((done) => (release = done));
  try {
    return await events();
  } finally {
    inputBusy = null;
    release();
  }
}

// Vitest 5's Playwright provider focuses the tester before click and keyboard
// commands when no control owns focus. Hover leaves focus alone.
export function focusTester(): void {
  const doc = (globalThis as any).document;
  const active = doc.activeElement;
  if (!active || active.ownerDocument !== doc || active === doc.body)
    (globalThis as any).window.focus();
}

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
