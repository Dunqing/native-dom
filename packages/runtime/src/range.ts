import { DOMException } from "./errors.js";
import { Event, trustedEvent } from "./events/event.js";
import { DOMRect, DOMRectList } from "./layout/geometry.js";
import { controlCaretRect, hasRangeLayout, textRectsOf } from "./layout/layout.js";
import { withCustomElementReactions } from "./custom-element-lifecycle.js";
import { fragmentFromHtml } from "./html-fragment.js";
import { activeDocument, isTextNode, toUnsignedLong } from "./character-data-utils.js";
import { documentOf, ILLEGAL_CONSTRUCTOR_SYMBOL } from "./internal-symbols.js";
import {
  caretLine,
  isLeftToRight,
  modifyGranularity,
  moveByLine,
  moveCaret
} from "./editing/selection-modify.js";
import { clearTypingStyle } from "./editing/formatting.js";
import { controlSelectedText, isTextControl, shownControlText } from "./editing/editing.js";
import { queueTextControlSelectionChange } from "./html-interaction.js";
import { selectionText } from "./editing/selection-text.js";
import type { Document, DocumentFragment, Element, HTMLInputElement, Node } from "./index.js";
import { hostSetTimeout } from "./window/host-timers.js";

const ATTRIBUTE_NODE = 2;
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
let setRangeSelection: (range: Range, selection: Selection | null) => void;
// Set by Selection's static block, for Range.
let rangeWillMove: (
  selection: Selection,
  range: Range,
  isStart: boolean,
  node: Node,
  offset: number
) => void;
let moveIntoTextControl: (
  selection: Selection,
  control: HTMLInputElement,
  keepHeld: boolean
) => void;
let heldTextControl: (selection: Selection) => HTMLInputElement | null;

/** The text control `selection` is in (see Selection's #textControl), or null. */
export function selectionTextControl(selection: Selection): HTMLInputElement | null {
  return heldTextControl(selection);
}

/**
 * Moves the window's selection into `control` when it is a text control (Chromium moves it
 * there when the control takes focus, on a press into it, and when script sets the focused
 * control's selection).
 */
export function moveSelectionIntoTextControl(control: Element, keepHeld = false): void {
  if (!isTextControl(control)) {
    return;
  }
  const document = control.ownerDocument;
  // The document's own Selection, not getSelection(): Mattermost's tests replace that with
  // a plain object, and focus() still moves the real selection, as in Chromium 158.
  const selection =
    document && !document._withoutBrowsingContext ? documentSelections.get(document) : undefined;
  if (selection) {
    moveIntoTextControl(selection, control, keepHeld);
  }
}

// Each document's Selection, which window.getSelection() returns unless script replaced it.
const documentSelections = new WeakMap<Document, Selection>();

// `node`, or the outermost shadow host holding it: its place in the document's tree.
function documentTreeNode(node: Node): Node {
  for (let root = node.getRootNode(); isShadowRoot(root); root = node.getRootNode()) {
    node = root.host;
  }
  return node;
}

export class Selection {
  readonly #ownerDocument: Document;
  #range: Range | null = null;
  #direction = SELECTION_DIRECTION_DIRECTIONLESS;
  // Whether script set the selection with a direction (setBaseAndExtent,
  // extend). Like Chromium off macOS, collapse() and addRange() keep it, and
  // removing the ranges clears it; a directionless selection reads "none".
  #directional = false;
  // A selection whose anchor and focus are in different trees (across a
  // shadow boundary) has a collapsed live range, but its composed start and
  // end stay apart, as Chromium keeps them for getComposedRanges(). Two
  // collapsed live ranges hold them so mutations move them; null otherwise.
  #composedStart: Range | null = null;
  #composedEnd: Range | null = null;
  // The x that consecutive modify(..., "line") calls keep, as Chromium's
  // FrameSelection keeps x_pos_for_vertical_arrow_navigation_: set by a line
  // move, cleared when the selection changes otherwise or moves by another
  // granularity.
  #lineX: number | null = null;
  // The focus that x belongs to: a mutation that moves the focus drops the x.
  #lineXFocus: [Node | null, number] = [null, 0];
  // The text control the selection is in. Chromium keeps the selection of a focused text
  // control inside the control, and getSelection() then reports a caret before the control in
  // the document's tree, with the control's selected text and the type that text gives.
  // Cleared when the selection moves.
  #textControl: HTMLInputElement | null = null;
  // A collapsed live range just after the control (or its shadow host). DOM mutations move it
  // with the node's right edge: it stays one past the node's index while the node stays,
  // also when nodes go in before it, and falls behind once the node is removed, also when
  // the node is put back. Chromium 158 keeps the selection in a control that nodes are
  // inserted before, and ends it when the control is removed (t791 S-1, S-2).
  #textControlEnd: Range | null = null;
  // Set while the selection moves into a text control: Chromium fires that move's
  // selectionchange at the control only.
  #movingIntoControl = false;

  constructor(ownerDocument: Document) {
    this.#ownerDocument = ownerDocument;
    documentSelections.set(ownerDocument, this);
  }

  get rangeCount(): number {
    return this.#range ? 1 : 0;
  }

  get anchorNode(): Node | null {
    if (!this.#range) {
      return null;
    }
    return this.#direction === SELECTION_DIRECTION_BACKWARDS
      ? this.#range.endContainer
      : this.#range.startContainer;
  }

  get anchorOffset(): number {
    if (!this.#range) {
      return 0;
    }
    return this.#direction === SELECTION_DIRECTION_BACKWARDS
      ? this.#range.endOffset
      : this.#range.startOffset;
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
    return this.#direction === SELECTION_DIRECTION_BACKWARDS
      ? this.#range.startContainer
      : this.#range.endContainer;
  }

  get focusOffset(): number {
    if (!this.#range) {
      return 0;
    }
    return this.#direction === SELECTION_DIRECTION_BACKWARDS
      ? this.#range.startOffset
      : this.#range.endOffset;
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
    const control = this.#heldTextControl();
    if (control) {
      return controlSelectedText(control) ? "Range" : "Caret";
    }
    return this.#range.collapsed ? "Caret" : "Range";
  }

  get direction(): string {
    if (!this.#range || this.#direction === SELECTION_DIRECTION_DIRECTIONLESS) {
      return "none";
    }
    return this.#direction === SELECTION_DIRECTION_FORWARDS ? "forward" : "backward";
  }

  addRange(range: Range): void {
    assertRange(range, "addRange");
    if (this.#range) {
      return;
    }
    const [startNode] = readRangeBoundaries(range);
    // Like Chromium, a range outside the document is ignored.
    if (!belongsToDocument(startNode, this.#ownerDocument)) {
      return;
    }
    this.#associateRange(range, this.#keptDirection());
  }

  removeRange(range: Range): void {
    assertRange(range, "removeRange");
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
    if (!this.#range || toUnsignedLong(index) !== 0) {
      throw new DOMException("Invalid range index.", "IndexSizeError");
    }
    return this.#range;
  }

  // The selection's ranges as static ranges, with each boundary point in a
  // shadow tree not listed moved out to its host, as Chromium does. Takes a
  // `{ shadowRoots }` dictionary, or the shadow roots as arguments, as
  // Chromium also still does.
  getComposedRanges(...args: unknown[]): StaticRange[] {
    const shadowRoots = composedRangeRoots(args);
    if (!this.#range) {
      return [];
    }
    const [startNode, startOffset, endNode, endOffset] = this.#composedPoints();
    const start = rescopePoint(startNode, startOffset, shadowRoots, false);
    const end = rescopePoint(endNode, endOffset, shadowRoots, true);
    return [
      new StaticRange({
        startContainer: start.node,
        startOffset: start.offset,
        endContainer: end.node,
        endOffset: end.offset
      })
    ];
  }

  collapse(node: Node | null, offset: number = 0): void {
    if (node === null) {
      this.removeAllRanges();
      return;
    }
    offset = toUnsignedLong(offset);
    if (node.nodeType === DOCUMENT_TYPE_NODE) {
      throw new DOMException(
        "DocumentType Node can't be used as boundary point.",
        "InvalidNodeTypeError"
      );
    }
    if (offset > rangeNodeLength(node)) {
      throw new DOMException("Invalid range index.", "IndexSizeError");
    }
    if (!belongsToDocument(node, this.#ownerDocument)) {
      return;
    }

    this.#collapseAt(node, offset);
  }

  setPosition(node: Node | null, offset: number = 0): void {
    this.collapse(node, offset);
  }

  collapseToEnd(): void {
    if (!this.#range) {
      throw new DOMException("There is no selection to collapse.", "InvalidStateError");
    }
    const [, , endNode, endOffset] = this.#composedPoints();
    this.#collapseAt(endNode, endOffset);
  }

  collapseToStart(): void {
    if (!this.#range) {
      throw new DOMException("There is no selection to collapse.", "InvalidStateError");
    }
    const [startNode, startOffset] = this.#composedPoints();
    this.#collapseAt(startNode, startOffset);
  }

  /** Selects a new collapsed range at (`node`, `offset`), keeping the direction. */
  #collapseAt(node: Node, offset: number): void {
    const range = new Range(this.#ownerDocument);
    setRangeBoundaries(range, node, offset, node, offset);
    this.#associateRange(range, this.#keptDirection());
  }

  containsNode(node: Node, allowPartialContainment = false): boolean {
    if (!this.#range || !belongsToDocument(node, this.#ownerDocument)) {
      return false;
    }
    const [startNode, startOffset, endNode, endOffset] = readRangeBoundaries(this.#range);
    if (!inSameTree(node, startNode)) {
      return false;
    }

    const startIsBeforeNode =
      compareBoundaryPointsPosition(
        { node: startNode, offset: startOffset },
        { node, offset: 0 }
      ) === -1;
    const endIsAfterNode =
      compareBoundaryPointsPosition(
        { node: endNode, offset: endOffset },
        { node, offset: rangeNodeLength(node) }
      ) === 1;

    return allowPartialContainment
      ? startIsBeforeNode || endIsAfterNode
      : startIsBeforeNode && endIsAfterNode;
  }

  deleteFromDocument(): void {
    this.#range?.deleteContents();
  }

  extend(node: Node, offset: number = 0): void {
    offset = toUnsignedLong(offset);
    if (!belongsToDocument(node, this.#ownerDocument)) {
      return;
    }
    if (!this.#range) {
      throw new DOMException("There is no selection to extend.", "InvalidStateError");
    }
    validateBoundaryPoint(node, offset);
    const [startNode, startOffset, endNode, endOffset] = this.#composedPoints();
    if (this.#direction === SELECTION_DIRECTION_BACKWARDS) {
      this.#select(endNode, endOffset, node, offset, true);
    } else {
      this.#select(startNode, startOffset, node, offset, true);
    }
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
    this.#select(node, 0, node, node.childNodes.length);
  }

  setBaseAndExtent(
    anchorNode: Node,
    anchorOffset: number,
    focusNode: Node,
    focusOffset: number
  ): void {
    if (arguments.length < 4) {
      throw new TypeError(
        `Failed to execute 'setBaseAndExtent' on 'Selection': 4 arguments required, but only ${arguments.length} present.`
      );
    }
    assertSelectionNode(anchorNode, "setBaseAndExtent", 1);
    assertSelectionNode(focusNode, "setBaseAndExtent", 3);
    anchorOffset = toUnsignedLong(anchorOffset);
    focusOffset = toUnsignedLong(focusOffset);
    if (anchorOffset > rangeNodeLength(anchorNode) || focusOffset > rangeNodeLength(focusNode)) {
      throw new DOMException("Invalid anchor or focus offset.", "IndexSizeError");
    }
    if (
      !belongsToDocument(anchorNode, this.#ownerDocument) ||
      !belongsToDocument(focusNode, this.#ownerDocument)
    ) {
      return;
    }
    validateBoundaryPoint(anchorNode, anchorOffset);
    validateBoundaryPoint(focusNode, focusOffset);
    this.#select(anchorNode, anchorOffset, focusNode, focusOffset);
  }

  toString(): string {
    const control = this.#heldTextControl();
    if (control) {
      return controlSelectedText(control);
    }
    return this.#range ? selectionText(this.#range) : "";
  }

  // Moves the selection into a text control: a caret before the control, or before the
  // shadow host that holds it, as in Chromium.
  // Chromium fires that move's selectionchange at the control (at the document for one in a
  // shadow tree), and none when the selection is already in the control. With `keepHeld`
  // (focus), a selection already in the control stays as it is: Chromium keeps its range.
  #moveIntoTextControl(control: HTMLInputElement, keepHeld: boolean): void {
    const node = documentTreeNode(control);
    const parent = node.parentNode;
    if (!parent || !belongsToDocument(parent, this.#ownerDocument)) {
      return;
    }
    const held = this.#heldTextControl() === control;
    if (held && keepHeld) {
      return;
    }
    const index = nodeIndex(node);
    this.#movingIntoControl = true;
    try {
      this.#collapseAt(parent, index);
    } finally {
      this.#movingIntoControl = false;
    }
    this.#textControl = control;
    const end = this.#textControlEnd ?? new Range(this.#ownerDocument);
    setRangeBoundaries(end, parent, index + 1, parent, index + 1);
    this.#textControlEnd = end;
    if (!held) {
      queueTextControlSelectionChange(control);
    }
  }

  // The text control the selection is in, while the control stays where it was (see
  // #textControlEnd). Nodes inserted before the control leave the caret where it is, as
  // Chromium's range does once script has read it.
  #heldTextControl(): HTMLInputElement | null {
    const control = this.#textControl;
    const end = this.#textControlEnd;
    const range = this.#range;
    if (!control || !end || !range?.collapsed || !control.isConnected) {
      return null;
    }
    const node = documentTreeNode(control);
    const [endContainer, endOffset] = readRangeBoundaries(end);
    if (node.parentNode !== endContainer || endContainer.childNodes[endOffset - 1] !== node) {
      this.#releaseTextControl();
      return null;
    }
    return control;
  }

  #releaseTextControl(): void {
    this.#textControl = null;
    this.#textControlEnd = null;
  }

  // Moves the focus, or the caret, by a granularity, as Chromium does; see
  // editing/selection-modify.ts for what works without layout.
  modify(alter?: string, direction?: string, granularity?: string): void {
    if (!this.#range) {
      return;
    }
    const alterValue = String(alter).toLowerCase();
    if (alterValue !== "move" && alterValue !== "extend") {
      return;
    }
    const unit = modifyGranularity(String(granularity));
    const byLine = unit === "layout" && String(granularity).toLowerCase() === "line";
    if (unit === null || (unit === "layout" && !byLine)) {
      return;
    }
    const focusNode = this.focusNode!;
    let forward: boolean;
    switch (String(direction).toLowerCase()) {
      case "forward":
        forward = true;
        break;
      case "backward":
        forward = false;
        break;
      case "right":
        forward = isLeftToRight(this.#ownerDocument, focusNode);
        break;
      case "left":
        forward = !isLeftToRight(this.#ownerDocument, focusNode);
        break;
      default:
        return;
    }
    if (unit === "layout") {
      // A line: the other layout granularities returned above.
      this.#modifyByLine(alterValue === "extend", forward);
      return;
    }
    this.#lineX = null;
    const [startNode, startOffset, endNode, endOffset] = this.#composedPoints();
    if (alterValue === "move" && !this.#range.collapsed) {
      // A move collapses a range to the side it moves to; by a character
      // that is all it does.
      const [node, offset] = forward ? [endNode, endOffset] : [startNode, startOffset];
      if (unit === "character") {
        this.#select(node, offset, node, offset);
        return;
      }
      const target = moveCaret(this.#ownerDocument, node, offset, forward, unit);
      if (target) {
        this.#select(target.node, target.offset, target.node, target.offset);
      }
      return;
    }
    const target = moveCaret(this.#ownerDocument, focusNode, this.focusOffset, forward, unit);
    if (!target) {
      return;
    }
    if (alterValue === "move") {
      this.#select(target.node, target.offset, target.node, target.offset);
      return;
    }
    const backwards = this.#direction === SELECTION_DIRECTION_BACKWARDS;
    const [anchorNode, anchorOffset] = backwards ? [endNode, endOffset] : [startNode, startOffset];
    this.#select(anchorNode, anchorOffset, target.node, target.offset);
  }

  // modify(alter, direction, "line") with layout, as Chromium's SelectionModifier: the
  // caret keeps the focus's x (or the x a run of line moves keeps). Moving a range
  // forward starts from its end, which stays put when it starts a line; moving it back
  // starts from its start, before any space hanging at a line's end.
  #modifyByLine(extend: boolean, forward: boolean): void {
    const focusNode = this.focusNode!;
    const focusOffset = this.focusOffset;
    let x =
      this.#lineXFocus[0] === focusNode && this.#lineXFocus[1] === focusOffset ? this.#lineX : null;
    if (x === null) {
      const focus = caretLine(focusNode, focusOffset, false);
      if (!focus) {
        return;
      }
      x = focus.x;
    }
    let from: [Node, number] = [focusNode, focusOffset];
    let downstream = false;
    if (!extend && !this.#range!.collapsed) {
      const [startNode, startOffset, endNode, endOffset] = this.#composedPoints();
      if (forward) {
        from = [endNode, endOffset];
        if (caretLine(endNode, endOffset, false)?.lineStart) {
          this.#select(endNode, endOffset, endNode, endOffset);
          this.#keepLineX(x);
          return;
        }
      } else {
        from = [startNode, startOffset];
        downstream = true;
      }
    }
    const moved = moveByLine(this.#ownerDocument, from[0], from[1], forward, x, downstream);
    if (!moved) {
      return;
    }
    const { node, offset } = moved.point;
    if (extend) {
      const backwards = this.#direction === SELECTION_DIRECTION_BACKWARDS;
      const [startNode, startOffset, endNode, endOffset] = this.#composedPoints();
      const [anchorNode, anchorOffset] = backwards
        ? [endNode, endOffset]
        : [startNode, startOffset];
      this.#select(anchorNode, anchorOffset, node, offset);
    } else {
      this.#select(node, offset, node, offset);
    }
    this.#keepLineX(moved.x);
  }

  #keepLineX(x: number): void {
    this.#lineX = x;
    this.#lineXFocus = [this.focusNode, this.focusOffset];
  }

  // Selects from anchor to focus with a direction. In one tree that is the
  // live range between them. Across trees, like setting a live range's start
  // and then its end, the live range collapses at the later point set, and
  // the composed start and end keep both points; extend() collapses it at
  // the new focus instead.
  #select(
    anchorNode: Node,
    anchorOffset: number,
    focusNode: Node,
    focusOffset: number,
    collapseAtFocus = false
  ): void {
    const backwards =
      compareComposedPoints(focusNode, focusOffset, anchorNode, anchorOffset) === -1;
    const [startNode, startOffset, endNode, endOffset] = backwards
      ? [focusNode, focusOffset, anchorNode, anchorOffset]
      : [anchorNode, anchorOffset, focusNode, focusOffset];
    const range = new Range(this.#ownerDocument);
    const direction = backwards ? SELECTION_DIRECTION_BACKWARDS : SELECTION_DIRECTION_FORWARDS;
    this.#directional = true;
    if (inSameTree(startNode, endNode)) {
      setRangeBoundaries(range, startNode, startOffset, endNode, endOffset);
      this.#associateRange(range, direction);
      return;
    }
    const [caretNode, caretOffset] = collapseAtFocus
      ? [focusNode, focusOffset]
      : [endNode, endOffset];
    setRangeBoundaries(range, caretNode, caretOffset, caretNode, caretOffset);
    this.#associateRange(range, direction, startNode, startOffset, endNode, endOffset);
  }

  #anchorAndFocus(): RangePoints {
    return [this.anchorNode!, this.anchorOffset, this.focusNode!, this.focusOffset];
  }

  #keptDirection(): number {
    return this.#directional ? SELECTION_DIRECTION_FORWARDS : SELECTION_DIRECTION_DIRECTIONLESS;
  }

  #composedPoints(): RangePoints {
    if (this.#composedStart && this.#composedEnd) {
      const [startNode, startOffset] = readRangeBoundaries(this.#composedStart);
      const [endNode, endOffset] = readRangeBoundaries(this.#composedEnd);
      return [startNode, startOffset, endNode, endOffset];
    }
    return readRangeBoundaries(this.#range!);
  }

  // A script moved a boundary of the selection's range (`range.setStart()`
  // and the like), before the range itself moves. Like Chromium, a point
  // outside the document removes the range from the selection, and a point
  // in another tree collapses the live range but not the composed range.
  #rangeWillMove(range: Range, isStart: boolean, node: Node, offset: number): void {
    if (range !== this.#range) {
      return;
    }
    this.#releaseTextControl();
    if (!belongsToDocument(node, this.#ownerDocument)) {
      this.#associateRange(null);
      return;
    }
    const [startNode, startOffset, endNode, endOffset] = this.#composedPoints();
    if (
      isStart
        ? node !== startNode || offset !== startOffset
        : node !== endNode || offset !== endOffset
    ) {
      this.#lineX = null;
    }
    let composed: RangePoints | null = null;
    if (isStart) {
      if (
        !inSameTree(node, endNode) &&
        compareComposedPoints(node, offset, endNode, endOffset) !== 1
      ) {
        composed = [node, offset, endNode, endOffset];
      }
    } else if (
      !inSameTree(node, startNode) &&
      compareComposedPoints(node, offset, startNode, startOffset) !== -1
    ) {
      composed = [startNode, startOffset, node, offset];
    }
    this.#setComposed(composed);
    clearTypingStyle(this.#ownerDocument);
    // The live range moves after this returns, before the event's task runs.
    if (!pendingSelectionChanges.has(this.#ownerDocument)) {
      queueSelectionChange(this.#ownerDocument);
    }
  }

  #setComposed(points: RangePoints | null): void {
    if (!points) {
      this.#composedStart = null;
      this.#composedEnd = null;
      return;
    }
    const start = new Range(this.#ownerDocument);
    setRangeBoundaries(start, points[0], points[1], points[0], points[1]);
    const end = new Range(this.#ownerDocument);
    setRangeBoundaries(end, points[2], points[3], points[2], points[3]);
    this.#composedStart = start;
    this.#composedEnd = end;
  }

  static {
    rangeWillMove = (selection, range, isStart, node, offset) =>
      selection.#rangeWillMove(range, isStart, node, offset);
    moveIntoTextControl = (selection, control, keepHeld) =>
      selection.#moveIntoTextControl(control, keepHeld);
    heldTextControl = (selection) => selection.#heldTextControl();
  }

  #associateRange(
    range: Range | null,
    direction = SELECTION_DIRECTION_DIRECTIONLESS,
    ...composed: [] | RangePoints
  ): void {
    const oldRange = this.#range;
    const oldDirection = this.#direction;
    const hadComposed = this.#composedStart !== null;
    const linePoints = this.#lineX === null ? null : this.#anchorAndFocus();
    this.#releaseTextControl();
    this.#range = range;
    this.#direction = range ? direction : SELECTION_DIRECTION_DIRECTIONLESS;
    if (!range) {
      this.#directional = false;
    }
    this.#setComposed(composed.length === 4 ? (composed as RangePoints) : null);
    if (linePoints && !samePoints(linePoints, this.#anchorAndFocus())) {
      this.#lineX = null;
    }
    if (oldRange !== range) {
      // A typing style (execCommand("bold") at a caret) lasts until the selection moves.
      clearTypingStyle(this.#ownerDocument);
      if (oldRange) {
        setRangeSelection(oldRange, null);
      }
      if (range) {
        setRangeSelection(range, this);
      }
    }
    if (
      this.#movingIntoControl ||
      oldRange === range ||
      pendingSelectionChanges.has(this.#ownerDocument)
    ) {
      return;
    }
    if (
      oldRange &&
      range &&
      oldDirection === this.#direction &&
      !hadComposed &&
      composed.length === 0 &&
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

/**
 * Queues `selectionchange` at `document` unless one is already queued. Text
 * controls in a shadow tree report their selection changes this way, as in
 * Chromium, sharing the event with the document's own selection.
 */
export function queueDocumentSelectionChange(document: Document): void {
  if (!pendingSelectionChanges.has(document)) {
    queueSelectionChange(document);
  }
}

function queueSelectionChange(document: Document): void {
  pendingSelectionChanges.add(document);
  // Host timers carry it, so fake timers do not hold it back.
  hostSetTimeout(() => {
    pendingSelectionChanges.delete(document);
    // A closed window's tasks don't run, as Chromium drops a discarded document's. In realm
    // mode the worker outlives the file, and by then teardown has removed the window's
    // globals.
    if (document._associatedWindow?.closed) {
      return;
    }
    document.dispatchEvent(trustedEvent(new Event("selectionchange")));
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
  // The selection whose range this is, told before a script moves it.
  #selection: Selection | null = null;

  constructor(document: Document = activeDocument()) {
    this.#document = document;
    (this as unknown as Record<symbol, Document>)[ownerDocumentSymbol] = document;
    this.#slot = {
      store: null,
      handle: -1,
      points: [document, 0, document, 0],
      version: -1
    };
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
    if (this.#selection) {
      rangeWillMove(this.#selection, this, true, node, offset);
    }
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
    if (this.#selection) {
      rangeWillMove(this.#selection, this, false, node, offset);
    }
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
      liveRangeFinalizer.register(this, new WeakRef(slot));
    }
  }

  static {
    setRangeBoundaries = (range, startNode, startOffset, endNode, endOffset) =>
      range.#write(startNode, startOffset, endNode, endOffset);
    readRangeBoundaries = (range) => range.#read();
    setRangeSelection = (range, selection) => {
      range.#selection = selection;
    };
  }

  setStartBefore(node: Node): void {
    this.setStart(parentOrThrow(node), nodeIndex(node));
  }

  setStartAfter(node: Node): void {
    this.setStart(parentOrThrow(node), nodeIndex(node) + 1);
  }

  setEndBefore(node: Node): void {
    this.setEnd(parentOrThrow(node), nodeIndex(node));
  }

  setEndAfter(node: Node): void {
    this.setEnd(parentOrThrow(node), nodeIndex(node) + 1);
  }

  selectNode(node: Node): void {
    const parent = parentOrThrow(node);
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
    if (
      compareBoundaryPointsPosition(point, {
        node: startNode,
        offset: startOffset
      }) === -1
    ) {
      return -1;
    }
    if (
      compareBoundaryPointsPosition(point, {
        node: endNode,
        offset: endOffset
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
      fragment._appendChild(cloneDataSlice(this.startContainer, this.startOffset, this.endOffset));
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
        rangeNodeLength(this.startContainer) - this.startOffset,
        ""
      );
    }

    // Chromium (Range::ProcessContents) changes both partial text nodes before removing the
    // nodes between them, so observers get the end text's record before the removals; the
    // DOM Standard removes first. Chromium-specific.
    if (isCharacterData(this.endContainer)) {
      replaceCharacterData(this.endContainer, 0, this.endOffset, "");
    }

    for (const node of nodesToRemove) {
      node.parentNode?._removeChild(node);
    }

    setRangeBoundaries(this, newNode, newOffset, newNode, newOffset);
  }

  extractContents(): DocumentFragment {
    const fragment = this.#document.createDocumentFragment();
    if (this.collapsed) {
      return fragment;
    }
    if (this.startContainer === this.endContainer && isCharacterData(this.startContainer)) {
      fragment._appendChild(cloneDataSlice(this.startContainer, this.startOffset, this.endOffset));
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
    node.parentNode?._removeChild(node);

    const newOffset =
      (referenceNode ? nodeIndex(referenceNode) : rangeNodeLength(parent)) +
      (node.nodeType === DOCUMENT_FRAGMENT_NODE ? rangeNodeLength(node) : 1);

    parent._insertBefore(node, referenceNode);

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
      newParent._removeChild(newParent.firstChild);
    }
    this.insertNode(newParent);
    newParent._appendChild(fragment);
    this.selectNode(newParent);
  }

  createContextualFragment(fragment: string): DocumentFragment {
    const html = String(fragment);
    // The context is the start node if it is an element, the parent of a Text or Comment
    // start node, or else a body element (which fragmentFromHtml uses for a context that
    // isn't an element, or is an HTML html element).
    const node = this.startContainer;
    const type = node.nodeType;
    // ELEMENT_NODE; TEXT_NODE, CDATA_SECTION_NODE, COMMENT_NODE.
    const contextNode =
      type === 1 ? node : type === 3 || type === 4 || type === 8 ? node.parentNode : null;
    return withCustomElementReactions(() =>
      contextNode === null
        ? fragmentFromHtml(this.#document, html)
        : fragmentFromHtml(contextNode.ownerDocument ?? this.#document, html, contextNode._nativeId)
    );
  }

  getBoundingClientRect(): DOMRect {
    return boundingRect(rangeClientRects(readRangeBoundaries(this)));
  }

  getClientRects(): DOMRectList {
    return new DOMRectList(ILLEGAL_CONSTRUCTOR_SYMBOL, rangeClientRects(readRangeBoundaries(this)));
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
      compareBoundaryPointsPosition(point, {
        node: startNode,
        offset: startOffset
      }) !== -1 &&
      compareBoundaryPointsPosition(point, {
        node: endNode,
        offset: endOffset
      }) !== 1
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
    // Before anything changes, as the DOM Standard has it.
    if (containedChildren.some((child) => child.nodeType === DOCUMENT_TYPE_NODE)) {
      throw new DOMException("Invalid document type element.", "HierarchyRequestError");
    }

    if (firstPartialContainedChild && isCharacterData(firstPartialContainedChild)) {
      fragment._appendChild(cloneDataSlice(this.startContainer, this.startOffset));
      if (extract) {
        replaceCharacterData(
          this.startContainer,
          this.startOffset,
          rangeNodeLength(this.startContainer) - this.startOffset,
          ""
        );
      }
    } else if (firstPartialContainedChild) {
      const clone = firstPartialContainedChild.cloneNode(false);
      fragment._appendChild(clone);
      const subRange = new Range(this.#document);
      setRangeBoundaries(
        subRange,
        this.startContainer,
        this.startOffset,
        firstPartialContainedChild,
        rangeNodeLength(firstPartialContainedChild)
      );
      clone._appendChild(extract ? subRange.extractContents() : subRange.cloneContents());
    }

    // Chromium (Range::ProcessContents) changes the end text before moving the nodes between,
    // so observers get its record first; the DOM Standard moves them first. The fragment's
    // order is the same either way. Chromium-specific.
    let lastTextClone: Node | null = null;
    if (lastPartialContainedChild && isCharacterData(lastPartialContainedChild)) {
      lastTextClone = cloneDataSlice(this.endContainer, 0, this.endOffset);
      if (extract) {
        replaceCharacterData(this.endContainer, 0, this.endOffset, "");
      }
    }

    for (const child of containedChildren) {
      fragment._appendChild(extract ? child : child.cloneNode(true));
    }

    if (lastTextClone) {
      fragment._appendChild(lastTextClone);
    } else if (lastPartialContainedChild) {
      const clone = lastPartialContainedChild.cloneNode(false);
      fragment._appendChild(clone);
      const subRange = new Range(this.#document);
      setRangeBoundaries(subRange, lastPartialContainedChild, 0, this.endContainer, this.endOffset);
      clone._appendChild(extract ? subRange.extractContents() : subRange.cloneContents());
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

/** `node`'s index in its parent's children, counted over its previous siblings, or -1. */
function nodeIndex(node: Node): number {
  if (!node.parentNode) {
    return -1;
  }
  let index = 0;
  for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling) {
    index++;
  }
  return index;
}

/** A clone of character data `node` holding its data from `start` to `end`. */
function cloneDataSlice(node: Node, start: number, end?: number): Node {
  const clone = node.cloneNode(false);
  setCharacterData(clone, getCharacterData(node).slice(start, end));
  return clone;
}

/** `node`'s parent, for the boundary steps that need one (setStartBefore and the like). */
function parentOrThrow(node: Node): Node {
  const parent = node.parentNode;
  if (!parent) {
    throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
  }
  return parent;
}

/**
 * Whether a selection of `document` can hold `node`: the Selection API ignores nodes whose
 * root is not the document, such as a tree that is not connected, as Chromium does. Nodes
 * in a connected shadow tree stay selectable, as in Chromium.
 */
function belongsToDocument(node: Node, document: Document): boolean {
  return node === document || (node.ownerDocument === document && node.isConnected);
}

function assertRange(range: unknown, method: string): asserts range is Range {
  if (!(range instanceof Range)) {
    throw new TypeError(
      `Failed to execute '${method}' on 'Selection': parameter 1 is not of type 'Range'.`
    );
  }
}

function isShadowRoot(node: Node | null): node is DocumentFragment & { host: Node } {
  return (
    node !== null &&
    node.nodeType === DOCUMENT_FRAGMENT_NODE &&
    (node as unknown as { host?: unknown }).host != null
  );
}

function composedRangeRoots(args: unknown[]): Node[] {
  const first = args[0];
  let roots: unknown[];
  if (first === undefined || first === null) {
    roots = [];
  } else if (typeof first === "object" && isNodeLike(first) && isShadowRoot(first as Node)) {
    roots = args;
  } else if (typeof first === "object" || typeof first === "function") {
    const list = (first as { shadowRoots?: Iterable<unknown> }).shadowRoots;
    roots = list === undefined ? [] : [...list];
  } else {
    throw new TypeError(
      "Failed to execute 'getComposedRanges' on 'Selection': The provided value is not of type 'GetComposedRangesOptions'."
    );
  }
  for (const root of roots) {
    if (!isNodeLike(root) || !isShadowRoot(root as Node)) {
      throw new TypeError(
        "Failed to execute 'getComposedRanges' on 'Selection': Failed to read the 'shadowRoots' property from 'GetComposedRangesOptions': Failed to convert value to 'ShadowRoot'."
      );
    }
  }
  return roots as Node[];
}

function isNodeLike(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { nodeType?: unknown }).nodeType === "number"
  );
}

function assertSelectionNode(node: unknown, method: string, index: number): asserts node is Node {
  if (!isNodeLike(node)) {
    throw new TypeError(
      `Failed to execute '${method}' on 'Selection': parameter ${index} is not of type 'Node'.`
    );
  }
}

// Moves a boundary point out of each shadow tree that is neither listed nor
// holds a listed one, to just before its host (a start) or just after it (an
// end).
function rescopePoint(
  node: Node,
  offset: number,
  shadowRoots: readonly Node[],
  isEnd: boolean
): BoundaryPoint {
  let root = node.getRootNode();
  while (isShadowRoot(root) && !holdsShadowRoot(root, shadowRoots)) {
    const host = root.host;
    const parent = host.parentNode;
    if (!parent) {
      return { node: host, offset: isEnd ? rangeNodeLength(host) : 0 };
    }
    node = parent;
    offset = nodeIndex(host) + (isEnd ? 1 : 0);
    root = node.getRootNode();
  }
  return { node, offset };
}

// Whether root is one of shadowRoots or a shadow-including ancestor of one.
function holdsShadowRoot(root: Node, shadowRoots: readonly Node[]): boolean {
  for (const shadowRoot of shadowRoots) {
    let current: Node = shadowRoot;
    while (true) {
      if (current === root) {
        return true;
      }
      if (!isShadowRoot(current)) {
        break;
      }
      current = current.host.getRootNode();
    }
  }
  return false;
}

// Compares two boundary points in shadow-including tree order, where a
// shadow tree comes after its host's start and before the host's children.
// Points in unrelated trees compare as -1.
function compareComposedPoints(nodeA: Node, offsetA: number, nodeB: Node, offsetB: number): number {
  if (inSameTree(nodeA, nodeB)) {
    return compareBoundaryPointsPosition(
      { node: nodeA, offset: offsetA },
      { node: nodeB, offset: offsetB }
    );
  }
  const rootsB = shadowIncludingRoots(nodeB);
  let a: BoundaryPoint = { node: nodeA, offset: offsetA };
  let liftedA = false;
  let rootA = nodeA.getRootNode();
  while (!rootsB.includes(rootA)) {
    if (!isShadowRoot(rootA)) {
      return -1;
    }
    a = { node: rootA.host, offset: 0 };
    liftedA = true;
    rootA = rootA.host.getRootNode();
  }
  let b: BoundaryPoint = { node: nodeB, offset: offsetB };
  let liftedB = false;
  let rootB = nodeB.getRootNode();
  while (rootB !== rootA && isShadowRoot(rootB)) {
    b = { node: rootB.host, offset: 0 };
    liftedB = true;
    rootB = rootB.host.getRootNode();
  }
  const order = compareBoundaryPointsPosition(a, b);
  if (order !== 0 || liftedA === liftedB) {
    return order;
  }
  // Inside a host's shadow tree is after the host's start.
  return liftedA ? 1 : -1;
}

function shadowIncludingRoots(node: Node): Node[] {
  const roots: Node[] = [];
  let root = node.getRootNode();
  roots.push(root);
  while (isShadowRoot(root)) {
    root = root.host.getRootNode();
    roots.push(root);
  }
  return roots;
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
  if (offset > rangeNodeLength(node)) {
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

function following(node: Node): Node | null {
  if (node.firstChild) {
    return node.firstChild;
  }

  let current: Node | null = node;
  while (current) {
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
      { node, offset: rangeNodeLength(node) },
      { node: range.endContainer, offset: range.endOffset }
    ) === -1
  );
}

function isPartiallyContained(node: Node, range: Range): boolean {
  return (
    isInclusiveAncestor(node, range.startContainer) !==
    isInclusiveAncestor(node, range.endContainer)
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
/**
 * A range's client rects, as Chromium's `Range::GetBorderAndTextQuads`: the client rects of
 * each element the range selects whose parent it doesn't, and the rects of the selected
 * characters of each text node, those in selected elements included (Chromium reports both).
 * Empty without native layout.
 */
function rangeClientRects([startNode, startOffset, endNode, endOffset]: RangePoints): DOMRect[] {
  if (!hasRangeLayout(startNode)) {
    return [];
  }
  const first = isCharacterData(startNode)
    ? startNode
    : (startNode.childNodes[startOffset] ?? nextSkippingChildren(startNode));
  const pastLast = isCharacterData(endNode)
    ? nextSkippingChildren(endNode)
    : (endNode.childNodes[endOffset] ?? nextSkippingChildren(endNode));
  const selected = new Set<Node>();
  for (let node: Node | null = first; node && node !== pastLast; node = nextNode(node)) {
    if (
      node.nodeType === 1 &&
      ((node.parentNode && selected.has(node.parentNode)) ||
        (!node.contains(startNode) && !node.contains(endNode)))
    ) {
      selected.add(node);
    }
  }
  const rects: DOMRect[] = [];
  for (let node: Node | null = first; node && node !== pastLast; node = nextNode(node)) {
    if (node.nodeType === 1) {
      if (selected.has(node) && !(node.parentNode && selected.has(node.parentNode))) {
        rects.push(...(node as unknown as { getClientRects(): DOMRectList }).getClientRects());
      }
      continue;
    }
    if (!isTextNode(node)) {
      continue;
    }
    const start = node === startNode ? startOffset : 0;
    const end = node === endNode ? endOffset : (node as unknown as { length: number }).length;
    const found = textRectsOf(node, start, end);
    if (!found) {
      return [];
    }
    for (let i = 0; i + 3 < found.length; i += 4) {
      rects.push(
        new DOMRect(found[i], found[i + 1], found[i + 2] - found[i], found[i + 3] - found[i + 1])
      );
    }
  }
  return rects;
}

/**
 * The union of `rects`, leaving out empty ones (no width or no height); the first rect when
 * all are empty, as Chromium's `Range::BoundingRect`.
 */
function boundingRect(rects: readonly DOMRect[]): DOMRect {
  let left = 0;
  let top = 0;
  let right = 0;
  let bottom = 0;
  let any = false;
  for (const rect of rects) {
    if (rect.width <= 0 || rect.height <= 0) {
      continue;
    }
    if (!any) {
      [left, top, right, bottom] = [rect.left, rect.top, rect.right, rect.bottom];
      any = true;
    } else {
      left = Math.min(left, rect.left);
      top = Math.min(top, rect.top);
      right = Math.max(right, rect.right);
      bottom = Math.max(bottom, rect.bottom);
    }
  }
  if (!any) {
    const first = rects[0];
    return first ? new DOMRect(first.x, first.y, first.width, first.height) : new DOMRect();
  }
  return new DOMRect(left, top, right - left, bottom - top);
}

/** The node after `node` in tree order, past its descendants. */
function nextSkippingChildren(node: Node): Node | null {
  for (let current: Node | null = node; current; current = current.parentNode) {
    if (current.nextSibling) {
      return current.nextSibling;
    }
  }
  return null;
}

function nextNode(node: Node): Node | null {
  return node.firstChild ?? nextSkippingChildren(node);
}

/** A caret position: `document.caretPositionFromPoint()`'s result. */
export class CaretPosition {
  readonly #offsetNode: Node;
  readonly #offset: number;

  constructor(symbol?: symbol, offsetNode?: Node, offset = 0) {
    if (symbol !== ILLEGAL_CONSTRUCTOR_SYMBOL || !offsetNode) {
      throw new TypeError("Illegal constructor");
    }
    this.#offsetNode = offsetNode;
    this.#offset = offset;
  }

  get offsetNode(): Node {
    return this.#offsetNode;
  }

  get offset(): number {
    return this.#offset;
  }

  /**
   * The caret's rect: the collapsed range's bounding rect, or in a text control the caret
   * at its offset into the shown text, as in Chromium.
   */
  getClientRect(): DOMRect | null {
    const node = this.#offsetNode;
    if (!node.isConnected) {
      return null;
    }
    if (
      node.nodeType === 1 &&
      isTextControl(node as unknown as Parameters<typeof isTextControl>[0])
    ) {
      const control = node as unknown as Parameters<typeof shownControlText>[0];
      const rect = controlCaretRect(
        control,
        shownControlText(control),
        this.#offset,
        control.localName === "textarea"
      );
      return rect ? new DOMRect(rect[0], rect[1], rect[2] - rect[0], rect[3] - rect[1]) : null;
    }
    return boundingRect(rangeClientRects([node, this.#offset, node, this.#offset]));
  }
}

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
// native live range when it is collected. The registry holds its slot weakly: a
// held value stays reachable until its range is collected, and the slot reaches its
// store, which reaches its selection's range, so a strong one never let that document go.
// While the store lives, `liveRangesByStore` keeps the slot; once the store is gone, so
// is its native range.
const liveRangesByStore = new WeakMap<Document, Map<number, LiveRangeSlot>>();
const liveRangeFinalizer = new FinalizationRegistry<WeakRef<LiveRangeSlot>>((slot) => {
  const live = slot.deref();
  if (live) {
    releaseSlot(live);
  }
});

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
  return documentOf(node);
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
