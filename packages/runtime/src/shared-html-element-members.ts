import type { HTMLElement } from "./index.js";

/**
 * The members the `HTMLElement` class body implements once for the interfaces that share them,
 * by name. index.ts fills it when it takes them off `HTMLElement.prototype` (see
 * `SHARED_HTML_ELEMENT_MEMBERS` there).
 */
export const sharedHTMLElementMembers = new Map<PropertyKey, PropertyDescriptor>();

/**
 * Reads a shared member's value for `element`, or binds it when it is a method,
 * whether or not the element's interface exposes the member.
 */
export function sharedHTMLElementMember<K extends keyof HTMLElement>(
  element: HTMLElement,
  name: K
): HTMLElement[K] {
  const descriptor = sharedHTMLElementMembers.get(name) as PropertyDescriptor;
  return (
    descriptor.get ? descriptor.get.call(element) : descriptor.value.bind(element)
  ) as HTMLElement[K];
}
