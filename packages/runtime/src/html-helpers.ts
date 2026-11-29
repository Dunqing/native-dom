import { removeAttributeOf, setAttributeOf } from "./attribute-access.js";
import type { NodeCollection } from "./collections.js";
import type { Element, HTMLElement } from "./index.js";

export function installIndexedCollectionAccessors(
  prototype: HTMLElement,
  collectionFor: (this: HTMLElement) => NodeCollection<HTMLElement> | undefined,
  setIndex?: (this: HTMLElement, index: number, value: unknown) => void
): void {
  for (let index = 0; index < 256; index += 1) {
    Object.defineProperty(prototype, String(index), {
      configurable: true,
      enumerable: false,
      // An index past the end reads as undefined, as an absent property does.
      get(this: HTMLElement): HTMLElement | undefined {
        return collectionFor.call(this)?.item(index) ?? undefined;
      },
      set: setIndex
        ? function (this: HTMLElement, value: unknown): void {
            setIndex.call(this, index, value);
          }
        : undefined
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
