import type { Element } from "./index.js";

export function elementHrefUrl(element: Element): globalThis.URL | null {
  const href = element.getAttribute("href");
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
  element.setAttribute("href", url.href);
}
