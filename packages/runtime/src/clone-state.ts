import {
  elementNamespaceURISymbol,
  elementShadowRootSymbol,
  elementTagNameSymbol
} from "./element-symbols.js";
import { htmlElementState, syncSelectorFormState } from "./html-state.js";
import { Element, HTMLElement, Node, ShadowRoot, type ShadowRootInit } from "./index.js";
import { FileList } from "./platform.js";

const elementIsValueSymbol = Symbol.for("isValue");

export function copyHTMLElementState(source: Node, clone: Node): void {
  if (!(source instanceof HTMLElement) || !(clone instanceof HTMLElement)) {
    return;
  }
  const state = htmlElementState.get(source);
  if (!state) {
    return;
  }
  htmlElementState.set(clone, {
    ...state,
    files: state.files ? new FileList(...state.files) : undefined
  });
  syncSelectorFormState(clone);
}

export function copyCloneState(source: Node, clone: Node, deep: boolean): void {
  copyHTMLElementState(source, clone);
  copyElementCloneState(source, clone, deep);
  if (!deep) {
    return;
  }
  const sourceChildren = [...source.childNodes];
  const cloneChildren = [...clone.childNodes];
  for (let index = 0; index < sourceChildren.length; index++) {
    const sourceChild = sourceChildren[index];
    const cloneChild = cloneChildren[index];
    if (sourceChild && cloneChild) {
      copyCloneState(sourceChild, cloneChild, true);
    }
  }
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
    cloneShadowRoot.appendChild(child.cloneNode(true));
  }
}

function copyElementSymbolProperty(source: Element, clone: Element, symbol: symbol): void {
  const descriptor = Object.getOwnPropertyDescriptor(source, symbol);
  if (!descriptor) {
    return;
  }
  Object.defineProperty(clone, symbol, descriptor);
}
