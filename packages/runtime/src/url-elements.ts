import { getAttributeOf, setAttributeOf } from "./attribute-access.js";
import type { Element } from "./index.js";

export function elementHrefUrl(element: Element): globalThis.URL | null {
  const href = getAttributeOf(element, "href");
  if (!href) {
    return null;
  }
  try {
    return new globalThis.URL(href, element.ownerDocument?.URL ?? "about:blank");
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
