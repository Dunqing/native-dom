import { getAttributeOf, removeAttributeOf, setAttributeOf } from "./attribute-access.js";
import type { HTMLCollection } from "./collections.js";
import type { Element, HTMLElement } from "./index.js";

export function installIndexedCollectionAccessors(
  prototype: HTMLElement,
  collectionFor: (this: HTMLElement) => HTMLCollection<HTMLElement> | undefined,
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

/**
 * HTMLElement's isContentEditable, from the contenteditable attributes of `element` and
 * its ancestors: the runtime's own checks use this, not the property, which pages and
 * test setups replace (docs/design/internal-state.md).
 */
export function isContentEditableElement(element: Element): boolean {
  let current: Element | null = element;
  while (current !== null && current.namespaceURI === "http://www.w3.org/1999/xhtml") {
    const value = getAttributeOf(current, "contenteditable");
    if (value !== null) {
      const state = value.toLowerCase();
      if (state === "" || state === "true" || state === "plaintext-only") {
        return true;
      }
      if (state === "false") {
        return false;
      }
    }
    current = current.parentElement;
  }
  return false;
}

export function toggleBooleanAttribute(element: Element, name: string, value: boolean): void {
  if (value) {
    setAttributeOf(element, name, "");
  } else {
    removeAttributeOf(element, name);
  }
}
