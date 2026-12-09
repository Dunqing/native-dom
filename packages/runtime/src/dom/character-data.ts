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
import type { NodeId } from "../node-id.js";
import { characterDataRecordsFirst, hasMutationObservers } from "../mutation.js";
import type { HTMLSlotElement } from "../index.js";
import { assignedSlotFor, replaceCharacterData, requireArguments } from "./node-helpers.js";
import {
  installNodeMixins,
  childNodeMembers,
  nonDocumentTypeChildNodeMembers,
  Node
} from "./node.js";
import { Document } from "../index.js";
import { NODE_DOCUMENT, NODE_ID } from "../internal-symbols.js";

export class CharacterData extends Node {
  constructor(document: Document, id: NodeId, nodeName: string | null = null) {
    if (arguments.length === 0) {
      throw new TypeError("Illegal constructor");
    }
    super(document, id, nodeName);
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
}

/** Whether `node` is a Text node, a CDATA section included. */
function isTextNode(node: Node | null): node is Node {
  const type = node?.nodeType;
  return type === Node.TEXT_NODE || type === Node.CDATA_SECTION_NODE;
}

installNodeMixins(CharacterData.prototype, childNodeMembers, nonDocumentTypeChildNodeMembers);
