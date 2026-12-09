// Element: attributes, shadow roots, selectors, geometry and the ARIA reflection.
import {
  Attr,
  attrForElement,
  attributeNodeKey,
  attrOwnerElementSymbol,
  attrValueSymbol,
  detachStoredAttributeNode,
  detachStoredAttributeNodesByName,
  elementAttributeNodes,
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
  reportInvalidIframeSandboxFlags
} from "../html-interaction.js";
import { popoverAttributeChanged } from "../top-layer.js";
import type { NodeId } from "../node-id.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";
import {
  deliverAttributeMutation,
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
import { loadParsedImages } from "../html/image-loading.js";
import { liveElementChildren } from "../html/script-running.js";
import type { ShadowRootInit } from "./shadow-root.js";
import { HTMLElement, ShadowRoot } from "../index.js";

// Merges with the AriaReflectedProperties interface below.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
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

// Node's _isIsolated, called directly: element-interface methods don't read members through
// `super` (performance.md; defaults.md, "Jest map retention").
const nodeIsIsolated = Node.prototype._isIsolated;

export class Element extends Node {
  #attributes: NamedNodeMap | null = null;
  #children: HTMLCollection<Element> | null = null;
  #classList: DOMTokenList | null = null;
  #dataset: DOMStringMap | null = null;
  #part: DOMTokenList | null = null;
  #localName: string | null = null;
  /**
   * The namespace of an element made by createElement, which keeps it here rather than in
   * its document's maps; undefined when the document records or infers it.
   */
  _recordedNamespace: string | null | undefined = undefined;
  #tagName = "";
  /** The `_serial` of the document `#tagName` was computed in: a serial, so an adopted element doesn't keep its old document. */
  #tagNameDocumentSerial = -1;
  // Whether this HTML document lowercases this element's attribute names, once known.
  #lowercasesAttributeNames: boolean | null = null;
  #shadowRoot: ShadowRoot | null = null;
  #style: CSSStyleDeclaration | null = null;
  #scrollLeft = 0;
  #scrollTop = 0;

  get children(): HTMLCollection<Element> {
    // One live collection per element, as the DOM Standard requires: el.children === el.children.
    this.#children ??= liveElementChildren(this, () => {
      flushPendingElementInit(this);
      return this._document._native.elementChildren(this._id);
    });
    return this.#children;
  }

  get childElementCount(): number {
    flushPendingElementInit(this);
    return this._document._native.childElementCount(this._id);
  }

  get firstElementChild(): Element | null {
    flushPendingElementInit(this);
    const id = this._document._native.firstElementChild(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get lastElementChild(): Element | null {
    flushPendingElementInit(this);
    const id = this._document._native.lastElementChild(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get previousElementSibling(): Element | null {
    const id = this._document._native.previousElementSibling(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get nextElementSibling(): Element | null {
    const id = this._document._native.nextElementSibling(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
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
    const tagName = (this as Record<symbol, unknown>)[elementTagNameSymbol];
    if (typeof tagName === "string") {
      return tagName;
    }
    const document = this._document;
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
    this.#localName ??= this._document._localNameFor(this._id, this._nativeNodeName);
    return this.#localName;
  }

  get namespaceURI(): string | null {
    const namespaceURI = (this as Record<symbol, unknown>)[elementNamespaceURISymbol];
    if (typeof namespaceURI === "string") {
      return namespaceURI;
    }
    const recorded = this._recordedNamespace;
    if (recorded !== undefined) {
      return recorded;
    }
    return this._document._namespaceFor(this._id);
  }

  get prefix(): string | null {
    return this._document._prefixFor(this._id);
  }

  get shadowRoot(): ShadowRoot | null {
    return this.#shadowRoot?.mode === "open" ? this.#shadowRoot : null;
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
    const current = this.#shadowRoot;
    if (current) {
      // A declarative shadow root the element's own script hydrates: the DOM Standard's
      // attach a shadow root empties it and hands it back.
      if (current._declarative && current.mode === mode) {
        current._declarative = false;
        current.replaceChildren();
        return current;
      }
      throw new DOMException("Shadow root has already been attached.", "NotSupportedError");
    }
    const root = new ShadowRoot(
      this._document,
      this._document._native.createDocumentFragment(),
      this,
      init
    );
    this.#installShadowRoot(root, true);
    if (root.slotAssignment === "manual") {
      this._document._native.setManualSlotAssignment(root._nativeId);
    }
    return root;
  }

  /** Wraps `rootId`, a shadow root the parser attached from `<template shadowrootmode>`. */
  _adoptDeclarativeShadowRoot(rootId: NodeId, init: ShadowRootInit): void {
    const root = new ShadowRoot(this._document, rootId, this, init);
    root._declarative = true;
    root._availableToElementInternals = true;
    this.#installShadowRoot(root, false);
  }

  #installShadowRoot(root: ShadowRoot, attachNative: boolean): void {
    this._document._storeWrapper(root._nativeId, root);
    // Selectors run in the shadow tree see the host's attributes (:host(.a)).
    flushPendingElementInit(this);
    if (attachNative) {
      this._document._native.attachShadowRoot(this._id, root._nativeId);
    }
    this._document._keepWithTree(this, root);
    noteShadowRootForStyle(root);
    this.#shadowRoot = root;
    Object.defineProperty(this, elementShadowRootSymbol, {
      configurable: true,
      value: root
    });
  }

  /** ElementInternals.shadowRoot: an open shadow root, or a declarative one in either mode. */
  _shadowRootForInternals(): ShadowRoot | null {
    const root = this.#shadowRoot;
    return root && (root.mode === "open" || root._availableToElementInternals) ? root : null;
  }

  override _isIsolated(): boolean {
    return this.#shadowRoot === null && nodeIsIsolated.call(this);
  }

  focus(options?: FocusOptions & { focusVisible?: boolean }): void {
    focusWithOptions(this, options);
  }

  blur(): void {
    blurElement(this);
  }

  get innerHTML(): string {
    flushPendingElementInit(this);
    return this._document._native.serializeChildren(this._id);
  }

  set innerHTML(value: string) {
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#setInnerHTML(value));
      return;
    }
    this.#setInnerHTML(value);
  }

  #setInnerHTML(value: string): void {
    const html = markupFromNullable(value);
    flushPendingElementInit(this);
    blurRemovedFocusInChildren(this);
    // The parser takes the context's namespace from the store, except another namespace's
    // URI, which only the document keeps.
    const namespace = this._document._fragmentContextNamespace(this._id);
    const hasObservers = hasMutationObservers(this._document);
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (!hasObservers && !hasCustomElements) {
      this._document._native.setInnerHtml(this._id, html, namespace);
      if (namespace !== undefined) {
        this._document._recordParsedOtherNamespaces(this._id, namespace);
      }
      this._document._bumpMutationVersion();
      if (this.isConnected) {
        this._document._installWindowNamedPropertiesForSubtree(this);
      }
      this._document._addFormNamedPropertiesForInsertion(this._id, [this._id]);
      this._document._uncheckRadiosForInsertion(this._id, null, null);
      loadParsedImages(this, html);
      return;
    }

    const connected = this.isConnected;
    const removedNodes = hasObservers ? [...this.childNodes] : [];
    // The custom elements that leave, read from the store before the children go.
    const disconnected = hasCustomElements && connected ? customElementsBelow(this) : null;
    this._document._native.setInnerHtml(this._id, html, namespace);
    if (namespace !== undefined) {
      this._document._recordParsedOtherNamespaces(this._id, namespace);
    }
    this._document._bumpMutationVersion();
    if (connected) {
      this._document._installWindowNamedPropertiesForSubtree(this);
    }
    this._document._addFormNamedPropertiesForInsertion(this._id, [this._id]);
    this._document._uncheckRadiosForInsertion(this._id, null, null);
    loadParsedImages(this, html);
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
        removedNodes,
        attributeName: null,
        oldValue: null
      });
    }
  }

  /** The children, wrapped without running custom element constructors. */
  #childrenWithoutConstruction(): Node[] {
    this._document._customElementConstructionSuppressed++;
    try {
      return [...this.childNodes];
    } finally {
      this._document._customElementConstructionSuppressed--;
    }
  }

  getInnerHTML(options: { includeShadowRoots?: boolean } = {}): string {
    return options.includeShadowRoots
      ? serializeChildHTMLWithShadowRoots(this, options)
      : this.innerHTML;
  }

  /** Replaces the children with `html` parsed in this element's context, declarative shadow roots included. */
  setHTMLUnsafe(html: string): void {
    this.replaceChildren(fragmentFromHtml(this._document, String(html), this._id, true));
  }

  getHTML(options: { serializableShadowRoots?: boolean; shadowRoots?: ShadowRoot[] } = {}): string {
    return options.serializableShadowRoots || (options.shadowRoots?.length ?? 0) > 0
      ? serializeChildHTMLWithShadowRoots(this, options)
      : this.innerHTML;
  }

  get outerHTML(): string {
    flushPendingElementInit(this);
    return this._document._native.serializeNode(this._id);
  }

  set outerHTML(value: string) {
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#setOuterHTML(value));
      return;
    }
    this.#setOuterHTML(value);
  }

  #setOuterHTML(value: string): void {
    const html = markupFromNullable(value);
    flushPendingElementInit(this);
    const parentId = this._document._native.parentNode(this._id);
    if (parentId == null) {
      return;
    }
    if (parentId === this._document._nativeId) {
      throw new DOMException(
        "Failed to set the 'outerHTML' property on 'Element': This element's parent is of type '#document', which is not an element node.",
        "NoModificationAllowedError"
      );
    }
    // The replacement is parsed in the parent's context (a body element for a fragment).
    const namespace = this._document._fragmentContextNamespace(parentId);
    blurRemovedFocus(this);
    if (!hasMutationObservers(this._document) && !this._document._hasCustomElementDefinitions()) {
      // The replacement lands between these siblings, which only matter to wrapped forms and
      // to checked radios.
      const hasFormsAbove = this._document._hasFormWrappers();
      const mayUncheckRadios = this._document._native.mayHaveCheckedElements();
      const previousSiblingId =
        hasFormsAbove || mayUncheckRadios
          ? (this._document._native.previousSibling(this._id) ?? null)
          : null;
      const nextSiblingId =
        hasFormsAbove || mayUncheckRadios
          ? (this._document._native.nextSibling(this._id) ?? null)
          : null;
      if (this._document._native.replaceWithHtmlFragment(this._id, html, namespace)) {
        if (namespace !== undefined) {
          this._document._recordParsedOtherNamespaces(parentId, namespace);
        }
        this._document._bumpMutationVersion();
        const parent = this._document._wrap(parentId);
        if (parent.isConnected) {
          this._document._installWindowNamedPropertiesForSubtree(parent);
        }
        if (hasFormsAbove) {
          this._document._addFormNamedPropertiesForInsertedRange(
            parentId,
            previousSiblingId,
            nextSiblingId
          );
        }
        if (mayUncheckRadios) {
          this._document._uncheckRadiosForInsertedRange(parentId, previousSiblingId, nextSiblingId);
        }
        loadParsedImages(parent, html);
      }
      return;
    }
    const parent = this._document._wrap(parentId);
    const fragment = fragmentFromHtml(this._document, html, parentId);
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
    this.#classList ??= new DOMTokenList(this, "class");
    return this.#classList;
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
    this.#dataset ??= createDataset(this);
    return this.#dataset;
  }

  /** The element's part names, for ::part() (CSS Shadow Parts). */
  get part(): DOMTokenList {
    this.#part ??= new DOMTokenList(this, "part");
    return this.#part;
  }

  set part(value: string | DOMTokenList) {
    setAttributeOf(this, "part", String(value));
  }

  get style(): CSSStyleDeclaration {
    this.#style ??= new CSSStyleDeclaration(getAttributeOf(this, "style") ?? "", this);
    return this.#style;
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
    const document = this._document;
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
    return this.#scrollLeft === 0 || this.#hiddenScroller()
      ? 0
      : unzoomScroll(this.#scrollLeft, scrollZoom(this));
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
    if (
      (this.#scrollLeft === 0 && this.#scrollTop === 0) ||
      !nativeScrolling(this) ||
      isScrollAnimating(this) ||
      // Boxless elements keep their offsets, which Chromium restores when they are laid out.
      layoutBoxOf(this) == null
    ) {
      return;
    }
    const x = clampScroll(this, this.#scrollLeft, "width");
    const y = clampScroll(this, this.#scrollTop, "height");
    if (x !== this.#scrollLeft || y !== this.#scrollTop) {
      this.#scrollLeft = x;
      this.#scrollTop = y;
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
    this.#scrollLeft = clampScroll(this, normalizeScrollValue(value) * scrollZoom(this), "width");
    pushScrollOffset(this, this.#scrollLeft, this.#scrollTop);
    notifyIntersectionObservers();
  }

  get scrollTop(): number {
    this.#reclampScroll();
    return this.#scrollTop === 0 || this.#hiddenScroller()
      ? 0
      : unzoomScroll(this.#scrollTop, scrollZoom(this));
  }

  set scrollTop(value: number) {
    if (nativeScrolling(this)) {
      scrollElement(this, undefined, normalizeScrollValue(value) * scrollZoom(this), "auto");
      return;
    }
    this.#scrollTop = clampScroll(this, normalizeScrollValue(value) * scrollZoom(this), "height");
    pushScrollOffset(this, this.#scrollLeft, this.#scrollTop);
    notifyIntersectionObservers();
  }

  /** The scroll offset, for the runtime's own use (not through page-replaceable accessors). */
  _scrollPosition(): [number, number] {
    this.#reclampScroll();
    return [this.#scrollLeft, this.#scrollTop];
  }

  /** Moves the scroll offset (clamped) without events or snapping; true when it changed. */
  _setScrollOffset(left: number, top: number): boolean {
    const x = Number.isFinite(left) ? clampScroll(this, left, "width") : this.#scrollLeft;
    const y = Number.isFinite(top) ? clampScroll(this, top, "height") : this.#scrollTop;
    if (x === this.#scrollLeft && y === this.#scrollTop) {
      return false;
    }
    this.#scrollLeft = x;
    this.#scrollTop = y;
    pushScrollOffset(this, x, y);
    noteScrollOffset(this, x !== 0 || y !== 0);
    notifyIntersectionObservers();
    return true;
  }

  /** Drops the scroll offset as the element leaves the tree (resetRemovedScrollOffsets). */
  _resetScrollOffset(): void {
    this.#scrollLeft = 0;
    this.#scrollTop = 0;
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
        return svg
          ? new DOMRect(svg.minX, svg.minY, svg.maxX - svg.minX, svg.maxY - svg.minY)
          : new DOMRect(0, 0, 0, 0);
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
        return new DOMRectList(
          ILLEGAL_CONSTRUCTOR_SYMBOL,
          svg ? [new DOMRect(svg.minX, svg.minY, svg.maxX - svg.minX, svg.maxY - svg.minY)] : []
        );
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
    } else if (this._document._activeElementRaw() === this) {
      blurAfterFocusAttributeChange(this, asciiLowercase(String(name)), false);
    }
  }

  #setAttribute(name: string, value: string): void {
    if (runtimeStats.enabled) {
      recordOperation("setAttribute");
    }
    validateAttributeName(name, "setAttribute", "Element");
    const normalizedName = this.#normalizeAttributeName(name);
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
    const hasObservers = hasMutationObservers(this._document);
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    // Only an observed attribute of a custom element (or `disabled`) enqueues a reaction,
    // which needs the old value; the definition is on the element, so no lookup by name.
    const customElementReacts =
      hasCustomElements && customElementReactsToAttribute(this, normalizedName);
    if (!suppressedAttributeNodeSync.has(this)) {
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
      (this._pendingInit !== null || this._isIsolated()) &&
      !(hasObservers && mayObserveParentlessNode(this));
    if (deferred || (!hasObservers && !customElementReacts)) {
      const connected = !deferred && this.isConnected;
      if (deferred) {
        setPendingElementAttribute(this, normalizedName, stringValue);
        this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
        // A deferred element has no parent, so it is not rendered and asking costs a napi call.
        this._document._bumpMutationVersion(false, false);
        runAttributeChangeSteps(this, normalizedName);
        return;
      }
      flushPendingElementInit(this);
      this._document._native.setAttribute(this._id, normalizedName, stringValue);
      this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
      // An element without a parent (one with children, which doesn't defer) isn't rendered;
      // the mirror says so without the napi call behind getRootNode().
      this._document._bumpMutationVersion(
        styleRelevantAttribute(normalizedName, this) &&
          (connected || (this._parentId() !== null && this._document._isRenderedForStyle(this))),
        false
      );
      runAttributeChangeSteps(this, normalizedName);
      if (shouldSyncWindowName && (connected || this.isConnected)) {
        this._document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
      }
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this);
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
    this._document._native.setAttribute(this._id, normalizedName, stringValue);
    this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
    this._document._bumpMutationVersion(
      styleRelevantAttribute(normalizedName, this) && this._document._isRenderedForStyle(this),
      false
    );
    runAttributeChangeSteps(this, normalizedName);
    if (shouldSyncWindowName && this.isConnected) {
      this._document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
    }
    if (shouldSyncFormNames) {
      syncAssociatedFormNamedProperties(this);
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
    const pendingValue = pendingElementAttribute(this, normalizedName);
    return pendingValue === undefined
      ? this._document._native.getAttribute(this._id, normalizedName)
      : pendingValue;
  }

  #syncStyleObjectFromAttribute(name: string, value: string | null): void {
    if (name !== "style") {
      return;
    }
    const cssText = value ?? "";
    // Before the mutation's style change is noted: an inline transition starts with it.
    if (!this._document._mayAnimate) {
      this._document._noteAnimationText(cssText);
    }
    if (this.#style && this.#style.cssText !== cssText) {
      this.#style._setCssTextFromAttribute(cssText);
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
    const storedAttributes = elementAttributeNodes.get(this);
    const hasStoredNonNullNamespaceAttribute =
      normalizedNamespace !== null &&
      [...(storedAttributes?.values() ?? [])].some(
        (attribute) => attribute.name === normalizedName && attribute.namespaceURI !== null
      );
    const shouldPreserveNullNamespaceAttribute =
      normalizedNamespace !== null &&
      normalizedNamespace !== XMLNS_NAMESPACE &&
      previousNullNamespaceValue !== null &&
      (storedAttributeNode(this, null, normalizedName) !== null ||
        !hasStoredNonNullNamespaceAttribute);
    if (
      shouldPreserveNullNamespaceAttribute &&
      storedAttributeNode(this, null, normalizedName) === null
    ) {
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
      const mutationPlan = hasMutationObservers(this._document)
        ? planAttributeMutation(this, localName, normalizedNamespace)
        : null;
      this._document._native.setAttribute(this._id, normalizedName, String(value));
      if (normalizedNamespace === XML_NAMESPACE && normalizedName === "xml:lang") {
        // The store keys attributes by qualified name; `:lang()` reads xml:lang only in the
        // XML namespace, which it can't tell on an HTML element of an HTML document.
        this._document._native.setXmlLangNamespaced(this._id);
      }
      if (shouldPreserveNullNamespaceAttribute && previousNullNamespaceValue !== null) {
        this._document._native.setAttribute(this._id, normalizedName, previousNullNamespaceValue);
      }
      this._document._bumpMutationVersion();
      if (this._document._hasCustomElementDefinitions()) {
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
      if (shouldPreserveNullNamespaceAttribute && previousNullNamespaceValue !== null) {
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
    const pendingValue = pendingElementAttribute(this, normalizedName);
    // Native answers without making the value a string.
    return pendingValue === undefined
      ? this._document._native.hasAttribute(this._id, normalizedName)
      : pendingValue !== null;
  }

  hasAttributes(): boolean {
    return this.getAttributeNames().length > 0;
  }

  getAttributeNames(): string[] {
    const nextNames = this._document._native.attributeNames(this._id);
    const pendingInit = this._pendingInit;
    if (pendingInit) {
      for (const name of pendingInit.attributeNames) {
        if (!nextNames.includes(name)) {
          nextNames.push(name);
        }
      }
    }
    const storedAttributes = elementAttributeNodes.get(this);
    if (!storedAttributes || storedAttributes.size === 0) {
      return nextNames;
    }
    const storedByName = new Map<string, Attr[]>();
    for (const attribute of storedAttributes.values()) {
      const names = storedByName.get(attribute.name);
      if (names) {
        names.push(attribute);
      } else {
        storedByName.set(attribute.name, [attribute]);
      }
    }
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
    this.#attributes ??= new NamedNodeMap(this._attributeNodes(), this, true);
    return this.#attributes;
  }

  /**
   * The element's attribute names as one string, which changes when its attributes are
   * added, removed or reordered, or null while it has deferred attributes: its live
   * NamedNodeMap refills only when this changes (or an Attr record does).
   */
  _attributeNamesKey(): string | null {
    return this._pendingInit === null ? this._document._native.attributeNamesKey(this._id) : null;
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
    const storedByName = new Map<string, Attr[]>();
    for (const attribute of stored.values()) {
      const attributes = storedByName.get(attribute.name);
      if (attributes) {
        attributes.push(attribute);
      } else {
        storedByName.set(attribute.name, [attribute]);
      }
    }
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
      return this._document._matchesSelector(this._id, normalizedSelector);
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
    if (this._document._activeElementRaw() === this) {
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
    const hasObservers = hasMutationObservers(this._document);
    const hasCustomElements = this._document._hasCustomElementDefinitions();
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
    const deferred = canDeferElementInit(this, hasObservers, hasCustomElements);
    if (deferred || (!hasObservers && !customElementReacts)) {
      if (deferred) {
        // Removals aren't deferred: a removed attribute set again goes last (Chromium and
        // the DOM Standard), which a pending entry kept in place can't express.
        removePendingElementAttribute(this, normalizedName);
        this._document._native.removeAttribute(this._id, normalizedName);
        this.#syncStyleObjectFromAttribute(normalizedName, null);
        // Not rendered: a deferred element has no parent.
        this._document._bumpMutationVersion(false, false);
        runAttributeChangeSteps(this, normalizedName);
        if (shouldSyncFormNames) {
          syncAssociatedFormNamedProperties(this);
        }
        return;
      }
      flushPendingElementInit(this);
      this._document._native.removeAttribute(this._id, normalizedName);
      this.#syncStyleObjectFromAttribute(normalizedName, null);
      this._document._bumpMutationVersion(
        styleRelevantAttribute(normalizedName, this) && this._document._isRenderedForStyle(this),
        false
      );
      runAttributeChangeSteps(this, normalizedName);
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this);
      }
      notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
      return;
    }
    flushPendingElementInit(this);
    if (!hasMutationObservers(this._document)) {
      this._document._native.removeAttribute(this._id, normalizedName);
      this.#syncStyleObjectFromAttribute(normalizedName, null);
      this._document._bumpMutationVersion(
        styleRelevantAttribute(normalizedName, this) && this._document._isRenderedForStyle(this),
        false
      );
      runAttributeChangeSteps(this, normalizedName);
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this);
      }
      notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
      return;
    }

    this._document._native.removeAttribute(this._id, normalizedName);
    this.#syncStyleObjectFromAttribute(normalizedName, null);
    this._document._bumpMutationVersion(
      styleRelevantAttribute(normalizedName, this) && this._document._isRenderedForStyle(this),
      false
    );
    runAttributeChangeSteps(this, normalizedName);
    if (shouldSyncFormNames) {
      syncAssociatedFormNamedProperties(this);
    }
    notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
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
      id = this._document._querySelector(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelector", selectorReceiverName(this), normalizedSelector);
    }
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    if (arguments.length === 0) {
      requireArguments(0, 1, "querySelectorAll", "Element");
    }
    const normalizedSelector = normalizeSelectorForMethod(selector, "querySelectorAll", this);
    flushPendingElementInit(this);
    let result: NodeIdRange | readonly NodeId[];
    try {
      result = this._document._querySelectorAllResult(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError(
        "querySelectorAll",
        selectorReceiverName(this),
        normalizedSelector
      );
    }
    return new NativeNodeList(this._document, result, undefined, { keep: this });
  }

  closest(selector: string): Element | null {
    if (arguments.length === 0) {
      requireArguments(0, 1, "closest", "Element");
    }
    flushPendingElementInit(this);
    const normalizedSelector = normalizeSelectorForMethod(selector, "closest", this);
    let id: NodeId | null;
    try {
      id = this._document._closest(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError("closest", selectorReceiverName(this), normalizedSelector);
    }
    return id == null ? null : (this._document._wrap(id) as Element);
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
          this._document,
          () => this._document._elementsByQualifiedNameIds(this._id, name),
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
          this._document,
          () => this._document._elementsByNamespaceIds(this._id, namespace, name),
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
          this._document,
          () => this._document._elementsByClassName(this._id, names),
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
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#insertAdjacentHTML(position, html));
      return;
    }
    this.#insertAdjacentHTML(position, html);
  }

  #insertAdjacentHTML(position: string, html: string): void {
    const where = String(position).toLowerCase();
    const markup = String(html);
    flushPendingElementInit(this);
    // The markup is parsed in the context of the element it goes into.
    let contextId: NodeId;
    switch (where) {
      case "beforebegin":
      case "afterend": {
        const parentId = this._document._native.parentNode(this._id);
        if (parentId == null || parentId === this._document._nativeId) {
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
        contextId = this._id;
        break;
      default:
        throw new DOMException(
          "Position must be one of beforebegin, afterbegin, beforeend, or afterend",
          "SyntaxError"
        );
    }
    if (hasMutationObservers(this._document) || this._document._hasCustomElementDefinitions()) {
      this.#insertAdjacentNode(where, fragmentFromHtml(this._document, markup, contextId));
      return;
    }
    const namespace = this._document._fragmentContextNamespace(contextId);
    let previousSiblingId: NodeId | null;
    let referenceId: NodeId | null;
    switch (where) {
      case "beforebegin":
        previousSiblingId = this._document._native.previousSibling(this._id) ?? null;
        referenceId = this._id;
        break;
      case "afterbegin":
        previousSiblingId = null;
        referenceId = this._document._native.firstChild(this._id) ?? null;
        break;
      case "beforeend":
        previousSiblingId = this._document._native.lastChild(this._id) ?? null;
        referenceId = null;
        break;
      default:
        previousSiblingId = this._id;
        referenceId = this._document._native.nextSibling(this._id) ?? null;
        break;
    }
    // The native call parses in the context of the parent it inserts into, contextId.
    if (!this._document._native.insertHtmlFragment(contextId, referenceId, markup, namespace)) {
      return;
    }
    if (namespace !== undefined) {
      this._document._recordParsedOtherNamespaces(contextId, namespace);
    }
    this._document._bumpMutationVersion();
    const installRoot = this._document._wrap(contextId);
    if (installRoot.isConnected) {
      this._document._installWindowNamedPropertiesForInsertedRange(
        contextId,
        previousSiblingId,
        referenceId
      );
    }
    this._document._addFormNamedPropertiesForInsertedRange(
      contextId,
      previousSiblingId,
      referenceId
    );
    this._document._uncheckRadiosForInsertedRange(contextId, previousSiblingId, referenceId);
    loadParsedImages(installRoot, markup);
  }

  insertAdjacentText(position: string, data: string): void {
    const where = String(position);
    this.#insertAdjacentNode(where, this._document.createTextNode(String(data)));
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
    let lowercase = this.#lowercasesAttributeNames;
    if (lowercase === null) {
      lowercase =
        this._document.contentType === "text/html" && this.namespaceURI === HTML_NAMESPACE;
      // An element's namespace is fixed when it is created (the native store records it).
      if (!Object.hasOwn(this, elementNamespaceURISymbol)) {
        this.#lowercasesAttributeNames = lowercase;
      }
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
    if (!lowercase) {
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
