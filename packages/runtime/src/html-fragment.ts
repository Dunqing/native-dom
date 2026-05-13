import type { Document, DocumentFragment } from "./index.js";
import { markCustomElementCandidateSubtree } from "./custom-element-candidates.js";

export function fragmentFromHtml(document: Document, html: string): DocumentFragment {
  const fragment = document._wrap(
    document._native.createHtmlFragment(String(html), "div")
  ) as DocumentFragment;
  markCustomElementCandidateSubtree(fragment);
  return fragment;
}
