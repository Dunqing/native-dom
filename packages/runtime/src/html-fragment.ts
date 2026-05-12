import type { Document, DocumentFragment } from "./index.js";

export function fragmentFromHtml(document: Document, html: string): DocumentFragment {
  return document._wrap(
    document._native.createHtmlFragment(String(html), "div")
  ) as DocumentFragment;
}
