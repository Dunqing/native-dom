import { DOMException } from "./errors.js";
import { Event } from "./events.js";
import { DOMRect, DOMRectList } from "./geometry.js";
import { fragmentFromHtml } from "./html-fragment.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "./internal-symbols.js";
import type { Document, DocumentFragment, Node } from "./index.js";

const ATTRIBUTE_NODE = 2;
const TEXT_NODE = 3;
const CDATA_SECTION_NODE = 4;
const PROCESSING_INSTRUCTION_NODE = 7;
const COMMENT_NODE = 8;
const DOCUMENT_TYPE_NODE = 10;
const DOCUMENT_FRAGMENT_NODE = 11;
const DOCUMENT_POSITION_DISCONNECTED = 0x01;
const DOCUMENT_POSITION_FOLLOWING = 0x04;
const SELECTION_DIRECTION_BACKWARDS = -1;
const SELECTION_DIRECTION_DIRECTIONLESS = 0;
const SELECTION_DIRECTION_FORWARDS = 1;
const ownerDocumentSymbol = Symbol.for("ownerDocument");

export class Selection {
  readonly #ownerDocument: Document;
  #range: Range | null = null;
  #direction = SELECTION_DIRECTION_DIRECTIONLESS;

  constructor(ownerDocument: Document) {
    this.#ownerDocument = ownerDocument;
  }

  get rangeCount(): number {
    return this.#range ? 1 : 0;
  }

  get anchorNode(): Node | null {
    if (!this.#range) {
      return null;
    }
    return this.#direction === SELECTION_DIRECTION_FORWARDS
      ? this.#range.startContainer
      : this.#range.endContainer;
  }

  get anchorOffset(): number {
    if (!this.#range) {
      return 0;
    }
    return this.#direction === SELECTION_DIRECTION_FORWARDS
      ? this.#range.startOffset
      : this.#range.endOffset;
  }

  get baseNode(): Node | null {
    return this.anchorNode;
  }

  get baseOffset(): number {
    return this.anchorOffset;
  }

  get focusNode(): Node | null {
    if (!this.#range) {
      return null;
    }
    return this.#direction === SELECTION_DIRECTION_FORWARDS
      ? this.#range.endContainer
      : this.#range.startContainer;
  }

  get focusOffset(): number {
    if (!this.#range) {
      return 0;
    }
    return this.#direction === SELECTION_DIRECTION_FORWARDS
      ? this.#range.endOffset
      : this.#range.startOffset;
  }

  get extentNode(): Node | null {
    return this.focusNode;
  }

  get extentOffset(): number {
    return this.focusOffset;
  }

  get isCollapsed(): boolean {
    return !this.#range || this.#range.collapsed;
  }

  get type(): string {
    if (!this.#range) {
      return "None";
    }
    return this.#range.collapsed ? "Caret" : "Range";
  }

  addRange(range: Range): void {
    if (!this.#range && rangeOwnerDocument(range) === this.#ownerDocument) {
      this.#associateRange(range);
    }
  }

  removeRange(range: Range): void {
    if (this.#range !== range) {
      throw new DOMException("Invalid range.", "NotFoundError");
    }
    this.#associateRange(null);
  }

  removeAllRanges(): void {
    this.#associateRange(null);
  }

  empty(): void {
    this.removeAllRanges();
  }

  getRangeAt(index: number): Range {
    if (!this.#range || index !== 0) {
      throw new DOMException("Invalid range index.", "IndexSizeError");
    }
    return this.#range;
  }

  collapse(node: Node | null, offset = 0): void {
    if (node === null) {
      this.removeAllRanges();
      return;
    }
    if (node.nodeType === DOCUMENT_TYPE_NODE) {
      throw new DOMException(
        "DocumentType Node can't be used as boundary point.",
        "InvalidNodeTypeError"
      );
    }
    if (offset > nodeLength(node)) {
      throw new DOMException("Invalid range index.", "IndexSizeError");
    }
    if (!belongsToDocument(node, this.#ownerDocument)) {
      return;
    }

    const range = new Range(this.#ownerDocument);
    range.startContainer = node;
    range.startOffset = offset;
    range.endContainer = node;
    range.endOffset = offset;
    this.#associateRange(range);
  }

  setPosition(node: Node | null, offset = 0): void {
    this.collapse(node, offset);
  }

  collapseToEnd(): void {
    if (!this.#range) {
      throw new DOMException("There is no selection to collapse.", "InvalidStateError");
    }
    const range = new Range(this.#ownerDocument);
    range.startContainer = this.#range.endContainer;
    range.startOffset = this.#range.endOffset;
    range.endContainer = this.#range.endContainer;
    range.endOffset = this.#range.endOffset;
    this.#associateRange(range);
  }

  collapseToStart(): void {
    if (!this.#range) {
      throw new DOMException("There is no selection to collapse.", "InvalidStateError");
    }
    const range = new Range(this.#ownerDocument);
    range.startContainer = this.#range.startContainer;
    range.startOffset = this.#range.startOffset;
    range.endContainer = this.#range.startContainer;
    range.endOffset = this.#range.startOffset;
    this.#associateRange(range);
  }

  containsNode(node: Node, allowPartialContainment = false): boolean {
    if (!this.#range || !belongsToDocument(node, this.#ownerDocument)) {
      return false;
    }

    const startIsBeforeNode =
      compareBoundaryPointsPosition(
        { node: this.#range.startContainer, offset: this.#range.startOffset },
        { node, offset: 0 }
      ) === -1;
    const endIsAfterNode =
      compareBoundaryPointsPosition(
        { node: this.#range.endContainer, offset: this.#range.endOffset },
        { node, offset: nodeLength(node) }
      ) === 1;

    return allowPartialContainment
      ? startIsBeforeNode || endIsAfterNode
      : startIsBeforeNode && endIsAfterNode;
  }

  deleteFromDocument(): void {
    this.#range?.deleteContents();
  }

  extend(node: Node, offset = 0): void {
    if (!belongsToDocument(node, this.#ownerDocument)) {
      return;
    }
    if (!this.#range) {
      throw new DOMException("There is no selection to extend.", "InvalidStateError");
    }
    validateBoundaryPoint(node, offset);

    const anchor = { node: this.anchorNode!, offset: this.anchorOffset };
    const focus = { node, offset };
    const range = new Range(this.#ownerDocument);

    if (compareBoundaryPointsPosition(anchor, focus) <= 0) {
      range.startContainer = anchor.node;
      range.startOffset = anchor.offset;
      range.endContainer = focus.node;
      range.endOffset = focus.offset;
    } else {
      range.startContainer = focus.node;
      range.startOffset = focus.offset;
      range.endContainer = anchor.node;
      range.endOffset = anchor.offset;
    }

    this.#associateRange(range);
    this.#direction =
      compareBoundaryPointsPosition(focus, anchor) === -1
        ? SELECTION_DIRECTION_BACKWARDS
        : SELECTION_DIRECTION_FORWARDS;
  }

  selectAllChildren(node: Node): void {
    if (node.nodeType === DOCUMENT_TYPE_NODE) {
      throw new DOMException(
        "DocumentType Node can't be used as boundary point.",
        "InvalidNodeTypeError"
      );
    }
    if (!belongsToDocument(node, this.#ownerDocument)) {
      return;
    }

    const range = new Range(this.#ownerDocument);
    range.startContainer = node;
    range.startOffset = 0;
    range.endContainer = node;
    range.endOffset = node.childNodes.length;
    this.#associateRange(range);
  }

  setBaseAndExtent(
    anchorNode: Node,
    anchorOffset: number,
    focusNode: Node,
    focusOffset: number
  ): void {
    if (anchorOffset > nodeLength(anchorNode) || focusOffset > nodeLength(focusNode)) {
      throw new DOMException("Invalid anchor or focus offset.", "IndexSizeError");
    }
    if (
      !belongsToDocument(anchorNode, this.#ownerDocument) ||
      !belongsToDocument(focusNode, this.#ownerDocument)
    ) {
      return;
    }

    const anchor = { node: anchorNode, offset: anchorOffset };
    const focus = { node: focusNode, offset: focusOffset };
    const range = new Range(this.#ownerDocument);
    if (compareBoundaryPointsPosition(anchor, focus) === -1) {
      range.startContainer = anchor.node;
      range.startOffset = anchor.offset;
      range.endContainer = focus.node;
      range.endOffset = focus.offset;
    } else {
      range.startContainer = focus.node;
      range.startOffset = focus.offset;
      range.endContainer = anchor.node;
      range.endOffset = anchor.offset;
    }
    this.#associateRange(range);
    this.#direction =
      compareBoundaryPointsPosition(focus, anchor) === -1
        ? SELECTION_DIRECTION_BACKWARDS
        : SELECTION_DIRECTION_FORWARDS;
  }

  toString(): string {
    return this.#range ? this.#range.toString() : "";
  }

  #associateRange(range: Range | null): void {
    const oldRange = this.#range;
    this.#range = range;
    this.#direction = range ? SELECTION_DIRECTION_FORWARDS : SELECTION_DIRECTION_DIRECTIONLESS;
    if (oldRange !== this.#range) {
      this.#ownerDocument.dispatchEvent(new Event("selectionchange"));
    }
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
      if (isInclusiveAncestor(current, this.endContainer)) {
        return current;
      }
      current = current.parentNode;
    }
    return this.endContainer;
  }

  setStart(node: Node, offset: number): void {
    validateBoundaryPoint(node, offset);
    const point = { node, offset };
    if (
      node.ownerDocument !== this.#document ||
      compareBoundaryPointsPosition(point, {
        node: this.endContainer,
        offset: this.endOffset
      }) === 1
    ) {
      this.endContainer = node;
      this.endOffset = offset;
    }
    this.startContainer = node;
    this.startOffset = offset;
  }

  setEnd(node: Node, offset: number): void {
    validateBoundaryPoint(node, offset);
    const point = { node, offset };
    if (
      node.ownerDocument !== this.#document ||
      compareBoundaryPointsPosition(point, {
        node: this.startContainer,
        offset: this.startOffset
      }) === -1
    ) {
      this.startContainer = node;
      this.startOffset = offset;
    }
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

  compareBoundaryPoints(how: number, sourceRange: Range): number {
    let thisPoint: BoundaryPoint;
    let sourcePoint: BoundaryPoint;
    switch (how) {
      case Range.START_TO_START:
        thisPoint = { node: this.startContainer, offset: this.startOffset };
        sourcePoint = { node: sourceRange.startContainer, offset: sourceRange.startOffset };
        break;
      case Range.START_TO_END:
        thisPoint = { node: this.endContainer, offset: this.endOffset };
        sourcePoint = { node: sourceRange.startContainer, offset: sourceRange.startOffset };
        break;
      case Range.END_TO_END:
        thisPoint = { node: this.endContainer, offset: this.endOffset };
        sourcePoint = { node: sourceRange.endContainer, offset: sourceRange.endOffset };
        break;
      case Range.END_TO_START:
        thisPoint = { node: this.startContainer, offset: this.startOffset };
        sourcePoint = { node: sourceRange.endContainer, offset: sourceRange.endOffset };
        break;
      default:
        throw new DOMException("Unsupported boundary comparison.", "NotSupportedError");
    }
    return compareBoundaryPointsPosition(thisPoint, sourcePoint);
  }

  comparePoint(node: Node, offset: number): number {
    if (node.ownerDocument !== this.#document) {
      throw new DOMException("The two Ranges are not in the same tree.", "WrongDocumentError");
    }
    validateBoundaryPoint(node, offset);
    const point = { node, offset };
    if (
      compareBoundaryPointsPosition(point, {
        node: this.startContainer,
        offset: this.startOffset
      }) === -1
    ) {
      return -1;
    }
    if (
      compareBoundaryPointsPosition(point, {
        node: this.endContainer,
        offset: this.endOffset
      }) === 1
    ) {
      return 1;
    }
    return 0;
  }

  cloneContents(): DocumentFragment {
    const fragment = this.#document.createDocumentFragment();
    if (this.collapsed) {
      return fragment;
    }

    if (this.startContainer === this.endContainer && isCharacterData(this.startContainer)) {
      const clone = this.startContainer.cloneNode(false);
      setCharacterData(
        clone,
        getCharacterData(this.startContainer).slice(this.startOffset, this.endOffset)
      );
      fragment.appendChild(clone);
      return fragment;
    }

    this.#copyRangeContents(fragment, false);
    return fragment;
  }

  deleteContents(): void {
    if (this.collapsed) {
      return;
    }
    if (this.startContainer === this.endContainer && isCharacterData(this.startContainer)) {
      replaceCharacterData(
        this.startContainer,
        this.startOffset,
        this.endOffset - this.startOffset,
        ""
      );
      return;
    }

    const nodesToRemove: Node[] = [];
    const endNode = nextDescendantNode(this.endContainer);
    let currentNode: Node | null = this.startContainer;
    while (currentNode && currentNode !== endNode) {
      if (
        isContained(currentNode, this) &&
        currentNode.parentNode &&
        !isContained(currentNode.parentNode, this)
      ) {
        nodesToRemove.push(currentNode);
      }
      currentNode = following(currentNode);
    }

    const { node: newNode, offset: newOffset } = this.#collapsedPointAfterDelete();

    if (isCharacterData(this.startContainer)) {
      replaceCharacterData(
        this.startContainer,
        this.startOffset,
        nodeLength(this.startContainer) - this.startOffset,
        ""
      );
    }

    for (const node of nodesToRemove) {
      node.parentNode?.removeChild(node);
    }

    if (isCharacterData(this.endContainer)) {
      replaceCharacterData(this.endContainer, 0, this.endOffset, "");
    }

    this.startContainer = newNode;
    this.startOffset = newOffset;
    this.endContainer = newNode;
    this.endOffset = newOffset;
  }

  extractContents(): DocumentFragment {
    const fragment = this.#document.createDocumentFragment();
    if (this.collapsed) {
      return fragment;
    }
    if (this.startContainer === this.endContainer && isCharacterData(this.startContainer)) {
      const clone = this.startContainer.cloneNode(false);
      setCharacterData(
        clone,
        getCharacterData(this.startContainer).slice(this.startOffset, this.endOffset)
      );
      fragment.appendChild(clone);
      replaceCharacterData(
        this.startContainer,
        this.startOffset,
        this.endOffset - this.startOffset,
        ""
      );
      return fragment;
    }

    const collapsedPoint = this.#collapsedPointAfterDelete();
    this.#copyRangeContents(fragment, true);
    this.startContainer = collapsedPoint.node;
    this.startOffset = collapsedPoint.offset;
    this.endContainer = collapsedPoint.node;
    this.endOffset = collapsedPoint.offset;
    return fragment;
  }

  insertNode(node: Node): void {
    if (
      this.startContainer.nodeType === PROCESSING_INSTRUCTION_NODE ||
      this.startContainer.nodeType === COMMENT_NODE ||
      (isTextNode(this.startContainer) && !this.startContainer.parentNode) ||
      node === this.startContainer
    ) {
      throw new DOMException("Invalid start node.", "HierarchyRequestError");
    }

    let referenceNode = isTextNode(this.startContainer)
      ? this.startContainer
      : (this.startContainer.childNodes.item(this.startOffset) ?? null);
    const parent = referenceNode ? referenceNode.parentNode : this.startContainer;
    if (!parent) {
      throw new DOMException("Invalid start node.", "HierarchyRequestError");
    }

    if (isTextNode(this.startContainer)) {
      referenceNode = splitTextNode(this.startContainer, this.startOffset);
    }
    if (node === referenceNode) {
      referenceNode = referenceNode.nextSibling;
    }

    const newOffset =
      (referenceNode ? nodeIndex(referenceNode) : nodeLength(parent)) +
      (node.nodeType === DOCUMENT_FRAGMENT_NODE ? nodeLength(node) : 1);

    parent.insertBefore(node, referenceNode);

    if (this.collapsed) {
      this.endContainer = parent;
      this.endOffset = newOffset;
    }
  }

  createContextualFragment(html: string): DocumentFragment {
    return fragmentFromHtml(this.#document, html);
  }

  getBoundingClientRect(): DOMRect {
    return new DOMRect();
  }

  getClientRects(): DOMRectList {
    return new DOMRectList(ILLEGAL_CONSTRUCTOR_SYMBOL);
  }

  isPointInRange(node: Node, offset = 0): boolean {
    if (node.ownerDocument !== this.#document) {
      return false;
    }
    validateBoundaryPoint(node, offset);
    const point = { node, offset };
    return (
      compareBoundaryPointsPosition(point, {
        node: this.startContainer,
        offset: this.startOffset
      }) !== -1 &&
      compareBoundaryPointsPosition(point, {
        node: this.endContainer,
        offset: this.endOffset
      }) !== 1
    );
  }

  intersectsNode(node: Node): boolean {
    if (node.ownerDocument !== this.#document) {
      return false;
    }
    const parent = node.parentNode;
    if (!parent) {
      return true;
    }
    const offset = nodeIndex(node);
    return (
      compareBoundaryPointsPosition(
        { node: parent, offset },
        { node: this.endContainer, offset: this.endOffset }
      ) === -1 &&
      compareBoundaryPointsPosition(
        { node: parent, offset: offset + 1 },
        { node: this.startContainer, offset: this.startOffset }
      ) === 1
    );
  }

  detach(): void {}

  toString(): string {
    if (this.startContainer === this.endContainer && isTextNode(this.startContainer)) {
      return getCharacterData(this.startContainer).slice(this.startOffset, this.endOffset);
    }

    let value = "";
    if (isTextNode(this.startContainer)) {
      value += getCharacterData(this.startContainer).slice(this.startOffset);
    }

    const endNode = nextDescendantNode(this.endContainer);
    let currentNode: Node | null = this.startContainer;
    while (currentNode && currentNode !== endNode) {
      if (isTextNode(currentNode) && isContained(currentNode, this)) {
        value += getCharacterData(currentNode);
      }
      currentNode = following(currentNode);
    }

    if (isTextNode(this.endContainer)) {
      value += getCharacterData(this.endContainer).slice(0, this.endOffset);
    }
    return value;
  }

  #copyRangeContents(fragment: DocumentFragment, extract: boolean): void {
    let commonAncestor = this.startContainer;
    while (!isInclusiveAncestor(commonAncestor, this.endContainer)) {
      const parent = commonAncestor.parentNode;
      if (!parent) {
        return;
      }
      commonAncestor = parent;
    }

    const firstPartialContainedChild = findPartialChild(commonAncestor, this, "first");
    const lastPartialContainedChild = findPartialChild(commonAncestor, this, "last");
    const containedChildren = [...commonAncestor.childNodes].filter((node) =>
      isContained(node, this)
    );

    if (firstPartialContainedChild && isCharacterData(firstPartialContainedChild)) {
      const clone = this.startContainer.cloneNode(false);
      setCharacterData(clone, getCharacterData(this.startContainer).slice(this.startOffset));
      fragment.appendChild(clone);
      if (extract) {
        replaceCharacterData(
          this.startContainer,
          this.startOffset,
          nodeLength(this.startContainer) - this.startOffset,
          ""
        );
      }
    } else if (firstPartialContainedChild) {
      const clone = firstPartialContainedChild.cloneNode(false);
      fragment.appendChild(clone);
      const subRange = new Range(this.#document);
      subRange.startContainer = this.startContainer;
      subRange.startOffset = this.startOffset;
      subRange.endContainer = firstPartialContainedChild;
      subRange.endOffset = nodeLength(firstPartialContainedChild);
      clone.appendChild(extract ? subRange.extractContents() : subRange.cloneContents());
    }

    for (const child of containedChildren) {
      if (child.nodeType === DOCUMENT_TYPE_NODE) {
        throw new DOMException("Invalid document type element.", "HierarchyRequestError");
      }
      fragment.appendChild(extract ? child : child.cloneNode(true));
    }

    if (lastPartialContainedChild && isCharacterData(lastPartialContainedChild)) {
      const clone = this.endContainer.cloneNode(false);
      setCharacterData(clone, getCharacterData(this.endContainer).slice(0, this.endOffset));
      fragment.appendChild(clone);
      if (extract) {
        replaceCharacterData(this.endContainer, 0, this.endOffset, "");
      }
    } else if (lastPartialContainedChild) {
      const clone = lastPartialContainedChild.cloneNode(false);
      fragment.appendChild(clone);
      const subRange = new Range(this.#document);
      subRange.startContainer = lastPartialContainedChild;
      subRange.startOffset = 0;
      subRange.endContainer = this.endContainer;
      subRange.endOffset = this.endOffset;
      clone.appendChild(extract ? subRange.extractContents() : subRange.cloneContents());
    }
  }

  #collapsedPointAfterDelete(): BoundaryPoint {
    if (isInclusiveAncestor(this.startContainer, this.endContainer)) {
      return { node: this.startContainer, offset: this.startOffset };
    }

    let referenceNode: Node | null = this.startContainer;
    while (referenceNode && !isInclusiveAncestor(referenceNode.parentNode, this.endContainer)) {
      referenceNode = referenceNode.parentNode;
    }

    const parent = referenceNode?.parentNode ?? this.#document;
    return {
      node: parent,
      offset: referenceNode ? nodeIndex(referenceNode) + 1 : 0
    };
  }
}

interface BoundaryPoint {
  node: Node;
  offset: number;
}

function rangeNodeLength(node: Node): number {
  return isCharacterData(node) ? (node.nodeValue ?? "").length : node.childNodes.length;
}

function nodeLength(node: Node): number {
  return rangeNodeLength(node);
}

function nodeIndex(node: Node): number {
  return node.parentNode ? [...node.parentNode.childNodes].indexOf(node) : -1;
}

function rangeOwnerDocument(range: Range): Document | undefined {
  return (range as unknown as Record<symbol, Document | undefined>)[ownerDocumentSymbol];
}

function belongsToDocument(node: Node, document: Document): boolean {
  return node === document || node.ownerDocument === document;
}

// A Text node in the DOM Standard's sense, which includes CDATA sections.
function isTextNode(node: Node): boolean {
  return node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE;
}

function isCharacterData(node: Node): boolean {
  return (
    isTextNode(node) ||
    node.nodeType === COMMENT_NODE ||
    node.nodeType === PROCESSING_INSTRUCTION_NODE
  );
}

function getCharacterData(node: Node): string {
  return (node as unknown as { data?: string }).data ?? node.nodeValue ?? "";
}

function setCharacterData(node: Node, value: string): void {
  if ("data" in node) {
    (node as unknown as { data: string }).data = value;
  } else {
    node.nodeValue = value;
  }
}

function replaceCharacterData(node: Node, offset: number, count: number, value: string): void {
  const target = node as unknown as {
    replaceData?: (offset: number, count: number, data: string) => void;
  };
  if (target.replaceData) {
    target.replaceData(offset, count, value);
    return;
  }
  const data = getCharacterData(node);
  setCharacterData(node, `${data.slice(0, offset)}${value}${data.slice(offset + count)}`);
}

function splitTextNode(node: Node, offset: number): Node {
  const target = node as unknown as { splitText?: (offset: number) => Node };
  if (target.splitText) {
    return target.splitText(offset);
  }
  throw new DOMException("Invalid start node.", "HierarchyRequestError");
}

function validateBoundaryPoint(node: Node, offset: number): void {
  if (node.nodeType === DOCUMENT_TYPE_NODE) {
    throw new DOMException(
      "DocumentType Node can't be used as boundary point.",
      "InvalidNodeTypeError"
    );
  }
  if (offset > nodeLength(node)) {
    throw new DOMException("Offset out of bound.", "IndexSizeError");
  }
}

function isInclusiveAncestor(ancestorNode: Node | null, referenceNode: Node | null): boolean {
  let current = referenceNode;
  while (current) {
    if (current === ancestorNode) {
      return true;
    }
    current = current.parentNode;
  }
  return false;
}

function following(node: Node, root?: Node): Node | null {
  if (node.firstChild) {
    return node.firstChild;
  }

  let current: Node | null = node;
  while (current) {
    if (current === root) {
      return null;
    }
    if (current.nextSibling) {
      return current.nextSibling;
    }
    current = current.parentNode;
  }
  return null;
}

function nextDescendantNode(node: Node | null): Node | null {
  while (node && !node.nextSibling) {
    node = node.parentNode;
  }
  return node?.nextSibling ?? null;
}

function isFollowing(nodeA: Node, nodeB: Node): boolean {
  if (nodeA === nodeB) {
    return false;
  }
  // The store compares tree order natively; walking forward from nodeB through
  // the wrappers visited the rest of the tree on every boundary comparison.
  // Attr nodes are alone in their tree, but compareDocumentPosition orders
  // them after their element, so they keep the walk.
  if (nodeA.nodeType !== ATTRIBUTE_NODE && nodeB.nodeType !== ATTRIBUTE_NODE) {
    const position = nodeB.compareDocumentPosition(nodeA);
    return (
      (position & DOCUMENT_POSITION_DISCONNECTED) === 0 &&
      (position & DOCUMENT_POSITION_FOLLOWING) !== 0
    );
  }
  let current: Node | null = nodeB;
  while (current) {
    current = following(current);
    if (current === nodeA) {
      return true;
    }
  }
  return false;
}

function compareBoundaryPointsPosition(pointA: BoundaryPoint, pointB: BoundaryPoint): number {
  if (pointA.node === pointB.node) {
    if (pointA.offset === pointB.offset) {
      return 0;
    }
    return pointA.offset < pointB.offset ? -1 : 1;
  }

  if (isFollowing(pointA.node, pointB.node)) {
    return compareBoundaryPointsPosition(pointB, pointA) === -1 ? 1 : -1;
  }

  if (isInclusiveAncestor(pointA.node, pointB.node)) {
    let child = pointB.node;
    while (child.parentNode !== pointA.node) {
      const parent = child.parentNode;
      if (!parent) {
        break;
      }
      child = parent;
    }
    if (nodeIndex(child) < pointA.offset) {
      return 1;
    }
  }

  return -1;
}

function isContained(node: Node, range: Range): boolean {
  return (
    compareBoundaryPointsPosition(
      { node, offset: 0 },
      { node: range.startContainer, offset: range.startOffset }
    ) === 1 &&
    compareBoundaryPointsPosition(
      { node, offset: nodeLength(node) },
      { node: range.endContainer, offset: range.endOffset }
    ) === -1
  );
}

function isPartiallyContained(node: Node, range: Range): boolean {
  return (
    (isInclusiveAncestor(node, range.startContainer) &&
      !isInclusiveAncestor(node, range.endContainer)) ||
    (!isInclusiveAncestor(node, range.startContainer) &&
      isInclusiveAncestor(node, range.endContainer))
  );
}

function findPartialChild(
  commonAncestor: Node,
  range: Range,
  direction: "first" | "last"
): Node | null {
  if (
    direction === "first"
      ? isInclusiveAncestor(range.startContainer, range.endContainer)
      : isInclusiveAncestor(range.endContainer, range.startContainer)
  ) {
    return null;
  }

  let candidate = direction === "first" ? commonAncestor.firstChild : commonAncestor.lastChild;
  while (candidate) {
    if (isPartiallyContained(candidate, range)) {
      return candidate;
    }
    candidate = direction === "first" ? candidate.nextSibling : candidate.previousSibling;
  }
  return null;
}
