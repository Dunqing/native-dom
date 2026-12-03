// HTML drag and drop from mouse input, as Chromium 158 runs it for Playwright's
// dragTo (userEvent.dragAndDrop, commands/drag.ts). A primary press whose mousedown
// wasn't cancelled, on a draggable element (draggable="true", an <img>, an <a href>) or
// inside one, starts a drag once the held mouse moves 4 px or more: dragstart on the
// draggable element, at the press point. When it isn't cancelled, the mouse pointer is
// cancelled (input/pointer.ts cancelPointerForDrag()), and each move then sends drag on
// the source, dragenter on a new element under the mouse and dragleave on the previous
// one, then dragover. The release drops when the last dragover was cancelled with a drop
// effect the source allows (drop, then dragend), and otherwise ends the drag with drag,
// dragleave and dragend; it sends no mouseup or click. Text selections don't start drags
// here, and the DataTransfer is the runtime's, without the protected and read-only modes
// of the drag data store.
import { ancestors, onResetPointer, cancelPointerForDrag, dispatchInput } from "./pointer.js";

const w = globalThis as any;

interface Point {
  x: number;
  y: number;
}

/** Chromium's drag hysteresis for the mouse (kDragThresholdX and Y). */
const DRAG_THRESHOLD = 4;

let pending: { source: Element; point: Point } | null = null;
let drag: {
  source: Element;
  dataTransfer: DataTransfer;
  over: Element | null;
  operation: DataTransfer["dropEffect"];
} | null = null;

export function resetDrag() {
  pending = null;
  drag = null;
}

/** The element a press on `target` would drag, or null. */
function dragSource(target: Element): Element | null {
  for (const el of ancestors(target)) {
    const value = el.getAttribute("draggable")?.toLowerCase();
    if (value === "false") return null;
    if ((el as any).draggable === true) return el;
  }
  return null;
}

/** After a primary press at `point` on `target`: a drag can start from there. */
export function notePress(target: Element, point: Point, mousedownAllowed: boolean) {
  drag = null;
  const source = mousedownAllowed ? dragSource(target) : null;
  pending = source ? { source, point } : null;
}

function fireDrag(
  target: Element,
  type: string,
  point: Point,
  dataTransfer: DataTransfer,
  extra: Record<string, unknown> = {}
): boolean {
  const Ctor = w.DragEvent ?? w.MouseEvent;
  return dispatchInput(
    target,
    new Ctor(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: w.window ?? w,
      clientX: point.x,
      clientY: point.y,
      screenX: point.x,
      screenY: point.y,
      button: 0,
      buttons: 0,
      dataTransfer,
      ...extra
    })
  );
}

// The drop effect a dragenter or dragover starts with, from the source's effectAllowed
// (HTML's drag-and-drop processing model; Chromium picks copy for "all").
function defaultDropEffect(effectAllowed: string): DataTransfer["dropEffect"] {
  switch (effectAllowed) {
    case "none":
      return "none";
    case "move":
    case "linkMove":
      return "move";
    case "link":
      return "link";
    default:
      return "copy";
  }
}

function effectAllowedBy(effectAllowed: string, effect: string): boolean {
  if (effect === "none") return false;
  if (effectAllowed === "all" || effectAllowed === "uninitialized") return true;
  return effectAllowed.toLowerCase().includes(effect);
}

/** One step of a drag with the mouse at `point` over `target`. */
function dragStep(target: Element, point: Point) {
  const state = drag!;
  const dt = state.dataTransfer;
  fireDrag(state.source, "drag", point, dt);
  if (state.over !== target) {
    dt.dropEffect = defaultDropEffect(dt.effectAllowed);
    fireDrag(target, "dragenter", point, dt);
    if (state.over) fireDrag(state.over, "dragleave", point, dt, { cancelable: false });
    state.over = target;
  }
  dt.dropEffect = defaultDropEffect(dt.effectAllowed);
  const notCanceled = fireDrag(target, "dragover", point, dt);
  state.operation =
    !notCanceled && effectAllowedBy(dt.effectAllowed, dt.dropEffect) ? dt.dropEffect : "none";
}

/**
 * After the held mouse moved to `point` over `target` (and its pointer and mouse events
 * went out): starts a drag past the threshold, or continues one. Whether a drag runs.
 */
export function dragMove(target: Element, point: Point): boolean {
  if (drag) {
    dragStep(target, point);
    return true;
  }
  if (!pending) return false;
  const { source, point: start } = pending;
  if (Math.max(Math.abs(point.x - start.x), Math.abs(point.y - start.y)) < DRAG_THRESHOLD) {
    return false;
  }
  pending = null;
  const dataTransfer: DataTransfer = new w.DataTransfer();
  if (!fireDrag(source, "dragstart", start, dataTransfer, { buttons: 1 })) return false;
  cancelPointerForDrag();
  drag = { source, dataTransfer, over: null, operation: "none" };
  dragStep(target, point);
  return true;
}

/** The release at `point`: drops or ends a running drag. Whether one ran. */
export function dragRelease(point: Point): boolean {
  pending = null;
  const state = drag;
  if (!state) return false;
  drag = null;
  const dt = state.dataTransfer;
  if (state.over && state.operation !== "none") {
    dt.dropEffect = state.operation;
    fireDrag(state.over, "drop", point, dt);
  } else {
    fireDrag(state.source, "drag", point, dt);
    if (state.over) fireDrag(state.over, "dragleave", point, dt, { cancelable: false });
    dt.dropEffect = "none";
  }
  fireDrag(state.source, "dragend", point, dt, { cancelable: false });
  return true;
}

onResetPointer(resetDrag);
