// CharacterData and its subclasses: Text, Comment, CDATASection, ProcessingInstruction.
import {
  activeDocument,
  normalizeCharacterDataOffset,
  substringCharacterData
} from "../character-data-utils.js";
import {
  textareaChildrenChanges,
  textareasChildrenChanged,
  valueLength
} from "../html-interaction.js";
import type { CSSStyleSheet } from "../css/cssom.js";
import type { NodeId } from "../node-id.js";
import { characterDataRecordsFirst, hasMutationObservers } from "../mutation.js";
import type { HTMLSlotElement } from "../index.js";
import {
  assignedSlotFor,
  isValidAttributeLocalName,
  replaceCharacterData,
  requireArguments
} from "./node-helpers.js";
import { parsePseudoAttributes } from "./pseudo-attributes.js";
import {
  installNodeMixins,
  childNodeMembers,
  nonDocumentTypeChildNodeMembers,
  Node
} from "./node.js";
import { Document } from "../index.js";
import { NODE_DOCUMENT, NODE_ID } from "../internal-symbols.js";

export class CharacterData extends Node {
  // The last value read or written, and the document's rewrite count then: `normalize()`
  // merges text in the store, which moves the count and makes every cached value stale.
  #value: string | null = null;
  #valueRewrites = -1;

  constructor(document: Document, id: NodeId, nodeName: string | null = null) {
    if (arguments.length === 0) {
      throw new TypeError("Illegal constructor");
    }
    super(document, id, nodeName);
  }

  override _nodeValue(): string | null {
    const document = this[NODE_DOCUMENT];
    if (this.#valueRewrites !== document._characterDataRewrites) {
      this.#value = document._native.nodeValue(this[NODE_ID]);
      this.#valueRewrites = document._characterDataRewrites;
    }
    return this.#value;
  }

  override _noteNodeValueWritten(value: string): void {
    this.#value = value;
    this.#valueRewrites = this[NODE_DOCUMENT]._characterDataRewrites;
  }

  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    // [LegacyNullToEmptyString] DOMString: undefined becomes "undefined", unlike nodeValue.
    this.nodeValue = value === null ? "" : String(value);
  }

  get length(): number {
    return this.data.length;
  }

  appendData(data: string): void {
    requireArguments(arguments.length, 1, "appendData", "CharacterData");
    replaceCharacterData(this, this.data.length, 0, String(data));
  }

  deleteData(offset: number, count: number): void {
    requireArguments(arguments.length, 2, "deleteData", "CharacterData");
    replaceCharacterData(this, offset, count, "");
  }

  insertData(offset: number, data: string): void {
    requireArguments(arguments.length, 2, "insertData", "CharacterData");
    replaceCharacterData(this, offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    requireArguments(arguments.length, 3, "replaceData", "CharacterData");
    replaceCharacterData(this, offset, count, String(data));
  }

  substringData(offset: number, count: number): string {
    requireArguments(arguments.length, 2, "substringData", "CharacterData");
    return substringCharacterData(this.data, offset, count);
  }
}

export class Text extends CharacterData {
  /** The slot this text node is assigned to in an open shadow tree, or null. */
  get assignedSlot(): HTMLSlotElement | null {
    return assignedSlotFor(this, true);
  }

  constructor(document: Document, id: NodeId, nodeName?: string | null);
  constructor(data?: string);
  constructor(
    documentOrData: Document | string = "",
    id?: NodeId,
    nodeName: string | null = "#text"
  ) {
    if (documentOrData instanceof Document && id !== undefined) {
      super(documentOrData, id, nodeName);
      return;
    }
    const document = activeDocument();
    const data = documentOrData === undefined ? "" : String(documentOrData);
    const nodeId = document._native.createTextNode(data);
    super(document, nodeId, "#text");
    // The node's wrapper from here on, as createTextNode()'s is: the tree hands back this
    // object, and the store keeps the node while script holds it.
    document._storeWrapper(nodeId, this);
  }

  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    // [LegacyNullToEmptyString] DOMString: undefined becomes "undefined", unlike nodeValue.
    this.nodeValue = value === null ? "" : String(value);
  }

  get length(): number {
    return this.data.length;
  }

  get wholeText(): string {
    // The contiguous Text nodes, which include CDATA sections (CDATASection is a Text).
    let text = this.data;
    let previous = this.previousSibling;
    while (isTextNode(previous)) {
      text = `${previous.textContent}${text}`;
      previous = previous.previousSibling;
    }
    let next = this.nextSibling;
    while (isTextNode(next)) {
      text += next.textContent;
      next = next.nextSibling;
    }
    return text;
  }

  appendData(data: string): void {
    requireArguments(arguments.length, 1, "appendData", "CharacterData");
    replaceCharacterData(this, this.data.length, 0, String(data));
  }

  deleteData(offset: number, count: number): void {
    requireArguments(arguments.length, 2, "deleteData", "CharacterData");
    replaceCharacterData(this, offset, count, "");
  }

  insertData(offset: number, data: string): void {
    requireArguments(arguments.length, 2, "insertData", "CharacterData");
    replaceCharacterData(this, offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    requireArguments(arguments.length, 3, "replaceData", "CharacterData");
    replaceCharacterData(this, offset, count, String(data));
  }

  substringData(offset: number, count: number): string {
    requireArguments(arguments.length, 2, "substringData", "CharacterData");
    return substringCharacterData(this.data, offset, count);
  }

  // Split a Text node as the DOM Standard has it: insert the new node, move
  // the live range boundary points after `offset` into it, then delete the
  // moved data.
  splitText(offset: number): Text {
    requireArguments(arguments.length, 1, "splitText", "Text");
    const data = this.data;
    const start = normalizeCharacterDataOffset(data, offset);
    const nextText = this[NODE_DOCUMENT].createTextNode(data.slice(start));
    // Chromium shortens the data before it inserts the new node, so a clean textarea
    // parent's selection is clamped to its value without the moved text.
    const changes = this[NODE_DOCUMENT]._textareaSelectionSet
      ? textareaChildrenChanges(this.parentNode, null, null, false)
      : null;
    if (changes !== null && start < data.length) {
      changes[0].through =
        changes[0].value.length - valueLength(data) + valueLength(data.slice(0, start));
    }
    const split = () => {
      const parent = this.parentNode;
      if (parent) {
        parent._insertBefore(nextText, this.nextSibling);
        this[NODE_DOCUMENT]._native.splitTextRanges(this[NODE_ID], nextText._nativeId, start);
      }
      replaceCharacterData(this, start, data.length - start, "");
    };
    // Live ranges split as the DOM Standard has it, while observers get Chromium's record
    // order: the shortened data, then the inserted node.
    if (hasMutationObservers(this[NODE_DOCUMENT])) {
      characterDataRecordsFirst(split);
    } else {
      split();
    }
    if (changes !== null) {
      textareasChildrenChanged(changes);
    }
    return nextText;
  }
}

export class Comment extends CharacterData {
  constructor(document: Document, id: NodeId, nodeName?: string | null);
  constructor(data?: string);
  constructor(
    documentOrData: Document | string = "",
    id?: NodeId,
    nodeName: string | null = "#comment"
  ) {
    if (documentOrData instanceof Document && id !== undefined) {
      super(documentOrData, id, nodeName);
      return;
    }
    const document = activeDocument();
    const data = documentOrData === undefined ? "" : String(documentOrData);
    const nodeId = document._native.createComment(data);
    super(document, nodeId, "#comment");
    document._storeWrapper(nodeId, this);
  }

  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    // [LegacyNullToEmptyString] DOMString: undefined becomes "undefined", unlike nodeValue.
    this.nodeValue = value === null ? "" : String(value);
  }

  get length(): number {
    return this.data.length;
  }

  appendData(data: string): void {
    requireArguments(arguments.length, 1, "appendData", "CharacterData");
    replaceCharacterData(this, this.data.length, 0, String(data));
  }

  deleteData(offset: number, count: number): void {
    requireArguments(arguments.length, 2, "deleteData", "CharacterData");
    replaceCharacterData(this, offset, count, "");
  }

  insertData(offset: number, data: string): void {
    requireArguments(arguments.length, 2, "insertData", "CharacterData");
    replaceCharacterData(this, offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    requireArguments(arguments.length, 3, "replaceData", "CharacterData");
    replaceCharacterData(this, offset, count, String(data));
  }

  substringData(offset: number, count: number): string {
    requireArguments(arguments.length, 2, "substringData", "CharacterData");
    return substringCharacterData(this.data, offset, count);
  }
}

/** A CDATA section of an XML document: a Text node of node type 4. */
export class CDATASection extends Text {
  constructor(document: Document, id: NodeId, nodeName: string | null = "#cdata-section") {
    if (!(document instanceof Document) || typeof id !== "number") {
      throw new TypeError("Illegal constructor");
    }
    super(document, id, nodeName ?? "#cdata-section");
  }

  get [Symbol.toStringTag](): string {
    return "CDATASection";
  }
}

export class ProcessingInstruction extends CharacterData {
  constructor(document: Document, id: NodeId, nodeName?: string | null);
  constructor(target?: string, data?: string);
  constructor(
    documentOrTarget: Document | string = "",
    idOrData?: NodeId | string,
    nodeName: string | null = null
  ) {
    // Only createProcessingInstruction() and the parsers make one, as in Chromium.
    if (!(documentOrTarget instanceof Document) || typeof idOrData !== "number") {
      throw new TypeError("Illegal constructor");
    }
    super(documentOrTarget, idOrData, nodeName);
  }

  get nodeType(): number {
    return Node.PROCESSING_INSTRUCTION_NODE;
  }

  get target(): string {
    return this.nodeName;
  }

  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    // [LegacyNullToEmptyString] DOMString: undefined becomes "undefined", unlike nodeValue.
    this.nodeValue = value === null ? "" : String(value);
  }

  get length(): number {
    return this.data.length;
  }

  appendData(data: string): void {
    requireArguments(arguments.length, 1, "appendData", "CharacterData");
    replaceCharacterData(this, this.data.length, 0, String(data));
  }

  deleteData(offset: number, count: number): void {
    requireArguments(arguments.length, 2, "deleteData", "CharacterData");
    replaceCharacterData(this, offset, count, "");
  }

  insertData(offset: number, data: string): void {
    requireArguments(arguments.length, 2, "insertData", "CharacterData");
    replaceCharacterData(this, offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    requireArguments(arguments.length, 3, "replaceData", "CharacterData");
    replaceCharacterData(this, offset, count, String(data));
  }

  substringData(offset: number, count: number): string {
    requireArguments(arguments.length, 2, "substringData", "CharacterData");
    return substringCharacterData(this.data, offset, count);
  }

  // Attributes read from and written to the data (WICG declarative-partial-updates), as
  // Chromium 158 ships them (Blink's ProcessingInstruction): parsed on first read after the data
  // changes, kept in the order Blink's HashMap gives them, and written back as name="value"
  // pairs by the attribute methods.

  /** The parsed attributes; null until the data is parsed again (Blink's attributes_dirty_). */
  #attributes: Array<[string, string]> | null = null;

  _replaceData(nextValue: string, offset: number, count: number, added: number): void {
    this.#attributes = null;
    super._replaceData(nextValue, offset, count, added);
  }

  _setTextContent(value: string): void {
    this.#attributes = null;
    super._setTextContent(value);
  }

  #parsedAttributes(): Array<[string, string]> {
    this.#attributes ??= parsePseudoAttributes(this.data);
    return this.#attributes;
  }

  /** Blink's UpdateDataFromAttributes: no live range moves, unlike replace data. */
  #writeAttributes(attributes: Array<[string, string]>): void {
    const html = this[NODE_DOCUMENT].contentType === "text/html";
    let data = "";
    for (const [name, value] of attributes) {
      data += `${data === "" ? "" : " "}${name}="${escapeAttributeValue(value, html)}"`;
    }
    // Offset past any boundary point, so no live range moves (Blink's SetDataFromAttributeChange).
    super._replaceData(data, 0xffffffff, 0, 0);
    this.#attributes = attributes;
  }

  #validateName(name: string, method: string): void {
    if (!isValidAttributeLocalName(name)) {
      throw new DOMException(
        `Failed to execute '${method}' on 'ProcessingInstruction': Invalid attribute name: ${name}`,
        "InvalidCharacterError"
      );
    }
  }

  getAttribute(name: string): string | null {
    requireArguments(arguments.length, 1, "getAttribute", "ProcessingInstruction");
    const key = String(name);
    return this.#parsedAttributes().find(([attribute]) => attribute === key)?.[1] ?? null;
  }

  hasAttribute(name: string): boolean {
    requireArguments(arguments.length, 1, "hasAttribute", "ProcessingInstruction");
    const key = String(name);
    return this.#parsedAttributes().some(([attribute]) => attribute === key);
  }

  hasAttributes(): boolean {
    return this.#parsedAttributes().length > 0;
  }

  getAttributeNames(): string[] {
    return this.#parsedAttributes().map(([name]) => name);
  }

  setAttribute(name: string, value: string): void {
    requireArguments(arguments.length, 2, "setAttribute", "ProcessingInstruction");
    const key = String(name);
    const text = String(value);
    this.#validateName(key, "setAttribute");
    this.#setAttribute(key, text);
  }

  #setAttribute(name: string, value: string): void {
    const attributes = this.#parsedAttributes();
    const existing = attributes.find(([attribute]) => attribute === name);
    if (existing) {
      existing[1] = value;
    } else {
      attributes.push([name, value]);
    }
    this.#writeAttributes(attributes);
  }

  removeAttribute(name: string): void {
    requireArguments(arguments.length, 1, "removeAttribute", "ProcessingInstruction");
    const key = String(name);
    const attributes = this.#parsedAttributes();
    const index = attributes.findIndex(([attribute]) => attribute === key);
    if (index !== -1) {
      attributes.splice(index, 1);
      this.#writeAttributes(attributes);
    }
  }

  // Chromium 158 returns undefined, not the boolean the proposal gives. The rest parameter
  // keeps toggleAttribute.length at 1, as in Chromium.
  toggleAttribute(name: string, ...[forced]: [boolean?]): void {
    requireArguments(arguments.length, 1, "toggleAttribute", "ProcessingInstruction");
    const key = String(name);
    this.#validateName(key, "toggleAttribute");
    const present = this.hasAttribute(key);
    // IDL optional boolean: any value but undefined converts.
    if (forced === undefined ? !present : Boolean(forced)) {
      if (!present) {
        this.#setAttribute(key, "");
      }
    } else {
      this.removeAttribute(key);
    }
  }

  // LinkStyle, as on Blink's ProcessingInstruction. native-dom loads no xml-stylesheet, so
  // this is null; Chromium 158 gives null for a PI in an HTML document and for an
  // xml-stylesheet PI in a DOMParser XML document, which loads none either.
  get sheet(): CSSStyleSheet | null {
    return null;
  }
}

/**
 * Blink's MarkupFormatter::AppendAttributeValue: an HTML document escapes "&", U+00A0, '"', "<"
 * and ">"; any other document escapes "&", "<", ">", '"', tab, LF and CR.
 */
function escapeAttributeValue(value: string, html: boolean): string {
  const escaped = value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return html
    ? escaped.replaceAll("\u00a0", "&nbsp;")
    : escaped.replaceAll("\t", "&#9;").replaceAll("\n", "&#10;").replaceAll("\r", "&#13;");
}

/** Whether `node` is a Text node, a CDATA section included. */
function isTextNode(node: Node | null): node is Node {
  const type = node?.nodeType;
  return type === Node.TEXT_NODE || type === Node.CDATA_SECTION_NODE;
}

installNodeMixins(CharacterData.prototype, childNodeMembers, nonDocumentTypeChildNodeMembers);
