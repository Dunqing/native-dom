// Mouse input at client coordinates, dispatched in Chromium's order: the
// provider's hovers and clicks (commands.ts, commands/) go through here. user-event's
// pointer API leaves relatedTarget unset on boundary events, interleaves mouse
// and pointer boundary events, and fires pointerenter inner to outer; Chromium
// sends pointerout, pointerleave (inner to outer), pointerover, pointerenter
// (outer to inner), then the mouse equivalents, then pointermove and mousemove,
// all with the new position. Presses focus the click-focusable ancestor on
// mousedown, as Chromium does. Moves carry movementX/Y, and while the page holds the
// pointer lock, every event goes to the lock element at the position the lock froze.
//
// As in Chromium (measured with Playwright's mouse in Chromium 158):
// - Each move, press and release is its own input event: a press or release whose target
//   an earlier handler removed or replaced hit-tests its point again.
// - A compatibility mouse event goes to its pointer event's target, or to the nearest
//   ancestor still connected when a pointer event handler removed the target; boundary
//   events count from the hovered element's nearest connected ancestor once it is removed
//   (with no out event there).
// - A click needs the pointerdown target still connected; it goes to the nearest common
//   ancestor of the pointerdown and mouseup targets, or to the capture target.
// - A cancelled pointerdown holds back mousemove and mouseup until the release.
// - Pointer capture: the window's capture target for the mouse pointer (id 1) takes the
//   pointer and mouse events, with gotpointercapture and lostpointercapture around it.
// - Pointer events carry fractional coordinates, pressure 0.5 while a button is down and
//   button -1 unless a button changed; mouse events, click and contextmenu carry whole
//   pixels.
// - With layout, a move with the left button held after a press that started a selection
//   extends the selection from the press point to the mouse (drag-to-select), whether or not
//   mousemove was cancelled.
import { microtaskCheckpoint } from "../commands/support.js";

const w = globalThis as any;

const MOUSE_POINTER_ID = 1;

let hovered: Element | null = null;
// The hovered element and its flat-tree ancestors when it was hovered: once it's removed,
// the nearest of them still connected counts as hovered.
let hoveredChain: Element[] = [];
// Where the mouse rests. Chromium keeps it across tests and test files, and hit-tests again
// when what is under it changes (stationaryPointerEvents). A Vitest browser session runs its
// files one after another in one page, as a worker runs them here, and each file evaluates
// this module again, so the position is kept on the worker's `process`.
const POSITION_KEY = Symbol.for("@native-dom/vitest/mouse-position");
const host: Record<symbol, Point | undefined> = (globalThis as any).process ?? {};
let position: Point | null = host[POSITION_KEY] ?? null;
// The window whose frames run stationaryPointerEvents.
let watchedWindow: object | null = null;
// An HTML drag cancelled the mouse pointer (cancelPointerForDrag): no fake moves until the
// next real move, as Chromium sends the drag's events instead of mouse events.
let cancelledForDrag = false;
// The pointerdown target, for the click.
let pressedTarget: Element | null = null;
// The last press's target, which keeps it after the release: Chromium's mouse press node,
// where keyboard scrolling starts when nothing is focused.
let lastPressTarget: Element | null = null;
// The mouse pointer's capture target as of its last event.
let captureTarget: Element | null = null;
let buttonsDown = 0;
// A cancelled pointerdown: Chromium sends no mousemove or mouseup until the release.
let mouseHeldBack = false;
let modifierState: Modifiers = {};
// Where the left press that started a selection was, the editing host it was in and the
// shadow roots around it: a move with the button held selects from there to the mouse
// (extendSelection()).
let selectionDrag: {
  node: Node;
  offset: number;
  host: Element | null;
  roots: ShadowRoot[];
} | null = null;
// Where the last move went, which the next move's movementX/Y count from. Chromium's
// mouse stays where it was across tests and documents, so resetPointer keeps it.
let lastMove: Point | null = null;

// The resets of input modules loaded on first use (touch.ts, drag.ts).
const resets: (() => void)[] = [];

/** Has resetPointer() also run `reset`. */
export function onResetPointer(reset: () => void) {
  resets.push(reset);
}

function setHover(target: Element | null) {
  userInputHook()?.({ type: "pointerHover", target });
}

function clearHover() {
  if (hovered) setHover(null);
  hovered = null;
  hoveredChain = [];
}

/** Between tests: the mouse stays where it is, over what it hovers, as in Chromium. */
export function resetPointer() {
  for (const reset of resets) reset();
  pressedTarget = null;
  lastPressTarget = null;
  captureTarget = null;
  buttonsDown = 0;
  mouseHeldBack = false;
  modifierState = {};
  selectionDrag = null;
}

/**
 * A test file starts in a new document, as Chromium runs each file in a new tester frame:
 * nothing in it is hovered yet, and once a frame lays it out, the resting mouse hit-tests
 * it and fires over and enter events with no relatedTarget (measured in Chromium 158).
 */
export function enterNewDocument() {
  resetPointer();
  cancelledForDrag = false;
  // An earlier file's hover, which this evaluation of the module may not know.
  setHover(null);
  hovered = null;
  hoveredChain = [];
  // A watch an earlier file left on this window, perhaps from another evaluation of this
  // module, goes with that file's state.
  userInputHook()?.({ type: "stationaryPointer", update: null });
  watchedWindow = null;
  watchStationaryPointer(true);
  // The new frame's first frames hover what is under the mouse before the file's tests
  // run, so their first update counts from it (Chromium 158 under Vitest).
  const doc = w.document;
  if (position && watchedWindow && !lockedTarget()) {
    const hit = deepElementFromPoint(doc, position.x, position.y);
    if (hit) enter(hit, position);
  }
}

/** The last press's target, kept after its release (Chromium's mouse press node). */
export function lastPressNode(): Element | null {
  return lastPressTarget;
}

/** The modifier keys held during the next events. */
export interface Modifiers {
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}

export function setModifiers(modifiers: Modifiers) {
  modifierState = modifiers;
}

/**
 * Playwright's ControlOrMeta: Meta on macOS, Control elsewhere. The page's platform is the
 * host's (navigator.platform), so the host decides, as for Playwright's Chromium there.
 */
export const controlOrMeta = (): string =>
  (globalThis as any).process?.platform === "darwin" ? "Meta" : "Control";

/** The element and its flat-tree ancestors, innermost first. */
export function ancestors(el: Element | null): Element[] {
  const out: Element[] = [];
  for (let n: any = el; n;) {
    if (n.nodeType === 1) out.push(n);
    n = n.assignedSlot ?? n.parentNode ?? null;
    if (n && n.nodeType === 11 && n.host) n = n.host;
  }
  return out;
}

// Has the window's frames run stationaryPointerEvents once the mouse has a position over a
// laid-out document. Without layout nothing can move under the mouse, and windows the mouse
// never moved over pay nothing per frame. `newDocument` (a new file under the resting mouse)
// has the next frame hit-test. A real move (`moving` to its point) calls this after its hit
// test and before its boundary events: the layout then becomes the baseline, so Chromium 158's
// ignoring a later z-index change holds, and a handler's layout change still counts.
function watchStationaryPointer(newDocument = false, moving?: Point) {
  const doc = w.document;
  const window = doc?._associatedWindow;
  if (!(moving ?? position) || !window || !hasLayout(doc)) return;
  if (window === watchedWindow) {
    if (moving) userInputHook(doc)?.({ type: "pointerMoved" });
    return;
  }
  watchedWindow = window;
  userInputHook(doc)?.({ type: "stationaryPointer", update: stationaryPointerEvents, newDocument });
}

/**
 * Chromium's fake mouse move, which the window runs at the start of a frame: once the
 * hovered element was removed, or a frame's layout changed, the resting mouse hit-tests
 * again and fires the boundary events of a new target, with no pointermove or mousemove.
 * Chromium 158 sends the current buttons but no modifiers, and none while the pointer is
 * locked. Returns null when nothing changes, so a frame costs at most one hit test, and
 * none without a layout change.
 */
function stationaryPointerEvents(layoutChanged: boolean): Generator<void, unknown> | null {
  const removed = hovered !== null && !hovered.isConnected;
  if (!position || (!layoutChanged && !removed) || cancelledForDrag || lockedTarget()) {
    return null;
  }
  const doc = w.document;
  const hit = doc ? deepElementFromPoint(doc, position.x, position.y) : null;
  const offPage =
    position.x < 0 ||
    position.y < 0 ||
    position.x >= (w.innerWidth ?? Infinity) ||
    position.y >= (w.innerHeight ?? Infinity);
  if (!hit && removed && offPage) {
    // The mouse is off the page (a later file's smaller viewport): the hover stays on the
    // removed element's connected ancestor, with no events, so later frames don't retry.
    const rest = firstConnected(hoveredChain);
    setHover(rest);
    hovered = rest;
    hoveredChain = ancestors(rest);
    return null;
  }
  if (!hit || (hit === hovered && !removed)) return null;
  return enterEvents(hit, position, false, -1, true);
}

// The first of `chain` (an element and its ancestors) still connected.
const firstConnected = (chain: Element[]): Element | null =>
  chain.find((e) => e.isConnected) ?? null;

interface Point {
  x: number;
  y: number;
  frame?: HTMLIFrameElement;
}

// Without the layout feature (this repository's gate binding) nothing has a box, so
// actions skip hit tests and go to the elements they were given. A window's layout is
// fixed when it's created, so one read per document is enough.
const layoutOf = new WeakMap<Document, boolean>();
export function hasLayout(doc: Document): boolean {
  let layout = layoutOf.get(doc);
  if (layout === undefined) {
    layout = doc.documentElement.getBoundingClientRect().width > 0;
    layoutOf.set(doc, layout);
  }
  return layout;
}

/** The topmost element at a point through open shadow roots, as Playwright hits it. */
export function deepElementFromPoint(doc: any, x: number, y: number): Element | null {
  let hit: Element | null = doc.elementFromPoint?.(x, y) ?? null;
  while (hit?.shadowRoot) {
    const inner: Element | null = hit.shadowRoot.elementFromPoint?.(x, y) ?? null;
    if (!inner || inner === hit) break;
    hit = inner;
  }
  return hit;
}

// The element a press or release at `point` goes to: `target` while it's connected; once
// a handler removed or replaced it, what is hit there now (without layout, or outside the
// viewport, its nearest connected ancestor). Chromium hit-tests every input event, but
// Playwright clicks only once the target's box is stable, which actions here don't wait
// for (docs/design/vitest-browser-mode.md#behavior-details): hit-testing a connected
// target again would send the release of a click on a popup that is still being positioned
// elsewhere.
function hitAgain(target: Element, point: Point): Element {
  if (target.isConnected) return target;
  const doc = w.document;
  const hit = doc && hasLayout(doc) ? deepElementFromPoint(doc, point.x, point.y) : null;
  return hit ?? firstConnected(ancestors(target)) ?? doc?.body ?? target;
}

const NO_MODIFIERS = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };

const mousePointer = {
  pointerId: MOUSE_POINTER_ID,
  pointerType: "mouse",
  isPrimary: true,
  width: 1,
  height: 1,
  pressure: 0
};
const pressedMousePointer = { ...mousePointer, pressure: 0.5 };

// Chromium gives mouse events and click-like PointerEvents whole pixels.
// Only pointer events with no button change default to button -1.
function init(
  point: Point,
  extra: Record<string, unknown>,
  kind: "mouse" | "click" | "pointer" = "mouse"
) {
  const pointer = kind === "pointer";
  const x = pointer ? point.x : Math.floor(point.x);
  const y = pointer ? point.y : Math.floor(point.y);
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: point.frame?.contentWindow ?? w.window ?? w,
    clientX: x,
    clientY: y,
    screenX: x,
    screenY: y,
    buttons: buttonsDown,
    button: pointer ? -1 : 0,
    ...(kind === "mouse" ? undefined : buttonsDown ? pressedMousePointer : mousePointer),
    ...modifierState,
    ...extra
  };
}

function pointerInit(point: Point, extra: Record<string, unknown> = {}) {
  return init(point, extra, "pointer");
}

// Chromium dispatches pointer events, but no mouse presses or clicks, to a
// disabled form control and its descendants.
function inDisabledControl(target: Element): boolean {
  return ancestors(target).some(
    (e) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && e.matches(":disabled")
  );
}

// The provider's actions and CDP's Input domain (commands/cdp.ts) stand for the user's
// input, which Chromium dispatches as trusted: their events go through the runtime's
// user-event hook, which dispatches them with isTrusted true. Page code can't reach the
// hook's trust: its own new Event(), dispatchEvent() and click() stay untrusted.
const userEvent = Symbol.for("nativeDom.userEvent");

/** Dispatches `event` at `target` as the user's input: trusted, where the runtime allows it. */
export function dispatchInput(target: EventTarget, event: Event): boolean {
  const ndWindow = w.document?._associatedWindow;
  const hook = ndWindow?.[userEvent];
  return typeof hook === "function"
    ? hook.call(ndWindow, target, event)
    : target.dispatchEvent(event);
}

/**
 * The click a key's default action fires (Enter or Space on a button, an arrow key's
 * radio): click()'s steps, but trusted, as Chromium's simulated click from the user's key is.
 * Without native-dom's hook it falls back to an untrusted click().
 */
export function userClick(target: HTMLElement): void {
  if (!userInputHook(target.ownerDocument)?.({ type: "click", target })) {
    (target as HTMLElement).click();
  }
}

// The event interfaces as the file started. Chromium's input doesn't read the page's
// globals, which a test may replace (Bootstrap's swipe tests set window.PointerEvent to
// null while the resting mouse can still get boundary events).
const PointerEventInterface = w.PointerEvent;
const MouseEventInterface = w.MouseEvent;

function fire(
  target: EventTarget,
  type: string,
  eventInit: Record<string, unknown>,
  pointer: boolean
) {
  const Ctor = pointer
    ? (PointerEventInterface ?? w.PointerEvent)
    : (MouseEventInterface ?? w.MouseEvent);
  return dispatchInput(target, new Ctor(type, eventInit));
}

// The movement from the last move to `point`, in whole pixels as Chromium counts it
// (truncated positions; the first move has none).
function movementTo(point: Point) {
  const from = lastMove;
  lastMove = point;
  return from
    ? {
        movementX: Math.trunc(point.x) - Math.trunc(from.x),
        movementY: Math.trunc(point.y) - Math.trunc(from.y)
      }
    : { movementX: 0, movementY: 0 };
}

// The element holding the pointer lock, inside open shadow roots, or null.
function lockedTarget(): Element | null {
  let el: any = w.document?.pointerLockElement ?? null;
  while (el?.shadowRoot?.pointerLockElement) el = el.shadowRoot.pointerLockElement;
  return el;
}

function fireCapture(
  target: EventTarget,
  point: Point,
  type: "gotpointercapture" | "lostpointercapture"
) {
  fire(target, type, pointerInit(point, { cancelable: false }), true);
}

interface CaptureChange {
  lost: EventTarget | null;
  got: Element | null;
  target: Element | null;
}

// Processes the mouse pointer's pending capture in the runtime (events/pointer-capture.ts),
// before one of its events; with `release`, the implicit release after pointerup.
function captureChange(release = false): CaptureChange | null {
  return (userInputHook()?.({
    type: "pointerCapture",
    pointerId: MOUSE_POINTER_ID,
    release
  }) ?? null) as CaptureChange | null;
}

// Before a pointer event at `point` over `target`: processes the pending capture
// (lostpointercapture), then sends the boundary events of a hover change to the capture
// target or `target`, pointer events, gotpointercapture, then mouse events, as Chromium
// does. Returns the element the pointer event goes to. Yields after each event, where
// Chromium runs a microtask checkpoint (its listeners return to an empty stack).
function* enterEvents(
  target: Element,
  point: Point,
  mouseOnly = false,
  button = -1,
  fake = false
): Generator<void, Element> {
  // Real input hovers again after an HTML drag cancelled the pointer.
  if (!fake) cancelledForDrag = false;
  const capture = mouseOnly ? null : captureChange();
  if (!mouseOnly) captureTarget = capture?.target ?? null;
  const next = capture?.target ?? target;
  // Chromium updates :hover before even the old target's pointerout. A node
  // removed and reinserted since the last move may have lost its :hover.
  setHover(next);
  if (capture?.lost) {
    fireCapture(capture.lost, point, "lostpointercapture");
    yield;
  }
  // Once the hovered element is removed, its nearest connected ancestor counts from: the
  // relatedTarget, with no out event of its own (Chromium).
  const removed = hovered !== null && !hovered.isConnected;
  const previous = removed ? firstConnected(hoveredChain) : hovered;
  const changed = previous !== next;
  // When the hit is that ancestor itself, Chromium sends it over events with itself as the
  // relatedTarget, and no enter events.
  const reentered = removed && !changed;
  const left = changed ? ancestors(previous) : [];
  const entered = changed ? ancestors(next) : [];
  const modifiers = fake ? NO_MODIFIERS : undefined;
  function* boundary(pointer: boolean) {
    const prefix = pointer ? "pointer" : "mouse";
    const make = pointer
      ? (extra: Record<string, unknown>) => pointerInit(point, { button, ...modifiers, ...extra })
      : (extra: Record<string, unknown>) => init(point, { ...modifiers, ...extra });
    if (reentered) {
      fire(next, `${prefix}over`, make({ relatedTarget: next }), pointer);
      yield;
      return;
    }
    if (previous) {
      if (!removed) {
        fire(previous, `${prefix}out`, make({ relatedTarget: next }), pointer);
        yield;
      }
      for (const e of left) {
        if (entered.includes(e)) continue;
        fire(
          e,
          `${prefix}leave`,
          make({ relatedTarget: next, bubbles: false, cancelable: false }),
          pointer
        );
        yield;
      }
    }
    fire(next, `${prefix}over`, make({ relatedTarget: previous }), pointer);
    yield;
    for (let i = entered.length - 1; i >= 0; i--) {
      const e = entered[i]!;
      if (left.includes(e)) continue;
      fire(
        e,
        `${prefix}enter`,
        make({ relatedTarget: previous, bubbles: false, cancelable: false }),
        pointer
      );
      yield;
    }
  }
  if ((changed || reentered) && !mouseOnly) yield* boundary(true);
  if (capture?.got) {
    fireCapture(capture.got, point, "gotpointercapture");
    yield;
  }
  if (changed || reentered) yield* boundary(false);
  if (changed || removed) {
    hovered = next;
    hoveredChain = changed ? entered : ancestors(next);
  }
  return next;
}

// Runs `events` to its end with no checkpoints, returning its result.
function drain<T>(events: Generator<void, T>): T {
  for (;;) {
    const step = events.next();
    if (step.done) return step.value;
  }
}

function enter(target: Element, point: Point, mouseOnly = false, button = -1): Element {
  return drain(enterEvents(target, point, mouseOnly, button));
}

// A hit inside an iframe goes to its document. Its parent sees the frame take
// focus, but pointerdown, mouseup and click don't cross the document boundary.
// Test the contents afresh on release, as the press may have changed them.
function frameHit(at: Element, point: Point) {
  if (at.localName !== "iframe" || captureTarget) return null;
  const frame = at as HTMLIFrameElement;
  const doc = frame.contentDocument;
  if (!doc) return null;
  let x = 0;
  let y = 0;
  if (hasLayout(frame.ownerDocument)) {
    const rect = frame.getBoundingClientRect();
    x = point.x - rect.left - frame.clientLeft;
    y = point.y - rect.top - frame.clientTop;
    // The border belongs to the iframe element itself.
    if (x < 0 || y < 0 || x >= frame.clientWidth || y >= frame.clientHeight) return null;
  }
  const target = deepElementFromPoint(doc, x, y) ?? doc.body ?? doc.documentElement;
  return { target, point: { x, y, frame } };
}

/**
 * Moves the mouse to `point` over `target`, firing boundary events when it changes.
 * `mouseOnly` leaves out the pointer events, for the mouse events Chromium sends after
 * a touch tap. Runs every event at once; moveToAsync() runs microtasks between them.
 */
export function moveTo(target: Element, point: Point, mouseOnly = false) {
  drain(moveEvents(target, point, mouseOnly));
}

/**
 * moveTo() for a Playwright mouse move: each event is dispatched from an empty stack in
 * Chromium, so a microtask checkpoint follows it. A pointerleave handler's state update
 * (Svelte's, bits-ui's tooltip) then lands before the next element's pointerover.
 */
export async function moveToAsync(target: Element, point: Point): Promise<void> {
  for (const _ of moveEvents(target, point, false)) await microtaskCheckpoint();
}

function* moveEvents(target: Element, point: Point, mouseOnly: boolean): Generator<void, void> {
  const locked = lockedTarget();
  if (locked) {
    // Chromium: no boundary events, and the position stays where the lock froze it.
    const movement = movementTo(point);
    const at = position ?? { x: 0, y: 0 };
    fire(locked, "pointermove", pointerInit(at, movement), true);
    yield;
    fire(locked, "mousemove", init(at, movement), false);
    yield;
    return;
  }
  watchStationaryPointer(false, point);
  let at = yield* enterEvents(target, point, mouseOnly);
  position = point;
  host[POSITION_KEY] = { x: point.x, y: point.y };
  const movement = movementTo(point);
  const hit = frameHit(at, point);
  if (hit) ({ target: at, point } = hit);
  const chain = ancestors(at);
  if (!mouseOnly) {
    fire(at, "pointermove", pointerInit(point, movement), true);
    yield;
  }
  if (mouseHeldBack) return;
  const mouseTarget = firstConnected(chain);
  if (mouseTarget) {
    fire(mouseTarget, "mousemove", init(point, movement), false);
    yield;
  }
  if (selectionDrag && buttonsDown & 1) extendSelection(at.ownerDocument, point);
}

// Where a press or release at `point` goes (hitAgain()), after a move there when the
// mouse isn't there yet (Playwright's mouse.down and mouse.up send no move), and to the
// lock element where the lock froze the position while the pointer is locked.
function pressTarget(target: Element, point: Point): { target: Element; point: Point } {
  const locked = lockedTarget();
  if (locked) return { target: locked, point: position ?? { x: 0, y: 0 } };
  const hit = hitAgain(target, point);
  if (position?.x !== point.x || position?.y !== point.y) moveTo(hit, point);
  const at = enter(hit, point);
  return frameHit(at, point) ?? { target: at, point };
}

const FOCUSABLE =
  "input,select,textarea,button,a[href],area[href],iframe,[tabindex],[contenteditable]:not([contenteditable=false]),summary";

/**
 * native-dom's user-input hook: the shim reports the user's input it stands for, which
 * Chromium's :focus-visible heuristics, close requests (Escape) and popover light dismiss
 * follow, and runs the default actions of keys and presses.
 */
export function userInputHook(
  document = w.document
): ((input: Record<string, unknown>) => unknown) | undefined {
  const ndWindow = document?._associatedWindow;
  const hook = ndWindow?.[Symbol.for("nativeDom.userInput")];
  return typeof hook === "function" ? hook.bind(ndWindow) : undefined;
}

// The click-focusable area a press focuses: the nearest focusable ancestor, or a shadow
// host with delegatesFocus, whose focus() moves focus into its shadow tree.
const pressFocusable = (el: Element) =>
  !(el as any).disabled && (el.matches(FOCUSABLE) || (el as any).shadowRoot?.delegatesFocus);

/** Returns whether the focus's handlers set the focused text control's selection. */
export function focusForPress(target: Element): boolean {
  const focus = ancestors(target).find(pressFocusable) ?? null;
  return userInputHook(target.ownerDocument)?.({ type: "press", focus, target }) === true;
}

const buttonBit = (button: number) =>
  button === 0 ? 1 : button === 1 ? 4 : button === 2 ? 2 : 1 << button;

// After a press of any button but the right one, the caret goes to the end of the
// pressed text, as user-event placed it (Chromium places it at the press point, which
// for Playwright's center point of a short value is the end, and a long value's middle
// otherwise); a second press selects the word there and a third the whole text, as
// Chromium does.
const wordChar = /[\p{L}\p{N}_]/u;
function wordStart(text: string, end: number): number {
  let start = end;
  while (start > 0 && wordChar.test(text[start - 1]!)) start--;
  return start === end && end > 0 ? end - 1 : start;
}

// The last text node under `root` with more than white space, searched from the end.
function lastText(root: Node): Text | null {
  for (let n = root.lastChild; n; n = n.previousSibling) {
    if (n.nodeType === 3) {
      if ((n as Text).data.trim()) return n as Text;
    } else if (n.nodeType === 1) {
      const text = lastText(n);
      if (text) return text;
    }
  }
  return null;
}

// Chromium keeps the page's selection on a press on a button, a link or a select (and
// what's inside them), so a copy button or a toolbar's handler still reads it.
const keepsSelection = (el: Element) => el.matches("button, select, a[href], area[href]");

const isTextControl = (target: Element) =>
  typeof (target as any).setSelectionRange === "function" &&
  typeof (target as any).value === "string";

// A text control's selection as [start, end], or null outside one.
const controlSelection = (target: Element): [number, number] | null =>
  isTextControl(target) ? [(target as any).selectionStart, (target as any).selectionEnd] : null;

// Whether a press keeps the selection instead of moving the caret, as Chromium 158 does
// (docs/design/editing.md). Outside a text control, a right press keeps the page's
// selection. In one, a left or right press or a tap keeps a non-collapsed selection that the
// focus handlers of a press into an unfocused control set (onfocus="this.select()"), and a right
// press or a tap (`tap`) keeps one it lands in. native-dom's press lands at the end of the
// value, so that is a selection reaching the end in a control focused before the press.
function keepsPressSelection(
  target: Element,
  button: number,
  wasFocused: boolean,
  selectionSet: boolean,
  tap = false
): boolean {
  const selection = controlSelection(target);
  if (!selection) return button === 2;
  if (button === 1 || selection[0] === selection[1]) return false;
  if (target.ownerDocument.activeElement !== target) return false;
  if (!wasFocused) return selectionSet;
  return (button === 2 || tap) && selection[1] === (target as any).value.length;
}

/**
 * The element a press on `target` would drag (an HTML drag source), or null. In editable
 * content only an image drags: a press on editable text selects, also inside a draggable
 * element, as in Chromium 160.
 */
export function dragSource(target: Element): Element | null {
  if ((target as HTMLElement).isContentEditable && target.localName !== "img") return null;
  for (const el of ancestors(target)) {
    const value = el.getAttribute("draggable")?.toLowerCase();
    if (value === "false") return null;
    if ((el as any).draggable === true) return el;
  }
  return null;
}

// The shadow roots `node` is in, innermost first.
function shadowRootsOf(node: Node): ShadowRoot[] {
  const roots: ShadowRoot[] = [];
  for (let root = node.getRootNode() as ShadowRoot; root.host;) {
    roots.push(root);
    root = root.host.getRootNode() as ShadowRoot;
  }
  return roots;
}

// The selection position under `point`, before a text control rather than in its value. A
// position in one of `roots` stays there; one in another shadow tree is before its host.
function caretAt(
  doc: Document,
  point: Point,
  roots: ShadowRoot[]
): { node: Node; offset: number } | null {
  const position = (doc as any).caretPositionFromPoint?.(point.x, point.y, { shadowRoots: roots });
  const node: Node | undefined = position?.offsetNode;
  if (!node) return null;
  if (node.nodeType === 1 && isTextControl(node as Element) && node.parentNode) {
    const parent = node.parentNode;
    return { node: parent, offset: Array.prototype.indexOf.call(parent.childNodes, node) };
  }
  return { node, offset: position.offset };
}

// The editing host `node` is in: its outermost editable ancestor, or null outside one.
function editingHost(node: Node): Element | null {
  let host = node.nodeType === 1 ? (node as Element) : node.parentElement;
  if (!(host as HTMLElement | null)?.isContentEditable) return null;
  while ((host!.parentElement as HTMLElement | null)?.isContentEditable) host = host!.parentElement;
  return host;
}

// The first text node under `root` with more than white space.
function firstText(root: Node): Text | null {
  for (let n = root.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 3) {
      if ((n as Text).data.trim()) return n as Text;
    } else if (n.nodeType === 1) {
      const text = firstText(n);
      if (text) return text;
    }
  }
  return null;
}

// Where (node, offset) is against `el`'s contents: < 0 before, 0 in them, > 0 after. One can be
// in a shadow tree inside the other's: it compares as the shadow host around it there.
function compareToContents(el: Element, node: Node, offset: number): number {
  const range = el.ownerDocument.createRange();
  const root = node.getRootNode();
  let outer: Node = el;
  while (outer.getRootNode() !== root && (outer.getRootNode() as ShadowRoot).host) {
    outer = (outer.getRootNode() as ShadowRoot).host;
  }
  if (outer.getRootNode() === root) {
    if (outer === el) {
      range.selectNodeContents(el);
      return range.comparePoint(node, offset);
    }
    // The shadow host stands for the contents: a point right after it is after them.
    range.setStartBefore(outer);
    if (range.comparePoint(node, offset) <= 0) return -1;
    range.setStartAfter(outer);
    return range.comparePoint(node, offset) >= 0 ? 1 : 0;
  }
  let inner: Node = node;
  while (inner.getRootNode() !== el.getRootNode()) {
    const shadowHost = (inner.getRootNode() as ShadowRoot).host;
    if (!shadowHost) return 0;
    inner = shadowHost;
  }
  range.selectNodeContents(el);
  return el.contains(inner) ? 0 : range.comparePoint(inner, 0) > 0 ? 1 : -1;
}

// Drag-to-select: the selection runs from the press point to the mouse at `point`. A press in
// an editing host keeps the selection in it, as Chromium does: past its end, the selection
// ends at the end of its last text, before its start at the start of its first. A press outside
// one ends at the near edge of an editing host the mouse is in, as in Chromium 159.
function extendSelection(doc: Document, point: Point) {
  const from = selectionDrag!;
  if (from.node.ownerDocument !== doc || !from.node.isConnected) return;
  let to = caretAt(doc, point, from.roots);
  if (!to) return;
  // A handler may have shortened the press's node since.
  const type = from.node.nodeType;
  const length =
    type === 3 || type === 4 || type === 7 || type === 8
      ? (from.node as CharacterData).length
      : from.node.childNodes.length;
  const fromOffset = Math.min(from.offset, length);
  // A handler may have moved the pressed text into another editing host since.
  const host = from.host?.isConnected ? from.host : editingHost(from.node);
  if (host && !host.contains(to.node)) {
    // By boundary point: an ancestor of the host, as over blank space below it, comes before
    // it in tree order.
    const after = compareToContents(host, to.node, to.offset) > 0;
    const text = after ? lastText(host) : firstText(host);
    to = text
      ? { node: text, offset: after ? text.data.length : 0 }
      : { node: host, offset: after ? host.childNodes.length : 0 };
  } else if (!host) {
    const toHost = editingHost(to.node);
    const side = toHost ? compareToContents(toHost, from.node, fromOffset) : 0;
    if (toHost && side !== 0) {
      to = { node: toHost, offset: side < 0 ? 0 : toHost.childNodes.length };
    }
  }
  doc.getSelection?.()?.setBaseAndExtent(from.node, fromOffset, to.node, to.offset);
}

// With `keep` (keepsPressSelection), a text control keeps its selection. The page's selection
// moves into the control either way: the press's focus (or, already focused, the press
// itself) moves it there in the runtime, as in Chromium 158. A single left press at `point`
// that starts a selection outside a text control and a draggable element is where a drag
// selects from (extendSelection()).
function placeCaret(target: Element, pressCount: number, keep: boolean, point?: Point) {
  // A CDP press without clickCount sends 0, which Chromium treats as a single press.
  const clickCount = Math.max(pressCount, 1);
  const el = target as any;
  const selection = target.ownerDocument.getSelection?.();
  if (isTextControl(target)) {
    if (keep || target.ownerDocument.activeElement !== el) return;
    const value: string = el.value;
    const end = value.length;
    const start = clickCount % 3 === 0 ? 0 : clickCount % 3 === 2 ? wordStart(value, end) : end;
    try {
      el.setSelectionRange(start, end);
    } catch {
      // Input types without a selection (checkbox, number, email...) keep theirs.
    }
    return;
  }
  if (keep || !selection || ancestors(target).some(keepsSelection)) return;
  // Chromium starts a selection in editable content whatever its user-select (Blink's
  // Node::CanStartSelection), so a press into an editor that inherits user-select: none still
  // places the caret.
  if (
    !(target as HTMLElement).isContentEditable &&
    target.ownerDocument.defaultView?.getComputedStyle(target).userSelect === "none"
  ) {
    return;
  }
  // Chromium fires selectstart before the press moves the selection, and a canceled one
  // leaves the selection where it was. It goes to the pressed element here; Chromium's goes
  // to the Text node under the point when there is one (editing.md, "Not matched"). Editors such as CKEditor read the
  // new selection on mouseup only after one.
  if (!dispatchInput(target, new w.Event("selectstart", { bubbles: true, cancelable: true }))) {
    return;
  }
  if (point && clickCount % 3 === 1 && !dragSource(target) && hasLayout(target.ownerDocument)) {
    const roots = shadowRootsOf(target);
    const at = caretAt(target.ownerDocument, point, roots);
    if (at) selectionDrag = { ...at, host: editingHost(at.node), roots };
  }
  if (clickCount % 3 === 0) {
    selection.selectAllChildren(target);
    return;
  }
  const last = lastText(target);
  if (!last) {
    selection.collapse(target, target.childNodes.length);
    return;
  }
  const end = last.data.trimEnd().length;
  selection.setBaseAndExtent(
    last,
    clickCount % 3 === 2 ? wordStart(last.data, end) : end,
    last,
    end
  );
}

/**
 * A press at `point` over `target`. `clickCount` is the `detail` Chromium gives
 * the press and its release: Playwright sends it with each input event, so
 * separate clicks never count as a double click.
 */
export function press(target: Element, point: Point, button = 0, clickCount = 1): boolean {
  ({ target, point } = pressTarget(target, point));
  buttonsDown |= buttonBit(button);
  if (button === 0) selectionDrag = null;
  pressedTarget = target;
  lastPressTarget = target;
  const chain = ancestors(target);
  // The press makes the target's chain :active before pointerdown, as in Chromium.
  userInputHook()?.({ type: "pointerActive", target });
  const allowed = fire(target, "pointerdown", pointerInit(point, { button }), true);
  mouseHeldBack = !allowed;
  // Popover and dialog light dismiss follow the user's primary pointerdown and pointerup.
  if (button === 0) userInputHook(target.ownerDocument)?.({ type: "pointerdown", target });
  // A pointerdown handler that removed its target sends the mouse events to the nearest
  // ancestor still connected.
  const mouseTarget = firstConnected(chain);
  if (!mouseTarget || inDisabledControl(mouseTarget)) return false;
  const extra = { button, detail: clickCount };
  const mouseAllowed = allowed ? fire(mouseTarget, "mousedown", init(point, extra), false) : false;
  if (mouseAllowed) {
    // Chromium focuses on a press of any button, before contextmenu.
    const wasFocused = mouseTarget.ownerDocument.activeElement === mouseTarget;
    if (point.frame) focusForPress(point.frame);
    const selectionSet = focusForPress(mouseTarget);
    // Only repeated left presses select a word or everything in Chromium 158.
    const keep = keepsPressSelection(mouseTarget, button, wasFocused, selectionSet);
    placeCaret(mouseTarget, button === 0 ? clickCount : 1, keep, button === 0 ? point : undefined);
  }
  // Chromium on Linux and macOS opens the context menu on the press, with a PointerEvent.
  if (button === 2) {
    const menuTarget = firstConnected(chain);
    if (menuTarget) fire(menuTarget, "contextmenu", init(point, { button }, "click"), true);
  }
  return mouseAllowed;
}

/**
 * When an HTML drag starts, Chromium cancels the mouse pointer: pointercancel, pointerout
 * and pointerleave (inner to outer) on the element under the mouse, at 0,0 with no
 * buttons, and the press ends without mouseup or click.
 */
export function cancelPointerForDrag() {
  const target = hovered && hovered.isConnected ? hovered : null;
  cancelledForDrag = true;
  buttonsDown = 0;
  selectionDrag = null;
  pressedTarget = null;
  mouseHeldBack = false;
  clearHover();
  if (!target) return;
  const at = { x: 0, y: 0 };
  fire(target, "pointercancel", pointerInit(at, { cancelable: false }), true);
  fire(target, "pointerout", pointerInit(at), true);
  for (const e of ancestors(target)) {
    fire(e, "pointerleave", pointerInit(at, { bubbles: false, cancelable: false }), true);
  }
}

// The nearest common flat-tree ancestor of two elements.
function commonAncestor(a: Element, b: Element): Element | null {
  const ofA = ancestors(a);
  return ancestors(b).find((e) => ofA.includes(e)) ?? null;
}

export function release(target: Element, point: Point, button = 0, clickCount = 1) {
  const pressed = pressedTarget;
  const under = target;
  ({ target, point } = pressTarget(target, point));
  buttonsDown &= ~buttonBit(button);
  if (!(buttonsDown & 1)) selectionDrag = null;
  pressedTarget = null;
  const captured = captureTarget;
  const chain = ancestors(target);
  // Any release clears :active before pointerup, as in Chromium.
  userInputHook()?.({ type: "pointerActive", target: null });
  fire(target, "pointerup", pointerInit(point, { button }), true);
  if (button === 0) userInputHook(target.ownerDocument)?.({ type: "pointerup", target });
  const heldBack = mouseHeldBack;
  if (!buttonsDown) mouseHeldBack = false;
  const mouseTarget = firstConnected(chain);
  const extra = { button, detail: clickCount };
  if (mouseTarget && !heldBack && !inDisabledControl(mouseTarget)) {
    fire(mouseTarget, "mouseup", init(point, extra), false);
  }
  // The implicit capture release after the last button's pointerup.
  const capture = buttonsDown ? null : captureChange(true);
  if (capture?.lost) {
    if (!lockedTarget()) setHover(hitAgain(under, point));
    fireCapture(capture.lost, point, "lostpointercapture");
  }
  // No click when the pointerdown target is gone; with the pointer captured at pointerup,
  // the click goes to the capture target (Pointer Events 3).
  const clickTarget = !pressed?.isConnected
    ? null
    : captured?.isConnected
      ? captured
      : mouseTarget && commonAncestor(pressed, mouseTarget);
  if (clickTarget && !inDisabledControl(clickTarget)) {
    // Chromium dispatches click and auxclick as PointerEvents.
    if (button !== 0) fire(clickTarget, "auxclick", init(point, extra, "click"), true);
    else {
      fire(clickTarget, "click", init(point, extra, "click"), true);
      if (clickCount === 2) fire(clickTarget, "dblclick", init(point, extra), false);
    }
  }
  // Once capture ends, the element under the mouse is hovered again, with the released
  // button on its pointer boundary events.
  if (capture?.lost && !lockedTarget()) enter(hitAgain(under, point), point, false, button);
}

/**
 * The mouse events and click of a touch tap (Chromium's gesture tap), at the point the
 * touch started: the mouse moves there (mouse boundary events and mousemove only), then
 * mousedown, which focuses as a press does, mouseup and a `click` PointerEvent with the
 * touch's pointer. A cancelled pointerdown leaves out the mouse events, but not the click.
 */
export function tap(
  target: Element,
  point: Point,
  mouseEvents: boolean,
  touchPointer: Record<string, unknown>
) {
  if (mouseEvents && !inDisabledControl(target)) {
    moveTo(target, point, true);
    buttonsDown |= 1;
    const extra = { button: 0, detail: 1 };
    const allowed = fire(target, "mousedown", init(point, extra), false);
    if (allowed) {
      const wasFocused = target.ownerDocument.activeElement === target;
      const selectionSet = focusForPress(target);
      placeCaret(target, 1, keepsPressSelection(target, 0, wasFocused, selectionSet, true));
    }
    buttonsDown &= ~1;
    fire(target, "mouseup", init(point, extra), false);
  }
  if (inDisabledControl(target)) return;
  fire(target, "click", init(point, { button: 0, detail: 1, ...touchPointer }), true);
}
