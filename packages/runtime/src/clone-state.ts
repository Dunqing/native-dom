import {
  elementNamespaceURISymbol,
  elementShadowRootSymbol,
  elementTagNameSymbol
} from "./element-symbols.js";
import { htmlElementState, syncSelectorFormState } from "./html-state.js";
import { Element, HTMLElement, Node, ShadowRoot, type ShadowRootInit } from "./index.js";
import type { NodeId } from "./node-id.js";
import { FileList } from "./platform/platform.js";

const elementIsValueSymbol = Symbol.for("isValue");

export function copyHTMLElementState(source: Node, clone: Node): void {
  if (!(source instanceof HTMLElement) || !(clone instanceof HTMLElement)) {
    return;
  }
  const state = htmlElementState.get(source);
  if (!state) {
    return;
  }
  // As in Chromium, a clone gets the value and checkedness but a fresh
  // selection, at the start of its value.
  const copied = { ...state, files: state.files ? new FileList(...state.files) : undefined };
  delete copied.selectionDirection;
  delete copied.selectionEnd;
  delete copied.selectionStart;
  delete copied.selectionValueLength;
  htmlElementState.set(clone, copied);
  syncSelectorFormState(clone);
}

export function copyCloneState(source: Node, clone: Node, deep: boolean): void {
  copyNodeCloneState(source, clone, deep);
  if (!deep) {
    return;
  }
  // State lives on wrappers, so a descendant without a wrapper has none to copy. Walk the
  // source subtree by id and wrap only the clone nodes whose source has state; the rest are
  // wrapped on first access, as parsed nodes are. Native clones keep tree order, so the two
  // id lists line up.
  const document = source.ownerDocument;
  if (document === null) {
    return;
  }
  const sourceIds = document._native.documentOrderIds(source._nativeId);
  let cloneIds: readonly NodeId[] | null = null;
  for (let index = 1; index < sourceIds.length; index++) {
    const sourceChild = document._existingWrapper(sourceIds[index]);
    if (sourceChild === undefined || !hasCloneState(sourceChild)) {
      continue;
    }
    cloneIds ??= document._native.documentOrderIds(clone._nativeId);
    copyNodeCloneState(sourceChild, document._wrap(cloneIds[index]), true);
  }
}

function copyNodeCloneState(source: Node, clone: Node, deep: boolean): void {
  copyHTMLElementState(source, clone);
  copyElementCloneState(source, clone, deep);
}

function hasCloneState(node: Node): boolean {
  if (!(node instanceof Element)) {
    return false;
  }
  if (node instanceof HTMLElement && htmlElementState.has(node)) {
    return true;
  }
  const record = node as unknown as Record<symbol, unknown>;
  return (
    Object.hasOwn(record, elementTagNameSymbol) ||
    Object.hasOwn(record, elementNamespaceURISymbol) ||
    Object.hasOwn(record, elementIsValueSymbol) ||
    record[elementShadowRootSymbol] instanceof ShadowRoot
  );
}

function copyElementCloneState(source: Node, clone: Node, deep: boolean): void {
  if (!(source instanceof Element) || !(clone instanceof Element)) {
    return;
  }
  copyElementSymbolProperty(source, clone, elementTagNameSymbol);
  copyElementSymbolProperty(source, clone, elementNamespaceURISymbol);
  copyElementSymbolProperty(source, clone, elementIsValueSymbol);
  const sourceShadowRoot = (source as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
  // Clone steps copy only a clonable shadow root.
  if (!(sourceShadowRoot instanceof ShadowRoot) || !sourceShadowRoot.clonable) {
    return;
  }
  const existingCloneShadowRoot = (clone as unknown as Record<symbol, unknown>)[
    elementShadowRootSymbol
  ];
  let cloneShadowRoot: ShadowRoot;
  if (existingCloneShadowRoot instanceof ShadowRoot) {
    cloneShadowRoot = existingCloneShadowRoot;
  } else {
    cloneShadowRoot = clone.attachShadow({
      mode: sourceShadowRoot.mode,
      clonable: true,
      delegatesFocus: sourceShadowRoot.delegatesFocus,
      serializable: sourceShadowRoot.serializable,
      slotAssignment: sourceShadowRoot.slotAssignment
    } as ShadowRootInit & {
      clonable?: boolean;
      delegatesFocus?: boolean;
      serializable?: boolean;
      slotAssignment?: "manual" | "named";
    });
  }
  if (!deep) {
    return;
  }
  cloneShadowRoot.textContent = "";
  for (const child of sourceShadowRoot.childNodes) {
    cloneShadowRoot._appendChild(child.cloneNode(true));
  }
}

function copyElementSymbolProperty(source: Element, clone: Element, symbol: symbol): void {
  const descriptor = Object.getOwnPropertyDescriptor(source, symbol);
  if (!descriptor) {
    return;
  }
  Object.defineProperty(clone, symbol, descriptor);
}
