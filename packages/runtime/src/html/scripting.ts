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
import {
  clearManualSlotAssignment,
  manualSlotForNode,
  setManualSlotAssignment,
  signalSlotChanges
} from "../slots.js";
import { NODE_DOCUMENT, NODE_ID } from "../internal-symbols.js";

// Whether two lists of assigned nodes differ.
function nodeListsDiffer(left: readonly Node[], right: readonly Node[]): boolean {
  return left.length !== right.length || left.some((node, at) => node !== right[at]);
}

const SCRIPT_TYPES = ["classic", "module", "importmap"];

export class HTMLSlotElement extends HTMLElement {
  declare onslotchange: ((event: Event) => unknown) | null;

  #manualAssignedNodes: Node[] = [];

  get name(): string {
    return getAttributeOf(this, "name") ?? "";
  }

  set name(value: string) {
    setAttributeOf(this, "name", String(value));
  }

  assign(...assigned: Node[]): void {
    // An ordered set: the first of repeated nodes wins.
    const nodes = assigned.length > 1 ? [...new Set(assigned)] : assigned;
    // The slots whose assigned nodes this call can change, which then get slotchange: this
    // one and those the nodes were assigned to.
    const slots: HTMLSlotElement[] = [this];
    for (const node of nodes) {
      const previous = manualSlotForNode(node);
      if (previous !== undefined && !slots.includes(previous)) {
        slots.push(previous);
      }
    }
    const before = slots.map((slot) => slot.assignedNodes());
    const previousList = this.#manualAssignedNodes;
    for (const node of this.#manualAssignedNodes) {
      clearManualSlotAssignment(node, this);
    }
    this.#manualAssignedNodes = nodes;
    for (const node of nodes) {
      setManualSlotAssignment(node, this);
    }
    // Chromium (158) also signals this slot when its list of manually assigned nodes
    // changes, even with nodes another host holds; the DOM Standard compares assigned nodes.
    const changed = slots.filter(
      (slot, index) =>
        (slot === this && nodeListsDiffer(previousList, nodes)) ||
        nodeListsDiffer(before[index]!, slot.assignedNodes())
    );
    // In tree order, as the DOM Standard's assign slottables for a tree signals them.
    if (changed.length > 1) {
      // Node.DOCUMENT_POSITION_FOLLOWING
      changed.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
    }
    signalSlotChanges(this[NODE_DOCUMENT], changed);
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

  /** @internal Whether children of `host` are manually assigned to this slot. */
  _hasManualNodesOf(host: Element): boolean {
    return this.#manualAssignedNodes.some((node) => this.#assignedChildOf(node, host));
  }

  assignedElements(options: { flatten?: boolean } = {}): Element[] {
    return this.assignedNodes(options).filter((node): node is Element => node instanceof Element);
  }

  #manualNodes(): Node[] {
    const host = this.#host();
    if (!host) {
      return [];
    }
    return this.#manualAssignedNodes.filter((node) => this.#assignedChildOf(node, host));
  }

  // Whether `node` is a child of `host` manually assigned to this slot.
  #assignedChildOf(node: Node, host: Element): boolean {
    return node.parentNode === host && manualSlotForNode(node) === this;
  }

  #namedNodes(): Node[] {
    const root = this.getRootNode();
    const host = root instanceof ShadowRoot ? root.host : null;
    if (!host || (root as ShadowRoot).slotAssignment === "manual") {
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
    const nodes: Node[] = [];
    for (let node = host.firstChild; node !== null; node = node.nextSibling) {
      if (
        node instanceof Element
          ? (getAttributeOf(node, "slot") ?? "") === name
          : node instanceof Text && name === ""
      ) {
        nodes.push(node);
      }
    }
    return nodes;
  }

  #host(): Element | null {
    const root = this.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  }
}

defineEventHandlerAttributes(HTMLSlotElement.prototype, ["slotchange"]);

export class HTMLScriptElement extends HTMLElement {
  static supports(type: string): boolean {
    return SCRIPT_TYPES.includes(String(type));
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
    document = this[NODE_DOCUMENT];
    const contentId = document._native.templateContent(this[NODE_ID]);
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
    return this.#content._serializeChildren();
  }

  set innerHTML(html: string) {
    this.#content._setInnerHTMLWithContext(markupFromNullable(html), this[NODE_ID]);
  }

  getInnerHTML(_options?: { includeShadowRoots?: boolean }): string {
    return this.innerHTML;
  }

  /** As on other elements, but into the template's contents. */
  setHTMLUnsafe(html: string): void {
    this.#content.replaceChildren(
      fragmentFromHtml(this[NODE_DOCUMENT], String(html), this[NODE_ID], true)
    );
  }

  getHTML(_options?: { serializableShadowRoots?: boolean; shadowRoots?: ShadowRoot[] }): string {
    return this.innerHTML;
  }
  // Its own tree methods act on the element, as in the DOM standard and Chromium; only
  // the parser and innerHTML target the content fragment.
}
