import { DOMException } from "./errors.js";
import { fragmentFromHtml } from "./html-fragment.js";
import type { Document, DocumentFragment, Node } from "./index.js";

const TEXT_NODE = 3;
const COMMENT_NODE = 8;

export class Selection {
  #ranges: Range[] = [];

  get rangeCount(): number {
    return this.#ranges.length;
  }

  get anchorNode(): Node | null {
    return this.#ranges[0]?.startContainer ?? null;
  }

  get focusNode(): Node | null {
    return this.#ranges[0]?.endContainer ?? null;
  }

  get isCollapsed(): boolean {
    return this.rangeCount === 0 || this.#ranges.every((range) => range.collapsed);
  }

  addRange(range: Range): void {
    this.#ranges = [range];
  }

  removeAllRanges(): void {
    this.#ranges = [];
  }

  getRangeAt(index: number): Range {
    const range = this.#ranges[index];
    if (!range) {
      throw new DOMException("Selection range index is out of bounds", "IndexSizeError");
    }
    return range;
  }

  toString(): string {
    return this.#ranges.map((range) => String(range)).join("");
  }
}

export class Range {
  static readonly START_TO_START = 0;
  static readonly START_TO_END = 1;
  static readonly END_TO_END = 2;
  static readonly END_TO_START = 3;

  readonly START_TO_START = Range.START_TO_START;
  readonly START_TO_END = Range.START_TO_END;
  readonly END_TO_END = Range.END_TO_END;
  readonly END_TO_START = Range.END_TO_START;

  startContainer: Node;
  startOffset = 0;
  endContainer: Node;
  endOffset = 0;
  readonly #document: Document;

  constructor(document: Document) {
    this.#document = document;
    (this as unknown as Record<symbol, Document>)[Symbol.for("ownerDocument")] = document;
    this.startContainer = document;
    this.endContainer = document;
  }

  get collapsed(): boolean {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }

  get commonAncestorContainer(): Node {
    let current: Node | null = this.startContainer;
    while (current) {
      if (current.contains(this.endContainer)) {
        return current;
      }
      current = current.parentNode;
    }
    return this.#document;
  }

  setStart(node: Node, offset: number): void {
    this.startContainer = node;
    this.startOffset = offset;
  }

  setEnd(node: Node, offset: number): void {
    this.endContainer = node;
    this.endOffset = offset;
  }

  setStartBefore(node: Node): void {
    const parent = node.parentNode;
    if (!parent) {
      throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
    }
    this.setStart(parent, nodeIndex(node));
  }

  setStartAfter(node: Node): void {
    const parent = node.parentNode;
    if (!parent) {
      throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
    }
    this.setStart(parent, nodeIndex(node) + 1);
  }

  setEndBefore(node: Node): void {
    const parent = node.parentNode;
    if (!parent) {
      throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
    }
    this.setEnd(parent, nodeIndex(node));
  }

  setEndAfter(node: Node): void {
    const parent = node.parentNode;
    if (!parent) {
      throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
    }
    this.setEnd(parent, nodeIndex(node) + 1);
  }

  selectNode(node: Node): void {
    const parent = node.parentNode;
    if (!parent) {
      throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
    }
    const index = nodeIndex(node);
    this.setStart(parent, index);
    this.setEnd(parent, index + 1);
  }

  selectNodeContents(node: Node): void {
    this.setStart(node, 0);
    this.setEnd(node, rangeNodeLength(node));
  }

  collapse(toStart = false): void {
    if (toStart) {
      this.setEnd(this.startContainer, this.startOffset);
    } else {
      this.setStart(this.endContainer, this.endOffset);
    }
  }

  cloneRange(): Range {
    const range = new Range(this.#document);
    range.setStart(this.startContainer, this.startOffset);
    range.setEnd(this.endContainer, this.endOffset);
    return range;
  }

  cloneContents(): DocumentFragment {
    const fragment = this.#document.createDocumentFragment();
    if (this.startContainer !== this.endContainer) {
      return fragment;
    }
    if (this.startContainer.nodeType === TEXT_NODE) {
      fragment.appendChild(
        this.#document.createTextNode(
          (this.startContainer.nodeValue ?? "").slice(this.startOffset, this.endOffset)
        )
      );
      return fragment;
    }
    const children = [...this.startContainer.childNodes].slice(this.startOffset, this.endOffset);
    for (const child of children) {
      fragment.appendChild(this.#document.importNode(child, true));
    }
    return fragment;
  }

  deleteContents(): void {
    if (this.startContainer !== this.endContainer || this.startContainer.nodeType === TEXT_NODE) {
      return;
    }
    const children = [...this.startContainer.childNodes].slice(this.startOffset, this.endOffset);
    for (const child of children) {
      this.startContainer.removeChild(child);
    }
    this.collapse(true);
  }

  insertNode(node: Node): void {
    if (this.startContainer.nodeType === TEXT_NODE) {
      this.startContainer.parentNode?.insertBefore(node, this.startContainer);
      return;
    }
    this.startContainer.insertBefore(node, this.startContainer.childNodes.item(this.startOffset));
  }

  createContextualFragment(html: string): DocumentFragment {
    return fragmentFromHtml(this.#document, html);
  }

  detach(): void {}

  toString(): string {
    return this.cloneContents().textContent;
  }
}

function rangeNodeLength(node: Node): number {
  return node.nodeType === TEXT_NODE || node.nodeType === COMMENT_NODE
    ? (node.nodeValue ?? "").length
    : node.childNodes.length;
}

function nodeIndex(node: Node): number {
  return node.parentNode ? [...node.parentNode.childNodes].indexOf(node) : -1;
}
