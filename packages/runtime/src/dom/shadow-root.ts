// ShadowRoot, and the hit testing and style sheet helpers it shares with Document.
import {
  type CSSStyleSheet,
  createStyleSheetList,
  observeAdoptedStyleSheets,
  replaceAdoptedStyleSheets,
  type StyleSheetList
} from "../css/cssom.js";
import { defineEventHandlerAttributes, type Event } from "../events/event.js";
import { svgHitTest } from "../svg/geometry.js";
import { type Animation, animationsOf } from "../animations/animations.js";
import { isConnectedForFocus } from "../html-interaction.js";
import { DOMException } from "../errors.js";
import type { NodeId } from "../node-id.js";
import { layoutHitTest } from "../layout/layout.js";
import { HTMLLinkElement, HTMLStyleElement, SVGStyleElement } from "../index.js";
import { SVG_NAMESPACE } from "./node-helpers.js";
import type { Node } from "./node.js";
import type { Document } from "./document.js";
import type { Element } from "./element.js";
import { DocumentFragment } from "./document-fragment.js";
import { fragmentFromHtml, markupFromNullable } from "../html-fragment.js";
import { serializeChildHTMLWithShadowRoots } from "./serialization.js";
import {
  NODE_DOCUMENT,
  SHADOW_DECLARATIVE,
  SHADOW_AVAILABLE_TO_INTERNALS,
  SHADOW_REGISTRY
} from "../internal-symbols.js";

export interface ShadowRootInit {
  clonable?: boolean;
  delegatesFocus?: boolean;
  mode: "open" | "closed";
  serializable?: boolean;
  slotAssignment?: "manual" | "named";
  /** A scoped registry; only kept so the window's define() leaves this tree alone. */
  customElementRegistry?: unknown;
}

/**
 * The elements native layout hits at a client point, topmost first, retargeted
 * against `scope` (DOM retargeting): elements in shadow trees that `scope` is not
 * inside report their host.
 */
export function hitElements(
  document: Document,
  scope: Document | ShadowRoot,
  x: number,
  y: number,
  all: boolean
): Element[] {
  // With layout off this finds nothing (null, []) rather than throwing: libraries call it in
  // event handlers (reka-ui's Tooltip, Lexical's click handling), 2026-12-01, t185.
  const ids = layoutHitTest(document, Number(x), Number(y), all) ?? [];
  const hits: Element[] = [];
  for (const id of ids) {
    const element = document._wrap(id as NodeId) as Element;
    // Inside an <svg>, the shape painted at the point (and its SVG ancestors) come first.
    if (element.namespaceURI === SVG_NAMESPACE && element.localName === "svg") {
      const shape = svgHitTest(element, Number(x), Number(y));
      for (let n: Element | null = shape; n && n !== element; n = n.parentElement) {
        hits.push(n);
      }
    }
    hits.push(element);
  }
  const elements: Element[] = [];
  for (const hit of hits) {
    let element = hit;
    let root = element.getRootNode();
    while (root instanceof ShadowRoot && !isShadowIncludingInclusiveAncestor(root, scope)) {
      element = root.host;
      root = element.getRootNode();
    }
    if (!elements.includes(element)) {
      elements.push(element);
      if (!all) {
        break;
      }
    }
  }
  return elements;
}

function isShadowIncludingInclusiveAncestor(ancestor: Node, node: Node): boolean {
  for (let current: Node | null = node; current;) {
    if (current === ancestor) {
      return true;
    }
    const root = current.getRootNode();
    if (root === current) {
      current = root instanceof ShadowRoot ? root.host : null;
    } else {
      current = root;
    }
  }
  return false;
}

/** The sheets of a document's or shadow root's style and link elements, in tree order. */
export function ownedStyleSheets(owners: readonly Element[]): CSSStyleSheet[] {
  const sheets: CSSStyleSheet[] = [];
  for (const element of owners) {
    const sheet =
      element instanceof HTMLStyleElement ||
      element instanceof HTMLLinkElement ||
      element instanceof SVGStyleElement
        ? element.sheet
        : null;
    if (sheet !== null) {
      sheets.push(sheet);
    }
  }
  return sheets;
}

export class ShadowRoot extends DocumentFragment {
  #adoptedStyleSheets: CSSStyleSheet[] = [];
  #styleSheetOwners: Element[] = [];
  #styleSheetOwnersVersion = -1;
  #styleSheetList: StyleSheetList | null = null;
  #adoptedStyleSheetList: CSSStyleSheet[] | null = null;
  readonly #clonable: boolean;
  readonly #delegatesFocus: boolean;
  #host: Element;
  readonly #mode: "open" | "closed";
  readonly #serializable: boolean;
  readonly #slotAssignment: "manual" | "named";
  /** Attached by the parser and not yet claimed by `attachShadow()`. */
  [SHADOW_DECLARATIVE] = false;
  /** Set for declarative shadow roots, which ElementInternals.shadowRoot returns when closed. */
  [SHADOW_AVAILABLE_TO_INTERNALS] = false;
  /**
   * The registry attachShadow() was given, or null for the window's. Scoped
   * registries aren't implemented; the window's define() skips such a tree, as
   * Chromium does.
   */
  readonly [SHADOW_REGISTRY]: unknown;

  constructor(document: Document, id: NodeId, host: Element, init: ShadowRootInit) {
    super(document, id, "#document-fragment");
    document._noteShadowRoot();
    const options = init;
    this.#host = host;
    this.#mode = init.mode;
    this.#clonable = Boolean(options.clonable);
    this.#delegatesFocus = Boolean(options.delegatesFocus);
    this.#serializable = Boolean(options.serializable);
    this.#slotAssignment = options.slotAssignment === "manual" ? "manual" : "named";
    const registry = options.customElementRegistry ?? null;
    this[SHADOW_REGISTRY] =
      registry === document._associatedWindow?.customElements ? null : registry;
    if (this[SHADOW_REGISTRY] !== null) {
      document._hasScopedShadowRoots = true;
    }
  }

  declare onslotchange: ((event: Event) => unknown) | null;

  elementFromPoint(x: number, y: number): Element | null {
    return hitElements(this[NODE_DOCUMENT], this, x, y, false)[0] ?? null;
  }

  elementsFromPoint(x: number, y: number): Element[] {
    return hitElements(this[NODE_DOCUMENT], this, x, y, true);
  }

  get clonable(): boolean {
    return this.#clonable;
  }

  get delegatesFocus(): boolean {
    return this.#delegatesFocus;
  }

  get host(): Element {
    return this.#host;
  }

  /** Drops what the root cached against its old document, which its host was adopted from. */
  _adopted(): void {
    this.#styleSheetOwnersVersion = -1;
    // The new document now holds a shadow tree: event paths retarget, slots signal.
    this[NODE_DOCUMENT]._noteShadowRoot();
  }

  /** Points the root at a new wrapper for its host, which an upgrade creates. */
  _setHost(host: Element): void {
    this.#host = host;
  }

  get mode(): "open" | "closed" {
    return this.#mode;
  }

  get serializable(): boolean {
    return this.#serializable;
  }

  get slotAssignment(): "manual" | "named" {
    return this.#slotAssignment;
  }

  get innerHTML(): string {
    return this._serializeChildren();
  }

  set innerHTML(html: string) {
    // Parsed in the context of the host, as in browsers.
    this._setInnerHTMLWithContext(markupFromNullable(html), this.#host._nativeId);
  }

  /** The sheets of the shadow tree's style and link elements, without adopted sheets. */
  get styleSheets(): StyleSheetList {
    return (this.#styleSheetList ??= createStyleSheetList(() => this.#ownedStyleSheets()));
  }

  #ownedStyleSheets(): readonly CSSStyleSheet[] {
    const version = this[NODE_DOCUMENT]._treeVersion();
    if (version !== this.#styleSheetOwnersVersion) {
      this.#styleSheetOwners = [...this.querySelectorAll("style,link")];
      this.#styleSheetOwnersVersion = version;
    }
    return ownedStyleSheets(this.#styleSheetOwners);
  }

  get adoptedStyleSheets(): CSSStyleSheet[] {
    return (this.#adoptedStyleSheetList ??= observeAdoptedStyleSheets(this.#adoptedStyleSheets));
  }

  set adoptedStyleSheets(value: CSSStyleSheet[]) {
    replaceAdoptedStyleSheets(this.#adoptedStyleSheets, value);
  }

  /** The adopted sheets, read without the Proxy scripts see. */
  _adoptedSheets(): readonly CSSStyleSheet[] {
    return this.#adoptedStyleSheets;
  }

  get isConnected(): boolean {
    return this.host.isConnected;
  }

  get activeElement(): Element | null {
    if (!isConnectedForFocus(this.host)) {
      return null;
    }
    // The focused element retargeted against this root: it, or the shadow
    // host in this tree whose shadow tree, at any depth, holds it.
    let node: Element | null = this[NODE_DOCUMENT]._activeElementRaw();
    while (node) {
      const root = node.getRootNode();
      if (root === this) {
        return node;
      }
      node = root instanceof ShadowRoot ? root.host : null;
    }
    return null;
  }

  get fullscreenElement(): null {
    return null;
  }

  get pictureInPictureElement(): null {
    return null;
  }

  /** The pointer-lock element retargeted against this root, as activeElement is. */
  get pointerLockElement(): Element | null {
    let node = this.host.isConnected ? this[NODE_DOCUMENT]._pointerLockElementRaw() : null;
    while (node) {
      const root = node.getRootNode();
      if (root === this) {
        return node;
      }
      node = root instanceof ShadowRoot ? root.host : null;
    }
    return null;
  }

  getAnimations(): Animation[] {
    return animationsOf(this[NODE_DOCUMENT], (target) => this.contains(target as unknown as Node));
  }

  /** Replaces the children with `html` parsed in the host's context, declarative shadow roots included. */
  setHTMLUnsafe(html: string): void {
    this.replaceChildren(
      fragmentFromHtml(this[NODE_DOCUMENT], String(html), this.#host._nativeId, true)
    );
  }

  getHTML(options: { serializableShadowRoots?: boolean; shadowRoots?: ShadowRoot[] } = {}): string {
    return options.serializableShadowRoots || (options.shadowRoots?.length ?? 0) > 0
      ? serializeChildHTMLWithShadowRoots(this, options)
      : this.innerHTML;
  }

  cloneNode(_subtree?: boolean): never {
    // The DOM Standard's clone steps refuse a shadow root, as Chromium does.
    throw new DOMException(
      "Failed to execute 'cloneNode' on 'Node': ShadowRoot nodes are not clonable.",
      "NotSupportedError"
    );
  }
}

defineEventHandlerAttributes(ShadowRoot.prototype, ["slotchange"]);
