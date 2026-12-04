import type { Document, Element } from "../index.js";

// Pointer capture (Pointer Events 3, "Pointer capture"): each pointer id of a document has
// at most one capture target. setPointerCapture() and releasePointerCapture() change the
// pending target, which hasPointerCapture() reads; the pending target takes effect (with
// gotpointercapture and lostpointercapture) when the next pointer event for that pointer
// is processed. Only user input processes it: the browser-mode input layer asks before
// each pointer event, through the window's user-input hook (pointerCaptureChange()).
//
// native-dom doesn't throw NotFoundError for a pointer id that isn't active, as Chromium
// does: suites that fire synthetic pointer events (Testing Library's fireEvent) call
// setPointerCapture() with ids no pointer has. An element removed from its document
// loses capture at the next processing, which fires lostpointercapture at the document.
interface PointerCapture {
  pending: Element | null;
  current: Element | null;
}

const captures = new WeakMap<Document, Map<number, PointerCapture>>();

function captureOf(document: Document, pointerId: number, create: boolean) {
  let byId = captures.get(document);
  if (!byId) {
    if (!create) return undefined;
    byId = new Map();
    captures.set(document, byId);
  }
  let capture = byId.get(pointerId);
  if (!capture && create) {
    capture = { pending: null, current: null };
    byId.set(pointerId, capture);
  }
  return capture;
}

export function setPointerCaptureForElement(element: Element, pointerId: number): void {
  captureOf(element.ownerDocument!, Number(pointerId), true)!.pending = element;
}

export function hasPointerCaptureForElement(element: Element, pointerId: number): boolean {
  return captureOf(element.ownerDocument!, Number(pointerId), false)?.pending === element;
}

export function releasePointerCaptureForElement(element: Element, pointerId: number): void {
  const capture = captureOf(element.ownerDocument!, Number(pointerId), false);
  if (capture?.pending === element) capture.pending = null;
}

/** What processing a pointer's pending capture changed, for the input layer to dispatch. */
export interface PointerCaptureChange {
  /** Where lostpointercapture goes (the document when the old target was removed), or null. */
  lost: Element | Document | null;
  /** Where gotpointercapture goes, or null. */
  got: Element | null;
  /** The capture target after the change, which the pointer's events go to. */
  target: Element | null;
}

/**
 * Processes the pending pointer capture of `pointerId` (the spec's "process pending pointer
 * capture"): makes the pending target current and says which of gotpointercapture and
 * lostpointercapture to fire. With `release`, first clears the pending target, the implicit
 * release after pointerup and pointercancel.
 */
export function pointerCaptureChange(
  document: Document,
  pointerId: number,
  release = false
): PointerCaptureChange {
  const capture = captureOf(document, pointerId, false);
  if (!capture) return { lost: null, got: null, target: null };
  if (release || (capture.pending && !capture.pending.isConnected)) capture.pending = null;
  const { pending, current } = capture;
  if (!pending) captures.get(document)!.delete(pointerId);
  if (pending === current) return { lost: null, got: null, target: current };
  capture.current = pending;
  return {
    lost: current ? (current.isConnected ? current : document) : null,
    got: pending,
    target: pending
  };
}
