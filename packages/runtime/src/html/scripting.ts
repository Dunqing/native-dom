// Scripting: script, template and slot.
import { getAttributeOf, hasAttributeOf, setAttributeOf } from "../attribute-access.js";
import { DOMTokenList } from "../attributes.js";
import type { Node } from "../dom/node.js";
import type { Document } from "../dom/document.js";
import { Element } from "../dom/element.js";
import { defineHTMLElementForwarders, HTMLElement } from "./html-element.js";
import { fetchPriorityOf } from "./resource-loading.js";
import { Text } from "../dom/character-data.js";
import type { DocumentFragment } from "../dom/document-fragment.js";
import { ShadowRoot } from "../dom/shadow-root.js";
import { resolveElementUrl } from "../dom-utils.js";
import { defineEventHandlerAttributes, type Event } from "../events/event.js";
import { VALID_REFERRER_POLICIES } from "../html-constants.js";
import { toggleBooleanAttribute } from "../html-helpers.js";
import { fragmentFromHtml, markupFromNullable } from "../html-fragment.js";
import type { NodeId } from "../node-id.js";
import { clearManualSlotAssignment, manualSlotForNode, setManualSlotAssignment } from "../slots.js";

export class HTMLSlotElement extends HTMLElement {
  declare onslotchange: ((event: Event) => unknown) | null;

  #manualAssignedNodes: Node[] = [];

  get name(): string {
    return getAttributeOf(this, "name") ?? "";
  }

  set name(value: string) {
    setAttributeOf(this, "name", String(value));
  }

  assign(...nodes: Node[]): void {
    for (const node of this.#manualAssignedNodes) {
      clearManualSlotAssignment(node, this);
    }
    this.#manualAssignedNodes = nodes;
    for (const node of nodes) {
      setManualSlotAssignment(node, this);
    }
  }

  assignedNodes(options: { flatten?: boolean } = {}): Node[] {
    const nodes = this.#manualAssignedNodes.length > 0 ? this.#manualNodes() : this.#namedNodes();
    if (!options.flatten) {
      return nodes;
    }
    return nodes.flatMap((node) =>
      node instanceof HTMLSlotElement ? node.assignedNodes({ flatten: true }) : [node]
    );
  }

  assignedElements(options: { flatten?: boolean } = {}): Element[] {
    return this.assignedNodes(options).filter((node): node is Element => node instanceof Element);
  }

  #manualNodes(): Node[] {
    const host = this.#host();
    if (!host) {
      return [];
    }
    return this.#manualAssignedNodes.filter(
      (node) => node.parentNode === host && manualSlotForNode(node) === this
    );
  }

  #namedNodes(): Node[] {
    const host = this.#host();
    if (!host) {
      return [];
    }
    const root = this.getRootNode();
    if (root instanceof ShadowRoot && root.slotAssignment === "manual") {
      return [];
    }
    // Only the first slot of a name in tree order is assigned its
    // slottables, which are elements and text nodes.
    const name = this.name;
    for (const slot of (root as ShadowRoot).querySelectorAll("slot")) {
      if ((slot as HTMLSlotElement).name === name) {
        if (slot !== this) {
          return [];
        }
        break;
      }
    }
    return Array.from(host.childNodes).filter((node) =>
      node instanceof Element
        ? (getAttributeOf(node, "slot") ?? "") === name
        : node instanceof Text && name === ""
    );
  }

  #host(): Element | null {
    const root = this.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  }
}

defineEventHandlerAttributes(HTMLSlotElement.prototype, ["slotchange"]);

export class HTMLScriptElement extends HTMLElement {
  static supports(type: string): boolean {
    return ["classic", "module", "importmap"].includes(String(type));
  }

  declare onerror: ((event: Event) => unknown) | null;
  declare onload: ((event: Event) => unknown) | null;

  #blocking: DOMTokenList | null = null;

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get charset(): string {
    return getAttributeOf(this, "charset") ?? "";
  }

  set charset(value: string) {
    setAttributeOf(this, "charset", String(value));
  }

  get lang(): string {
    return getAttributeOf(this, "lang") ?? "";
  }

  set lang(value: string) {
    setAttributeOf(this, "lang", String(value));
  }

  get async(): boolean {
    return hasAttributeOf(this, "async");
  }

  set async(value: boolean) {
    toggleBooleanAttribute(this, "async", value);
  }

  get defer(): boolean {
    return hasAttributeOf(this, "defer");
  }

  set defer(value: boolean) {
    toggleBooleanAttribute(this, "defer", value);
  }

  get noModule(): boolean {
    return hasAttributeOf(this, "nomodule");
  }

  set noModule(value: boolean) {
    toggleBooleanAttribute(this, "nomodule", value);
  }

  get blocking(): DOMTokenList {
    this.#blocking ??= new DOMTokenList(this, "blocking");
    return this.#blocking;
  }

  set blocking(value: string | DOMTokenList) {
    setAttributeOf(this, "blocking", String(value));
  }

  get fetchPriority(): string {
    return fetchPriorityOf(this);
  }

  set fetchPriority(value: string) {
    setAttributeOf(this, "fetchpriority", String(value));
  }

  get crossOrigin(): string {
    return getAttributeOf(this, "crossorigin") ?? "";
  }

  set crossOrigin(value: string) {
    setAttributeOf(this, "crossorigin", String(value));
  }

  get integrity(): string {
    return getAttributeOf(this, "integrity") ?? "";
  }

  set integrity(value: string) {
    setAttributeOf(this, "integrity", String(value));
  }

  get referrerPolicy(): string {
    const value = getAttributeOf(this, "referrerpolicy");
    return value && VALID_REFERRER_POLICIES.has(value) ? value : "";
  }

  set referrerPolicy(value: string) {
    setAttributeOf(this, "referrerpolicy", String(value));
  }

  get text(): string {
    return this.textContent;
  }

  set text(value: string) {
    this.textContent = String(value);
  }
}

defineHTMLElementForwarders(HTMLScriptElement.prototype, ["htmlFor"]);

defineEventHandlerAttributes(HTMLScriptElement.prototype, ["error", "load"]);

export class HTMLTemplateElement extends HTMLElement {
  readonly #content: DocumentFragment;

  constructor(document?: Document, id?: NodeId, nodeName: string | null = null) {
    super(document, id, nodeName);
    // `new` on a customized built-in passes no arguments; the node comes from the HTMLElement constructor.
    document = this._document;
    const contentId = document._native.templateContent(this._id);
    document._links.noteTemplateContents();
    this.#content =
      contentId == null
        ? document.createDocumentFragment()
        : (document._wrap(contentId, "#document-fragment") as DocumentFragment);
  }

  get content(): DocumentFragment {
    return this.#content;
  }

  get innerHTML(): string {
    return this.#content.innerHTML;
  }

  set innerHTML(html: string) {
    this.#content._setInnerHTMLWithContext(markupFromNullable(html), this._id);
  }

  getInnerHTML(_options?: { includeShadowRoots?: boolean }): string {
    return this.innerHTML;
  }

  /** As on other elements, but into the template's contents. */
  setHTMLUnsafe(html: string): void {
    this.#content.replaceChildren(fragmentFromHtml(this._document, String(html), this._id, true));
  }

  getHTML(_options?: { serializableShadowRoots?: boolean; shadowRoots?: ShadowRoot[] }): string {
    return this.innerHTML;
  }
  // Its own tree methods act on the element, as in the DOM standard and Chromium; only
  // the parser and innerHTML target the content fragment.
}
