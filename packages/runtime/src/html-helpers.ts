import { removeAttributeOf, setAttributeOf } from "./attribute-access.js";
import type { NodeCollection } from "./collections.js";
import type { Element, HTMLElement } from "./index.js";

export function installIndexedCollectionAccessors(
  prototype: HTMLElement,
  collectionFor: (this: HTMLElement) => NodeCollection<HTMLElement> | undefined
): void {
  for (let index = 0; index < 256; index += 1) {
    Object.defineProperty(prototype, String(index), {
      configurable: true,
      enumerable: false,
      get(this: HTMLElement): HTMLElement | null {
        return collectionFor.call(this)?.item(index) ?? null;
      }
    });
  }
}

export function toggleBooleanAttribute(element: Element, name: string, value: boolean): void {
  if (value) {
    setAttributeOf(element, name, "");
  } else {
    removeAttributeOf(element, name);
  }
}
