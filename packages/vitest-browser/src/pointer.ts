// Mouse input at client coordinates, dispatched in Chromium's order (ND_POINTER=1).
// user-event's pointer API leaves relatedTarget unset on boundary events, interleaves
// mouse and pointer boundary events, and fires pointerenter inner to outer; Chromium
// sends pointerout, pointerleave (inner to outer), pointerover, pointerenter (outer to
// inner), then the mouse equivalents, then pointermove and mousemove, all with the new
// position. Presses focus the click-focusable ancestor on mousedown, as Chromium does.
const w = globalThis as any;

let hovered: Element | null = null;
let pressedTarget: Element | null = null;
let buttonsDown = 0;
let lastClick: { target: Element; time: number; count: number } | null = null;

export function resetPointer() {
  hovered = null;
  pressedTarget = null;
  buttonsDown = 0;
  lastClick = null;
}

/** The element and its flat-tree ancestors, innermost first. */
function ancestors(el: Element | null): Element[] {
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

function fire(target: Element, type: string, eventInit: Record<string, unknown>, pointer: boolean) {
  const Ctor = pointer ? (w.PointerEvent ?? w.MouseEvent) : w.MouseEvent;
  return target.dispatchEvent(new Ctor(type, eventInit));
}

/** Moves the mouse to `point` over `target`, firing boundary events when it changes. */
export function moveTo(target: Element, point: Point) {
  const previous = hovered && hovered.isConnected ? hovered : null;
  if (previous !== target) {
    const left = ancestors(previous);
    const entered = ancestors(target);
    const leaving = left.filter((e) => !entered.includes(e));
    const entering = entered.filter((e) => !left.includes(e)).reverse();
    for (const pointer of [true, false]) {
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
  fire(target, "pointermove", pointerInit(point), true);
  fire(target, "mousemove", init(point), false);
}

const FOCUSABLE =
  "input,select,textarea,button,a[href],area[href],iframe,[tabindex],[contenteditable]:not([contenteditable=false]),summary";

function focusForPress(target: Element) {
  for (const el of ancestors(target)) {
    if ((el as any).disabled) continue;
    if (el.matches(FOCUSABLE)) {
      if (w.document.activeElement !== el) (el as any).focus?.({ preventScroll: true });
      return;
    }
  }
  const active = w.document.activeElement as any;
  if (active && active !== w.document.body) active.blur?.();
}

const buttonBit = (button: number) =>
  button === 0 ? 1 : button === 1 ? 4 : button === 2 ? 2 : 1 << button;

export function press(target: Element, point: Point, button = 0) {
  moveTo(target, point);
  buttonsDown |= buttonBit(button);
  pressedTarget = target;
  const allowed = fire(target, "pointerdown", pointerInit(point, { button }), true);
  const mouseAllowed = allowed ? fire(target, "mousedown", init(point, { button }), false) : false;
  if (mouseAllowed && button === 0) focusForPress(target);
  if (button === 2) fire(target, "contextmenu", init(point, { button }), false);
}

/** The nearest common flat-tree ancestor of two elements. */
function commonAncestor(a: Element, b: Element): Element | null {
  const ofA = ancestors(a);
  return ancestors(b).find((e) => ofA.includes(e)) ?? null;
}

export function release(target: Element, point: Point, button = 0) {
  moveTo(target, point);
  buttonsDown &= ~buttonBit(button);
  fire(target, "pointerup", pointerInit(point, { button }), true);
  fire(target, "mouseup", init(point, { button }), false);
  const clickTarget = pressedTarget ? commonAncestor(pressedTarget, target) : null;
  pressedTarget = null;
  if (!clickTarget) return;
  if (button !== 0) {
    fire(clickTarget, "auxclick", init(point, { button }), true);
    return;
  }
  const now = Date.now();
  const count =
    lastClick && lastClick.target === clickTarget && now - lastClick.time < 500
      ? lastClick.count + 1
      : 1;
  lastClick = { target: clickTarget, time: now, count };
  // Chromium dispatches click as a PointerEvent.
  fire(clickTarget, "click", pointerInit(point, { button, detail: count }), true);
  if (count === 2) fire(clickTarget, "dblclick", init(point, { button, detail: 2 }), false);
}

export function clickAt(target: Element, point: Point, button = 0) {
  press(target, point, button);
  release(target, point, button);
}
