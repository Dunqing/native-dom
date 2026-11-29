import { DOMException } from "./errors.js";
import { Event } from "./events.js";
import { DOMRect, DOMRectList } from "./geometry.js";
import { fragmentFromHtml } from "./html-fragment.js";
import { activeDocument } from "./character-data-utils.js";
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

// Set by Range's static block, for Selection and adoption.
let setRangeBoundaries: (
  range: Range,
  startNode: Node,
  startOffset: number,
  endNode: Node,
  endOffset: number
) => void;
let readRangeBoundaries: (range: Range) => RangePoints;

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
    if (
      !this.#range &&
      rangeOwnerDocument(range) === this.#ownerDocument &&
      belongsToDocument(range.startContainer, this.#ownerDocument)
    ) {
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
    setRangeBoundaries(range, node, offset, node, offset);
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
    setRangeBoundaries(
      range,
      this.#range.endContainer,
      this.#range.endOffset,
      this.#range.endContainer,
      this.#range.endOffset
    );
    this.#associateRange(range);
  }

  collapseToStart(): void {
    if (!this.#range) {
      throw new DOMException("There is no selection to collapse.", "InvalidStateError");
    }
    const range = new Range(this.#ownerDocument);
    setRangeBoundaries(
      range,
      this.#range.startContainer,
      this.#range.startOffset,
      this.#range.startContainer,
      this.#range.startOffset
    );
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
      setRangeBoundaries(range, anchor.node, anchor.offset, focus.node, focus.offset);
    } else {
      setRangeBoundaries(range, focus.node, focus.offset, anchor.node, anchor.offset);
    }

    this.#associateRange(
      range,
      compareBoundaryPointsPosition(focus, anchor) === -1
        ? SELECTION_DIRECTION_BACKWARDS
        : SELECTION_DIRECTION_FORWARDS
    );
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
    setRangeBoundaries(range, node, 0, node, node.childNodes.length);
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
      setRangeBoundaries(range, anchor.node, anchor.offset, focus.node, focus.offset);
    } else {
      setRangeBoundaries(range, focus.node, focus.offset, anchor.node, anchor.offset);
    }
    this.#associateRange(
      range,
      compareBoundaryPointsPosition(focus, anchor) === -1
        ? SELECTION_DIRECTION_BACKWARDS
        : SELECTION_DIRECTION_FORWARDS
    );
  }

  toString(): string {
    return this.#range ? this.#range.toString() : "";
  }

  #associateRange(range: Range | null, direction = SELECTION_DIRECTION_FORWARDS): void {
    const oldRange = this.#range;
    const oldDirection = this.#direction;
    this.#range = range;
    this.#direction = range ? direction : SELECTION_DIRECTION_DIRECTIONLESS;
    if (oldRange === range || pendingSelectionChanges.has(this.#ownerDocument)) {
      return;
    }
    if (
      oldRange &&
      range &&
      oldDirection === this.#direction &&
      samePoints(readRangeBoundaries(oldRange), readRangeBoundaries(range))
    ) {
      return;
    }
    queueSelectionChange(this.#ownerDocument);
  }
}

// Documents with a selectionchange already queued. Like Chromium, a change
// queues the event as a task, and further changes before it runs share it.
const pendingSelectionChanges = new WeakSet<Document>();
const hostSetTimeout = globalThis.setTimeout.bind(globalThis);

function queueSelectionChange(document: Document): void {
  pendingSelectionChanges.add(document);
  // Host timers carry it, so fake timers do not hold it back.
  hostSetTimeout(() => {
    pendingSelectionChanges.delete(document);
    document.dispatchEvent(new Event("selectionchange"));
  }, 0);
}

function samePoints(a: RangePoints, b: RangePoints): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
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

  readonly #document: Document;
  readonly #slot: LiveRangeSlot;
  // Whether collecting the range releases its native live range.
  #finalized = false;

  constructor(document: Document = activeDocument()) {
    this.#document = document;
    (this as unknown as Record<symbol, Document>)[ownerDocumentSymbol] = document;
    this.#slot = { store: null, handle: -1, points: [document, 0, document, 0], version: -1 };
  }

  get startContainer(): Node {
    return this.#read()[0];
  }

  get startOffset(): number {
    return this.#read()[1];
  }

  get endContainer(): Node {
    return this.#read()[2];
  }

  get endOffset(): number {
    return this.#read()[3];
  }

  get collapsed(): boolean {
    const [startNode, startOffset, endNode, endOffset] = this.#read();
    return startNode === endNode && startOffset === endOffset;
  }

  get commonAncestorContainer(): Node {
    const [startNode, , endNode] = this.#read();
    let current: Node | null = startNode;
    while (current) {
      if (isInclusiveAncestor(current, endNode)) {
        return current;
      }
      current = current.parentNode;
    }
    return endNode;
  }

  // Set the start: when the point is after the end, or in another tree, the
  // end moves to it too.
  setStart(node: Node, offset: number): void {
    offset = toUnsignedLong(offset);
    validateBoundaryPoint(node, offset);
    const [, , endNode, endOffset] = this.#read();
    if (
      !inSameTree(node, endNode) ||
      compareBoundaryPointsPosition({ node, offset }, { node: endNode, offset: endOffset }) === 1
    ) {
      this.#write(node, offset, node, offset);
    } else {
      this.#write(node, offset, endNode, endOffset);
    }
  }

  // Set the end: when the point is before the start, or in another tree, the
  // start moves to it too.
  setEnd(node: Node, offset: number): void {
    offset = toUnsignedLong(offset);
    validateBoundaryPoint(node, offset);
    const [startNode, startOffset] = this.#read();
    if (
      !inSameTree(node, startNode) ||
      compareBoundaryPointsPosition({ node, offset }, { node: startNode, offset: startOffset }) ===
        -1
    ) {
      this.#write(node, offset, node, offset);
    } else {
      this.#write(startNode, startOffset, node, offset);
    }
  }

  #read(): RangePoints {
    return readSlot(this.#slot);
  }

  #write(startNode: Node, startOffset: number, endNode: Node, endOffset: number): void {
    const slot = this.#slot;
    writeSlot(slot, [startNode, startOffset, endNode, endOffset]);
    if (!this.#finalized && slot.store) {
      this.#finalized = true;
      liveRangeFinalizer.register(this, slot);
    }
  }

  static {
    setRangeBoundaries = (range, startNode, startOffset, endNode, endOffset) =>
      range.#write(startNode, startOffset, endNode, endOffset);
    readRangeBoundaries = (range) => range.#read();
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
    // WebIDL's unsigned short conversion.
    const type = toUnsignedLong(how) % 65536;
    if (type > Range.END_TO_START) {
      throw new DOMException("Unsupported boundary comparison.", "NotSupportedError");
    }
    const [startNode, startOffset, endNode, endOffset] = readRangeBoundaries(this);
    const source = readRangeBoundaries(sourceRange);
    if (!inSameTree(startNode, source[0])) {
      throw new DOMException("The two Ranges are not in the same tree.", "WrongDocumentError");
    }
    const thisPoint =
      type === Range.START_TO_START || type === Range.END_TO_START
        ? { node: startNode, offset: startOffset }
        : { node: endNode, offset: endOffset };
    const sourcePoint =
      type === Range.START_TO_START || type === Range.START_TO_END
        ? { node: source[0], offset: source[1] }
        : { node: source[2], offset: source[3] };
    return compareBoundaryPointsPosition(thisPoint, sourcePoint);
  }

  comparePoint(node: Node, offset: number): number {
    assertNode(node, "comparePoint");
    offset = toUnsignedLong(offset);
    const [startNode, startOffset, endNode, endOffset] = readRangeBoundaries(this);
    if (!inSameTree(node, startNode)) {
      throw new DOMException(
        "The node provided and the Range are not in the same tree.",
        "WrongDocumentError"
      );
    }
    validateBoundaryPoint(node, offset);
    const point = { node, offset };
    if (compareBoundaryPointsPosition(point, { node: startNode, offset: startOffset }) === -1) {
      return -1;
    }
    if (compareBoundaryPointsPosition(point, { node: endNode, offset: endOffset }) === 1) {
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

    setRangeBoundaries(this, newNode, newOffset, newNode, newOffset);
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
    setRangeBoundaries(
      this,
      collapsedPoint.node,
      collapsedPoint.offset,
      collapsedPoint.node,
      collapsedPoint.offset
    );
    return fragment;
  }

  insertNode(node: Node): void {
    assertNode(node, "insertNode");
    const [startNode, startOffset] = readRangeBoundaries(this);
    if (
      startNode.nodeType === PROCESSING_INSTRUCTION_NODE ||
      startNode.nodeType === COMMENT_NODE ||
      (isTextNode(startNode) && !startNode.parentNode) ||
      node === startNode
    ) {
      throw new DOMException(
        "Failed to execute 'insertNode' on 'Range': The range start is in a node that cannot contain the inserted node.",
        "HierarchyRequestError"
      );
    }

    let referenceNode = isTextNode(startNode)
      ? startNode
      : startNode.nodeType === ATTRIBUTE_NODE
        ? null
        : (startNode.childNodes.item(startOffset) ?? null);
    const parent = referenceNode ? referenceNode.parentNode! : startNode;
    assertPreInsertValidity(node, parent);

    if (isTextNode(startNode)) {
      referenceNode = splitTextNode(startNode, startOffset);
    }
    if (node === referenceNode) {
      referenceNode = referenceNode.nextSibling;
    }
    node.parentNode?.removeChild(node);

    const newOffset =
      (referenceNode ? nodeIndex(referenceNode) : nodeLength(parent)) +
      (node.nodeType === DOCUMENT_FRAGMENT_NODE ? nodeLength(node) : 1);

    parent.insertBefore(node, referenceNode);

    if (this.collapsed) {
      const [collapsedNode, collapsedOffset] = readRangeBoundaries(this);
      setRangeBoundaries(this, collapsedNode, collapsedOffset, parent, newOffset);
    }
  }

  surroundContents(newParent: Node): void {
    assertNode(newParent, "surroundContents");
    const [startNode, , endNode] = readRangeBoundaries(this);
    for (const [from, other] of [
      [startNode, endNode],
      [endNode, startNode]
    ] as const) {
      for (let node: Node | null = from; node; node = node.parentNode) {
        if (isInclusiveAncestor(node, other)) {
          break;
        }
        if (!isTextNode(node)) {
          throw new DOMException(
            "Failed to execute 'surroundContents' on 'Range': The Range has partially selected a non-Text node.",
            "InvalidStateError"
          );
        }
      }
    }
    const type = newParent.nodeType;
    if (type === 9 || type === DOCUMENT_TYPE_NODE || type === DOCUMENT_FRAGMENT_NODE) {
      throw new DOMException(
        "Failed to execute 'surroundContents' on 'Range': The node provided is of a type that may not be used to surround a Range.",
        "InvalidNodeTypeError"
      );
    }
    const fragment = this.extractContents();
    while (newParent.firstChild) {
      newParent.removeChild(newParent.firstChild);
    }
    this.insertNode(newParent);
    newParent.appendChild(fragment);
    this.selectNode(newParent);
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
    assertNode(node, "isPointInRange");
    offset = toUnsignedLong(offset);
    const [startNode, startOffset, endNode, endOffset] = readRangeBoundaries(this);
    if (!inSameTree(node, startNode)) {
      return false;
    }
    validateBoundaryPoint(node, offset);
    const point = { node, offset };
    return (
      compareBoundaryPointsPosition(point, { node: startNode, offset: startOffset }) !== -1 &&
      compareBoundaryPointsPosition(point, { node: endNode, offset: endOffset }) !== 1
    );
  }

  intersectsNode(node: Node): boolean {
    assertNode(node, "intersectsNode");
    const [startNode, startOffset, endNode, endOffset] = readRangeBoundaries(this);
    if (!inSameTree(node, startNode)) {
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
        { node: endNode, offset: endOffset }
      ) === -1 &&
      compareBoundaryPointsPosition(
        { node: parent, offset: offset + 1 },
        { node: startNode, offset: startOffset }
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
      setRangeBoundaries(
        subRange,
        this.startContainer,
        this.startOffset,
        firstPartialContainedChild,
        nodeLength(firstPartialContainedChild)
      );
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
      setRangeBoundaries(subRange, lastPartialContainedChild, 0, this.endContainer, this.endOffset);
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
  if (node.nodeType === ATTRIBUTE_NODE) {
    return 0;
  }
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

/**
 * Whether a selection of `document` can hold `node`: the Selection API ignores nodes whose
 * root is not the document, such as a tree that is not connected, as Chromium does. Nodes
 * in a connected shadow tree stay selectable, as in Chromium.
 */
function belongsToDocument(node: Node, document: Document): boolean {
  return node === document || (node.ownerDocument === document && node.isConnected);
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

interface StaticRangeInit {
  startContainer: Node;
  startOffset: number;
  endContainer: Node;
  endOffset: number;
}

/** A range that does not follow DOM mutations; its boundary points are not validated. */
export class StaticRange {
  readonly #startContainer: Node;
  readonly #startOffset: number;
  readonly #endContainer: Node;
  readonly #endOffset: number;

  constructor(init: StaticRangeInit) {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to construct 'StaticRange': 1 argument required, but only 0 present."
      );
    }
    for (const key of ["startContainer", "startOffset", "endContainer", "endOffset"] as const) {
      if (init?.[key] === undefined) {
        throw new TypeError(
          `Failed to construct 'StaticRange': Failed to read the '${key}' property from 'StaticRangeInit': Required member is undefined.`
        );
      }
    }
    assertNode(init.startContainer, "constructor");
    assertNode(init.endContainer, "constructor");
    for (const container of [init.startContainer, init.endContainer]) {
      if (container.nodeType === DOCUMENT_TYPE_NODE || container.nodeType === ATTRIBUTE_NODE) {
        throw new DOMException(
          "Failed to construct 'StaticRange': The supplied node is a DocumentType or Attr node.",
          "InvalidNodeTypeError"
        );
      }
    }
    this.#startContainer = init.startContainer;
    this.#startOffset = toUnsignedLong(init.startOffset);
    this.#endContainer = init.endContainer;
    this.#endOffset = toUnsignedLong(init.endOffset);
  }

  get startContainer(): Node {
    return this.#startContainer;
  }

  get startOffset(): number {
    return this.#startOffset;
  }

  get endContainer(): Node {
    return this.#endContainer;
  }

  get endOffset(): number {
    return this.#endOffset;
  }

  get collapsed(): boolean {
    return this.#startContainer === this.#endContainer && this.#startOffset === this.#endOffset;
  }
}

type RangePoints = [startNode: Node, startOffset: number, endNode: Node, endOffset: number];

// A range's boundary points. With a store, they are a live range in that
// document's native store, which moves them on every mutation, and `points`
// is a cache that holds while the store's tree version is `version`. A range
// has no store while it is at (document, 0), where no mutation moves it, or
// while a boundary point is in a node no store holds (an Attr node).
interface LiveRangeSlot {
  store: Document | null;
  handle: number;
  points: RangePoints;
  version: number;
}

// Live ranges by store and handle, so a range can follow its nodes when they
// are adopted into another document. A range the program drops releases its
// native live range when it is collected.
const liveRangesByStore = new WeakMap<Document, Map<number, LiveRangeSlot>>();
const liveRangeFinalizer = new FinalizationRegistry<LiveRangeSlot>(releaseSlot);

function readSlot(slot: LiveRangeSlot): RangePoints {
  const store = slot.store;
  if (!store) {
    return slot.points;
  }
  const version = store._treeVersion();
  if (version !== slot.version) {
    const [startId, startOffset, endId, endOffset] = store._native.liveRange(slot.handle) as [
      number,
      number,
      number,
      number
    ];
    slot.points = [store._wrap(startId), startOffset, store._wrap(endId), endOffset];
    slot.version = version;
  }
  return slot.points;
}

function writeSlot(slot: LiveRangeSlot, points: RangePoints): void {
  const [startNode, startOffset, endNode, endOffset] = points;
  slot.points = points;
  const store = storeOf(startNode);
  if (!store || store !== storeOf(endNode)) {
    releaseSlot(slot);
    slot.version = 0;
    return;
  }
  slot.version = store._treeVersion();
  if (slot.store === store) {
    store._native.setLiveRange(
      slot.handle,
      startNode._nativeId,
      startOffset,
      endNode._nativeId,
      endOffset
    );
    return;
  }
  releaseSlot(slot);
  slot.store = store;
  slot.handle = store._native.createLiveRange(
    startNode._nativeId,
    startOffset,
    endNode._nativeId,
    endOffset
  );
  let slots = liveRangesByStore.get(store);
  if (!slots) {
    slots = new Map();
    liveRangesByStore.set(store, slots);
  }
  slots.set(slot.handle, slot);
}

function releaseSlot(slot: LiveRangeSlot): void {
  const store = slot.store;
  if (!store) {
    return;
  }
  liveRangesByStore.get(store)?.delete(slot.handle);
  store._native.releaseLiveRange(slot.handle);
  slot.store = null;
}

/**
 * The live ranges with a boundary point in `root`'s subtree and their
 * boundary points, read before `root` is adopted into another document;
 * `restoreLiveRanges` moves them to its new store afterwards.
 */
export function captureLiveRanges(root: Node): Array<[LiveRangeSlot, RangePoints]> {
  const store = storeOf(root);
  const slots = store && liveRangesByStore.get(store);
  if (!slots || slots.size === 0) {
    return [];
  }
  const captured: Array<[LiveRangeSlot, RangePoints]> = [];
  for (const handle of store._native.liveRangesInSubtree(root._nativeId)) {
    const slot = slots.get(handle);
    if (slot) {
      captured.push([slot, readSlot(slot)]);
    }
  }
  return captured;
}

export function restoreLiveRanges(captured: Array<[LiveRangeSlot, RangePoints]>): void {
  for (const [slot, points] of captured) {
    writeSlot(slot, points);
  }
}

// The document whose native store holds `node`, or null for nodes outside any
// store (Attr nodes).
function storeOf(node: Node): Document | null {
  if (node.nodeType === ATTRIBUTE_NODE) {
    return null;
  }
  return (node as unknown as { _document: Document })._document;
}

function inSameTree(nodeA: Node, nodeB: Node): boolean {
  if (nodeA === nodeB) {
    return true;
  }
  if (nodeA.nodeType === ATTRIBUTE_NODE || nodeB.nodeType === ATTRIBUTE_NODE) {
    return rootOf(nodeA) === rootOf(nodeB);
  }
  return (nodeB.compareDocumentPosition(nodeA) & DOCUMENT_POSITION_DISCONNECTED) === 0;
}

function rootOf(node: Node): Node {
  let current = node;
  while (current.parentNode) {
    current = current.parentNode;
  }
  return current;
}

// The pre-insert validity checks insertNode() must run before it splits text.
function assertPreInsertValidity(node: Node, parent: Node): void {
  const parentType = parent.nodeType;
  const nodeType = node.nodeType;
  if (
    (parentType !== 1 && parentType !== 9 && parentType !== DOCUMENT_FRAGMENT_NODE) ||
    nodeType === ATTRIBUTE_NODE ||
    nodeType === 9 ||
    isInclusiveAncestor(node, parent)
  ) {
    throw new DOMException(
      "Failed to execute 'insertNode' on 'Range': The node cannot be inserted here.",
      "HierarchyRequestError"
    );
  }
}

function assertNode(node: unknown, method: string): asserts node is Node {
  if (typeof (node as { nodeType?: unknown } | null)?.nodeType !== "number") {
    throw new TypeError(
      `Failed to execute '${method}' on 'Range': parameter 1 is not of type 'Node'.`
    );
  }
}

// WebIDL's conversion to unsigned long.
function toUnsignedLong(value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    return 0;
  }
  return ((Math.trunc(number) % 2 ** 32) + 2 ** 32) % 2 ** 32;
}
