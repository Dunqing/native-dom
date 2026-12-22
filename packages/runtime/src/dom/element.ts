// Element: attributes, shadow roots, selectors, geometry and the ARIA reflection.
import { beginPrototypeSetup } from "../prototype-setup.js";
import { defineEventHandlerAttributes, elementEventHandlers } from "../events/event.js";
import {
  FLAG_HAS_ATTRIBUTES,
  FLAG_HAS_DISABLED_ATTR,
  FLAG_HAS_STYLE_ATTR,
  LINK_NEXT_SIBLING,
  LINK_PARENT,
  LINK_PREVIOUS_SIBLING
} from "../tree-links.js";
import {
  Attr,
  attrForElement,
  attributeNodeKey,
  attrOwnerElementSymbol,
  attrValueSymbol,
  detachStoredAttributeNode,
  detachStoredAttributeNodesByName,
  elementAttributeNodes,
  hasAnyStoredAttributeNodes,
  inferredAttributeNamespace,
  NamedNodeMap,
  normalizeAttributeNamespace,
  noteAttributeNodesChanged,
  recordParsedAttributeNamespaces,
  registerUncheckedAttributeSetter,
  setStoredAttributeNode,
  storedAttributeNode,
  storedAttributeNodesFor,
  installAttrNodeMembers,
  suppressedAttributeNodeSync,
  validateAndExtractAttributeName
} from "../attribute-nodes.js";
import { createDataset, type DOMStringMap, DOMTokenList } from "../attributes.js";
import { HTMLCollection, NativeNodeList, weaklyCachedCollection } from "../collections.js";
import type { NodeIdRange } from "../query-results.js";
import { CSSStyleDeclaration } from "../css/style-declaration.js";
import { hasSelectorAttributeName } from "../css/css-namespace.js";
import {
  customElementDefinitionFor,
  customElementReactsToAttribute,
  customElementsBelow,
  notifyCustomElementAttributeChanged,
  notifyCustomElementChildrenParsed,
  notifyCustomElementsDisconnected,
  registryOf,
  associateParsedElements,
  withCustomElementReactions
} from "../custom-element-lifecycle.js";
import { customElementsDefined } from "../custom-element-definitions.js";
import {
  type CustomElementRegistry,
  isValidCustomElementName,
  validateRegistry
} from "../custom-elements.js";
import {
  type AriaElementReferenceProperty,
  hasAnyAriaReferenceStates,
  installAriaElementReferenceProperties
} from "../aria-element-references.js";
import { DOMException } from "../errors.js";
import {
  elementNamespaceURISymbol,
  elementShadowRootSymbol,
  elementTagNameSymbol
} from "../element-symbols.js";
import { ariaPropertyNames } from "../element-internals.js";
import { isFormAssociatedElement, syncAssociatedFormNamedProperties } from "../forms.js";
import { svgClientRect } from "../svg/geometry.js";
import {
  applyElementScroll,
  flatParent,
  isScrollAnimating,
  nativeScrolling,
  normalizeScrollValue,
  noteScrollOffset,
  noteScrolled,
  resnapAfterStyleChange,
  scrollElement,
  scrollIntoView,
  scrollIntoViewIfNeeded,
  scrollZoom,
  unzoomScroll
} from "../layout/scrolling.js";
import {
  captureAttributeMethods,
  getAttributeOf,
  hasAttributeOf,
  removeAttributeOf,
  setAttributeOf
} from "../attribute-access.js";
import { animateElement, type Animation, animationsOf } from "../animations/animations.js";
import { asciiLowercase } from "../element-names.js";
import { DOMRect, DOMRectList } from "../layout/geometry.js";
import { fragmentFromHtml, markupFromNullable } from "../html-fragment.js";
import {
  blurAfterFocusAttributeChange,
  blurElement,
  blurFocusInDisabledFieldset,
  blurRemovedFocus,
  blurRemovedFocusInChildren,
  focusElement,
  hidesContents,
  reportInvalidIframeSandboxFlags,
  textareaChildrenChanges,
  textareasChildrenChanged
} from "../html-interaction.js";
import { popoverAttributeChanged, queueDetailsToggleEvent } from "../top-layer.js";
import { closeDetailsIfGroupIsOpen, detailsOpened } from "./details-groups.js";
import type { NodeId } from "../node-id.js";
import {
  ILLEGAL_CONSTRUCTOR_SYMBOL,
  NODE_DOCUMENT,
  NODE_ID,
  PENDING_INIT,
  RECORDED_NAMESPACE,
  SHADOW_DECLARATIVE,
  SHADOW_AVAILABLE_TO_INTERNALS
} from "../internal-symbols.js";
import {
  deliverAttributeMutation,
  hasAttributeMutationObservers,
  hasMutationObservers,
  mayObserveParentlessNode,
  notifyMutation,
  planAttributeMutation
} from "../mutation.js";
import { notifyIntersectionObservers } from "../layout/observers.js";
import {
  ancestorScrollOffset,
  clampScroll,
  isInlineBox,
  layoutBoxOf,
  layoutFragmentsOf,
  cssomClientSize,
  cssomPx,
  cssomScrollSize,
  pushScrollOffset
} from "../layout/layout.js";
import {
  computedStyleFor,
  elementDisplay,
  noteMayAnimate,
  noteShadowRootForStyle,
  sheetlessCheckVisibility,
  styloCheckVisibility
} from "../layout/rendering.js";
import { recordNativeCall, recordOperation, runtimeStats, unwrapNativeDocument } from "../stats.js";
import {
  canDeferElementInit,
  flushPendingElementInit,
  markPendingElementStyleDirty,
  pendingElementAttribute,
  removePendingElementAttribute,
  notePendingElementStyleUnsynced,
  setPendingElementAttribute,
  setPendingElementStyleFromDeclaration,
  storeHasStyleAttribute
} from "../pending-element-init.js";
import {
  hasPointerCaptureForElement,
  releasePointerCaptureForElement,
  setPointerCaptureForElement
} from "../events/pointer-capture.js";
import { requestPointerLock } from "../events/pointer-lock.js";
import {
  HTMLDetailsElement,
  HTMLFieldSetElement,
  HTMLInputElement,
  HTMLSlotElement
} from "../index.js";
import {
  assignedSlotFor,
  HTML_NAMESPACE,
  invalidSelectorError,
  isDefaultNamespaceOf,
  lookupNamespacePrefix,
  lookupNamespaceURIFor,
  normalizeSelectorForMethod,
  runAttributeChangeSteps,
  selectorReceiverName,
  validateAttributeName,
  requireArguments,
  toDOMString,
  XML_NAMESPACE,
  XMLNS_NAMESPACE
} from "./node-helpers.js";
import { applyInputTypeChange, canonicalInputType } from "../html/form-controls.js";
import { serializeChildHTMLWithShadowRoots } from "./serialization.js";
import { exposesWindowName } from "../window/window-support.js";
import type { Window } from "../window/window.js";
import {
  installNodeMixins,
  childNodeMembers,
  nonDocumentTypeChildNodeMembers,
  parentNodeMembers,
  Node
} from "./node.js";
import type { Document } from "./document.js";
import { styleRelevantAttribute } from "../html/resource-loading.js";
import { liveElementChildren } from "../html/script-running.js";
import type { ShadowRootInit } from "./shadow-root.js";
import { HTMLElement, ShadowRoot } from "../index.js";

// The attribute removeAttributeNS() is removing through removeAttribute(), by local name and
// namespace, for its mutation record; null otherwise.
let removedAttributeIdentity: { localName: string; namespace: string } | null = null;

/**
 * Set by the *NS methods around a call to the name-based method they reuse: the next
 * attribute name normalization (which takes the flag) keeps the name as it is, as the
 * *NS methods match names exactly, without HTML's lowercasing. setAttributeNS(null,
 * "viewBox") on an HTML element sets viewBox, which getAttribute("viewBox") then misses.
 */
let exactAttributeName = false;

/** Runs `action` with the next attribute name normalization keeping the name as given. */
function withExactAttributeName<T>(action: () => T): T {
  exactAttributeName = true;
  try {
    return action();
  } finally {
    exactAttributeName = false;
  }
}

/** A DOMRect for an SVG element's native box. */
function svgBoxRect(svg: { minX: number; minY: number; maxX: number; maxY: number }): DOMRect {
  return new DOMRect(svg.minX, svg.minY, svg.maxX - svg.minX, svg.maxY - svg.minY);
}

/** An element's stored Attr nodes by qualified name, which several namespaces can share. */
function groupAttributeNodesByName(stored: Map<string, Attr>): Map<string, Attr[]> {
  const byName = new Map<string, Attr[]>();
  for (const attribute of stored.values()) {
    const attributes = byName.get(attribute.name);
    if (attributes) {
      attributes.push(attribute);
    } else {
      byName.set(attribute.name, [attribute]);
    }
  }
  return byName;
}

// Node's _isIsolated, called directly: element-interface methods don't read members through
// `super` (performance.md; docs/design/environments.md, "Map retention").
const nodeIsIsolated = Node.prototype._isIsolated;

/** Lazily allocated rare fields for Element and HTMLElement (Blink ElementRareData pattern). */
export interface ElementRareData {
  attributes: NamedNodeMap | null;
  children: HTMLCollection<Element> | null;
  classList: DOMTokenList | null;
  dataset: DOMStringMap | null;
  part: DOMTokenList | null;
  shadowRoot: ShadowRoot | null;
  style: CSSStyleDeclaration | null;
  dirtyStyle: boolean;
  /** The element's slot in its document's pending inline style list, while dirtyStyle. */
  dirtyStyleSlot: number;
  scrollLeft: number;
  scrollTop: number;
  formOwnerCacheVersion: number;
  formOwnerCacheDocumentSerial: number;
  formOwnerCache: HTMLElement | null;
}

function createElementRareData(): ElementRareData {
  return {
    attributes: null,
    children: null,
    classList: null,
    dataset: null,
    part: null,
    shadowRoot: null,
    style: null,
    dirtyStyle: false,
    dirtyStyleSlot: -1,
    scrollLeft: 0,
    scrollTop: 0,
    formOwnerCacheVersion: -1,
    formOwnerCacheDocumentSerial: -1,
    formOwnerCache: null
  };
}

/**
 * An inline write to `property` may start transitions or animations from now on (`all`
 * resets the transition and animation longhands). noteMayAnimate, not a bare flag, so the
 * document joins the CSSOM listeners and has a style to transition from.
 */
function noteInlineAnimationProperty(document: Document, property: string, text: string): void {
  if (document._mayAnimate) {
    return;
  }
  if (property === "all") {
    noteMayAnimate(document);
  } else if (!isInertAnimationPropertyValue(property, text)) {
    document._noteAnimationText(property);
  }
}

// Merges with the AriaReflectedProperties interface below.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
export class Element extends Node {
  #rare: ElementRareData | null = null;
  #localName: string | null = null;
  /**
   * The namespace of an element made by createElement, which keeps it here rather than in
   * its document's maps; undefined when the document records or infers it.
   */
  [RECORDED_NAMESPACE]: string | null | undefined = undefined;
  #tagName = "";
  /** The `_serial` of the document `#tagName` was computed in: a serial, so an adopted element doesn't keep its old document. */
  #tagNameDocumentSerial = -1;
  // Document-serial-keyed cache for HTML attribute lowercasing: `doc._serial` for true,
  // `-doc._serial - 2` for false, `-1` when unknown (invalidated automatically on adoption).
  #lowercaseDocSerial = -1;

  _rareData(): ElementRareData {
    return (this.#rare ??= createElementRareData());
  }

  _rareDataIfAny(): ElementRareData | null {
    return this.#rare;
  }

  /** Pre-populates cached HTML names on creation to skip the first native lookup. */
  _initHtmlNames(localName: string, tagName: string, documentSerial: number): void {
    this.#localName = localName;
    this.#tagName = tagName;
    this.#tagNameDocumentSerial = documentSerial;
    this.#lowercaseDocSerial = documentSerial;
  }

  get children(): HTMLCollection<Element> {
    // One live collection per element, as the DOM Standard requires: el.children === el.children.
    const rare = (this.#rare ??= createElementRareData());
    rare.children ??= liveElementChildren(this, () => {
      flushPendingElementInit(this);
      const document = this[NODE_DOCUMENT];
      return (
        document._links.elementChildIds(this[NODE_ID]) ??
        document._native.elementChildren(this[NODE_ID])
      );
    });
    return rare.children;
  }

  get childElementCount(): number {
    flushPendingElementInit(this);
    const document = this[NODE_DOCUMENT];
    return (
      document._links.childElementCount(this[NODE_ID]) ??
      document._native.childElementCount(this[NODE_ID])
    );
  }

  get firstElementChild(): Element | null {
    flushPendingElementInit(this);
    const document = this[NODE_DOCUMENT];
    const id = document._links.firstElementChild(this[NODE_ID]);
    if (id === undefined) {
      const nativeId = document._native.firstElementChild(this[NODE_ID]);
      return nativeId == null ? null : (document._wrap(nativeId) as Element);
    }
    return id === null ? null : (document._wrap(id) as Element);
  }

  get lastElementChild(): Element | null {
    flushPendingElementInit(this);
    const document = this[NODE_DOCUMENT];
    const id = document._links.lastElementChild(this[NODE_ID]);
    if (id === undefined) {
      const nativeId = document._native.lastElementChild(this[NODE_ID]);
      return nativeId == null ? null : (document._wrap(nativeId) as Element);
    }
    return id === null ? null : (document._wrap(id) as Element);
  }

  get previousElementSibling(): Element | null {
    const document = this[NODE_DOCUMENT];
    const id = document._links.previousElementSibling(this[NODE_ID]);
    if (id === undefined) {
      const nativeId = document._native.previousElementSibling(this[NODE_ID]);
      return nativeId == null ? null : (document._wrap(nativeId) as Element);
    }
    return id === null ? null : (document._wrap(id) as Element);
  }

  get nextElementSibling(): Element | null {
    const document = this[NODE_DOCUMENT];
    const id = document._links.nextElementSibling(this[NODE_ID]);
    if (id === undefined) {
      const nativeId = document._native.nextElementSibling(this[NODE_ID]);
      return nativeId == null ? null : (document._wrap(nativeId) as Element);
    }
    return id === null ? null : (document._wrap(id) as Element);
  }

  get nodeName(): string {
    return this.tagName;
  }

  /**
   * The DOM standard's HTML-uppercased qualified name: uppercase only for an HTML element
   * in an HTML document, so an <svg> or an element adopted into an XML document keeps its
   * case. Kept per document once the element's namespace is recorded.
   */
  get tagName(): string {
    if (Object.hasOwn(this, elementTagNameSymbol)) {
      const tagName = (this as Record<symbol, unknown>)[elementTagNameSymbol];
      if (typeof tagName === "string") {
        return tagName;
      }
    }
    const document = this[NODE_DOCUMENT];
    if (this.#tagNameDocumentSerial === document._serial) {
      return this.#tagName;
    }
    const nativeName = this._nativeNodeName;
    let name: string;
    if (document.contentType === "text/html" && this.namespaceURI === HTML_NAMESPACE) {
      name = nativeName;
    } else {
      const prefix = this.prefix;
      name = prefix === null ? this.localName : `${prefix}:${this.localName}`;
    }
    this.#tagName = name;
    this.#tagNameDocumentSerial = document._serial;
    return name;
  }

  get localName(): string {
    this.#localName ??= this[NODE_DOCUMENT]._localNameFor(this[NODE_ID], this._nativeNodeName);
    return this.#localName;
  }

  get namespaceURI(): string | null {
    if (Object.hasOwn(this, elementNamespaceURISymbol)) {
      const namespaceURI = (this as Record<symbol, unknown>)[elementNamespaceURISymbol];
      if (typeof namespaceURI === "string") {
        return namespaceURI;
      }
    }
    const recorded = this[RECORDED_NAMESPACE];
    if (recorded !== undefined) {
      return recorded;
    }
    return this[NODE_DOCUMENT]._namespaceFor(this[NODE_ID]);
  }

  get prefix(): string | null {
    return this[NODE_DOCUMENT]._prefixFor(this[NODE_ID]);
  }

  get shadowRoot(): ShadowRoot | null {
    const root = this.#rare?.shadowRoot ?? null;
    return root?.mode === "open" ? root : null;
  }

  attachShadow(init: ShadowRootInit): ShadowRoot {
    const registry = init.customElementRegistry;
    if (registry !== undefined) validateRegistry(this[NODE_DOCUMENT], registry);
    const mode = init.mode;
    if (mode !== "open" && mode !== "closed") {
      throw new TypeError('Shadow root mode must be "open" or "closed".');
    }
    // The DOM Standard's attach a shadow root: an element with a valid shadow host name,
    // unless its custom element definition disables shadow. The standard also requires the
    // HTML namespace; Chromium checks it only for custom element names (an SVG <div> can
    // be a host), which is followed here.
    const localName = this.localName;
    if (
      !shadowHostNames.has(localName) &&
      !(this.namespaceURI === HTML_NAMESPACE && isValidCustomElementName(localName))
    ) {
      throw new DOMException(
        "Failed to execute 'attachShadow' on 'Element': This element does not support attachShadow",
        "NotSupportedError"
      );
    }
    if (customElementsDefined()) {
      const definition = customElementDefinitionFor(this);
      if (definition?.disabledFeatures.includes("shadow")) {
        throw new DOMException(
          "Failed to execute 'attachShadow' on 'Element': attachShadow() is disabled by disabledFeatures static field.",
          "NotSupportedError"
        );
      }
    }
    const current = this.#rare?.shadowRoot ?? null;
    if (current) {
      // A declarative shadow root the element's own script hydrates: the DOM Standard's
      // attach a shadow root empties it and hands it back.
      if (current[SHADOW_DECLARATIVE] && current.mode === mode) {
        current[SHADOW_DECLARATIVE] = false;
        current.replaceChildren();
        return current;
      }
      throw new DOMException("Shadow root has already been attached.", "NotSupportedError");
    }
    const root = new ShadowRoot(
      this[NODE_DOCUMENT],
      this[NODE_DOCUMENT]._native.createDocumentFragment(),
      this,
      init,
      registry
    );
    this.#installShadowRoot(root, true);
    if (root.slotAssignment === "manual") {
      this[NODE_DOCUMENT]._native.setManualSlotAssignment(root._nativeId);
    }
    return root;
  }

  /** Wraps `rootId`, a shadow root the parser attached from `<template shadowrootmode>`. */
  _adoptDeclarativeShadowRoot(rootId: NodeId, init: ShadowRootInit): void {
    const root = new ShadowRoot(
      this[NODE_DOCUMENT],
      rootId,
      this,
      init,
      init.customElementRegistry
    );
    root[SHADOW_DECLARATIVE] = true;
    root[SHADOW_AVAILABLE_TO_INTERNALS] = true;
    this.#installShadowRoot(root, false);
  }

  #installShadowRoot(root: ShadowRoot, attachNative: boolean): void {
    this[NODE_DOCUMENT]._storeWrapper(root._nativeId, root);
    // Selectors run in the shadow tree see the host's attributes (:host(.a)).
    flushPendingElementInit(this);
    if (attachNative) {
      this[NODE_DOCUMENT]._native.attachShadowRoot(this[NODE_ID], root._nativeId);
    }
    this[NODE_DOCUMENT]._keepWithTree(this, root);
    noteShadowRootForStyle(root);
    (this.#rare ??= createElementRareData()).shadowRoot = root;
    Object.defineProperty(this, elementShadowRootSymbol, {
      configurable: true,
      value: root
    });
  }

  /** ElementInternals.shadowRoot: an open shadow root, or a declarative one in either mode. */
  _shadowRootForInternals(): ShadowRoot | null {
    const root = this.#rare?.shadowRoot ?? null;
    return root && (root.mode === "open" || root[SHADOW_AVAILABLE_TO_INTERNALS]) ? root : null;
  }

  override _isIsolated(): boolean {
    if (this.#rare !== null && this.#rare.shadowRoot !== null) {
      return false;
    }
    const isolated = this[NODE_DOCUMENT]._links.isIsolated(this[NODE_ID]);
    return isolated !== undefined ? isolated : nodeIsIsolated.call(this);
  }

  _hasDirtyStyle(): boolean {
    return this.#rare !== null && this.#rare.dirtyStyle;
  }

  _flushDirtyStyleIfNeeded(): void {
    if (this.#rare !== null && this.#rare.dirtyStyle) {
      this._flushDirtyStyle();
    }
  }

  _flushDirtyStyle(): void {
    const rare = this.#rare;
    if (rare === null || !rare.dirtyStyle) {
      return;
    }
    rare.dirtyStyle = false;
    const document = this[NODE_DOCUMENT];
    document._unnoteDirtyStyleElement(this, rare.dirtyStyleSlot);
    const init = this[PENDING_INIT];
    if (init !== null && init.hasDirtyStyle) {
      init.hasDirtyStyle = false;
      const cssText = rare.style?._materializePendingCssText();
      if (cssText !== undefined) {
        const index = init.attributeNames.indexOf("style");
        if (index !== -1) {
          init.attributeValues[index] = cssText;
        } else {
          init.attributeNames.push("style");
          init.attributeValues.push(cssText);
        }
      }
      return;
    }
    rare.style?._syncDirtyStyleToElement(unwrapNativeDocument(document._native), this[NODE_ID]);
  }

  _materializePendingStyleCssText(): string | null {
    const rare = this.#rare;
    if (rare === null) {
      return null;
    }
    if (rare.dirtyStyle) {
      rare.dirtyStyle = false;
      this[NODE_DOCUMENT]._unnoteDirtyStyleElement(this, rare.dirtyStyleSlot);
    }
    const style = rare.style;
    return style === null ? null : style._materializePendingCssText();
  }

  focus(options?: FocusOptions & { focusVisible?: boolean }): void {
    focusWithOptions(this, options);
  }

  blur(): void {
    blurElement(this);
  }

  get customElementRegistry(): CustomElementRegistry | null {
    return registryOf(this);
  }

  get innerHTML(): string {
    flushPendingElementInit(this);
    const document = this[NODE_DOCUMENT];
    if (document._hasDirtyStyles()) {
      document._flushDirtyStyles();
    }
    return document._native.serializeChildren(this[NODE_ID]);
  }

  set innerHTML(value: string) {
    const changes = this[NODE_DOCUMENT]._textareaSelectionSet
      ? textareaChildrenChanges(this, null, null, true)
      : null;
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#setInnerHTML(value));
    } else {
      this.#setInnerHTML(value);
    }
    if (changes !== null) {
      textareasChildrenChanged(changes);
    }
  }

  #setInnerHTML(value: string): void {
    const html = markupFromNullable(value);
    flushPendingElementInit(this);
    if (this[NODE_DOCUMENT]._hasDirtyStyles()) {
      this[NODE_DOCUMENT]._flushDirtyStyles();
    }
    blurRemovedFocusInChildren(this);
    // The parser takes the context's namespace from the store, except another namespace's
    // URI, which only the document keeps.
    const namespace = this[NODE_DOCUMENT]._fragmentContextNamespace(this[NODE_ID]);
    const hasObservers = hasMutationObservers(this[NODE_DOCUMENT]);
    const hasCustomElements = this[NODE_DOCUMENT]._hasCustomElementDefinitions();
    const connected = this.isConnected;
    const removedNodes = hasObservers ? this._childArray() : null;
    // The custom elements that leave, read from the store before the children go.
    const disconnected = hasCustomElements && connected ? customElementsBelow(this) : null;
    this[NODE_DOCUMENT]._native.setInnerHtml(this[NODE_ID], html, namespace);
    if (this[NODE_DOCUMENT]._hasScopedRegistries) associateParsedElements(this);
    if (namespace !== undefined) {
      this[NODE_DOCUMENT]._recordParsedOtherNamespaces(this[NODE_ID], namespace);
    }
    this[NODE_DOCUMENT]._bumpMutationVersion();
    const steps = this[NODE_DOCUMENT]._finishParsedInsertion(this[NODE_ID], null, null, html);
    if (disconnected !== null) {
      notifyCustomElementsDisconnected(disconnected);
    }
    if (hasCustomElements) {
      // The parsed elements are upgraded by reactions, not constructed when first
      // wrapped, as Chromium upgrades what its fragment parser creates.
      notifyCustomElementChildrenParsed(this, connected);
    }
    if (hasObservers) {
      const addedNodes = hasCustomElements
        ? this.#childrenWithoutConstruction()
        : this._childArray();
      notifyMutation({
        type: "childList",
        target: this,
        addedNodes,
        removedNodes: removedNodes!,
        attributeName: null,
        oldValue: null
      });
    }
    this[NODE_DOCUMENT]._runInsertionSteps(steps);
  }

  /** The children, wrapped without running custom element constructors. */
  #childrenWithoutConstruction(): Node[] {
    this[NODE_DOCUMENT]._customElementConstructionSuppressed++;
    try {
      return this._childArray();
    } finally {
      this[NODE_DOCUMENT]._customElementConstructionSuppressed--;
    }
  }

  getInnerHTML(options: { includeShadowRoots?: boolean } = {}): string {
    return options.includeShadowRoots
      ? serializeChildHTMLWithShadowRoots(this, options)
      : this.innerHTML;
  }

  /** Replaces the children with `html` parsed in this element's context, declarative shadow roots included. */
  setHTMLUnsafe(html: string): void {
    withCustomElementReactions(() =>
      this.replaceChildren(fragmentFromHtml(this[NODE_DOCUMENT], String(html), this[NODE_ID], true))
    );
  }

  getHTML(options: { serializableShadowRoots?: boolean; shadowRoots?: ShadowRoot[] } = {}): string {
    return options.serializableShadowRoots || (options.shadowRoots?.length ?? 0) > 0
      ? serializeChildHTMLWithShadowRoots(this, options)
      : this.innerHTML;
  }

  get outerHTML(): string {
    flushPendingElementInit(this);
    if (this.#rare !== null && this.#rare.dirtyStyle) {
      this._flushDirtyStyle();
    }
    const document = this[NODE_DOCUMENT];
    if (document._hasDirtyStyles()) {
      document._flushDirtyStyles();
    }
    return document._native.serializeNode(this[NODE_ID]);
  }

  set outerHTML(value: string) {
    const changes = this[NODE_DOCUMENT]._textareaSelectionSet
      ? textareaChildrenChanges(this.parentNode, null, this, false)
      : null;
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#setOuterHTML(value));
    } else {
      this.#setOuterHTML(value);
    }
    if (changes !== null) {
      textareasChildrenChanged(changes);
    }
  }

  #setOuterHTML(value: string): void {
    const html = markupFromNullable(value);
    flushPendingElementInit(this);
    const parentId = this[NODE_DOCUMENT]._native.parentNode(this[NODE_ID]);
    if (parentId == null) {
      return;
    }
    if (parentId === this[NODE_DOCUMENT]._nativeId) {
      throw new DOMException(
        "Failed to set the 'outerHTML' property on 'Element': This element's parent is of type '#document', which is not an element node.",
        "NoModificationAllowedError"
      );
    }
    // The replacement is parsed in the parent's context (a body element for a fragment).
    const namespace = this[NODE_DOCUMENT]._fragmentContextNamespace(parentId);
    blurRemovedFocus(this);
    if (
      !hasMutationObservers(this[NODE_DOCUMENT]) &&
      !this[NODE_DOCUMENT]._hasScopedRegistries &&
      !this[NODE_DOCUMENT]._hasCustomElementDefinitions()
    ) {
      // The replacement lands between these siblings.
      const previousSiblingId = this[NODE_DOCUMENT]._siblingId(
        this[NODE_ID],
        LINK_PREVIOUS_SIBLING
      );
      const nextSiblingId = this[NODE_DOCUMENT]._siblingId(this[NODE_ID], LINK_NEXT_SIBLING);
      if (this[NODE_DOCUMENT]._native.replaceWithHtmlFragment(this[NODE_ID], html, namespace)) {
        if (namespace !== undefined) {
          this[NODE_DOCUMENT]._recordParsedOtherNamespaces(parentId, namespace);
        }
        this[NODE_DOCUMENT]._bumpMutationVersion();
        this[NODE_DOCUMENT]._runInsertionSteps(
          this[NODE_DOCUMENT]._finishParsedInsertion(
            parentId,
            previousSiblingId,
            nextSiblingId,
            html
          )
        );
      }
      return;
    }
    const parent = this[NODE_DOCUMENT]._wrap(parentId);
    const fragment = fragmentFromHtml(this[NODE_DOCUMENT], html, parentId);
    parent._replaceChild(fragment, this);
  }

  get id(): string {
    return getAttributeOf(this, "id") ?? "";
  }

  set id(value: string) {
    setAttributeOf(this, "id", value);
  }

  get slot(): string {
    return getAttributeOf(this, "slot") ?? "";
  }

  set slot(value: string) {
    setAttributeOf(this, "slot", String(value));
  }

  get className(): string {
    return getAttributeOf(this, "class") ?? "";
  }

  set className(value: string) {
    setAttributeOf(this, "class", value);
  }

  get classList(): DOMTokenList {
    const rare = (this.#rare ??= createElementRareData());
    rare.classList ??= new DOMTokenList(this, "class");
    return rare.classList;
  }

  set classList(value: string | DOMTokenList) {
    this.className = String(value);
  }

  get role(): string | null {
    return getAttributeOf(this, "role");
  }

  set role(value: string | null) {
    if (value == null) {
      removeAttributeOf(this, "role");
      return;
    }
    setAttributeOf(this, "role", String(value));
  }

  // HTMLElement, SVGElement and MathMLElement take this getter (html-element.ts); a plain
  // Element has no dataset.
  get dataset(): DOMStringMap {
    const rare = (this.#rare ??= createElementRareData());
    rare.dataset ??= createDataset(this);
    return rare.dataset;
  }

  /** The element's part names, for ::part() (CSS Shadow Parts). */
  get part(): DOMTokenList {
    const rare = (this.#rare ??= createElementRareData());
    rare.part ??= new DOMTokenList(this, "part");
    return rare.part;
  }

  set part(value: string | DOMTokenList) {
    setAttributeOf(this, "part", String(value));
  }

  get style(): CSSStyleDeclaration {
    const rare = (this.#rare ??= createElementRareData());
    if (rare.style === null) {
      const pendingStyle =
        this[PENDING_INIT] !== null ? pendingElementAttribute(this, "style") : undefined;
      let initial: string;
      if (pendingStyle !== undefined) {
        initial = pendingStyle;
      } else {
        const flags = this[NODE_DOCUMENT]._links.flags(this[NODE_ID]);
        initial =
          flags === undefined || (flags & FLAG_HAS_STYLE_ATTR) !== 0
            ? (getAttributeOf(this, "style") ?? "")
            : "";
      }
      rare.style = new CSSStyleDeclaration(initial, this);
    }
    return rare.style;
  }

  set style(value: string | CSSStyleDeclaration) {
    const cssText = value == null ? "" : String(value);
    this.style.cssText = cssText;
    if (cssText === "") {
      setAttributeOf(this, "style", "");
    }
  }

  /**
   * The element's effective zoom with layout (the product of its and its ancestors' `zoom`
   * over the page zoom, here 1); 1 without layout or for an element that generates no box,
   * as Chromium reports for one without a computed style.
   */
  get currentCSSZoom(): number {
    return layoutBoxOf(this)?.zoom ?? 1;
  }

  // The root element's client area is the viewport, excluding scrollbars,
  // which a headless window does not draw. With layout, client*, offset* and scroll*
  // are in the element's own CSS px: layout's zoomed px over its effective zoom.
  get clientWidth(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return cssomClientSize(this, box, "width");
    }
    const viewport = this.#viewportWindow();
    return viewport ? viewport._viewportWidth : 0;
  }

  get clientHeight(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return cssomClientSize(this, box, "height");
    }
    const viewport = this.#viewportWindow();
    return viewport ? viewport._viewportHeight : 0;
  }

  // Without native layout, the root element's client area is still the
  // viewport.
  #viewportWindow(): Window | null {
    const document = this[NODE_DOCUMENT];
    return document.documentElement === this && document._isShownInWindow()
      ? document._associatedWindow
      : null;
  }

  get clientLeft(): number {
    const box = layoutBoxOf(this);
    return box && !isInlineBox(this) ? cssomPx(box.borderLeft, box) : 0;
  }

  get clientTop(): number {
    const box = layoutBoxOf(this);
    return box && !isInlineBox(this) ? cssomPx(box.borderTop, box) : 0;
  }

  get scrollWidth(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return cssomScrollSize(this, box, "width");
    }
    return this.clientWidth;
  }

  get scrollHeight(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return cssomScrollSize(this, box, "height");
    }
    return this.clientHeight;
  }

  // Offsets are kept in layout's zoomed px (whole px) and reported in the element's own
  // CSS px, as floats under zoom (Chromium's float scroll offsets over the zoom).
  get scrollLeft(): number {
    this.#reclampScroll();
    const scrollLeft = this.#rare?.scrollLeft ?? 0;
    return scrollLeft === 0 || this.#hiddenScroller()
      ? 0
      : unzoomScroll(scrollLeft, scrollZoom(this));
  }

  /**
   * Whether layout gives the element no box (`display: none`), so its scroll offsets read 0
   * while it keeps them for when it is laid out again, as Chromium does.
   */
  #hiddenScroller(): boolean {
    return layoutBoxOf(this) === null;
  }

  /**
   * Keeps the stored offsets within the scroll range as content changes size, as Chromium
   * clamps them after layout (firing scroll when that moves them).
   */
  #reclampScroll(): void {
    const rare = this.#rare;
    if (
      rare === null ||
      (rare.scrollLeft === 0 && rare.scrollTop === 0) ||
      !nativeScrolling(this) ||
      isScrollAnimating(this) ||
      // Boxless elements keep their offsets, which Chromium restores when they are laid out.
      layoutBoxOf(this) == null
    ) {
      return;
    }
    const snapped = resnapAfterStyleChange(this, rare.scrollLeft, rare.scrollTop);
    const x = clampScroll(this, snapped?.[0] ?? rare.scrollLeft, "width");
    const y = clampScroll(this, snapped?.[1] ?? rare.scrollTop, "height");
    if (x !== rare.scrollLeft || y !== rare.scrollTop) {
      rare.scrollLeft = x;
      rare.scrollTop = y;
      pushScrollOffset(this, x, y);
      noteScrollOffset(this, x !== 0 || y !== 0);
      noteScrolled(this);
    }
  }

  set scrollLeft(value: number) {
    if (nativeScrolling(this)) {
      scrollElement(this, normalizeScrollValue(value) * scrollZoom(this), undefined, "auto");
      return;
    }
    const rare = (this.#rare ??= createElementRareData());
    rare.scrollLeft = clampScroll(this, normalizeScrollValue(value) * scrollZoom(this), "width");
    pushScrollOffset(this, rare.scrollLeft, rare.scrollTop);
    notifyIntersectionObservers();
  }

  get scrollTop(): number {
    this.#reclampScroll();
    const scrollTop = this.#rare?.scrollTop ?? 0;
    return scrollTop === 0 || this.#hiddenScroller()
      ? 0
      : unzoomScroll(scrollTop, scrollZoom(this));
  }

  set scrollTop(value: number) {
    if (nativeScrolling(this)) {
      scrollElement(this, undefined, normalizeScrollValue(value) * scrollZoom(this), "auto");
      return;
    }
    const rare = (this.#rare ??= createElementRareData());
    rare.scrollTop = clampScroll(this, normalizeScrollValue(value) * scrollZoom(this), "height");
    pushScrollOffset(this, rare.scrollLeft, rare.scrollTop);
    notifyIntersectionObservers();
  }

  /** The scroll offset, for the runtime's own use (not through page-replaceable accessors). */
  _scrollPosition(): [number, number] {
    this.#reclampScroll();
    const rare = this.#rare;
    return rare === null ? [0, 0] : [rare.scrollLeft, rare.scrollTop];
  }

  /** Moves the scroll offset (clamped) without events or snapping; true when it changed. */
  _setScrollOffset(left: number, top: number): boolean {
    const currentLeft = this.#rare?.scrollLeft ?? 0;
    const currentTop = this.#rare?.scrollTop ?? 0;
    const x = Number.isFinite(left) ? clampScroll(this, left, "width") : currentLeft;
    const y = Number.isFinite(top) ? clampScroll(this, top, "height") : currentTop;
    if (x === currentLeft && y === currentTop) {
      return false;
    }
    const rare = (this.#rare ??= createElementRareData());
    rare.scrollLeft = x;
    rare.scrollTop = y;
    pushScrollOffset(this, x, y);
    noteScrollOffset(this, x !== 0 || y !== 0);
    notifyIntersectionObservers();
    return true;
  }

  /** Drops the scroll offset as the element leaves the tree (resetRemovedScrollOffsets). */
  _resetScrollOffset(): void {
    const rare = this.#rare;
    if (rare !== null) {
      rare.scrollLeft = 0;
      rare.scrollTop = 0;
    }
    pushScrollOffset(this, 0, 0);
    noteScrollOffset(this, false);
  }

  /** The slot this element is assigned to in an open shadow tree, or null. */
  get assignedSlot(): HTMLSlotElement | null {
    return assignedSlotFor(this, true);
  }

  animate(
    keyframes: Parameters<typeof animateElement>[1],
    options?: Parameters<typeof animateElement>[2]
  ): Animation {
    return animateElement(this, keyframes, options);
  }

  getAnimations(options?: { subtree?: boolean }): Animation[] {
    const document = this.ownerDocument;
    if (!document) {
      return [];
    }
    const subtree = Boolean(options?.subtree);
    // An element's own animations leave out those of its pseudo-elements, and its
    // subtree's include a ::before or ::after only while it is generated (Chromium).
    return animationsOf(document, (target, pseudoElement) =>
      subtree
        ? this.contains(target as unknown as Node) &&
          (pseudoElement === null ||
            !/^::?(before|after)$/i.test(pseudoElement) ||
            !["none", "normal", ""].includes(
              computedStyleFor(target as unknown as Element, pseudoElement).content
            ))
        : target === this && pseudoElement === null
    );
  }

  getBoundingClientRect(): DOMRect {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      if (box === null) {
        // Elements inside an <svg> have no CSS box; their geometry comes from SVG.
        const svg = svgClientRect(this);
        return svg ? svgBoxRect(svg) : new DOMRect(0, 0, 0, 0);
      }
      const scroll = ancestorScrollOffset(this, box);
      const [left, top, right, bottom] = box.transformed;
      // Chromium's rect is floats: its size is the float difference of the edges.
      return new DOMRect(
        left - scroll.x,
        top - scroll.y,
        Math.fround(right - left),
        Math.fround(bottom - top)
      );
    }
    // Layout off: all geometry is zero, as in jsdom (docs/design/architecture.md).
    return new DOMRect(0, 0, 0, 0);
  }

  /**
   * CSSOM View's checkVisibility(): false without a box (not connected, display: none on
   * it or a flat-tree ancestor, display: contents) or under content-visibility: hidden,
   * and, when asked, for opacity: 0 on it or an ancestor or a visibility other than
   * visible.
   */
  checkVisibility(options?: {
    checkOpacity?: boolean;
    checkVisibilityCSS?: boolean;
    opacityProperty?: boolean;
    visibilityProperty?: boolean;
    contentVisibilityAuto?: boolean;
  }): boolean {
    if (!this.isConnected) {
      return false;
    }
    const box = layoutBoxOf(this);
    if (box === null && !svgClientRect(this)) {
      return false;
    }
    const checkOpacity = Boolean(options?.checkOpacity || options?.opacityProperty);
    const checkVisibilityCSS = Boolean(options?.checkVisibilityCSS || options?.visibilityProperty);
    if (box === undefined && sheetlessCheckVisibility(this, checkOpacity) === true) {
      return true;
    }
    const own = computedStyleFor(this);
    // Stylo walks the flat tree itself, in one call.
    const visible = styloCheckVisibility(
      own,
      (box === undefined ? 1 : 0) | (checkOpacity ? 2 : 0) | (checkVisibilityCSS ? 4 : 0)
    );
    if (visible !== null) {
      return visible;
    }
    if (box === undefined && own.display === "contents") {
      return false;
    }
    for (let element: Element | null = this; element; element = flatParent(element)) {
      const style = element === this ? own : computedStyleFor(element);
      if (box === undefined && style.display === "none") {
        return false;
      }
      if (element !== this && hidesContents(style)) {
        return false;
      }
      if (checkOpacity && style.opacity === "0") {
        return false;
      }
    }
    if (checkVisibilityCSS) {
      return own.visibility !== "hidden" && own.visibility !== "collapse";
    }
    return true;
  }

  getClientRects(): DOMRectList {
    const fragments = layoutFragmentsOf(this);
    if (fragments !== undefined) {
      const box = layoutBoxOf(this);
      if (!box) {
        const svg = svgClientRect(this);
        return new DOMRectList(ILLEGAL_CONSTRUCTOR_SYMBOL, svg ? [svgBoxRect(svg)] : []);
      }
      const scroll = ancestorScrollOffset(this, box);
      const rects: DOMRect[] = [];
      for (let i = 0; i + 3 < fragments.length; i += 4) {
        rects.push(
          new DOMRect(
            fragments[i] - scroll.x,
            fragments[i + 1] - scroll.y,
            fragments[i + 2] - fragments[i],
            fragments[i + 3] - fragments[i + 1]
          )
        );
      }
      return new DOMRectList(ILLEGAL_CONSTRUCTOR_SYMBOL, rects);
    }
    if (this.ownerDocument && this.isConnected && elementDisplay(this) !== "none") {
      return new DOMRectList(ILLEGAL_CONSTRUCTOR_SYMBOL, [this.getBoundingClientRect()]);
    }
    return new DOMRectList(ILLEGAL_CONSTRUCTOR_SYMBOL);
  }

  setAttribute(name: string, value: string): void {
    if (arguments.length < 2) {
      requireArguments(arguments.length, 2, "setAttribute", "Element");
    }
    // From setAttributeNS(): the name matches only as written, so "OPEN" isn't `open`. The
    // reads below consume the flag, so it is taken here.
    const exact = exactAttributeName;
    if (
      (name === "type" ||
        (!exact &&
          name?.length === 4 &&
          (String(name).charCodeAt(0) | 32) === 116 &&
          asciiLowercase(name) === "type")) &&
      this instanceof HTMLInputElement
    ) {
      const previousType = canonicalInputType(this);
      this.#setAttribute(name, value);
      applyInputTypeChange(this, previousType);
      return;
    }
    if (
      (name === "popover" ||
        (!exact &&
          name?.length === 7 &&
          (String(name).charCodeAt(0) | 32) === 112 &&
          asciiLowercase(name) === "popover")) &&
      this instanceof HTMLElement
    ) {
      const oldValue = getAttributeOf(this, "popover");
      this.#setAttribute(name, value);
      popoverAttributeChanged(this, oldValue);
      return;
    }
    if (
      (name === "open" ||
        (!exact &&
          name?.length === 4 &&
          (String(name).charCodeAt(0) | 32) === 111 &&
          asciiLowercase(name) === "open")) &&
      this instanceof HTMLDetailsElement
    ) {
      const wasOpen = hasAttributeOf(this, "open");
      this.#setAttribute(name, value);
      // In an XML document setAttribute("OPEN") leaves `open` as it was.
      if (!wasOpen && hasAttributeOf(this, "open")) {
        queueDetailsToggleEvent(this, "closed", "open");
        detailsOpened(this);
      }
      return;
    }
    if (
      (name === "name" ||
        (!exact &&
          name?.length === 4 &&
          (String(name).charCodeAt(0) | 32) === 110 &&
          asciiLowercase(name) === "name")) &&
      this instanceof HTMLDetailsElement
    ) {
      this.#setAttribute(name, value);
      closeDetailsIfGroupIsOpen(this);
      return;
    }
    this.#setAttribute(name, value);
    if (
      (name === "disabled" ||
        (!exact &&
          name?.length === 8 &&
          (String(name).charCodeAt(0) | 32) === 100 &&
          asciiLowercase(name) === "disabled")) &&
      this instanceof HTMLFieldSetElement
    ) {
      blurFocusInDisabledFieldset(this);
    } else if (this[NODE_DOCUMENT]._activeElementRaw() === this) {
      const len = typeof name === "string" ? name.length : -1;
      if (len === 6 || len === 8 || len === 15 || len === -1) {
        blurAfterFocusAttributeChange(this, exact ? name : asciiLowercase(String(name)), false);
      }
    }
  }

  #setAttribute(name: string, value: string): void {
    if (runtimeStats.enabled) {
      recordOperation("setAttribute");
    }
    let normalizedName: string;
    let knownLowercase = false;
    let meta =
      typeof name === "string" && !exactAttributeName
        ? (validLowercaseAttributeNames.get(name) ?? 0)
        : 0;
    if (meta !== 0) {
      normalizedName = name;
      knownLowercase = true;
    } else {
      validateAttributeName(name, "setAttribute", "Element");
      normalizedName = this.#normalizeAttributeName(name);
      if (
        typeof name === "string" &&
        normalizedName === name &&
        lowercaseAttributeNames.has(name) &&
        !nonAsciiPattern.test(name)
      ) {
        meta = cacheValidLowercaseAttributeName(name);
        knownLowercase = true;
      }
    }
    const specialSet = meta === 0 || (meta & ATTR_META_SPECIAL_SET) !== 0;
    const shouldSyncFormNames =
      specialSet &&
      (normalizedName === "id" || normalizedName === "name") &&
      isFormAssociatedElement(this);
    const stringValue = toDOMString(value);
    if (
      specialSet &&
      normalizedName === "sandbox" &&
      this instanceof HTMLElement &&
      this.localName === "iframe"
    ) {
      reportInvalidIframeSandboxFlags(this, stringValue);
    }
    const windowNameFromAttribute =
      specialSet && normalizedName === "name" && exposesWindowName(this);
    const shouldSyncWindowName =
      specialSet && (normalizedName === "id" || windowNameFromAttribute) && stringValue !== "";
    const document = this[NODE_DOCUMENT];
    const hasObservers = hasAttributeMutationObservers(document);
    const hasCustomElements = document._hasCustomElementDefinitions();
    // Only an observed attribute of a custom element (or `disabled`) enqueues a reaction,
    // which needs the old value; the definition is on the element, so no lookup by name.
    const customElementReacts =
      hasCustomElements && customElementReactsToAttribute(this, normalizedName);
    if (
      (hasAnyStoredAttributeNodes || (specialSet && normalizedName.charCodeAt(0) === 120)) &&
      !suppressedAttributeNodeSync.has(this)
    ) {
      const inferredNamespace = inferredAttributeNamespace(normalizedName);
      if (inferredNamespace !== null || elementAttributeNodes.has(this)) {
        setStoredAttributeNode(this, normalizedName, inferredNamespace, stringValue);
      }
    }
    const needsChangeStep =
      meta === 0 ||
      (meta & ATTR_META_HAS_CHANGE_STEP) !== 0 ||
      ((meta & ATTR_META_IS_ARIA) !== 0 && hasAnyAriaReferenceStates);
    // An element without a parent, children or shadow root defers its init, as no selector
    // run from another node reaches it; one with a pending init has none of them. The reads
    // come from the tree-link mirror, without a napi call when it answers. Observers of
    // other nodes can't see a parentless element, so it defers with them too.
    const id = this[NODE_ID];
    const hasPending = this[PENDING_INIT] !== null;
    const isIsolated =
      hasPending ||
      ((this.#rare === null || this.#rare.shadowRoot === null) &&
        (document._links.isIsolated(id) ?? nodeIsIsolated.call(this)));
    const deferred =
      !hasCustomElements && isIsolated && !(hasObservers && mayObserveParentlessNode(this));
    if (!deferred && (hasObservers || customElementReacts)) {
      this.#setAttributeObserved(
        document,
        id,
        normalizedName,
        stringValue,
        knownLowercase,
        specialSet,
        needsChangeStep,
        shouldSyncWindowName,
        windowNameFromAttribute,
        shouldSyncFormNames,
        hasPending,
        hasObservers,
        customElementReacts
      );
      return;
    }
    if (deferred) {
      if (specialSet && normalizedName === "style" && this.#rare?.dirtyStyle) {
        this.#rare.dirtyStyle = false;
        document._unnoteDirtyStyleElement(this, this.#rare.dirtyStyleSlot);
      }
      setPendingElementAttribute(this, normalizedName, stringValue);
      if (specialSet && normalizedName === "style") {
        this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
      }
      // A deferred element has no parent, so it is not rendered and asking costs a napi call.
      document._bumpMutationVersion(false, false);
      if (needsChangeStep) {
        runAttributeChangeSteps(this, normalizedName);
      }
      return;
    }
    if (hasPending) {
      flushPendingElementInit(this);
    }
    if (specialSet && normalizedName === "style" && this.#rare?.dirtyStyle) {
      this._flushDirtyStyle();
    }
    const changed = document._native.setAttribute(id, normalizedName, stringValue);
    if (changed !== false) {
      if (specialSet && normalizedName === "style") {
        this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
      }
      const styleRelevant =
        (meta & ATTR_META_DATA_OR_ARIA) !== 0
          ? hasSelectorAttributeName(normalizedName)
          : styleRelevantAttribute(normalizedName, this, knownLowercase);
      const connected = styleRelevant || shouldSyncWindowName ? this.isConnected : false;
      // An element without a parent (one with children, which doesn't defer) isn't rendered;
      // the mirror says so without the napi call behind getRootNode().
      document._bumpMutationVersion(
        styleRelevant &&
          (connected || (this._parentId() !== null && document._isRenderedForStyle(this))),
        false
      );
      if (needsChangeStep) {
        runAttributeChangeSteps(this, normalizedName);
      }
      if (shouldSyncWindowName && connected) {
        document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
      }
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this as unknown as HTMLElement);
      }
    } else {
      // An unchanged write still clears explicit ARIA element references, restarts img
      // loading, and restores window/form named properties if a shadowing expando was deleted.
      if (needsChangeStep) {
        runAttributeChangeSteps(this, normalizedName);
      }
      if (shouldSyncWindowName && this.isConnected) {
        document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
      }
      if (shouldSyncFormNames) {
        document._bumpMutationVersion(false, false);
        syncAssociatedFormNamedProperties(this as unknown as HTMLElement);
      }
    }
  }

  #setAttributeObserved(
    document: Document,
    id: NodeId,
    normalizedName: string,
    stringValue: string,
    knownLowercase: boolean,
    specialSet: boolean,
    needsChangeStep: boolean,
    shouldSyncWindowName: boolean,
    windowNameFromAttribute: boolean,
    shouldSyncFormNames: boolean,
    hasPending: boolean,
    hasObservers: boolean,
    customElementReacts: boolean
  ): void {
    if (hasPending) {
      flushPendingElementInit(this);
    }
    if (specialSet && normalizedName === "style" && this.#rare?.dirtyStyle) {
      this._flushDirtyStyle();
    }
    // Read the old value only for a custom element callback or an observer
    // that asked for it; decide which observers are interested before the
    // change, as the DOM queues their records.
    const mutationPlan = hasObservers ? planAttributeMutation(this, normalizedName) : null;
    const oldValue =
      customElementReacts || mutationPlan?.needsOldValue
        ? getAttributeOf(this, normalizedName)
        : null;
    const changed = document._native.setAttribute(id, normalizedName, stringValue);
    if (changed !== false) {
      if (specialSet && normalizedName === "style") {
        this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
      }
      document._bumpMutationVersion(
        styleRelevantAttribute(normalizedName, this, knownLowercase) &&
          document._isRenderedForStyle(this),
        false
      );
      if (needsChangeStep) {
        runAttributeChangeSteps(this, normalizedName);
      }
      if (shouldSyncWindowName && this.isConnected) {
        document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
      }
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this as unknown as HTMLElement);
      }
    } else {
      if (needsChangeStep) {
        runAttributeChangeSteps(this, normalizedName);
      }
      if (shouldSyncWindowName && this.isConnected) {
        document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
      }
      if (shouldSyncFormNames) {
        document._bumpMutationVersion(false, false);
        syncAssociatedFormNamedProperties(this as unknown as HTMLElement);
      }
    }
    if (customElementReacts) {
      notifyCustomElementAttributeChanged(this, normalizedName, oldValue, stringValue);
    }
    if (mutationPlan) {
      deliverAttributeMutation(mutationPlan, this, normalizedName, oldValue);
    }
  }

  getAttribute(name: string): string | null {
    if (arguments.length === 0) {
      requireArguments(0, 1, "getAttribute", "Element");
    }
    if (typeof name === "string" && !exactAttributeName) {
      const meta = validLowercaseAttributeNames.get(name);
      if (meta !== undefined) {
        if (this[PENDING_INIT] !== null) {
          const pendingValue = pendingElementAttribute(this, name);
          if (pendingValue !== undefined) {
            return pendingValue;
          }
        }
        if (name === "style" && this.#rare?.dirtyStyle) {
          this._flushDirtyStyle();
        }
        const document = this[NODE_DOCUMENT];
        const id = this[NODE_ID];
        const flags = document._links.flags(id);
        if (flags !== undefined && (flags & ((meta & ATTR_BLOOM_SHIFTED_MASK) << 8)) === 0) {
          return null;
        }
        return document._native.getAttribute(id, name);
      }
    }
    const normalizedName = this.#normalizeAttributeName(name);
    if (this[PENDING_INIT] !== null) {
      const pendingValue = pendingElementAttribute(this, normalizedName);
      if (pendingValue !== undefined) {
        return pendingValue;
      }
    }
    if (normalizedName === "style" && this.#rare?.dirtyStyle) {
      this._flushDirtyStyle();
    }
    return this[NODE_DOCUMENT]._native.getAttribute(this[NODE_ID], normalizedName);
  }

  /**
   * Deferred / fused inline-style write for `CSSStyleDeclaration.#setProperty`: avoids
   * serializing `cssText` on every sequential write for both isolated (`PENDING_INIT`) and
   * connected/parentless elements, flushing lazily on style reads, serialization, or Stylo.
   * Returns -1 to fall back to `setPropertyCssText`, 0 if invalid/unchanged, 1 if written.
   */
  _setInlineStyleProperty(
    stylo: {
      setProperty(name: string, value: string, important: boolean): number;
      setPropertyOnElement?(
        document: unknown,
        elementId: number,
        name: string,
        value: string,
        important: boolean
      ): number;
      setPropertyDeferred?(
        document: unknown,
        elementId: number,
        name: string,
        value: string,
        important: boolean
      ): number;
    },
    property: string,
    text: string,
    important: boolean
  ): number {
    const document = this[NODE_DOCUMENT];
    if (
      (hasAnyStoredAttributeNodes && elementAttributeNodes.has(this)) ||
      (document._hasCustomElementDefinitions() && customElementReactsToAttribute(this, "style"))
    ) {
      if (this.#rare?.dirtyStyle) {
        this._flushDirtyStyle();
      }
      return -1;
    }
    const hasObservers = hasAttributeMutationObservers(document);
    const id = this[NODE_ID];
    const hasPending = this[PENDING_INIT] !== null;
    const isIsolated =
      hasPending ||
      ((this.#rare === null || this.#rare.shadowRoot === null) &&
        (document._links.isIsolated(id) ?? nodeIsIsolated.call(this)));
    if (
      isIsolated &&
      !document._hasCustomElementDefinitions() &&
      !(hasObservers && mayObserveParentlessNode(this))
    ) {
      const result = stylo.setProperty(property, text, important);
      if (result !== 1) {
        return 0;
      }
      if (runtimeStats.enabled) {
        recordOperation("setAttribute");
      }
      noteInlineAnimationProperty(document, property, text);
      markPendingElementStyleDirty(this);
      (this.#rare ??= createElementRareData()).dirtyStyle = true;
      document._bumpMutationVersion(false, false);
      runAttributeChangeSteps(this, "style");
      return 1;
    }
    if (hasPending) {
      if (this.#rare?.dirtyStyle) {
        this._flushDirtyStyle();
      }
      return -1;
    }
    const mutationPlan = hasObservers ? planAttributeMutation(this, "style") : null;
    if (mutationPlan?.needsOldValue) {
      if (this.#rare?.dirtyStyle) {
        this._flushDirtyStyle();
      }
      return -1;
    }
    if (typeof stylo.setPropertyDeferred === "function") {
      const parentId = document._links.read(id, LINK_PARENT);
      const connected = parentId === null ? false : this.isConnected;
      if (connected || parentId === null) {
        // Before the write, so a document never styled gets a style to transition from.
        noteInlineAnimationProperty(document, property, text);
        const result = stylo.setPropertyDeferred(
          unwrapNativeDocument(document._native),
          id,
          property,
          text,
          important
        );
        if (result === 0) {
          return 0;
        }
        if (runtimeStats.enabled) {
          recordNativeCall("setAttribute");
          recordOperation("setAttribute");
        }
        if (result === 2 && !document._mayAnimate) {
          noteMayAnimate(document);
        }
        const rare = (this.#rare ??= createElementRareData());
        if (!rare.dirtyStyle) {
          rare.dirtyStyle = true;
          rare.dirtyStyleSlot = document._noteDirtyStyleElement(this);
        }
        document._bumpMutationVersion(connected, false);
        runAttributeChangeSteps(this, "style");
        if (mutationPlan) {
          deliverAttributeMutation(mutationPlan, this, "style", null);
        }
        return 1;
      }
    }
    if (mutationPlan || typeof stylo.setPropertyOnElement !== "function") {
      if (this.#rare?.dirtyStyle) {
        this._flushDirtyStyle();
      }
      return -1;
    }
    noteInlineAnimationProperty(document, property, text);
    const result = stylo.setPropertyOnElement(
      unwrapNativeDocument(document._native),
      id,
      property,
      text,
      important
    );
    if (result === 0) {
      return 0;
    }
    if (this.#rare?.dirtyStyle) {
      this.#rare.dirtyStyle = false;
      document._unnoteDirtyStyleElement(this, this.#rare.dirtyStyleSlot);
    }
    if (runtimeStats.enabled) {
      recordNativeCall("setAttribute");
      recordOperation("setAttribute");
    }
    if (result === 2 && !document._mayAnimate) {
      noteMayAnimate(document);
    }
    const connected = this.isConnected;
    document._bumpMutationVersion(
      connected || (this._parentId() !== null && document._isRenderedForStyle(this)),
      false
    );
    runAttributeChangeSteps(this, "style");
    return 1;
  }

  /**
   * Deferred inline-style removal for `CSSStyleDeclaration.#removeProperty`.
   * Returns `undefined` to fall back, `null` when absent/unchanged, or the removed string.
   */
  _removeInlineStyleProperty(
    stylo: {
      removePropertyIfPresent?(name: string): string | null;
      removePropertyDeferred?(document: unknown, elementId: number, name: string): string | null;
    },
    property: string
  ): string | null | undefined {
    const document = this[NODE_DOCUMENT];
    if (
      (hasAnyStoredAttributeNodes && elementAttributeNodes.has(this)) ||
      (document._hasCustomElementDefinitions() && customElementReactsToAttribute(this, "style"))
    ) {
      if (this.#rare?.dirtyStyle) {
        this._flushDirtyStyle();
      }
      return undefined;
    }
    const hasObservers = hasAttributeMutationObservers(document);
    const id = this[NODE_ID];
    const hasPending = this[PENDING_INIT] !== null;
    const isIsolated =
      hasPending ||
      ((this.#rare === null || this.#rare.shadowRoot === null) &&
        (document._links.isIsolated(id) ?? nodeIsIsolated.call(this)));
    if (
      isIsolated &&
      !document._hasCustomElementDefinitions() &&
      !(hasObservers && mayObserveParentlessNode(this)) &&
      typeof stylo.removePropertyIfPresent === "function"
    ) {
      const removed = stylo.removePropertyIfPresent(property);
      if (removed === null) {
        return null;
      }
      if (runtimeStats.enabled) {
        recordOperation("setAttribute");
      }
      markPendingElementStyleDirty(this);
      (this.#rare ??= createElementRareData()).dirtyStyle = true;
      document._bumpMutationVersion(false, false);
      runAttributeChangeSteps(this, "style");
      return removed;
    }
    if (hasPending || typeof stylo.removePropertyDeferred !== "function") {
      if (this.#rare?.dirtyStyle) {
        this._flushDirtyStyle();
      }
      return undefined;
    }
    const mutationPlan = hasObservers ? planAttributeMutation(this, "style") : null;
    if (mutationPlan?.needsOldValue) {
      if (this.#rare?.dirtyStyle) {
        this._flushDirtyStyle();
      }
      return undefined;
    }
    const parentId = document._links.read(id, LINK_PARENT);
    const connected = parentId === null ? false : this.isConnected;
    if (!connected && parentId !== null) {
      if (this.#rare?.dirtyStyle) {
        this._flushDirtyStyle();
      }
      return undefined;
    }
    const removed = stylo.removePropertyDeferred(
      unwrapNativeDocument(document._native),
      id,
      property
    );
    if (removed === null) {
      return null;
    }
    if (runtimeStats.enabled) {
      recordNativeCall("setAttribute");
      recordOperation("setAttribute");
    }
    const rare = (this.#rare ??= createElementRareData());
    if (!rare.dirtyStyle) {
      rare.dirtyStyle = true;
      rare.dirtyStyleSlot = document._noteDirtyStyleElement(this);
    }
    document._bumpMutationVersion(connected, false);
    runAttributeChangeSteps(this, "style");
    if (mutationPlan) {
      deliverAttributeMutation(mutationPlan, this, "style", null);
    }
    return removed;
  }

  /** Whether the element has a `"style"` attribute, without counting as script reading it. */
  _hasStyleAttributeUnobserved(): boolean {
    const init = this[PENDING_INIT];
    if (init !== null && init.attributeNames.indexOf("style") !== -1) {
      return true;
    }
    return storeHasStyleAttribute(this);
  }

  /**
   * After an inline style write created the `"style"` attribute through `setAttribute`:
   * keeps it last until script reads it, as Chromium adds it only then.
   */
  _noteStyleAttributeCreatedByDeclaration(): void {
    const init = this[PENDING_INIT];
    if (init !== null && init.attributeNames.indexOf("style") !== -1) {
      notePendingElementStyleUnsynced(this);
    } else {
      this[NODE_DOCUMENT]._native.noteStyleAttributeUnsynced(this[NODE_ID]);
    }
  }

  /**
   * Fast path for `CSSStyleDeclaration.#syncText`: writes the already-serialized `"style"`
   * attribute directly without re-validating the name, checking form/window names, or
   * syncing back into `this.#rare.style`.
   */
  _setStyleAttributeFromDeclaration(cssText: string): void {
    const document = this[NODE_DOCUMENT];
    if (this.#rare?.dirtyStyle) {
      this.#rare.dirtyStyle = false;
      document._unnoteDirtyStyleElement(this, this.#rare.dirtyStyleSlot);
    }
    if (runtimeStats.enabled) {
      recordOperation("setAttribute");
    }
    if (!document._mayAnimate && inlineStyleMayAnimate(cssText)) {
      document._noteAnimationText(cssText);
    }
    const hasObservers = hasMutationObservers(document);
    const hasCustomElements = document._hasCustomElementDefinitions();
    const customElementReacts = hasCustomElements && customElementReactsToAttribute(this, "style");
    if (!suppressedAttributeNodeSync.has(this) && elementAttributeNodes.has(this)) {
      setStoredAttributeNode(this, "style", null, cssText);
    }
    const deferred =
      !hasCustomElements &&
      (this[PENDING_INIT] !== null || this._isIsolated()) &&
      !(hasObservers && mayObserveParentlessNode(this));
    if (deferred) {
      setPendingElementStyleFromDeclaration(this, cssText);
      document._bumpMutationVersion(false, false);
      runAttributeChangeSteps(this, "style");
      return;
    }
    if (!hasObservers && !customElementReacts) {
      flushPendingElementInit(this);
      document._native.setStyleAttributeFromDeclaration(this[NODE_ID], cssText);
      const connected = this.isConnected;
      document._bumpMutationVersion(
        connected || (this._parentId() !== null && document._isRenderedForStyle(this)),
        false
      );
      runAttributeChangeSteps(this, "style");
      return;
    }
    flushPendingElementInit(this);
    const mutationPlan = hasObservers ? planAttributeMutation(this, "style") : null;
    const oldValue =
      customElementReacts || mutationPlan?.needsOldValue ? getAttributeOf(this, "style") : null;
    document._native.setStyleAttributeFromDeclaration(this[NODE_ID], cssText);
    document._bumpMutationVersion(document._isRenderedForStyle(this), false);
    runAttributeChangeSteps(this, "style");
    if (customElementReacts) {
      notifyCustomElementAttributeChanged(this, "style", oldValue, cssText);
    }
    if (mutationPlan) {
      deliverAttributeMutation(mutationPlan, this, "style", oldValue);
    }
  }

  #syncStyleObjectFromAttribute(name: string, value: string | null): void {
    if (name !== "style") {
      return;
    }
    const cssText = value ?? "";
    // Before the mutation's style change is noted: an inline transition starts with it.
    if (!this[NODE_DOCUMENT]._mayAnimate && inlineStyleMayAnimate(cssText)) {
      this[NODE_DOCUMENT]._noteAnimationText(cssText);
    }
    const style = this.#rare?.style ?? null;
    if (style !== null && style.cssText !== cssText) {
      style._setCssTextFromAttribute(cssText);
    }
  }

  getAttributeNS(namespaceURI: string | null, localName: string): string | null {
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    if (normalizedNamespace !== null) {
      recordParsedAttributeNamespaces(this);
    }
    // The *NS methods match the local name exactly, without HTML's lowercasing.
    const normalizedLocalName = String(localName);
    const stored = storedAttributeNode(this, normalizedNamespace, normalizedLocalName);
    if (stored) {
      return stored[attrValueSymbol];
    }
    if (normalizedNamespace !== null) {
      return null;
    }
    // The store keys attributes by qualified name: a namespaced attribute without a prefix
    // holds the slot of the null-namespace one of that name, which then has none (with both,
    // the null-namespace one is stored above).
    const storedAttributes = elementAttributeNodes.get(this);
    if (storedAttributes !== undefined) {
      for (const attribute of storedAttributes.values()) {
        if (attribute.namespaceURI !== null && attribute.name === normalizedLocalName) {
          return null;
        }
      }
    }
    return withExactAttributeName(() => getAttributeOf(this, normalizedLocalName));
  }

  setAttributeNS(namespaceURI: string | null, qualifiedName: string, value: string): void {
    // Validate and extract first: a prefix without a namespace, xmlns outside the XMLNS
    // namespace or an invalid name throws before anything changes.
    validateAndExtractAttributeName(namespaceURI, String(qualifiedName), "setAttributeNS");
    this.#setAttributeNS(namespaceURI, qualifiedName, value);
  }

  static {
    registerUncheckedAttributeSetter((element, namespaceURI, qualifiedName, value) =>
      element.#setAttributeNS(namespaceURI, qualifiedName, value)
    );
  }

  /**
   * setAttributeNS() without its namespace checks, for setAttributeNode() and the Attr
   * value setters: an Attr is valid as it is, such as createAttribute("p:id"), which
   * has a colon and no namespace.
   */
  #setAttributeNS(namespaceURI: string | null, qualifiedName: string, value: string): void {
    recordParsedAttributeNamespaces(this);
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    const normalizedName = String(qualifiedName);
    const previousNullNamespaceValue =
      normalizedNamespace === null ? null : getAttributeOf(this, normalizedName);
    let hasStoredNonNullNamespaceAttribute = false;
    if (normalizedNamespace !== null) {
      for (const attribute of elementAttributeNodes.get(this)?.values() ?? []) {
        if (attribute.name === normalizedName && attribute.namespaceURI !== null) {
          hasStoredNonNullNamespaceAttribute = true;
          break;
        }
      }
    }
    const mayPreserveNullNamespaceAttribute =
      normalizedNamespace !== null &&
      normalizedNamespace !== XMLNS_NAMESPACE &&
      previousNullNamespaceValue !== null;
    const hasStoredNullNamespaceAttribute =
      mayPreserveNullNamespaceAttribute && storedAttributeNode(this, null, normalizedName) !== null;
    const shouldPreserveNullNamespaceAttribute =
      mayPreserveNullNamespaceAttribute &&
      (hasStoredNullNamespaceAttribute || !hasStoredNonNullNamespaceAttribute);
    if (shouldPreserveNullNamespaceAttribute && !hasStoredNullNamespaceAttribute) {
      setStoredAttributeNode(this, normalizedName, null, previousNullNamespaceValue);
    }
    const previousNamespacedValue =
      normalizedNamespace === null
        ? null
        : this.getAttributeNS(
            normalizedNamespace,
            normalizedName.slice(normalizedName.indexOf(":") + 1)
          );
    setStoredAttributeNode(this, normalizedName, normalizedNamespace, String(value));
    if (normalizedNamespace !== null) {
      flushPendingElementInit(this);
      const localName = normalizedName.slice(normalizedName.indexOf(":") + 1);
      const mutationPlan = hasMutationObservers(this[NODE_DOCUMENT])
        ? planAttributeMutation(this, localName, normalizedNamespace)
        : null;
      this[NODE_DOCUMENT]._native.setAttribute(this[NODE_ID], normalizedName, String(value));
      if (normalizedNamespace === XML_NAMESPACE && normalizedName === "xml:lang") {
        // The store keys attributes by qualified name; `:lang()` reads xml:lang only in the
        // XML namespace, which it can't tell on an HTML element of an HTML document.
        this[NODE_DOCUMENT]._native.setXmlLangNamespaced(this[NODE_ID]);
      }
      if (shouldPreserveNullNamespaceAttribute) {
        this[NODE_DOCUMENT]._native.setAttribute(
          this[NODE_ID],
          normalizedName,
          previousNullNamespaceValue
        );
      }
      this[NODE_DOCUMENT]._bumpMutationVersion();
      if (this[NODE_DOCUMENT]._hasCustomElementDefinitions()) {
        notifyCustomElementAttributeChanged(
          this,
          localName,
          previousNamespacedValue,
          String(value),
          normalizedNamespace
        );
      }
      if (mutationPlan) {
        deliverAttributeMutation(
          mutationPlan,
          this,
          localName,
          previousNamespacedValue,
          normalizedNamespace
        );
      }
      return;
    }
    suppressedAttributeNodeSync.add(this);
    try {
      withExactAttributeName(() => setAttributeOf(this, normalizedName, value));
      if (shouldPreserveNullNamespaceAttribute) {
        withExactAttributeName(() =>
          setAttributeOf(this, normalizedName, previousNullNamespaceValue)
        );
      }
    } finally {
      suppressedAttributeNodeSync.delete(this);
    }
  }

  removeAttributeNS(namespaceURI: string | null, localName: string): void {
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    if (normalizedNamespace !== null) {
      recordParsedAttributeNamespaces(this);
    }
    // The *NS methods match the local name exactly, without HTML's lowercasing.
    const normalizedLocalName = String(localName);
    const stored = storedAttributeNode(this, normalizedNamespace, normalizedLocalName);
    if (stored) {
      detachStoredAttributeNode(this, normalizedNamespace, normalizedLocalName);
      suppressedAttributeNodeSync.add(this);
      // The record names the attribute by local name and namespace, not the stored name.
      const outerIdentity = removedAttributeIdentity;
      removedAttributeIdentity =
        normalizedNamespace === null
          ? null
          : { localName: normalizedLocalName, namespace: normalizedNamespace };
      try {
        withExactAttributeName(() => removeAttributeOf(this, stored.name));
      } finally {
        removedAttributeIdentity = outerIdentity;
        suppressedAttributeNodeSync.delete(this);
      }
      return;
    }
    if (normalizedNamespace === null) {
      withExactAttributeName(() => removeAttributeOf(this, normalizedLocalName));
    }
  }

  hasAttributeNS(namespaceURI: string | null, localName: string): boolean {
    return this.getAttributeNS(namespaceURI, localName) !== null;
  }

  getAttributeNode(name: string): Attr | null {
    const normalizedName = this.#normalizeAttributeName(name);
    return attrForElement(this, normalizedName);
  }

  getAttributeNodeNS(namespaceURI: string | null, localName: string): Attr | null {
    return attrForElement(this, String(localName), namespaceURI);
  }

  setAttributeNode(attribute: Attr): Attr | null {
    return this.setAttributeNodeNS(attribute);
  }

  setAttributeNodeNS(attribute: Attr): Attr | null {
    if (!(attribute instanceof Attr)) {
      throw new TypeError(
        "Failed to execute 'setAttributeNode' on 'Element': parameter 1 is not of type 'Attr'."
      );
    }
    // The DOM Standard's "set an attribute": an Attr another element has is in use.
    if (attribute.ownerElement && attribute.ownerElement !== this) {
      throw new DOMException(
        "Failed to execute 'setAttributeNode' on 'Element': The node provided is an attribute node that is already an attribute of another Element; attribute nodes must be explicitly cloned.",
        "InUseAttributeError"
      );
    }
    const previous = this.getAttributeNodeNS(attribute.namespaceURI, attribute.localName);
    if (previous === attribute) {
      return attribute;
    }
    if (attribute.namespaceURI !== null && previous?.name !== attribute.name) {
      attrForElement(this, attribute.name);
    }
    const key = attributeNodeKey(attribute.namespaceURI, attribute.localName);
    const nextValue = attribute.value ?? "";
    attribute[attrValueSymbol] = nextValue;
    attribute[attrOwnerElementSymbol] = this;
    storedAttributeNodesFor(this).set(key, attribute);
    noteAttributeNodesChanged();
    this.#setAttributeNS(attribute.namespaceURI, attribute.name, nextValue);
    if (previous) {
      previous[attrOwnerElementSymbol] = null;
    }
    return previous;
  }

  removeAttributeNode(attribute: Attr): Attr {
    if (!(attribute instanceof Attr)) {
      throw new TypeError(
        "Failed to execute 'removeAttributeNode' on 'Element': parameter 1 is not of type 'Attr'."
      );
    }
    const current = this.getAttributeNodeNS(attribute.namespaceURI, attribute.localName);
    if (!current) {
      throw new DOMException("The node is not an attribute of this element.", "NotFoundError");
    }
    this.removeAttributeNS(attribute.namespaceURI, attribute.localName);
    detachStoredAttributeNode(this, attribute.namespaceURI, attribute.localName);
    current[attrOwnerElementSymbol] = null;
    return current;
  }

  hasAttribute(name: string): boolean {
    let normalizedName: string;
    let meta = 0;
    if (typeof name === "string" && !exactAttributeName) {
      const cachedMeta = validLowercaseAttributeNames.get(name);
      if (cachedMeta !== undefined) {
        normalizedName = name;
        meta = cachedMeta;
      } else {
        normalizedName = this.#normalizeAttributeName(name);
      }
    } else {
      normalizedName = this.#normalizeAttributeName(name);
    }
    if (this[PENDING_INIT] !== null) {
      const pendingValue = pendingElementAttribute(this, normalizedName);
      if (pendingValue !== undefined) {
        return pendingValue !== null;
      }
    }
    const document = this[NODE_DOCUMENT];
    const id = this[NODE_ID];
    const flags = document._links.flags(id);
    if (flags !== undefined) {
      if (
        (flags & FLAG_HAS_ATTRIBUTES) === 0 ||
        (meta !== 0 && (flags & ((meta & ATTR_BLOOM_SHIFTED_MASK) << 8)) === 0) ||
        (normalizedName === "disabled" && (flags & FLAG_HAS_DISABLED_ATTR) === 0) ||
        (normalizedName === "style" && (flags & FLAG_HAS_STYLE_ATTR) === 0)
      ) {
        return false;
      }
    }
    // Native answers without making the value a string.
    return document._native.hasAttribute(id, normalizedName);
  }

  hasAttributes(): boolean {
    const pendingInit = this[PENDING_INIT];
    if (pendingInit !== null && pendingInit.attributeNames.length > 0) {
      if (pendingInit.styleUnsynced || !storeHasStyleAttribute(this)) {
        pendingInit.styleUnsynced = false;
        return true;
      }
      flushPendingElementInit(this);
    }
    if (!elementAttributeNodes.has(this)) {
      const flags = this[NODE_DOCUMENT]._links.flags(this[NODE_ID]);
      if (flags !== undefined) {
        if ((flags & FLAG_HAS_STYLE_ATTR) !== 0) {
          return this[NODE_DOCUMENT]._native.hasAttribute(this[NODE_ID], "style");
        }
        return (flags & FLAG_HAS_ATTRIBUTES) !== 0;
      }
    }
    return this.getAttributeNames().length > 0;
  }

  getAttributeNames(): string[] {
    let pendingInit = this[PENDING_INIT];
    if (pendingInit !== null) {
      if (pendingInit.styleUnsynced) {
        pendingInit.styleUnsynced = false;
      } else if (storeHasStyleAttribute(this)) {
        flushPendingElementInit(this);
        pendingInit = null;
      }
    }
    const storedAttributes = elementAttributeNodes.get(this);
    if (pendingInit === null && (!storedAttributes || storedAttributes.size === 0)) {
      const flags = this[NODE_DOCUMENT]._links.flags(this[NODE_ID]);
      if (flags !== undefined && (flags & FLAG_HAS_ATTRIBUTES) === 0) {
        return [];
      }
    }
    let nextNames = this[NODE_DOCUMENT]._native.attributeNames(this[NODE_ID]);
    // napi makes arrays in the worker's realm; a file realm's runtime (realm mode) copies them.
    if (!(nextNames instanceof Array)) nextNames = [...nextNames];
    if (pendingInit) {
      for (const name of pendingInit.attributeNames) {
        if (!nextNames.includes(name)) {
          nextNames.push(name);
        }
      }
    }
    if (!storedAttributes || storedAttributes.size === 0) {
      return nextNames;
    }
    const storedByName = groupAttributeNodesByName(storedAttributes);
    const orderedNames: string[] = [];
    const emittedStoredAttributes = new Set<Attr>();
    for (const name of nextNames) {
      // The store keeps names exactly as the Attr records do (setAttributeNS keeps case).
      const stored = storedByName.get(name);
      if (!stored) {
        orderedNames.push(name);
        continue;
      }
      for (const attribute of stored) {
        orderedNames.push(attribute.name);
        emittedStoredAttributes.add(attribute);
      }
    }
    for (const attribute of storedAttributes.values()) {
      if (!emittedStoredAttributes.has(attribute)) {
        orderedNames.push(attribute.name);
      }
    }
    return orderedNames;
  }

  get attributes(): NamedNodeMap {
    // One live map per element, as the DOM Standard requires: el.attributes === el.attributes.
    const rare = (this.#rare ??= createElementRareData());
    rare.attributes ??= new NamedNodeMap(undefined, this, true);
    return rare.attributes;
  }

  /**
   * The element's attribute names as one string, which changes when its attributes are
   * added, removed or reordered, or null while it has deferred attributes: its live
   * NamedNodeMap refills only when this changes (or an Attr record does).
   */
  _attributeNamesKey(): string | null {
    return this[PENDING_INIT] === null
      ? this[NODE_DOCUMENT]._native.attributeNamesKey(this[NODE_ID])
      : null;
  }

  /** The element's attributes as Attr nodes, in order, which its live NamedNodeMap holds. */
  _attributeNodes(): Attr[] {
    recordParsedAttributeNamespaces(this);
    const names = this.getAttributeNames();
    const nodes: Attr[] = [];
    const stored = elementAttributeNodes.get(this);
    if (stored === undefined || stored.size === 0) {
      for (const name of names) {
        const attribute = attrForElement(this, name);
        if (attribute !== null) {
          nodes.push(attribute);
        }
      }
      return nodes;
    }
    // Attributes in different namespaces can share a qualified name: each gets its own node.
    const storedByName = groupAttributeNodesByName(stored);
    for (const name of names) {
      const attribute = storedByName.get(name)?.shift() ?? attrForElement(this, name);
      if (attribute !== null) {
        nodes.push(attribute);
      }
    }
    return nodes;
  }

  matches(selector: string): boolean {
    if (arguments.length === 0) {
      requireArguments(0, 1, "matches", "Element");
    }
    let prefilter: SelectorPrefilter | undefined;
    if (typeof selector === "string") {
      prefilter = selectorPrefilter(selector);
      const bloomMask = prefilter.bloomMask;
      if (bloomMask === 0) {
        // A role query asks each element about a hundred type selectors and matches one.
        const type = prefilter.type;
        if (
          type != null &&
          this[NODE_DOCUMENT].contentType === "text/html" &&
          !this.#hasTypeIgnoringAsciiCase(type)
        ) {
          return false;
        }
      } else if (this[PENDING_INIT] === null) {
        const document = this[NODE_DOCUMENT];
        const id = this[NODE_ID];
        const flags = document._links.flags(id);
        if (
          flags !== undefined &&
          ((flags & FLAG_HAS_ATTRIBUTES) === 0 || (flags & bloomMask) === 0)
        ) {
          return false;
        }
        try {
          return document._matchesSelectorNoSync(id, selector);
        } catch {
          throw invalidSelectorError("matches", selectorReceiverName(this), selector);
        }
      }
    }
    const normalizedSelector = normalizeSelectorForMethod(selector, "matches", this);
    try {
      flushPendingElementInit(this);
      const matched = this[NODE_DOCUMENT]._matchesSelector(this[NODE_ID], normalizedSelector);
      // Native code has now compiled the selector, so it is valid as written.
      if (prefilter !== undefined && prefilter.type === undefined) {
        prefilter.type = normalizedSelector === selector ? selectorRequiredType(selector) : null;
      }
      return matched;
    } catch {
      throw invalidSelectorError("matches", selectorReceiverName(this), normalizedSelector);
    }
  }

  /** Whether the local name is `type` ignoring ASCII case. `type` is ASCII-lowercase. */
  #hasTypeIgnoringAsciiCase(type: string): boolean {
    const localName = (this.#localName ??= this[NODE_DOCUMENT]._localNameFor(
      this[NODE_ID],
      this._nativeNodeName
    ));
    if (localName === type) {
      return true;
    }
    const length = type.length;
    if (localName.length !== length) {
      return false;
    }
    for (let index = 0; index < length; index++) {
      let code = localName.charCodeAt(index);
      if (code >= 0x41 && code <= 0x5a) {
        code += 0x20;
      }
      if (code !== type.charCodeAt(index)) {
        return false;
      }
    }
    return true;
  }

  webkitMatchesSelector(selector: string): boolean {
    if (arguments.length === 0) {
      requireArguments(0, 1, "webkitMatchesSelector", "Element");
    }
    return this.matches(selector);
  }

  scrollIntoView(arg?: boolean | ScrollIntoViewOptions): void {
    if (nativeScrolling(this)) {
      scrollIntoView(this, arg);
    }
  }

  /** Chromium's non-standard scrollIntoViewIfNeeded (centers by default). */
  scrollIntoViewIfNeeded(centerIfNeeded = true): void {
    if (nativeScrolling(this)) {
      scrollIntoViewIfNeeded(this, centerIfNeeded !== false);
    }
  }

  removeAttribute(name: string): void {
    // From removeAttributeNS(): the name matches only as written (see setAttribute()).
    const exact = exactAttributeName;
    const len = typeof name === "string" ? name.length : 0;
    if (
      len === 4 &&
      (name === "type" ||
        (!exact && (name.charCodeAt(0) | 32) === 116 && asciiLowercase(name) === "type")) &&
      this instanceof HTMLInputElement
    ) {
      const previousType = canonicalInputType(this);
      this.#removeAttribute(name);
      applyInputTypeChange(this, previousType);
      return;
    }
    if (
      len === 7 &&
      (name === "popover" ||
        (!exact && (name.charCodeAt(0) | 32) === 112 && asciiLowercase(name) === "popover")) &&
      this instanceof HTMLElement
    ) {
      const oldValue = getAttributeOf(this, "popover");
      this.#removeAttribute(name);
      popoverAttributeChanged(this, oldValue);
      return;
    }
    if (
      len === 4 &&
      (name === "open" ||
        (!exact && (name.charCodeAt(0) | 32) === 111 && asciiLowercase(name) === "open")) &&
      this instanceof HTMLDetailsElement
    ) {
      const wasOpen = hasAttributeOf(this, "open");
      this.#removeAttribute(name);
      if (wasOpen && !hasAttributeOf(this, "open")) {
        queueDetailsToggleEvent(this, "open", "closed");
      }
      return;
    }
    this.#removeAttribute(name);
    if (this[NODE_DOCUMENT]._activeElementRaw() === this) {
      blurAfterFocusAttributeChange(this, exact ? name : asciiLowercase(String(name)), true);
    }
  }

  #removeAttribute(name: string): void {
    if (runtimeStats.enabled) {
      recordOperation("removeAttribute");
    }
    let normalizedName: string;
    let knownLowercase = false;
    let meta = 0;
    if (typeof name === "string" && !exactAttributeName) {
      const cachedMeta = validLowercaseAttributeNames.get(name);
      if (cachedMeta !== undefined) {
        normalizedName = name;
        knownLowercase = true;
        meta = cachedMeta;
      } else {
        normalizedName = this.#normalizeAttributeName(name);
      }
    } else {
      normalizedName = this.#normalizeAttributeName(name);
    }
    const document = this[NODE_DOCUMENT];
    const id = this[NODE_ID];
    const hasPending = this[PENDING_INIT] !== null;
    // Fast-path no-op: when the element has no pending attributes and LinkMirror's flags /
    // 8-bit attribute Bloom filter prove the attribute is absent, skip all N-API calls.
    if (!hasPending) {
      const flags = document._links.flags(id);
      if (
        flags !== undefined &&
        ((flags & FLAG_HAS_ATTRIBUTES) === 0 ||
          (meta !== 0 && (flags & ((meta & ATTR_BLOOM_SHIFTED_MASK) << 8)) === 0))
      ) {
        return;
      }
    }
    const shouldSyncFormNames =
      (normalizedName === "id" || normalizedName === "name" || normalizedName === "form") &&
      isFormAssociatedElement(this);
    const hasObservers = hasAttributeMutationObservers(document);
    const hasCustomElements = document._hasCustomElementDefinitions();
    const customElementReacts =
      hasCustomElements && customElementReactsToAttribute(this, normalizedName);
    let oldValue: string | null = null;
    if (hasObservers || customElementReacts) {
      oldValue = getAttributeOf(this, normalizedName);
      if (oldValue === null) {
        return;
      }
    }
    if (normalizedName === "style" && this.#rare?.dirtyStyle) {
      this.#rare.dirtyStyle = false;
      document._unnoteDirtyStyleElement(this, this.#rare.dirtyStyleSlot);
    }
    if (canDeferElementInit(this, hasObservers, hasCustomElements)) {
      if (!hasObservers && !customElementReacts && !hasAttributeOf(this, normalizedName)) {
        return;
      }
      if (hasAnyStoredAttributeNodes && !suppressedAttributeNodeSync.has(this)) {
        detachStoredAttributeNodesByName(this, normalizedName);
      }
      // Removals aren't deferred: a removed attribute set again goes last (Chromium and
      // the DOM Standard), which a pending entry kept in place can't express.
      removePendingElementAttribute(this, normalizedName);
      document._native.removeAttribute(id, normalizedName);
      if (normalizedName === "style") {
        this.#syncStyleObjectFromAttribute(normalizedName, null);
      }
      // Not rendered: a deferred element has no parent.
      document._bumpMutationVersion(false, false);
      runAttributeChangeSteps(this, normalizedName);
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this as unknown as HTMLElement);
      }
      return;
    }
    if (hasPending) {
      flushPendingElementInit(this);
    }
    const removed = document._native.removeAttribute(id, normalizedName);
    if (removed === false) {
      return;
    }
    if (hasAnyStoredAttributeNodes && !suppressedAttributeNodeSync.has(this)) {
      detachStoredAttributeNodesByName(this, normalizedName);
    }
    if (normalizedName === "style") {
      this.#syncStyleObjectFromAttribute(normalizedName, null);
    }
    document._bumpMutationVersion(
      styleRelevantAttribute(normalizedName, this, knownLowercase) &&
        document._isRenderedForStyle(this),
      false
    );
    runAttributeChangeSteps(this, normalizedName);
    if (shouldSyncFormNames) {
      syncAssociatedFormNamedProperties(this);
    }
    if (customElementReacts) {
      notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
    }
    if (hasObservers) {
      const identity = removedAttributeIdentity;
      notifyMutation({
        type: "attributes",
        target: this,
        addedNodes: [],
        removedNodes: [],
        attributeName: identity?.localName ?? normalizedName,
        attributeNamespace: identity?.namespace ?? null,
        oldValue
      });
    }
  }

  // The rest parameter keeps toggleAttribute.length at 1, as in Chromium (IDL: optional
  // boolean force).
  toggleAttribute(name: string, ...[forced]: [boolean?]): boolean {
    validateAttributeName(name, "toggleAttribute", "Element");
    // IDL optional boolean: any value but undefined converts (toggleAttribute("a", 0) removes).
    const force = forced === undefined ? undefined : Boolean(forced);
    if (force === true) {
      setAttributeOf(this, name, "");
      return true;
    }
    if (force === false) {
      removeAttributeOf(this, name);
      return false;
    }
    if (hasAttributeOf(this, name)) {
      removeAttributeOf(this, name);
      return false;
    }
    setAttributeOf(this, name, "");
    return true;
  }

  querySelector(selector: string): Element | null {
    if (arguments.length === 0) {
      requireArguments(0, 1, "querySelector", "Element");
    }
    const normalizedSelector = normalizeSelectorForMethod(selector, "querySelector", this);
    flushPendingElementInit(this);
    let id: NodeId | null;
    try {
      id = this[NODE_DOCUMENT]._querySelector(this[NODE_ID], normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelector", selectorReceiverName(this), normalizedSelector);
    }
    return id == null ? null : (this[NODE_DOCUMENT]._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    if (arguments.length === 0) {
      requireArguments(0, 1, "querySelectorAll", "Element");
    }
    const normalizedSelector = normalizeSelectorForMethod(selector, "querySelectorAll", this);
    flushPendingElementInit(this);
    let result: NodeIdRange | readonly NodeId[];
    try {
      result = this[NODE_DOCUMENT]._querySelectorAllResult(this[NODE_ID], normalizedSelector);
    } catch {
      throw invalidSelectorError(
        "querySelectorAll",
        selectorReceiverName(this),
        normalizedSelector
      );
    }
    return new NativeNodeList(this[NODE_DOCUMENT], result, undefined, { keep: this });
  }

  closest(selector: string): Element | null {
    if (arguments.length === 0) {
      requireArguments(0, 1, "closest", "Element");
    }
    if (typeof selector === "string") {
      const bloomMask = fastAttrSelectorBloomMask(selector);
      if (bloomMask !== 0) {
        flushPendingElementInit(this);
        const document = this[NODE_DOCUMENT];
        const startId = this[NODE_ID];
        const candidate = document._links.closestBloomCandidate(startId, bloomMask);
        if (candidate === null) {
          return null;
        }
        let matched: NodeId | null;
        try {
          matched = document._closestNoSync(candidate ?? startId, selector);
        } catch {
          throw invalidSelectorError("closest", selectorReceiverName(this), selector);
        }
        return matched == null ? null : (document._wrap(matched) as Element);
      }
    }
    const normalizedSelector = normalizeSelectorForMethod(selector, "closest", this);
    flushPendingElementInit(this);
    const document = this[NODE_DOCUMENT];
    let id: NodeId | null;
    try {
      id = document._closest(this[NODE_ID], normalizedSelector);
    } catch {
      throw invalidSelectorError("closest", selectorReceiverName(this), normalizedSelector);
    }
    return id == null ? null : (document._wrap(id) as Element);
  }

  // getElementsBy*() return one live list per name, as Chromium caches them per node.
  getElementsByTagName(qualifiedName: string): HTMLCollection<Element> {
    flushPendingElementInit(this);
    const name = String(qualifiedName);
    // Live: the list holds this element, so the tree stays while the list does, and reads
    // its current id and document, so it follows the element when it is adopted.
    return weaklyCachedCollection(
      this,
      `t\u0000${name}`,
      () =>
        new HTMLCollection(
          this[NODE_DOCUMENT],
          () => this[NODE_DOCUMENT]._elementsByQualifiedNameIds(this[NODE_ID], name),
          undefined,
          { namedItemMode: "first", treeOnly: true, owner: this }
        )
    );
  }

  getElementsByTagNameNS(namespace: string | null, localName: string): HTMLCollection<Element> {
    flushPendingElementInit(this);
    const name = String(localName);
    const namespaceKey = namespace === null || namespace === undefined ? "" : String(namespace);
    return weaklyCachedCollection(
      this,
      `n\u0000${namespaceKey}\u0000${name}`,
      () =>
        new HTMLCollection(
          this[NODE_DOCUMENT],
          () => this[NODE_DOCUMENT]._elementsByNamespaceIds(this[NODE_ID], namespace, name),
          undefined,
          { namedItemMode: "first", treeOnly: true, owner: this }
        )
    );
  }

  getElementsByClassName(classNames: string): HTMLCollection<Element> {
    flushPendingElementInit(this);
    const names = String(classNames);
    // Live: the ids are read again once the document changes, and follow the element
    // when it is adopted.
    return weaklyCachedCollection(
      this,
      `c\u0000${names}`,
      () =>
        new HTMLCollection(
          this[NODE_DOCUMENT],
          () => this[NODE_DOCUMENT]._elementsByClassName(this[NODE_ID], names),
          undefined,
          { owner: this }
        )
    );
  }

  insertAdjacentElement(position: string, element: Element): Element | null {
    if (!(element instanceof Element)) {
      throw new TypeError(
        "Failed to execute 'insertAdjacentElement' on 'Element': parameter 2 is not of type 'Element'."
      );
    }
    const inserted = customElementsDefined()
      ? withCustomElementReactions(() => this.#insertAdjacentNode(position, element))
      : this.#insertAdjacentNode(position, element);
    return inserted ? element : null;
  }

  insertAdjacentHTML(position: string, html: string): void {
    const where = String(position).toLowerCase();
    let changes = null;
    if (this[NODE_DOCUMENT]._textareaSelectionSet) {
      const parent = where === "beforebegin" || where === "afterend" ? this.parentNode : this;
      changes = textareaChildrenChanges(parent, null, null, false);
    }
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#insertAdjacentHTML(where, html));
    } else {
      this.#insertAdjacentHTML(where, html);
    }
    if (changes !== null) {
      textareasChildrenChanged(changes);
    }
  }

  /** `where` is the position, converted and in lowercase. */
  #insertAdjacentHTML(where: string, html: string): void {
    const markup = String(html);
    flushPendingElementInit(this);
    // The markup is parsed in the context of the element it goes into.
    let contextId: NodeId;
    switch (where) {
      case "beforebegin":
      case "afterend": {
        const parentId = this[NODE_DOCUMENT]._native.parentNode(this[NODE_ID]);
        if (parentId == null || parentId === this[NODE_DOCUMENT]._nativeId) {
          throw new DOMException(
            parentId == null
              ? "Failed to execute 'insertAdjacentHTML' on 'Element': The element has no parent."
              : "Failed to execute 'insertAdjacentHTML' on 'Element': The element has a parent of type '#document'.",
            "NoModificationAllowedError"
          );
        }
        contextId = parentId;
        break;
      }
      case "afterbegin":
      case "beforeend":
        contextId = this[NODE_ID];
        break;
      default:
        throw new DOMException(
          "Position must be one of beforebegin, afterbegin, beforeend, or afterend",
          "SyntaxError"
        );
    }
    if (
      hasMutationObservers(this[NODE_DOCUMENT]) ||
      this[NODE_DOCUMENT]._hasScopedRegistries ||
      this[NODE_DOCUMENT]._hasCustomElementDefinitions()
    ) {
      this.#insertAdjacentNode(where, fragmentFromHtml(this[NODE_DOCUMENT], markup, contextId));
      return;
    }
    const namespace = this[NODE_DOCUMENT]._fragmentContextNamespace(contextId);
    let previousSiblingId: NodeId | null;
    let referenceId: NodeId | null;
    switch (where) {
      case "beforebegin":
        previousSiblingId = this[NODE_DOCUMENT]._native.previousSibling(this[NODE_ID]) ?? null;
        referenceId = this[NODE_ID];
        break;
      case "afterbegin":
        previousSiblingId = null;
        referenceId = this[NODE_DOCUMENT]._native.firstChild(this[NODE_ID]) ?? null;
        break;
      case "beforeend":
        previousSiblingId = this[NODE_DOCUMENT]._native.lastChild(this[NODE_ID]) ?? null;
        referenceId = null;
        break;
      default:
        previousSiblingId = this[NODE_ID];
        referenceId = this[NODE_DOCUMENT]._native.nextSibling(this[NODE_ID]) ?? null;
        break;
    }
    // The native call parses in the context of the parent it inserts into, contextId.
    if (
      !this[NODE_DOCUMENT]._native.insertHtmlFragment(contextId, referenceId, markup, namespace)
    ) {
      return;
    }
    if (namespace !== undefined) {
      this[NODE_DOCUMENT]._recordParsedOtherNamespaces(contextId, namespace);
    }
    this[NODE_DOCUMENT]._bumpMutationVersion();
    this[NODE_DOCUMENT]._runInsertionSteps(
      this[NODE_DOCUMENT]._finishParsedInsertion(contextId, previousSiblingId, referenceId, markup)
    );
  }

  insertAdjacentText(position: string, data: string): void {
    const where = String(position);
    this.#insertAdjacentNode(where, this[NODE_DOCUMENT].createTextNode(String(data)));
  }

  scroll(options?: ScrollToOptions): void;
  scroll(x: number, y: number): void;
  scroll(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this, first, second, false);
  }

  scrollTo(options?: ScrollToOptions): void;
  scrollTo(x: number, y: number): void;
  scrollTo(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this, first, second, false);
  }

  scrollBy(options?: ScrollToOptions): void;
  scrollBy(x: number, y: number): void;
  scrollBy(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this, first, second, true);
  }

  setPointerCapture(pointerId: number): void {
    setPointerCaptureForElement(this, pointerId);
  }

  hasPointerCapture(pointerId: number): boolean {
    return hasPointerCaptureForElement(this, pointerId);
  }

  releasePointerCapture(pointerId: number): void {
    releasePointerCaptureForElement(this, pointerId);
  }

  // The options are optional, so the length is 0 as in Chromium.
  requestPointerLock(...[options]: [{ unadjustedMovement?: boolean }?]): Promise<void> {
    return requestPointerLock(this, options);
  }

  #insertAdjacentNode(position: string, node: Node): Node | null {
    switch (String(position).toLowerCase()) {
      case "beforebegin":
        return this.parentNode ? this.parentNode._insertBefore(node, this) : null;
      case "afterbegin":
        return this._insertBefore(node, this.firstChild);
      case "beforeend":
        return this._appendChild(node);
      case "afterend":
        return this.parentNode ? this.parentNode._insertBefore(node, this.nextSibling) : null;
      default:
        throw new DOMException(
          "Position must be one of beforebegin, afterbegin, beforeend, or afterend",
          "SyntaxError"
        );
    }
  }

  #normalizeAttributeName(name: string): string {
    const value = typeof name === "string" ? name : String(name);
    if (exactAttributeName) {
      exactAttributeName = false;
      return value;
    }
    // Most names have no uppercase, so lowercasing would not change them.
    if (lowercaseAttributeNames.has(value)) {
      return value;
    }
    const document = this[NODE_DOCUMENT];
    const serial = document._serial;
    let lowercase: boolean;
    if (this.#lowercaseDocSerial === serial) {
      lowercase = true;
    } else if (this.#lowercaseDocSerial === -serial - 2) {
      lowercase = false;
    } else {
      lowercase = document.contentType === "text/html" && this.namespaceURI === HTML_NAMESPACE;
      // An element's namespace is fixed when it is created (the native store records it).
      if (!Object.hasOwn(this, elementNamespaceURISymbol)) {
        this.#lowercaseDocSerial = lowercase ? serial : -serial - 2;
      }
    }
    if (!lowercase) {
      return value;
    }
    // ASCII lowercase: toLowerCase() also maps letters such as "Ä".
    const lower = value.toLowerCase();
    if (lower === value) {
      // toLowerCase() maps A-Z too, so the name has no ASCII uppercase.
      if (lowercaseAttributeNames.size >= LOWERCASE_ATTRIBUTE_NAME_LIMIT) {
        lowercaseAttributeNames.clear();
      }
      lowercaseAttributeNames.add(value);
      return value;
    }
    return !nonAsciiPattern.test(value) ? lower : asciiLowercase(value);
  }
}

// The DOM Standard's valid shadow host names, besides valid custom element names.
const shadowHostNames = new Set([
  "article",
  "aside",
  "blockquote",
  "body",
  "div",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "main",
  "nav",
  "p",
  "section",
  "span"
]);
const nonAsciiPattern = /[\u0080-\uffff]/;
/** Attribute names without ASCII uppercase, which every element keeps as they are; bounded. */
const lowercaseAttributeNames = new Set<string>();
// Packed metadata in `validLowercaseAttributeNames` (always fits 31-bit V8 SMI):
// bits 16..23: 8-bit attribute-name Bloom bit (shifted left by 8 to align with FLAGS_SLOT bits 24..31)
// bit 1: ATTR_META_SPECIAL_SET (id, name, sandbox, style, xml*)
// bit 2: ATTR_META_HAS_CHANGE_STEP (src, srcset, sizes, crossorigin, referrerpolicy, loading, style, hidden, open, class, id, selected, width, height, type)
// bit 3: ATTR_META_IS_ARIA (aria-*)
// bit 4: ATTR_META_DATA_OR_ARIA (data-*, aria-*, role, tabindex: never in alwaysStyleRelevantAttributes)
const ATTR_BLOOM_SHIFTED_MASK = 0x00ff0000;
const ATTR_META_SPECIAL_SET = 1 << 1;
const ATTR_META_HAS_CHANGE_STEP = 1 << 2;
const ATTR_META_IS_ARIA = 1 << 3;
const ATTR_META_DATA_OR_ARIA = 1 << 4;

function attrBloomBit(lowerName: string): number {
  const len = lowerName.length;
  if (len === 0) {
    return 0;
  }
  let h = len >>> 0;
  h = (Math.imul(h, 31) + lowerName.charCodeAt(0)) >>> 0;
  h = (Math.imul(h, 31) + lowerName.charCodeAt(len >>> 1)) >>> 0;
  h = (Math.imul(h, 31) + lowerName.charCodeAt(len - 1)) >>> 0;
  return (h ^ (h >>> 3) ^ (h >>> 6)) & 7;
}

function computeAttrNameMeta(name: string): number {
  const len = name.length;
  let meta = 1 << (16 + attrBloomBit(name));
  if (
    name === "id" ||
    name === "name" ||
    name === "sandbox" ||
    name === "style" ||
    name.charCodeAt(0) === 120
  ) {
    meta |= ATTR_META_SPECIAL_SET;
  }
  if (
    name === "src" ||
    name === "srcset" ||
    name === "sizes" ||
    name === "crossorigin" ||
    name === "referrerpolicy" ||
    name === "loading" ||
    name === "style" ||
    name === "hidden" ||
    name === "open" ||
    name === "class" ||
    name === "id" ||
    name === "selected" ||
    name === "width" ||
    name === "height" ||
    name === "type"
  ) {
    meta |= ATTR_META_HAS_CHANGE_STEP;
  } else if (len > 5 && name.charCodeAt(0) === 97 && name.startsWith("aria-")) {
    meta |= ATTR_META_IS_ARIA | ATTR_META_DATA_OR_ARIA;
  } else if (
    (len > 5 && name.charCodeAt(0) === 100 && name.startsWith("data-")) ||
    name === "role" ||
    name === "tabindex"
  ) {
    meta |= ATTR_META_DATA_OR_ARIA;
  }
  return meta;
}

/**
 * Whether an inline CSS animation/transition property write is provably inert (e.g.
 * `transition-duration: 0s`, `animation-name: none`, `transition: none`, `animation: none`)
 * and cannot start an animation or transition on its own.
 */
function isInertAnimationPropertyValue(property: string, value: string): boolean {
  let prop = asciiLowercase(property.trim());
  if (prop.startsWith("-webkit-")) {
    prop = prop.slice(8);
  }
  let val = value.trim();
  if (val.length >= 10 && asciiLowercase(val.slice(-9)) === "important") {
    const before = val.slice(0, -9).trimEnd();
    if (before.endsWith("!")) {
      val = before.slice(0, -1).trimEnd();
    }
  }
  if (val.length === 0) {
    return true;
  }
  const lowerVal = asciiLowercase(val);
  if (prop === "animation-name" || prop === "transition-property") {
    return lowerVal === "none";
  }
  if (prop === "animation") {
    return (
      lowerVal === "none" ||
      lowerVal === "auto ease 0s 1 normal none running none" ||
      lowerVal === "0s ease 0s 1 normal none running none"
    );
  }
  if (prop === "transition") {
    return lowerVal === "none" || lowerVal === "all 0s ease 0s" || lowerVal === "none 0s ease 0s";
  }
  if (
    prop === "transition-duration" ||
    prop === "animation-duration" ||
    prop === "transition-delay" ||
    prop === "animation-delay"
  ) {
    return lowerVal === "0" || lowerVal === "0s" || lowerVal === "0ms";
  }
  return false;
}

/** Whether an inline `style` attribute string may start a CSS transition or animation. */
function inlineStyleMayAnimate(cssText: string): boolean {
  if (!cssText.includes("transition") && !cssText.includes("animation")) {
    const lower = asciiLowercase(cssText);
    if (!lower.includes("transition") && !lower.includes("animation")) {
      return false;
    }
  }
  if (
    cssText.includes("\\") ||
    cssText.includes('"') ||
    cssText.includes("'") ||
    cssText.includes("/") ||
    cssText.includes("{") ||
    cssText.includes("}") ||
    cssText.includes("[") ||
    cssText.includes("]")
  ) {
    return true;
  }
  let parenDepth = 0;
  let start = 0;
  for (let i = 0; i <= cssText.length; i++) {
    const ch = i < cssText.length ? cssText.charCodeAt(i) : 59; // ';'
    if (ch === 40 /* '(' */) {
      if (i >= 3 && asciiLowercase(cssText.slice(i - 3, i)) === "url") {
        return true;
      }
      parenDepth++;
    } else if (ch === 41 /* ')' */) {
      parenDepth--;
      if (parenDepth < 0) {
        return true;
      }
    } else if (ch === 59 /* ';' */) {
      if (parenDepth !== 0) {
        return true;
      }
      const decl = cssText.slice(start, i);
      start = i + 1;
      const colon = decl.indexOf(":");
      if (colon === -1) {
        continue;
      }
      const prop = asciiLowercase(decl.slice(0, colon).trim());
      if (prop.length === 0) {
        continue;
      }
      for (let j = 0; j < prop.length; j++) {
        const c = prop.charCodeAt(j);
        if (!(
          (c >= 97 && c <= 122) ||
          (c >= 48 && c <= 57) ||
          c === 45 /* '-' */ ||
          c === 95 /* '_' */
        )) {
          return true;
        }
      }
      if (prop.startsWith("--")) {
        continue;
      }
      if (prop === "all") {
        return true;
      }
      if (prop.includes("transition") || prop.includes("animation")) {
        if (!isInertAnimationPropertyValue(prop, decl.slice(colon + 1))) {
          return true;
        }
      }
    }
  }
  return parenDepth !== 0;
}

// Strictly valid pure attribute selector clause: `[name]` or `[name op value i?]`.
// Uses CSS whitespace only (`[ \t\n\r\f]`, not JS `\s`), omits unsupported `s` modifier,
// and excludes namespaces (`|`), escapes (`\`), pseudo-classes (`:`), combinators, and `style`.
const FAST_ATTR_SELECTOR_CLAUSE =
  /^[ \t\n\r\f]*\[[ \t\n\r\f]*([A-Za-z_][A-Za-z0-9_-]*)(?:[ \t\n\r\f]*(?:[~|^$*]?=)[ \t\n\r\f]*(?:"[^"\\\n\r\f]*"|'[^'\\\n\r\f]*'|[A-Za-z_][A-Za-z0-9_-]*)(?:[ \t\n\r\f]+[iI])?)?[ \t\n\r\f]*\][ \t\n\r\f]*$/;
/** What `matches()` and `closest()` decide about a selector string before any native call. */
interface SelectorPrefilter {
  /**
   * The union of `FLAGS_SLOT` Bloom bits (bits 24..31) required to match the selector when it
   * is a strictly valid pure attribute selector or comma-separated list of them; `0` otherwise.
   */
  readonly bloomMask: number;
  /**
   * The ASCII-lowercase type name a matching element must have, `null` when the string proves
   * none, and `undefined` until native code has compiled the selector: an invalid selector
   * must keep throwing, so nothing is rejected for it.
   */
  type: string | null | undefined;
}

const selectorPrefilters = new Map<string, SelectorPrefilter>();
const FAST_ATTR_SELECTOR_CACHE_LIMIT = 512;

function fastAttrSelectorBloomMask(selector: string): number {
  return selectorPrefilter(selector).bloomMask;
}

/**
 * The ASCII-lowercase type name every element matching `selector` must have, or `null`.
 * Takes one compound that starts with a plain type name (`li`, `input[type="text"]`,
 * `select:not([multiple])`). A list, a combinator, a namespace prefix, an escape, a comment
 * or a non-ASCII name gives `null`. It doesn't validate: call it for compiled selectors only.
 */
function selectorRequiredType(selector: string): string | null {
  const length = selector.length;
  let index = 0;
  while (index < length && isSelectorWhitespace(selector.charCodeAt(index))) {
    index++;
  }
  const start = index;
  if (index === length || !isAsciiLetter(selector.charCodeAt(index))) {
    return null;
  }
  index++;
  while (index < length) {
    const code = selector.charCodeAt(index);
    if (!isAsciiLetter(code) && !isAsciiDigit(code) && code !== 0x2d) {
      break;
    }
    index++;
  }
  const end = index;
  let depth = 0;
  let quote = 0;
  // Inside the name that follows `:`, `.` or `#`.
  let named = false;
  for (; index < length; index++) {
    const code = selector.charCodeAt(index);
    if (code === 0x5c) {
      return null;
    }
    if (quote !== 0) {
      if (code === quote) {
        quote = 0;
      }
    } else if (code === 0x22 || code === 0x27) {
      if (depth === 0) {
        return null;
      }
      quote = code;
    } else if (code === 0x2f) {
      return null;
    } else if (code === 0x5b || code === 0x28) {
      if (depth === 0 && code === 0x28 && !named) {
        return null;
      }
      depth++;
      named = false;
    } else if (code === 0x5d || code === 0x29) {
      if (--depth < 0) {
        return null;
      }
    } else if (depth === 0) {
      if (code === 0x3a || code === 0x2e || code === 0x23) {
        named = true;
      } else if (isSelectorWhitespace(code)) {
        // Whitespace before anything else is a descendant combinator.
        while (++index < length) {
          if (!isSelectorWhitespace(selector.charCodeAt(index))) {
            return null;
          }
        }
      } else if (
        !named ||
        (!isAsciiLetter(code) && !isAsciiDigit(code) && code !== 0x2d && code !== 0x5f)
      ) {
        return null;
      }
    }
  }
  return depth === 0 && quote === 0 ? asciiLowercase(selector.slice(start, end)) : null;
}

function isSelectorWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0c;
}

function isAsciiLetter(code: number): boolean {
  return (code >= 0x61 && code <= 0x7a) || (code >= 0x41 && code <= 0x5a);
}

function isAsciiDigit(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

function selectorPrefilter(selector: string): SelectorPrefilter {
  const cached = selectorPrefilters.get(selector);
  if (cached !== undefined) {
    return cached;
  }
  let mask = 0;
  if (selector.includes("[") && !selector.includes("\\") && !selector.includes(":")) {
    const parts = selector.split(",");
    let valid = parts.length > 0;
    for (let i = 0; i < parts.length; i++) {
      const match = FAST_ATTR_SELECTOR_CLAUSE.exec(parts[i]!);
      if (match === null) {
        valid = false;
        break;
      }
      const lower = asciiLowercase(match[1]!);
      if (lower === "style") {
        valid = false;
        break;
      }
      mask |= 1 << (24 + attrBloomBit(lower));
    }
    if (!valid) {
      mask = 0;
    }
  }
  if (selectorPrefilters.size >= FAST_ATTR_SELECTOR_CACHE_LIMIT) {
    selectorPrefilters.clear();
  }
  const prefilter: SelectorPrefilter = { bloomMask: mask, type: mask === 0 ? undefined : null };
  selectorPrefilters.set(selector, prefilter);
  return prefilter;
}

/** Valid ASCII-lowercase attribute names mapped to their packed Bloom bit + metadata SMI; bounded. */
const validLowercaseAttributeNames = new Map<string, number>();
const LOWERCASE_ATTRIBUTE_NAME_LIMIT = 4096;

function cacheValidLowercaseAttributeName(name: string): number {
  if (validLowercaseAttributeNames.size >= LOWERCASE_ATTRIBUTE_NAME_LIMIT) {
    validLowercaseAttributeNames.clear();
  }
  const meta = computeAttrNameMeta(name);
  validLowercaseAttributeNames.set(name, meta);
  return meta;
}

// Wrapped in a function (not top-level): a top-level loop triggers V8 Sparkplug compilation
// of the entire runtime bundle's top-level script (~260 KB retained code and ~4 ms cold CPU).
function seedCommonAttributeNames(): void {
  for (const common of [
    "id",
    "class",
    "style",
    "role",
    "type",
    "name",
    "value",
    "disabled",
    "hidden",
    "tabindex",
    "dir",
    "contenteditable",
    "data-testid",
    "data-state",
    "data-disabled",
    "data-orientation",
    "data-highlighted",
    "aria-label",
    "aria-labelledby",
    "aria-describedby",
    "aria-hidden",
    "aria-disabled",
    "aria-expanded",
    "aria-selected",
    "aria-controls",
    "aria-owns",
    "aria-activedescendant",
    "aria-checked",
    "aria-current",
    "aria-haspopup",
    "aria-modal",
    "aria-invalid",
    "aria-required",
    "for",
    "href",
    "src",
    "alt",
    "title",
    "placeholder",
    "readonly",
    "required",
    "checked",
    "selected",
    "multiple",
    "slot",
    "popover",
    "open",
    "inert",
    "lang",
    // Optimization: a button's click activation asks hasAttribute for these two on every
    // click. A name without an entry here gets no Bloom bit, so the read went native even
    // when the mirror shows the element lacks it. One napi call fewer per click on a button
    // with a class and a type, 4.9% fewer instructions per click (t731 #3, t857).
    "commandfor",
    "popovertarget"
  ]) {
    lowercaseAttributeNames.add(common);
    validLowercaseAttributeNames.set(common, computeAttrNameMeta(common));
  }
}
seedCommonAttributeNames();

captureAttributeMethods(Element.prototype);

// Attr is a node, so it has the namespace lookups too, from its element.
for (const [name, lookup] of [
  ["lookupPrefix", lookupNamespacePrefix],
  ["lookupNamespaceURI", lookupNamespaceURIFor],
  ["isDefaultNamespace", isDefaultNamespaceOf]
] as const) {
  Object.defineProperty(Attr.prototype, name, {
    configurable: true,
    writable: true,
    value(this: Attr, argument: string | null) {
      return lookup(this, argument);
    }
  });
}

type AriaReflectedProperties = {
  [Property in Exclude<(typeof ariaPropertyNames)[number], "role">]: string | null;
} & {
  ariaActiveDescendantElement: Element | null;
} & {
  [Property in Exclude<AriaElementReferenceProperty, "ariaActiveDescendantElement">]:
    | readonly Element[]
    | null;
};
// The ARIA properties installed below.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
export interface Element extends AriaReflectedProperties {}

// ARIAMixin: each aria* property reflects its aria-* attribute as a nullable
// string, as role does above; ariaAutoComplete reflects aria-autocomplete.
beginPrototypeSetup(Element.prototype);
for (const property of ariaPropertyNames) {
  if (property === "role") {
    continue;
  }
  const attribute = `aria-${property.slice(4).toLowerCase()}`;
  Object.defineProperty(Element.prototype, property, {
    configurable: true,
    enumerable: true,
    get(this: Element): string | null {
      return getAttributeOf(this, attribute);
    },
    set(this: Element, value: string | null) {
      if (value == null) {
        removeAttributeOf(this, attribute);
      } else {
        setAttributeOf(this, attribute, String(value));
      }
    }
  });
}
installAriaElementReferenceProperties(Element.prototype);

export interface ScrollIntoViewOptions {
  behavior?: "auto" | "instant" | "smooth";
  block?: "start" | "center" | "end" | "nearest";
  inline?: "start" | "center" | "end" | "nearest";
}

defineEventHandlerAttributes(Element.prototype, elementEventHandlers);

installNodeMixins(
  Element.prototype,
  parentNodeMembers,
  childNodeMembers,
  nonDocumentTypeChildNodeMembers
);

// Attr is a Node: Node.prototype goes on its chain once both exist.
installAttrNodeMembers(Node.prototype, (attribute) =>
  attribute.ownerDocument === null
    ? Object.freeze([])
    : new NativeNodeList(attribute.ownerDocument, [])
);

/** The focus() steps for `element`, shared by Element's and HTMLElement's focus(). */
export function focusWithOptions(
  element: Element,
  options?: FocusOptions & { focusVisible?: boolean }
): void {
  const document = element.ownerDocument!;
  const before = document._activeElementRaw();
  focusElement(element, options?.focusVisible);
  // Chromium scrolls a newly focused element into view, centering it if needed.
  const focused = document._activeElementRaw();
  if (!options?.preventScroll && focused && focused !== before && nativeScrolling(focused)) {
    scrollIntoViewIfNeeded(focused);
  }
}
