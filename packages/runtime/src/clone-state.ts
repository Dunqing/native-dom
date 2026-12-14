import {
  elementNamespaceURISymbol,
  elementShadowRootSymbol,
  elementTagNameSymbol
} from "./element-symbols.js";
import { elementAttributeNodes, setStoredAttributeNode } from "./attribute-nodes.js";
import { htmlElementState, syncSelectorFormState } from "./html-state.js";
import {
  Element,
  HTMLElement,
  Node,
  ShadowRoot,
  type Document,
  type ShadowRootInit
} from "./index.js";
import type { NodeId } from "./node-id.js";
import { FileList } from "./platform/platform.js";
import { elementIsValueSymbol } from "./element-symbols.js";
import type { CustomElementRegistry } from "./custom-elements.js";
import {
  registryOf,
  setRegistryOverride,
  wrapWithoutConstruction
} from "./custom-element-lifecycle.js";
import { documentOf } from "./internal-symbols.js";

function copyHTMLElementState(source: Node, clone: Node): void {
  if (!(source instanceof HTMLElement) || !(clone instanceof HTMLElement)) {
    return;
  }
  const state = htmlElementState.get(source);
  if (!state) {
    return;
  }
  // As in Chromium, a clone gets the value and checkedness but a fresh
  // selection, at the start of its value. Options and selects have no cloning steps: a
  // clone's selectedness starts from its `selected` attributes.
  // Left out by destructuring rather than deleted, which would turn the copy into a
  // dictionary-mode object.
  const {
    selected: _selected,
    selectedIndex: _selectedIndex,
    selectionDirection: _selectionDirection,
    selectionEnd: _selectionEnd,
    selectionStart: _selectionStart,
    selectionValueLength: _selectionValueLength,
    ...copied
  } = state;
  copied.files = state.files ? new FileList(...state.files) : undefined;
  htmlElementState.set(clone, copied);
  syncSelectorFormState(clone);
}

/**
 * Copies what wrappers keep from `source` to `clone` and, with `deep`, from each wrapped
 * descendant to its copy. `pairs` lists the wrapped source nodes and their copies after the
 * copy's own id (`importNodeFrom`, across documents); without it, the copy is in the same
 * document.
 */
export function copyCloneState(
  source: Node,
  clone: Node,
  deep: boolean,
  pairs: readonly NodeId[] | null,
  fallback: CustomElementRegistry | null | undefined
): void {
  // Explicit import options also apply to unwrapped elements, in particular
  // template contents. Match the two ordinary trees before upgrading the copy.
  if (fallback && !fallback._document()) {
    applyImportFallback(source, clone, fallback);
    if (deep && (source instanceof Element || source.nodeType === Node.DOCUMENT_FRAGMENT_NODE)) {
      const ids = documentOf(source)._querySelectorAll(source._nativeId, "*");
      const copies = documentOf(clone)._querySelectorAll(clone._nativeId, "*");
      for (let i = 0; i < ids.length; i++) {
        applyImportFallback(
          wrapWithoutConstruction(documentOf(source), ids[i]),
          documentOf(clone)._wrap(copies[i]),
          fallback
        );
      }
    }
  }
  copyNodeCloneState(source, clone, fallback === null);
  if (!deep) {
    return;
  }
  const sourceDocument = documentOf(source);
  const cloneDocument = documentOf(clone);
  if (pairs !== null) {
    const sourceId = source._nativeId;
    for (let index = 1; index < pairs.length; index += 2) {
      const sourceChild = sourceDocument._existingWrapper(pairs[index]);
      if (pairs[index] === sourceId || sourceChild === undefined || !hasCloneState(sourceChild)) {
        continue;
      }
      copyNodeCloneState(sourceChild, cloneDocument._wrap(pairs[index + 1]), fallback === null);
    }
    return;
  }
  // State lives on wrappers, so a descendant without a wrapper has none to copy. Walk the
  // source subtree by id and wrap only the clone nodes whose source has state; the rest are
  // wrapped on first access, as parsed nodes are. Native clones keep tree order, so the two
  // id lists line up.
  const sourceIds = sourceDocument._native.documentOrderIds(source._nativeId);
  let cloneIds: readonly NodeId[] | null = null;
  for (let index = 1; index < sourceIds.length; index++) {
    const sourceChild = sourceDocument._existingWrapper(sourceIds[index]);
    if (sourceChild === undefined || !hasCloneState(sourceChild)) {
      continue;
    }
    cloneIds ??= cloneDocument._native.documentOrderIds(clone._nativeId);
    copyNodeCloneState(sourceChild, cloneDocument._wrap(cloneIds[index]), fallback === null);
  }
}

function applyImportFallback(source: Node, clone: Node, registry: CustomElementRegistry): void {
  if (source instanceof Element && registryOf(source) === null)
    setRegistryOverride(clone, registry);
}

function copyNodeCloneState(source: Node, clone: Node, preserveNull: boolean): void {
  if (source instanceof Element && documentOf(source)._hasScopedRegistries) {
    const registry = registryOf(source);
    if (
      registry
        ? !registry._document()
        : preserveNull && !documentOf(source)._native.isInTemplateContents(source._nativeId)
    ) {
      setRegistryOverride(clone, registry);
    }
  }
  copyHTMLElementState(source, clone);
  copyElementCloneState(source, clone);
}

function hasCloneState(node: Node): boolean {
  if (!(node instanceof Element)) {
    return false;
  }
  if (documentOf(node)._hasScopedRegistries && !registryOf(node)?._document()) return true;
  if (node instanceof HTMLElement && htmlElementState.has(node)) {
    return true;
  }
  const record = node as unknown as Record<symbol, unknown>;
  return (
    hasNamespacedAttributeRecords(node) ||
    Object.hasOwn(record, elementTagNameSymbol) ||
    Object.hasOwn(record, elementNamespaceURISymbol) ||
    Object.hasOwn(record, elementIsValueSymbol) ||
    record[elementShadowRootSymbol] instanceof ShadowRoot
  );
}

/**
 * Whether `element` has Attr records in a namespace. The native store keeps attributes by
 * qualified name only, so an attribute's namespace lives in its record.
 */
function hasNamespacedAttributeRecords(element: Element): boolean {
  const records = elementAttributeNodes.get(element);
  if (records === undefined) {
    return false;
  }
  for (const attribute of records.values()) {
    if (attribute.namespaceURI !== null) {
      return true;
    }
  }
  return false;
}

function copyElementCloneState(source: Node, clone: Node): void {
  if (!(source instanceof Element) || !(clone instanceof Element)) {
    return;
  }
  const records = elementAttributeNodes.get(source);
  if (records !== undefined) {
    for (const attribute of records.values()) {
      if (attribute.namespaceURI !== null) {
        setStoredAttributeNode(
          clone,
          attribute.name,
          attribute.namespaceURI,
          attribute.value ?? ""
        );
      }
    }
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
    });
  }
  // The shadow tree is copied whole even by a shallow clone, as the DOM Standard and
  // Chromium do.
  const registry = registryOf(sourceShadowRoot);
  if (!registry?._document()) setRegistryOverride(cloneShadowRoot, registry);
  cloneShadowRoot.textContent = "";
  const cloneDocument = documentOf(clone);
  for (const child of sourceShadowRoot.childNodes) {
    cloneShadowRoot._appendChild(child._cloneInto(cloneDocument, true, true));
  }
}

function copyElementSymbolProperty(source: Element, clone: Element, symbol: symbol): void {
  const descriptor = Object.getOwnPropertyDescriptor(source, symbol);
  if (!descriptor) {
    return;
  }
  Object.defineProperty(clone, symbol, descriptor);
}
