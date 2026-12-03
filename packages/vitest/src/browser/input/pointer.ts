// Mouse input at client coordinates, dispatched in Chromium's order: the
// provider's hovers and clicks (commands.ts, commands/) go through here. user-event's
// pointer API leaves relatedTarget unset on boundary events, interleaves mouse
// and pointer boundary events, and fires pointerenter inner to outer; Chromium
// sends pointerout, pointerleave (inner to outer), pointerover, pointerenter
// (outer to inner), then the mouse equivalents, then pointermove and mousemove,
// all with the new position. Presses focus the click-focusable ancestor on
// mousedown, as Chromium does. Moves carry movementX/Y, and while the page holds the
// pointer lock, every event goes to the lock element at the position the lock froze.
const w = globalThis as any;

let hovered: Element | null = null;
let position: Point | null = null;
let pressedTarget: Element | null = null;
let buttonsDown = 0;
let modifierState: Modifiers = {};
// Where the last move went, which the next move's movementX/Y count from. Chromium's
// mouse stays where it was across tests and documents, so resetPointer keeps it.
let lastMove: Point | null = null;

// The resets of input modules loaded on first use (touch.ts, drag.ts).
const resets: (() => void)[] = [];

/** Has resetPointer() also run `reset`. */
export function onResetPointer(reset: () => void) {
  resets.push(reset);
}

export function resetPointer() {
  for (const reset of resets) reset();
  hovered = null;
  position = null;
  pressedTarget = null;
  buttonsDown = 0;
  modifierState = {};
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

interface Point {
  x: number;
  y: number;
}

function init(point: Point, extra: Record<string, unknown> = {}) {
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: w.window ?? w,
    clientX: point.x,
    clientY: point.y,
    screenX: point.x,
    screenY: point.y,
    buttons: buttonsDown,
    button: 0,
    ...modifierState,
    ...extra
  };
}

function pointerInit(point: Point, extra: Record<string, unknown> = {}) {
  return init(point, {
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
    width: 1,
    height: 1,
    ...extra
  });
}

// Chromium dispatches pointer events, but no mouse events or clicks, to a
// disabled form control and its descendants.
function inDisabledControl(target: Element): boolean {
  return ancestors(target).some(
    (e) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(e.tagName) && e.matches(":disabled")
  );
}

// While CDP's Input domain dispatches (commands/cdp.ts), events go through the runtime's
// user-event hook, which dispatches them as trusted, as Chromium dispatches the input CDP
// injects. The provider's own actions stay untrusted (input reaches the page's
// focus-visible and light-dismiss logic through userInputHook() instead).
let trustedDispatch: ((target: EventTarget, event: Event) => boolean) | null = null;

/** Runs `input` with its events dispatched as trusted, where the runtime allows it. */
export function asTrustedInput<T>(input: () => T): T {
  const ndWindow = w.document?._associatedWindow;
  const hook = ndWindow?.[Symbol.for("nativeDom.userEvent")];
  const previous = trustedDispatch;
  trustedDispatch = typeof hook === "function" ? hook.bind(ndWindow) : null;
  try {
    return input();
  } finally {
    trustedDispatch = previous;
  }
}

/** Dispatches `event` at `target`, trusted inside asTrustedInput(). */
export function dispatchInput(target: EventTarget, event: Event): boolean {
  return trustedDispatch ? trustedDispatch(target, event) : target.dispatchEvent(event);
}

function fire(target: Element, type: string, eventInit: Record<string, unknown>, pointer: boolean) {
  const Ctor = pointer ? (w.PointerEvent ?? w.MouseEvent) : w.MouseEvent;
  return dispatchInput(target, new Ctor(type, eventInit));
}

/**
 * The movement from the last move to `point`, in whole pixels as Chromium counts it
 * (truncated positions; the first move has none).
 */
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

/** The element holding the pointer lock, inside open shadow roots, or null. */
function lockedTarget(): Element | null {
  let el: any = w.document?.pointerLockElement ?? null;
  while (el?.shadowRoot?.pointerLockElement) el = el.shadowRoot.pointerLockElement;
  return el;
}

/**
 * Moves the mouse to `point` over `target`, firing boundary events when it changes.
 * `mouseOnly` leaves out the pointer events, for the mouse events Chromium sends after
 * a touch tap.
 */
export function moveTo(target: Element, point: Point, mouseOnly = false) {
  const locked = lockedTarget();
  if (locked) {
    // Chromium: no boundary events, and the position stays where the lock froze it.
    const movement = movementTo(point);
    const at = position ?? { x: 0, y: 0 };
    fire(locked, "pointermove", pointerInit(at, movement), true);
    fire(locked, "mousemove", init(at, movement), false);
    return;
  }
  const previous = hovered && hovered.isConnected ? hovered : null;
  if (previous !== target) {
    const left = ancestors(previous);
    const entered = ancestors(target);
    const leaving = left.filter((e) => !entered.includes(e));
    const entering = entered.filter((e) => !left.includes(e)).reverse();
    for (const pointer of mouseOnly ? [false] : [true, false]) {
      const prefix = pointer ? "pointer" : "mouse";
      const make = pointer ? pointerInit : init;
      if (previous) {
        fire(previous, `${prefix}out`, make(point, { relatedTarget: target }), pointer);
        for (const e of leaving) {
          fire(
            e,
            `${prefix}leave`,
            make(point, { relatedTarget: target, bubbles: false, cancelable: false }),
            pointer
          );
        }
      }
      fire(target, `${prefix}over`, make(point, { relatedTarget: previous }), pointer);
      for (const e of entering) {
        fire(
          e,
          `${prefix}enter`,
          make(point, { relatedTarget: previous, bubbles: false, cancelable: false }),
          pointer
        );
      }
    }
    hovered = target;
  }
  position = point;
  const movement = movementTo(point);
  if (!mouseOnly) fire(target, "pointermove", pointerInit(point, movement), true);
  fire(target, "mousemove", init(point, movement), false);
}

// A press or release moves the mouse first only when it isn't there already:
// Playwright's mouse.down and mouse.up send no move.
function moveIfNeeded(target: Element, point: Point) {
  if (lockedTarget()) return;
  if (hovered !== target || position?.x !== point.x || position?.y !== point.y) {
    moveTo(target, point);
  }
}

const FOCUSABLE =
  "input,select,textarea,button,a[href],area[href],iframe,[tabindex],[contenteditable]:not([contenteditable=false]),summary";

/**
 * native-dom's user-input hook: the shim's events are untrusted, but they stand for the
 * user's input, which Chromium's :focus-visible heuristics, close requests (Escape) and
 * popover light dismiss follow.
 */
export function userInputHook(): ((input: Record<string, unknown>) => unknown) | undefined {
  const ndWindow = w.document?._associatedWindow;
  const hook = ndWindow?.[Symbol.for("nativeDom.userInput")];
  return typeof hook === "function" ? hook.bind(ndWindow) : undefined;
}

export function focusForPress(target: Element) {
  const focus =
    ancestors(target).find((el) => !(el as any).disabled && el.matches(FOCUSABLE)) ?? null;
  const hook = userInputHook();
  if (hook) {
    hook({ type: "press", focus, target });
    return;
  }
  if (focus) {
    if (w.document.activeElement !== focus) (focus as any).focus?.({ preventScroll: true });
    return;
  }
  const active = w.document.activeElement as any;
  if (active && active !== w.document.body) active.blur?.();
}

const buttonBit = (button: number) =>
  button === 0 ? 1 : button === 1 ? 4 : button === 2 ? 2 : 1 << button;

// After a primary press, the caret goes to the end of the pressed text, as
// user-event placed it (Chromium places it at the press point, which for
// Playwright's center point of a short value is the end); a second press selects
// the word there and a third the whole text, as Chromium does.
const wordChar = /[\p{L}\p{N}_]/u;
function wordStart(text: string, end: number): number {
  let start = end;
  while (start > 0 && wordChar.test(text[start - 1]!)) start--;
  return start === end && end > 0 ? end - 1 : start;
}

function placeCaret(target: Element, clickCount: number) {
  const el = target as any;
  if (typeof el.setSelectionRange === "function" && typeof el.value === "string") {
    if (w.document.activeElement !== el) return;
    const value: string = el.value;
    const end = value.length;
    const start = clickCount % 3 === 0 ? 0 : clickCount % 3 === 2 ? wordStart(value, end) : end;
    try {
      el.setSelectionRange(start, end);
    } catch {
      // Input types without a selection (number, email...).
    }
    return;
  }
  const selection = w.document.getSelection?.();
  if (!selection || w.getComputedStyle?.(target)?.userSelect === "none") return;
  if (clickCount % 3 === 0) {
    selection.selectAllChildren(target);
    return;
  }
  const walker = w.document.createTreeWalker(target, 4 /* NodeFilter.SHOW_TEXT */);
  let last: Text | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.data.trim()) last = n;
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

/** While the pointer is locked, a press or release goes to the lock element where it froze. */
function lockedPress(target: Element, point: Point): { target: Element; point: Point } {
  const locked = lockedTarget();
  return locked ? { target: locked, point: position ?? { x: 0, y: 0 } } : { target, point };
}

/**
 * A press at `point` over `target`. `clickCount` is the `detail` Chromium gives
 * the press and its release: Playwright sends it with each input event, so
 * separate clicks never count as a double click.
 */
export function press(target: Element, point: Point, button = 0, clickCount = 1): boolean {
  ({ target, point } = lockedPress(target, point));
  moveIfNeeded(target, point);
  buttonsDown |= buttonBit(button);
  pressedTarget = target;
  const extra = { button, detail: clickCount };
  const allowed = fire(target, "pointerdown", pointerInit(point, { button }), true);
  // Popover and dialog light dismiss follow the user's primary pointerdown and pointerup.
  if (button === 0) userInputHook()?.({ type: "pointerdown", target });
  if (inDisabledControl(target)) return false;
  const mouseAllowed = allowed ? fire(target, "mousedown", init(point, extra), false) : false;
  if (mouseAllowed && button === 0) {
    focusForPress(target);
    placeCaret(target, clickCount);
  }
  // Chromium on Linux and macOS opens the context menu on the press.
  if (button === 2) fire(target, "contextmenu", init(point, extra), false);
  return mouseAllowed;
}

/**
 * When an HTML drag starts, Chromium cancels the mouse pointer: pointercancel, pointerout
 * and pointerleave (inner to outer) on the element under the mouse, at 0,0 with no
 * buttons, and the press ends without mouseup or click.
 */
export function cancelPointerForDrag() {
  const target = hovered && hovered.isConnected ? hovered : null;
  buttonsDown = 0;
  pressedTarget = null;
  hovered = null;
  if (!target) return;
  const at = { x: 0, y: 0 };
  fire(target, "pointercancel", pointerInit(at, { cancelable: false }), true);
  fire(target, "pointerout", pointerInit(at), true);
  for (const e of ancestors(target)) {
    fire(e, "pointerleave", pointerInit(at, { bubbles: false, cancelable: false }), true);
  }
}

/** The nearest common flat-tree ancestor of two elements. */
function commonAncestor(a: Element, b: Element): Element | null {
  const ofA = ancestors(a);
  return ancestors(b).find((e) => ofA.includes(e)) ?? null;
}

export function release(target: Element, point: Point, button = 0, clickCount = 1) {
  ({ target, point } = lockedPress(target, point));
  moveIfNeeded(target, point);
  buttonsDown &= ~buttonBit(button);
  fire(target, "pointerup", pointerInit(point, { button }), true);
  if (button === 0) userInputHook()?.({ type: "pointerup", target });
  const clickTarget = pressedTarget ? commonAncestor(pressedTarget, target) : null;
  pressedTarget = null;
  if (inDisabledControl(target)) return;
  const extra = { button, detail: clickCount };
  fire(target, "mouseup", init(point, extra), false);
  if (!clickTarget || inDisabledControl(clickTarget)) return;
  // Chromium dispatches click and auxclick as PointerEvents.
  if (button !== 0) {
    fire(clickTarget, "auxclick", pointerInit(point, extra), true);
    return;
  }
  fire(clickTarget, "click", pointerInit(point, extra), true);
  if (clickCount === 2) fire(clickTarget, "dblclick", init(point, extra), false);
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
  clickInit: Record<string, unknown>
) {
  if (mouseEvents && !inDisabledControl(target)) {
    moveTo(target, point, true);
    buttonsDown |= 1;
    const extra = { button: 0, detail: 1 };
    const allowed = fire(target, "mousedown", init(point, extra), false);
    if (allowed) {
      focusForPress(target);
      placeCaret(target, 1);
    }
    buttonsDown &= ~1;
    fire(target, "mouseup", init(point, extra), false);
  }
  if (inDisabledControl(target)) return;
  fire(target, "click", init(point, { button: 0, detail: 1, ...clickInit }), true);
}
