// Touch input at client coordinates, as Chromium 158 dispatches CDP's
// Input.dispatchTouchEvent (commands/cdp.ts). Each touch point is a pointer of type
// "touch" that Chromium captures to the element it started on: it gets pointerover and
// pointerenter (outer to inner), pointerdown, then the touchstart; its moves send a
// pointermove (after a gotpointercapture before the first one), then a touchmove; its
// release pointerup, lostpointercapture, pointerout and pointerleave (inner to outer), then
// the touchend. Touch events go to the element the touch started on.
//
// Chromium's gesture handling, which these follow:
// - A touchmove is sent only once a touch has moved more than the touch slop (15 px) from
//   where it started; pointermoves are sent for every move.
// - The first touchmove past the slop is cancelable. When the page doesn't cancel it (and
//   didn't cancel the touchstart), the rest of the sequence's touchmoves and its touchend
//   are not cancelable, and when the element's touch-action lets the browser pan in the
//   direction of the move, the browser starts scrolling: each touch's pointer gets
//   pointercancel (at 0,0), lostpointercapture, pointerout and pointerleave, and gets no
//   pointer events after that; its touch events go on.
// - A touch that ends within the slop, with neither its touchstart nor its touchend
//   cancelled, is a tap: the mouse moves to where the touch started (mouse boundary events
//   and mousemove), then mousedown, mouseup and a click PointerEvent with the touch's
//   pointer id (input/pointer.ts tap()). A cancelled pointerdown leaves out the mouse events
//   but not the click, and makes the touchstart not cancelable.
// Chromium makes a touch event cancelable only when the page has a blocking (non-passive)
// listener for it; here they are cancelable whatever listeners the page has.
import { ancestors, onResetPointer, dispatchInput, tap, userInputHook } from "./pointer.js";

const w = globalThis as any;

/** A touch point as CDP's Input.TouchPoint describes it. */
export interface TouchPointInput {
  x: number;
  y: number;
  radiusX?: number;
  radiusY?: number;
  rotationAngle?: number;
  force?: number;
  id?: number;
}

export interface TouchModifiers {
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

interface ActiveTouch {
  /** The CDP point id (its id, else its index in the event). */
  key: number;
  identifier: number;
  pointerId: number;
  isPrimary: boolean;
  target: Element;
  start: { x: number; y: number };
  x: number;
  y: number;
  radiusX: number;
  radiusY: number;
  rotationAngle: number;
  force: number;
  /** Whether gotpointercapture was sent (before the touch's next pointer event). */
  captured: boolean;
  /** Cleared by pointercancel: the pointer gets no events after it. */
  pointerActive: boolean;
}

/** Where Chromium's touch slop ends (ui::GestureConfiguration, max_touch_move_in_pixels_for_click). */
const TOUCH_SLOP = 15;

// Chromium numbers touch pointers from 2 (1 is the mouse) for the life of the page, so
// pointer ids don't restart between tests.
let nextPointerId = 2;
const touches = new Map<number, ActiveTouch>();
// The gesture that the first touch of a sequence starts and the last one's release ends.
let gesture = newGesture();

function newGesture() {
  return {
    /** A touchstart was cancelled: no tap and no scrolling. */
    consumed: false,
    /** The primary pointerdown was cancelled: a tap sends no mouse events. */
    noMouse: false,
    /** A touch moved past the slop: touchmoves are sent, and it is no tap. */
    pastSlop: false,
    /** The first touchmove went uncancelled: later touch events aren't cancelable. */
    async: false,
    /** More than one touch took part: no tap. */
    multi: false
  };
}

/** Forgets active touches between tests (setup.ts, through resetUser()). */
export function resetTouches() {
  touches.clear();
  gesture = newGesture();
}

/** Whether a touch sequence is in progress. */
export function touchActive(): boolean {
  return touches.size > 0;
}

function lowestFreeIdentifier(): number {
  const used = new Set([...touches.values()].map((t) => t.identifier));
  let id = 0;
  while (used.has(id)) id++;
  return id;
}

function makeTouch(t: ActiveTouch) {
  const scrollX = w.scrollX ?? 0;
  const scrollY = w.scrollY ?? 0;
  return new w.Touch({
    identifier: t.identifier,
    target: t.target,
    clientX: t.x,
    clientY: t.y,
    screenX: t.x,
    screenY: t.y,
    pageX: t.x + scrollX,
    pageY: t.y + scrollY,
    radiusX: t.radiusX,
    radiusY: t.radiusY,
    rotationAngle: t.rotationAngle,
    force: t.force
  });
}

function fireTouch(
  type: string,
  changed: ActiveTouch,
  remaining: ActiveTouch[],
  cancelable: boolean,
  modifiers: TouchModifiers
): boolean {
  const all = remaining.map(makeTouch);
  const event = new w.TouchEvent(type, {
    bubbles: true,
    cancelable,
    composed: true,
    view: w.window ?? w,
    touches: all,
    targetTouches: all.filter((t: any) => t.target === changed.target),
    changedTouches: [makeTouch(changed)],
    ...modifiers
  });
  return dispatchInput(changed.target, event);
}

type PointerPhase = "down" | "move" | "up" | "cancel" | "scrollCancel";

function pointerInit(t: ActiveTouch, phase: PointerPhase, modifiers: TouchModifiers) {
  // Chromium's values: a pressed touch has its radius as its size and its force as its
  // pressure; a released or cancelled one is 1x1 with no pressure. The browser's own
  // cancel, when it starts scrolling, is at 0,0.
  const pressed = phase === "down" || phase === "move";
  const at = phase === "scrollCancel" ? { x: 0, y: 0 } : { x: t.x, y: t.y };
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: w.window ?? w,
    clientX: at.x,
    clientY: at.y,
    screenX: at.x,
    screenY: at.y,
    pointerId: t.pointerId,
    pointerType: "touch",
    isPrimary: t.isPrimary,
    button: phase === "move" || phase === "cancel" ? -1 : 0,
    buttons: pressed ? 1 : 0,
    width: pressed || phase === "cancel" ? t.radiusX * 2 : 1,
    height: pressed || phase === "cancel" ? t.radiusY * 2 : 1,
    pressure: pressed ? t.force : 0,
    ...modifiers
  };
}

function firePointer(
  target: Element,
  type: string,
  init: Record<string, unknown>,
  extra: Record<string, unknown> = {}
): boolean {
  return dispatchInput(target, new w.PointerEvent(type, { ...init, ...extra }));
}

const notCancelable = { bubbles: false, cancelable: false };

/** gotpointercapture before a touch pointer's first event after pointerdown. */
function capture(t: ActiveTouch, init: Record<string, unknown>) {
  if (t.captured) return;
  t.captured = true;
  firePointer(t.target, "gotpointercapture", init, { cancelable: false });
}

/** A touch pointer's last events: lostpointercapture, pointerout and pointerleave. */
function leave(t: ActiveTouch, init: Record<string, unknown>) {
  t.pointerActive = false;
  firePointer(t.target, "lostpointercapture", init, { cancelable: false });
  firePointer(t.target, "pointerout", init);
  for (const el of ancestors(t.target)) firePointer(el, "pointerleave", init, notCancelable);
}

function pressTouch(
  point: TouchPointInput,
  key: number,
  target: Element,
  modifiers: TouchModifiers
) {
  if (touches.size === 0) gesture = newGesture();
  else gesture.multi = true;
  const t: ActiveTouch = {
    key,
    identifier: lowestFreeIdentifier(),
    pointerId: nextPointerId++,
    isPrimary: touches.size === 0,
    target,
    start: { x: point.x, y: point.y },
    x: point.x,
    y: point.y,
    radiusX: point.radiusX ?? 1,
    radiusY: point.radiusY ?? 1,
    rotationAngle: point.rotationAngle ?? 0,
    force: point.force ?? 1,
    captured: false,
    pointerActive: true
  };
  touches.set(key, t);
  const init = pointerInit(t, "down", modifiers);
  firePointer(target, "pointerover", init);
  for (const el of ancestors(target).reverse())
    firePointer(el, "pointerenter", init, notCancelable);
  const allowed = firePointer(target, "pointerdown", init);
  // Popover and dialog light dismiss follow the user's primary pointerdown and pointerup.
  if (t.isPrimary) userInputHook()?.({ type: "pointerdown", target });
  if (!allowed && t.isPrimary) gesture.noMouse = true;
  const notCanceled = fireTouch("touchstart", t, [...touches.values()], allowed, modifiers);
  if (!notCanceled) gesture.consumed = true;
}

/** The effective touch-action of `el`: whether it lets the browser pan along `axis`, `dir` (+1 or -1) the finger's direction. */
function allowsPan(el: Element, axis: "x" | "y", dir: number): boolean {
  for (const node of ancestors(el)) {
    const value: string = w.getComputedStyle?.(node)?.touchAction ?? "auto";
    if (value === "" || value === "auto" || value === "manipulation") continue;
    if (value === "none") return false;
    const words = value.split(/\s+/);
    // pan-left lets the content scroll left, which the finger moving right does.
    const ok =
      axis === "x"
        ? words.includes("pan-x") || words.includes(dir > 0 ? "pan-left" : "pan-right")
        : words.includes("pan-y") || words.includes(dir > 0 ? "pan-up" : "pan-down");
    if (!ok) return false;
  }
  return true;
}

/** The browser starts scrolling: every touch's pointer is cancelled. */
function startScroll(modifiers: TouchModifiers) {
  for (const t of touches.values()) {
    if (!t.pointerActive) continue;
    const init = pointerInit(t, "scrollCancel", modifiers);
    capture(t, init);
    firePointer(t.target, "pointercancel", init, { cancelable: false });
    leave(t, init);
  }
}

function moveTouch(t: ActiveTouch, point: TouchPointInput, modifiers: TouchModifiers) {
  const from = { x: t.x, y: t.y };
  t.x = point.x;
  t.y = point.y;
  if (point.radiusX !== undefined) t.radiusX = point.radiusX;
  if (point.radiusY !== undefined) t.radiusY = point.radiusY;
  if (point.force !== undefined) t.force = point.force;
  if (t.pointerActive) {
    const init = pointerInit(t, "move", modifiers);
    capture(t, init);
    firePointer(t.target, "pointermove", init, {
      movementX: Math.trunc(t.x) - Math.trunc(from.x),
      movementY: Math.trunc(t.y) - Math.trunc(from.y)
    });
  }
  const dx = t.x - t.start.x;
  const dy = t.y - t.start.y;
  if (!gesture.pastSlop) {
    if (Math.hypot(dx, dy) <= TOUCH_SLOP) return;
    gesture.pastSlop = true;
  }
  const cancelable = !gesture.async;
  const notCanceled = fireTouch("touchmove", t, [...touches.values()], cancelable, modifiers);
  if (!cancelable || !notCanceled || gesture.consumed) return;
  // The first uncancelled touchmove: the browser takes over the gesture.
  gesture.async = true;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  if (allowsPan(t.target, horizontal ? "x" : "y", Math.sign(horizontal ? dx : dy) || 1)) {
    startScroll(modifiers);
  }
}

function releaseTouch(
  t: ActiveTouch,
  point: TouchPointInput | undefined,
  cancel: boolean,
  modifiers: TouchModifiers,
  hitTest: (x: number, y: number) => Element | null
) {
  if (point) {
    t.x = point.x;
    t.y = point.y;
  }
  touches.delete(t.key);
  if (t.pointerActive) {
    const init = pointerInit(t, cancel ? "cancel" : "up", modifiers);
    capture(t, init);
    firePointer(t.target, cancel ? "pointercancel" : "pointerup", init, {
      cancelable: !cancel
    });
    if (t.isPrimary && !cancel) userInputHook()?.({ type: "pointerup", target: t.target });
    leave(t, init);
  }
  const notCanceled = fireTouch(
    cancel ? "touchcancel" : "touchend",
    t,
    [...touches.values()],
    !cancel && !gesture.async,
    modifiers
  );
  if (cancel || touches.size > 0) return;
  const isTap = !gesture.consumed && !gesture.pastSlop && !gesture.multi && notCanceled;
  if (!isTap) return;
  const target = hitTest(t.start.x, t.start.y);
  if (!target) return;
  tap(target, t.start, !gesture.noMouse, {
    pointerId: t.pointerId,
    pointerType: "touch",
    isPrimary: false,
    width: 1,
    height: 1,
    pressure: 0,
    ...modifiers
  });
}

/**
 * Input.dispatchTouchEvent: `touchStart` and `touchMove` give the active points (matched to
 * earlier ones by `id`, else by index): a new point starts a touch, a point that moved moves
 * it. `touchEnd` and `touchCancel` end the points they list, or every touch when they list
 * none. `hitTest` finds the element at a point.
 */
export function dispatchTouch(
  type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
  points: TouchPointInput[],
  modifiers: TouchModifiers,
  hitTest: (x: number, y: number) => Element | null
): void {
  const keyed = points.map((point, index) => ({ point, key: point.id ?? index }));
  if (type === "touchEnd" || type === "touchCancel") {
    const cancel = type === "touchCancel";
    if (keyed.length === 0) {
      for (const t of Array.from(touches.values()))
        releaseTouch(t, undefined, cancel, modifiers, hitTest);
      return;
    }
    for (const { point, key } of keyed) {
      const t = touches.get(key);
      if (t) releaseTouch(t, point, cancel, modifiers, hitTest);
    }
    return;
  }
  for (const { point, key } of keyed) {
    const t = touches.get(key);
    if (t) {
      if (t.x !== point.x || t.y !== point.y) moveTouch(t, point, modifiers);
      continue;
    }
    const target = hitTest(point.x, point.y);
    if (target) pressTouch(point, key, target, modifiers);
  }
}

onResetPointer(resetTouches);
