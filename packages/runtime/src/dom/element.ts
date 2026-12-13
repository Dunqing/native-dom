// Element: attributes, shadow roots, selectors, geometry and the ARIA reflection.
import { beginPrototypeSetup } from "../prototype-setup.js";
import { FLAG_HAS_ATTRIBUTES, FLAG_HAS_DISABLED_ATTR } from "../tree-links.js";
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
import {
  cachedCollection,
  HTMLCollection,
  NativeNodeList,
  weaklyCachedCollection
} from "../collections.js";
import type { NodeIdRange } from "../query-results.js";
import { CSSStyleDeclaration } from "../css/style-declaration.js";
import {
  customElementDefinitionFor,
  customElementReactsToAttribute,
  customElementsBelow,
  notifyCustomElementAttributeChanged,
  notifyCustomElementChildrenParsed,
  notifyCustomElementConnected,
  notifyCustomElementDisconnected,
  notifyCustomElementsDisconnected,
  usesScopedRegistry,
  withCustomElementReactions
} from "../custom-element-lifecycle.js";
import { customElementsDefined } from "../custom-element-definitions.js";
import { isValidCustomElementName } from "../custom-elements.js";
import {
  type AriaElementReferenceProperty,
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
import { popoverAttributeChanged } from "../top-layer.js";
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
  noteShadowRootForStyle,
  styloCheckVisibility
} from "../layout/rendering.js";
import { recordOperation, runtimeStats } from "../stats.js";
import {
  canDeferElementInit,
  flushPendingElementInit,
  pendingElementAttribute,
  removePendingElementAttribute,
  setPendingElementAttribute
} from "../pending-element-init.js";
import {
  hasPointerCaptureForElement,
  releasePointerCaptureForElement,
  setPointerCaptureForElement
} from "../events/pointer-capture.js";
import { requestPointerLock } from "../events/pointer-lock.js";
import { HTMLFieldSetElement, HTMLInputElement, HTMLSlotElement } from "../index.js";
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
import { LINK_NEXT_SIBLING, LINK_PREVIOUS_SIBLING } from "../tree-links.js";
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
// `super` (performance.md; defaults.md, "Jest map retention").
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
    scrollLeft: 0,
    scrollTop: 0,
    formOwnerCacheVersion: -1,
    formOwnerCacheDocumentSerial: -1,
    formOwnerCache: null
  };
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
    if (customElementsDefined() && !usesScopedRegistry(this)) {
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
      init
    );
    this.#installShadowRoot(root, true);
    if (root.slotAssignment === "manual") {
      this[NODE_DOCUMENT]._native.setManualSlotAssignment(root._nativeId);
    }
    return root;
  }

  /** Wraps `rootId`, a shadow root the parser attached from `<template shadowrootmode>`. */
  _adoptDeclarativeShadowRoot(rootId: NodeId, init: ShadowRootInit): void {
    const root = new ShadowRoot(this[NODE_DOCUMENT], rootId, this, init);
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
    return (this.#rare === null || this.#rare.shadowRoot === null) && nodeIsIsolated.call(this);
  }

  focus(options?: FocusOptions & { focusVisible?: boolean }): void {
    focusWithOptions(this, options);
  }

  blur(): void {
    blurElement(this);
  }

  get innerHTML(): string {
    flushPendingElementInit(this);
    return this[NODE_DOCUMENT]._native.serializeChildren(this[NODE_ID]);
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
    blurRemovedFocusInChildren(this);
    // The parser takes the context's namespace from the store, except another namespace's
    // URI, which only the document keeps.
    const namespace = this[NODE_DOCUMENT]._fragmentContextNamespace(this[NODE_ID]);
    const hasObservers = hasMutationObservers(this[NODE_DOCUMENT]);
    const hasCustomElements = this[NODE_DOCUMENT]._hasCustomElementDefinitions();
    const connected = this.isConnected;
    const removedNodes = hasObservers ? [...this.childNodes] : null;
    // The custom elements that leave, read from the store before the children go.
    const disconnected = hasCustomElements && connected ? customElementsBelow(this) : null;
    this[NODE_DOCUMENT]._native.setInnerHtml(this[NODE_ID], html, namespace);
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
        : [...this.childNodes];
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
      return [...this.childNodes];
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
    this.replaceChildren(fragmentFromHtml(this[NODE_DOCUMENT], String(html), this[NODE_ID], true));
  }

  getHTML(options: { serializableShadowRoots?: boolean; shadowRoots?: ShadowRoot[] } = {}): string {
    return options.serializableShadowRoots || (options.shadowRoots?.length ?? 0) > 0
      ? serializeChildHTMLWithShadowRoots(this, options)
      : this.innerHTML;
  }

  get outerHTML(): string {
    flushPendingElementInit(this);
    return this[NODE_DOCUMENT]._native.serializeNode(this[NODE_ID]);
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
    rare.style ??= new CSSStyleDeclaration(getAttributeOf(this, "style") ?? "", this);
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
    // Layout off: all geometry is zero, as in jsdom (docs/design/defaults.md).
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
    if (name?.length === 4 && this instanceof HTMLInputElement && asciiLowercase(name) === "type") {
      const previousType = canonicalInputType(this);
      this.#setAttribute(name, value);
      applyInputTypeChange(this, previousType);
      return;
    }
    if (name?.length === 7 && this instanceof HTMLElement && asciiLowercase(name) === "popover") {
      const oldValue = getAttributeOf(this, "popover");
      this.#setAttribute(name, value);
      popoverAttributeChanged(this, oldValue);
      return;
    }
    this.#setAttribute(name, value);
    if (
      name?.length === 8 &&
      this instanceof HTMLFieldSetElement &&
      asciiLowercase(name) === "disabled"
    ) {
      blurFocusInDisabledFieldset(this);
    } else if (this[NODE_DOCUMENT]._activeElementRaw() === this) {
      blurAfterFocusAttributeChange(this, asciiLowercase(String(name)), false);
    }
  }

  #setAttribute(name: string, value: string): void {
    if (runtimeStats.enabled) {
      recordOperation("setAttribute");
    }
    let normalizedName: string;
    let knownLowercase = false;
    if (typeof name === "string" && !exactAttributeName && validLowercaseAttributeNames.has(name)) {
      normalizedName = name;
      knownLowercase = true;
    } else {
      validateAttributeName(name, "setAttribute", "Element");
      normalizedName = this.#normalizeAttributeName(name);
      if (
        typeof name === "string" &&
        normalizedName === name &&
        lowercaseAttributeNames.has(name)
      ) {
        if (validLowercaseAttributeNames.size >= LOWERCASE_ATTRIBUTE_NAME_LIMIT) {
          validLowercaseAttributeNames.clear();
        }
        validLowercaseAttributeNames.add(name);
        knownLowercase = true;
      }
    }
    const shouldSyncFormNames =
      (normalizedName === "id" || normalizedName === "name") &&
      this instanceof HTMLElement &&
      isFormAssociatedElement(this);
    const stringValue = toDOMString(value);
    if (
      normalizedName === "sandbox" &&
      this instanceof HTMLElement &&
      this.localName === "iframe"
    ) {
      reportInvalidIframeSandboxFlags(this, stringValue);
    }
    const windowNameFromAttribute = normalizedName === "name" && exposesWindowName(this);
    const shouldSyncWindowName =
      (normalizedName === "id" || windowNameFromAttribute) && stringValue !== "";
    const document = this[NODE_DOCUMENT];
    const hasObservers = hasAttributeMutationObservers(document);
    const hasCustomElements = document._hasCustomElementDefinitions();
    // Only an observed attribute of a custom element (or `disabled`) enqueues a reaction,
    // which needs the old value; the definition is on the element, so no lookup by name.
    const customElementReacts =
      hasCustomElements && customElementReactsToAttribute(this, normalizedName);
    if (
      (hasAnyStoredAttributeNodes || normalizedName.charCodeAt(0) === 120) &&
      !suppressedAttributeNodeSync.has(this)
    ) {
      const inferredNamespace = inferredAttributeNamespace(normalizedName);
      if (inferredNamespace !== null || elementAttributeNodes.has(this)) {
        setStoredAttributeNode(this, normalizedName, inferredNamespace, stringValue);
      }
    }
    // An element without a parent, children or shadow root defers its init, as no selector
    // run from another node reaches it; one with a pending init has none of them. The reads
    // come from the tree-link mirror, without a napi call when it answers. Observers of
    // other nodes can't see a parentless element, so it defers with them too.
    const deferred =
      !hasCustomElements &&
      (this[PENDING_INIT] !== null || this._isIsolated()) &&
      !(hasObservers && mayObserveParentlessNode(this));
    if (deferred || (!hasObservers && !customElementReacts)) {
      if (deferred) {
        setPendingElementAttribute(this, normalizedName, stringValue);
        if (normalizedName === "style") {
          this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
        }
        // A deferred element has no parent, so it is not rendered and asking costs a napi call.
        document._bumpMutationVersion(false, false);
        runAttributeChangeSteps(this, normalizedName);
        return;
      }
      flushPendingElementInit(this);
      const changed = document._native.setAttribute(this[NODE_ID], normalizedName, stringValue);
      if (changed !== false) {
        if (normalizedName === "style") {
          this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
        }
        const styleRelevant = styleRelevantAttribute(normalizedName, this, knownLowercase);
        const connected = styleRelevant || shouldSyncWindowName ? this.isConnected : false;
        // An element without a parent (one with children, which doesn't defer) isn't rendered;
        // the mirror says so without the napi call behind getRootNode().
        document._bumpMutationVersion(
          styleRelevant &&
            (connected || (this._parentId() !== null && document._isRenderedForStyle(this))),
          false
        );
        runAttributeChangeSteps(this, normalizedName);
        if (shouldSyncWindowName && connected) {
          document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
        }
        if (shouldSyncFormNames) {
          syncAssociatedFormNamedProperties(this);
        }
      } else {
        // An unchanged write still clears explicit ARIA element references, restarts img
        // loading, and restores window/form named properties if a shadowing expando was deleted.
        runAttributeChangeSteps(this, normalizedName);
        if (shouldSyncWindowName && this.isConnected) {
          document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
        }
        if (shouldSyncFormNames) {
          document._bumpMutationVersion(false, false);
          syncAssociatedFormNamedProperties(this);
        }
      }
      return;
    }

    flushPendingElementInit(this);
    // Read the old value only for a custom element callback or an observer
    // that asked for it; decide which observers are interested before the
    // change, as the DOM queues their records.
    const mutationPlan = hasObservers ? planAttributeMutation(this, normalizedName) : null;
    const oldValue =
      customElementReacts || mutationPlan?.needsOldValue
        ? getAttributeOf(this, normalizedName)
        : null;
    const changed = document._native.setAttribute(this[NODE_ID], normalizedName, stringValue);
    if (changed !== false) {
      if (normalizedName === "style") {
        this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
      }
      document._bumpMutationVersion(
        styleRelevantAttribute(normalizedName, this, knownLowercase) &&
          document._isRenderedForStyle(this),
        false
      );
      runAttributeChangeSteps(this, normalizedName);
      if (shouldSyncWindowName && this.isConnected) {
        document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
      }
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this);
      }
    } else {
      runAttributeChangeSteps(this, normalizedName);
      if (shouldSyncWindowName && this.isConnected) {
        document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
      }
      if (shouldSyncFormNames) {
        document._bumpMutationVersion(false, false);
        syncAssociatedFormNamedProperties(this);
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
    const normalizedName = this.#normalizeAttributeName(name);
    if (this[PENDING_INIT] !== null) {
      const pendingValue = pendingElementAttribute(this, normalizedName);
      if (pendingValue !== undefined) {
        return pendingValue;
      }
    }
    return this[NODE_DOCUMENT]._native.getAttribute(this[NODE_ID], normalizedName);
  }

  /**
   * Fused inline-style write for `CSSStyleDeclaration.#setProperty`: writes directly to
   * native-core without a `cssText` string round-trip or second N-API call on the common
   * connected path (no observers, no custom-element reactions, no Attr node, not deferred).
   * Returns -1 to fall back to `setPropertyCssText`, 0 if invalid/unchanged, 1 if written.
   */
  _setInlineStyleProperty(
    stylo: {
      setPropertyOnElement?(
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
    if (typeof stylo.setPropertyOnElement !== "function") {
      return -1;
    }
    const document = this[NODE_DOCUMENT];
    if (
      this[PENDING_INIT] !== null ||
      hasAttributeMutationObservers(document) ||
      (hasAnyStoredAttributeNodes && elementAttributeNodes.has(this)) ||
      (document._hasCustomElementDefinitions() && customElementReactsToAttribute(this, "style")) ||
      this._isIsolated()
    ) {
      return -1;
    }
    const result = stylo.setPropertyOnElement(
      document._native,
      this[NODE_ID],
      property,
      text,
      important
    );
    if (result === 0) {
      return 0;
    }
    if (runtimeStats.enabled) {
      recordOperation("setAttribute");
    }
    if (result === 2 && !document._mayAnimate) {
      document._mayAnimate = true;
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
   * Fast path for `CSSStyleDeclaration.#syncText`: writes the already-serialized `"style"`
   * attribute directly without re-validating the name, checking form/window names, or
   * syncing back into `this.#rare.style`.
   */
  _setStyleAttributeFromDeclaration(cssText: string): void {
    const document = this[NODE_DOCUMENT];
    if (runtimeStats.enabled) {
      recordOperation("setAttribute");
    }
    if (!document._mayAnimate) {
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
      setPendingElementAttribute(this, "style", cssText);
      document._bumpMutationVersion(false, false);
      runAttributeChangeSteps(this, "style");
      return;
    }
    if (!hasObservers && !customElementReacts) {
      flushPendingElementInit(this);
      document._native.setAttribute(this[NODE_ID], "style", cssText);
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
    document._native.setAttribute(this[NODE_ID], "style", cssText);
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
    if (!this[NODE_DOCUMENT]._mayAnimate) {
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
    const normalizedName = this.#normalizeAttributeName(name);
    if (this[PENDING_INIT] !== null) {
      const pendingValue = pendingElementAttribute(this, normalizedName);
      if (pendingValue !== undefined) {
        return pendingValue !== null;
      }
    }
    const document = this[NODE_DOCUMENT];
    const flags = document._links.flags(this[NODE_ID]);
    if (
      flags !== undefined &&
      ((flags & FLAG_HAS_ATTRIBUTES) === 0 ||
        (normalizedName === "disabled" && (flags & FLAG_HAS_DISABLED_ATTR) === 0))
    ) {
      return false;
    }
    // Native answers without making the value a string.
    return document._native.hasAttribute(this[NODE_ID], normalizedName);
  }

  hasAttributes(): boolean {
    const pendingInit = this[PENDING_INIT];
    if (pendingInit !== null && pendingInit.attributeNames.length > 0) {
      return true;
    }
    if (!elementAttributeNodes.has(this)) {
      const flags = this[NODE_DOCUMENT]._links.flags(this[NODE_ID]);
      if (flags !== undefined) {
        return (flags & FLAG_HAS_ATTRIBUTES) !== 0;
      }
    }
    return this.getAttributeNames().length > 0;
  }

  getAttributeNames(): string[] {
    const pendingInit = this[PENDING_INIT];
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
    rare.attributes ??= new NamedNodeMap(this._attributeNodes(), this, true);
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
    const normalizedSelector = normalizeSelectorForMethod(selector, "matches", this);
    try {
      flushPendingElementInit(this);
      return this[NODE_DOCUMENT]._matchesSelector(this[NODE_ID], normalizedSelector);
    } catch {
      throw invalidSelectorError("matches", selectorReceiverName(this), normalizedSelector);
    }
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
    if (name?.length === 4 && this instanceof HTMLInputElement && asciiLowercase(name) === "type") {
      const previousType = canonicalInputType(this);
      this.#removeAttribute(name);
      applyInputTypeChange(this, previousType);
      return;
    }
    if (name?.length === 7 && this instanceof HTMLElement && asciiLowercase(name) === "popover") {
      const oldValue = getAttributeOf(this, "popover");
      this.#removeAttribute(name);
      popoverAttributeChanged(this, oldValue);
      return;
    }
    this.#removeAttribute(name);
    if (this[NODE_DOCUMENT]._activeElementRaw() === this) {
      blurAfterFocusAttributeChange(this, asciiLowercase(String(name)), true);
    }
  }

  #removeAttribute(name: string): void {
    if (runtimeStats.enabled) {
      recordOperation("removeAttribute");
    }
    const normalizedName = this.#normalizeAttributeName(name);
    const shouldSyncFormNames =
      (normalizedName === "id" || normalizedName === "name" || normalizedName === "form") &&
      this instanceof HTMLElement &&
      isFormAssociatedElement(this);
    // Observers and custom elements see the old value; otherwise only whether there was one
    // matters, which native answers without making the value a string.
    const hasObservers = hasMutationObservers(this[NODE_DOCUMENT]);
    const hasCustomElements = this[NODE_DOCUMENT]._hasCustomElementDefinitions();
    const customElementReacts =
      hasCustomElements && customElementReactsToAttribute(this, normalizedName);
    const oldValue =
      hasObservers || customElementReacts ? getAttributeOf(this, normalizedName) : null;
    if (
      oldValue === null &&
      (hasObservers || customElementReacts || !hasAttributeOf(this, normalizedName))
    ) {
      return;
    }
    if (!suppressedAttributeNodeSync.has(this)) {
      detachStoredAttributeNodesByName(this, normalizedName);
    }
    if (canDeferElementInit(this, hasObservers, hasCustomElements)) {
      // Removals aren't deferred: a removed attribute set again goes last (Chromium and
      // the DOM Standard), which a pending entry kept in place can't express.
      removePendingElementAttribute(this, normalizedName);
      this[NODE_DOCUMENT]._native.removeAttribute(this[NODE_ID], normalizedName);
      this.#syncStyleObjectFromAttribute(normalizedName, null);
      // Not rendered: a deferred element has no parent.
      this[NODE_DOCUMENT]._bumpMutationVersion(false, false);
      runAttributeChangeSteps(this, normalizedName);
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this);
      }
      return;
    }
    flushPendingElementInit(this);
    this[NODE_DOCUMENT]._native.removeAttribute(this[NODE_ID], normalizedName);
    this.#syncStyleObjectFromAttribute(normalizedName, null);
    this[NODE_DOCUMENT]._bumpMutationVersion(
      styleRelevantAttribute(normalizedName, this) && this[NODE_DOCUMENT]._isRenderedForStyle(this),
      false
    );
    runAttributeChangeSteps(this, normalizedName);
    if (shouldSyncFormNames) {
      syncAssociatedFormNamedProperties(this);
    }
    notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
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

  toggleAttribute(name: string, forced?: boolean): boolean {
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
    flushPendingElementInit(this);
    const normalizedSelector = normalizeSelectorForMethod(selector, "closest", this);
    let id: NodeId | null;
    try {
      id = this[NODE_DOCUMENT]._closest(this[NODE_ID], normalizedSelector);
    } catch {
      throw invalidSelectorError("closest", selectorReceiverName(this), normalizedSelector);
    }
    return id == null ? null : (this[NODE_DOCUMENT]._wrap(id) as Element);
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
/** Attribute names already verified both valid and ASCII-lowercase; bounded. */
const validLowercaseAttributeNames = new Set<string>();
const LOWERCASE_ATTRIBUTE_NAME_LIMIT = 4096;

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
