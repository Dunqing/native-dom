import {
  associateParsedElements,
  notifyCustomElementChildrenParsed,
  wrapCustomElementCandidatesUnupgraded
} from "./custom-element-lifecycle.js";
import type { Document, DocumentFragment, Node } from "./index.js";
import type { NodeId } from "./node-id.js";
import { markCustomElementCandidateSubtree } from "./custom-element-candidates.js";
import { detailsCreated, noteParsedDetails } from "./dom/details-groups.js";
import { loadParsedImages } from "./html/image-loading.js";

/**
 * An innerHTML or outerHTML value: a `[LegacyNullToEmptyString] DOMString`, so null is the
 * empty string and anything else converts with ToString.
 */
export function markupFromNullable(value: unknown): string {
  return typeof value === "string" ? value : value === null ? "" : String(value);
}

/**
 * Parses `html` into a new fragment in the context of element `contextId`, as
 * insertAdjacentHTML, the outerHTML setter and createContextualFragment do: the element in
 * its namespace, or a `body` element when null, not an element, or an HTML `html` element.
 * With `declarativeShadowRoots`, `<template shadowrootmode>` attaches a shadow root, as
 * setHTMLUnsafe()'s parse does.
 */
export function fragmentFromHtml(
  document: Document,
  html: string,
  contextId: NodeId | null = null,
  declarativeShadowRoots = false,
  registryContext?: Node | null
): DocumentFragment {
  const namespace = contextId === null ? undefined : document._fragmentContextNamespace(contextId);
  const fragment = document._wrap(
    document._native.createHtmlFragment(html, contextId, namespace, declarativeShadowRoots)
  ) as DocumentFragment;
  if (declarativeShadowRoots) {
    document._adoptDeclarativeShadowRoots();
  }
  if (namespace !== undefined) {
    document._recordParsedOtherNamespaces(fragment._nativeId, namespace);
  }
  markCustomElementCandidateSubtree(fragment);
  if (document._hasScopedRegistries && contextId !== null) {
    if (registryContext === null) {
      // Template contents are inert only until their nodes leave the template.
      wrapCustomElementCandidatesUnupgraded(fragment);
    } else {
      const context = registryContext ?? document._existingWrapper(contextId);
      if (context) associateParsedElements(context, fragment);
      // The caller's reaction queue runs after insertion, when constructors can
      // observe the final parent. Range flushes its own queue before returning.
      notifyCustomElementChildrenParsed(fragment, false);
    }
  }
  loadParsedImages(fragment, html);
  if (noteParsedDetails(document, html)) {
    detailsCreated(document, [fragment._nativeId], false);
  }
  return fragment;
}
