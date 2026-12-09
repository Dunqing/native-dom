import { getAttributeOf, setAttributeOf } from "./attribute-access.js";
import type { Element } from "./index.js";

/** The URL a hyperlink's href names, against the document's base URL; null without one. */
export function elementHrefUrl(element: Element): globalThis.URL | null {
  const href = getAttributeOf(element, "href");
  if (href === null) {
    return null;
  }
  try {
    return new globalThis.URL(href, element.ownerDocument?.baseURI ?? "about:blank");
  } catch {
    return null;
  }
}

export function mutateElementHrefUrl(
  element: Element,
  mutator: (url: globalThis.URL) => void
): void {
  const url = elementHrefUrl(element);
  if (!url) {
    return;
  }
  mutator(url);
  setAttributeOf(element, "href", url.href);
}
