import type { Element } from "../index.js";

const pointerCaptureIds = new WeakMap<Element, Set<number>>();

export function setPointerCaptureForElement(element: Element, pointerId: number): void {
  let captured = pointerCaptureIds.get(element);
  if (!captured) {
    captured = new Set();
    pointerCaptureIds.set(element, captured);
  }
  captured.add(Number(pointerId));
}

export function hasPointerCaptureForElement(element: Element, pointerId: number): boolean {
  return pointerCaptureIds.get(element)?.has(Number(pointerId)) ?? false;
}

export function releasePointerCaptureForElement(element: Element, pointerId: number): void {
  pointerCaptureIds.get(element)?.delete(Number(pointerId));
}
