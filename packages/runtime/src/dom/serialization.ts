// HTML serialization that includes serializable shadow roots.
import { getAttributeOf } from "../attribute-access.js";
import { elementShadowRootSymbol } from "../element-symbols.js";
import { HTML_NAMESPACE } from "./node-helpers.js";
import type { Node } from "./node.js";
import { Element, ShadowRoot } from "../index.js";

type ShadowHTMLSerializationOptions = {
  includeShadowRoots?: boolean;
  serializableShadowRoots?: boolean;
  shadowRoots?: ShadowRoot[];
};

// Elements that serialize as void, matching the native serializer.
const HTML_VOID_ELEMENTS = new Set([
  "area",
  "base",
  "basefont",
  "bgsound",
  "br",
  "col",
  "embed",
  "frame",
  "hr",
  "img",
  "input",
  "keygen",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);

/**
 * getHTML(): `parent`'s children, after its own shadow root as a template when the options
 * include it, as the HTML Standard's fragment serialization starts.
 */
export function serializeChildHTMLWithShadowRoots(
  parent: Node,
  options: ShadowHTMLSerializationOptions
): string {
  const shadowRoot = parent instanceof Element ? serializableShadowRootFor(parent, options) : null;
  const shadowHTML = shadowRoot ? serializeShadowRootTemplate(shadowRoot, options) : "";
  return shadowHTML + serializeChildren(parent, options);
}

function serializeChildren(parent: Node, options: ShadowHTMLSerializationOptions): string {
  return Array.from(parent.childNodes)
    .map((child) => serializeNodeHTMLWithShadowRoots(child, options))
    .join("");
}

function serializeNodeHTMLWithShadowRoots(
  node: Node,
  options: ShadowHTMLSerializationOptions
): string {
  // The native serializer escapes text by its parent, so raw-text contents stay raw.
  if (!(node instanceof Element) || !elementHasSerializableShadowRoot(node, options)) {
    const document = node.ownerDocument;
    if (document?._hasDirtyStyles()) {
      document._flushDirtyStyles();
    }
    if (node instanceof Element && node._hasDirtyStyle()) {
      node._flushDirtyStyle();
    }
    return document?._native.serializeNode(node._nativeId) ?? "";
  }
  const attributes = node
    .getAttributeNames()
    .map((name) => ` ${name}="${escapeHTMLAttribute(getAttributeOf(node, name) ?? "")}"`)
    .join("");
  const shadowRoot = serializableShadowRootFor(node, options);
  const shadowHTML = shadowRoot ? serializeShadowRootTemplate(shadowRoot, options) : "";
  const children = serializeChildren(node, options);
  if (
    !shadowHTML &&
    !children &&
    node.namespaceURI === HTML_NAMESPACE &&
    HTML_VOID_ELEMENTS.has(node.localName)
  ) {
    return `<${node.localName}${attributes}>`;
  }
  return `<${node.localName}${attributes}>${shadowHTML}${children}</${node.localName}>`;
}

function elementHasSerializableShadowRoot(
  element: Element,
  options: ShadowHTMLSerializationOptions
): boolean {
  if (serializableShadowRootFor(element, options)) {
    return true;
  }
  for (const child of element.children) {
    if (elementHasSerializableShadowRoot(child, options)) {
      return true;
    }
  }
  return false;
}

function serializableShadowRootFor(
  element: Element,
  options: ShadowHTMLSerializationOptions
): ShadowRoot | null {
  const shadowRoot = (element as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
  if (!(shadowRoot instanceof ShadowRoot)) {
    return null;
  }
  if (options.includeShadowRoots) {
    return shadowRoot;
  }
  if (options.serializableShadowRoots && shadowRoot.serializable) {
    return shadowRoot;
  }
  if (Array.isArray(options.shadowRoots) && options.shadowRoots.includes(shadowRoot)) {
    return shadowRoot;
  }
  return null;
}

function serializeShadowRootTemplate(
  shadowRoot: ShadowRoot,
  options: ShadowHTMLSerializationOptions
): string {
  let attributes = ` shadowrootmode="${shadowRoot.mode}"`;
  if (shadowRoot.delegatesFocus) {
    attributes += ' shadowrootdelegatesfocus=""';
  }
  if (shadowRoot.serializable) {
    attributes += ' shadowrootserializable=""';
  }
  if (shadowRoot.clonable) {
    attributes += ' shadowrootclonable=""';
  }
  const children = serializeChildren(shadowRoot, options);
  return `<template${attributes}>${children}</template>`;
}

function escapeHTMLAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll(" ", "&nbsp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
