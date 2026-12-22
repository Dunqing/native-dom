// Selection.modify() without layout. The caret moves over a text model of the
// editing host (or the body): rendered text with collapsible white space
// collapsed, and a line break for each <br>, preserved newline and block
// boundary. Like Chromium, moving by character steps over a grapheme, by
// word to the end (forward) or start (backward) of a word, where a run of
// symbols is one word, and by line, paragraph or document boundary to the
// edge of the hard line or the scope. With no layout there is no wrapping,
// so a line ends only at a hard break; "paragraph" and "sentence" moves,
// which need positions on a laid-out line, do nothing. "line" moves use
// layout when it is on (`moveByLine`) and do nothing without it.
import { getAttributeOf } from "../attribute-access.js";
import { isTextNode } from "../character-data-utils.js";
import { designModeDocuments } from "../html-helpers.js";
import type { Document, Element, Node } from "../index.js";
import { caretLineOf, lineMoveOf } from "../layout/layout.js";

const ELEMENT_NODE = 1;

export interface ModifyPoint {
  node: Node;
  offset: number;
}

export type ModifyGranularity =
  | "character"
  | "word"
  | "lineboundary"
  | "paragraphboundary"
  | "documentboundary";

const SUPPORTED_GRANULARITIES = new Set<string>([
  "character",
  "word",
  "lineboundary",
  "paragraphboundary",
  "documentboundary"
]);
// Granularities Chromium accepts that need a laid-out line.
const LAYOUT_GRANULARITIES = new Set<string>(["line", "paragraph", "sentence", "sentenceboundary"]);

/** The granularity to move by, or null for one to ignore. */
export function modifyGranularity(value: string): ModifyGranularity | "layout" | null {
  const granularity = value.toLowerCase();
  if (SUPPORTED_GRANULARITIES.has(granularity)) {
    return granularity as ModifyGranularity;
  }
  return LAYOUT_GRANULARITIES.has(granularity) ? "layout" : null;
}

// Elements the caret steps over as one character.
const ATOMIC_ELEMENTS = new Set([
  "img",
  "input",
  "textarea",
  "select",
  "button",
  "video",
  "audio",
  "canvas",
  "iframe",
  "embed",
  "object",
  "meter",
  "progress",
  "hr"
]);

const INLINE_DISPLAYS = new Set(["inline", "contents", "ruby", "ruby-text", "ruby-base"]);

const UNIT_TEXT = 0;
const UNIT_BREAK = 1;
const UNIT_ATOMIC = 2;

// The text model. Unit i is text[i]: a character of a text node (`nodes[i]`
// at `offsets[i]`), a <br> or preserved newline (a break), a block boundary
// (a break with no node) or an atomic element.
class TextModel {
  text = "";
  readonly kinds: number[] = [];
  readonly nodes: (Node | null)[] = [];
  readonly offsets: number[] = [];
  // The unit index where each visited node starts and ends.
  readonly starts = new Map<Node, number>();
  readonly ends = new Map<Node, number>();
  // Whether the last unit is collapsible white space or the line's start.
  #atLineStart = true;
  #lastIsCollapsibleSpace = false;
  readonly #chars: string[] = [];

  constructor(
    readonly scope: Node,
    readonly editable: boolean,
    readonly getStyle: (element: Element) => CSSStyleDeclarationLike
  ) {
    this.#walk(scope);
    this.#trimTrailingSpace();
    this.text = this.#chars.join("");
  }

  get length(): number {
    return this.kinds.length;
  }

  // The unit index of a DOM boundary point inside the scope.
  indexOf(node: Node, offset: number): number {
    if (isTextNode(node)) {
      const start = this.starts.get(node);
      const end = this.ends.get(node);
      if (start === undefined || end === undefined) {
        return 0;
      }
      for (let index = start; index < end; index++) {
        if (this.nodes[index] === node && this.offsets[index] >= offset) {
          return index;
        }
      }
      return end;
    }
    const child = node.childNodes.item(offset);
    if (child) {
      return this.starts.get(child) ?? 0;
    }
    return this.ends.get(node) ?? this.length;
  }

  // The DOM boundary point of a unit index: before its character, or, when
  // `upstream` (a caret moved forward by a character, as Chromium places
  // it), after the character before it; else beside the break or atomic
  // element.
  pointAt(index: number, upstream: boolean): ModifyPoint {
    const kinds = this.kinds;
    if (upstream && index > 0 && kinds[index - 1] === UNIT_TEXT) {
      return { node: this.nodes[index - 1]!, offset: this.offsets[index - 1] + 1 };
    }
    if (index < kinds.length && kinds[index] === UNIT_TEXT) {
      return { node: this.nodes[index]!, offset: this.offsets[index] };
    }
    const previous = index - 1;
    if (previous >= 0) {
      if (kinds[previous] === UNIT_TEXT) {
        return { node: this.nodes[previous]!, offset: this.offsets[previous] + 1 };
      }
      const node = this.nodes[previous];
      if (node) {
        return afterNode(node);
      }
    }
    if (index < kinds.length) {
      const node = this.nodes[index];
      if (node) {
        return beforeNode(node);
      }
    }
    // A block boundary with nothing around it, or an empty scope.
    return index === 0 || kinds.length === 0
      ? { node: this.scope, offset: 0 }
      : { node: this.scope, offset: this.scope.childNodes.length };
  }

  isBreak(index: number): boolean {
    return this.kinds[index] === UNIT_BREAK;
  }

  #push(kind: number, node: Node | null, offset: number, char: string): void {
    this.kinds.push(kind);
    this.nodes.push(node);
    this.offsets.push(offset);
    this.#chars.push(char);
  }

  #pushBreak(node: Node | null, offset: number, char = "\n"): void {
    this.#trimTrailingSpace();
    this.#push(node !== null && isTextNode(node) ? UNIT_TEXT : UNIT_BREAK, node, offset, char);
    this.#atLineStart = true;
    this.#lastIsCollapsibleSpace = false;
  }

  // A block boundary: a break, unless the line is already empty.
  #blockBoundary(): void {
    if (this.kinds.length > 0 && !this.#atLineStart) {
      this.#pushBreak(null, 0);
    }
  }

  // Collapsible white space at the end of a line is not rendered.
  #trimTrailingSpace(): void {
    if (this.#lastIsCollapsibleSpace) {
      this.kinds.pop();
      this.nodes.pop();
      this.offsets.pop();
      this.#chars.pop();
      this.#lastIsCollapsibleSpace = false;
      this.#atLineStart = this.kinds.length === 0 || this.kinds.at(-1) === UNIT_BREAK;
    }
  }

  #walk(scope: Node): void {
    this.starts.set(scope, 0);
    const whiteSpace = scopeWhiteSpace(this, scope);
    for (let child = scope.firstChild; child; child = child.nextSibling) {
      this.#visit(child, whiteSpace);
    }
    this.ends.set(scope, this.kinds.length);
  }

  #visit(node: Node, whiteSpace: string): void {
    if (isTextNode(node)) {
      this.starts.set(node, this.kinds.length);
      this.#text(node, whiteSpace);
      this.ends.set(node, this.kinds.length);
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) {
      this.starts.set(node, this.kinds.length);
      this.ends.set(node, this.kinds.length);
      return;
    }
    const element = node as Element;
    const style = this.getStyle(element);
    const display = style.display;
    if (display === "none") {
      this.starts.set(node, this.kinds.length);
      this.ends.set(node, this.kinds.length);
      return;
    }
    const name = element.localName;
    if (name === "br") {
      this.starts.set(node, this.kinds.length);
      this.#pushBreak(node, 0);
      this.ends.set(node, this.kinds.length);
      return;
    }
    const block = !INLINE_DISPLAYS.has(display) && !display.startsWith("inline");
    if (block) {
      this.#blockBoundary();
    }
    this.starts.set(node, this.kinds.length);
    // Inside an editing host the caret steps over a non-editable element.
    if (
      ATOMIC_ELEMENTS.has(name) ||
      (this.editable && getAttributeOf(element, "contenteditable")?.toLowerCase() === "false")
    ) {
      this.#push(UNIT_ATOMIC, node, 0, "￼");
      this.#atLineStart = false;
      this.#lastIsCollapsibleSpace = false;
    } else {
      const childWhiteSpace = style.getPropertyValue("white-space-collapse") || "collapse";
      for (let child = node.firstChild; child; child = child.nextSibling) {
        this.#visit(child, childWhiteSpace);
      }
    }
    if (block) {
      this.#blockBoundary();
    }
    this.ends.set(node, this.kinds.length);
  }

  #text(node: Node, whiteSpace: string): void {
    const data = (node as unknown as { data: string }).data;
    const collapseSpaces = whiteSpace === "collapse" || whiteSpace === "preserve-breaks";
    const keepNewlines = whiteSpace !== "collapse";
    for (let offset = 0; offset < data.length; offset++) {
      const char = data[offset];
      if (char === "\n" && keepNewlines) {
        this.#pushBreak(node, offset);
        continue;
      }
      const space = char === " " || char === "\t" || char === "\n" || char === "\r";
      if (space && collapseSpaces) {
        if (this.#atLineStart || this.#lastIsCollapsibleSpace) {
          continue;
        }
        this.#push(UNIT_TEXT, node, offset, " ");
        this.#lastIsCollapsibleSpace = true;
        continue;
      }
      this.#push(UNIT_TEXT, node, offset, char);
      this.#atLineStart = false;
      this.#lastIsCollapsibleSpace = false;
    }
  }
}

interface CSSStyleDeclarationLike {
  readonly display: string;
  getPropertyValue(name: string): string;
}

function scopeWhiteSpace(model: TextModel, scope: Node): string {
  if (scope.nodeType !== ELEMENT_NODE) {
    return "collapse";
  }
  return model.getStyle(scope as Element).getPropertyValue("white-space-collapse") || "collapse";
}

function childIndex(node: Node): number {
  let index = 0;
  for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling) {
    index++;
  }
  return index;
}

function beforeNode(node: Node): ModifyPoint {
  return { node: node.parentNode!, offset: childIndex(node) };
}

function afterNode(node: Node): ModifyPoint {
  return { node: node.parentNode!, offset: childIndex(node) + 1 };
}

// The editing host around a node, or the body when it is not editable.
function editingScope(document: Document, node: Node): [Element, boolean] | null {
  let host: Element | null = null;
  let element: Element | null =
    node.nodeType === ELEMENT_NODE ? (node as Element) : node.parentElement;
  for (; element; element = element.parentElement) {
    const value = getAttributeOf(element, "contenteditable");
    if (value === null) {
      continue;
    }
    const state = value.toLowerCase();
    if (state === "false") {
      break;
    }
    if (state === "" || state === "true" || state === "plaintext-only") {
      host = element;
    }
  }
  if (host) {
    return [host, true];
  }
  const body = document.body ?? document.documentElement;
  const scope = body && body.contains(node) ? body : document.documentElement;
  return scope ? [scope, false] : null;
}

/** Whether the caret moves left-to-right in the block around a node. */
export function isLeftToRight(document: Document, node: Node): boolean {
  const element = node.nodeType === ELEMENT_NODE ? (node as Element) : node.parentElement;
  const view = document.defaultView;
  if (!element || !view) {
    return true;
  }
  return view.getComputedStyle(element).direction !== "rtl";
}

/** Where a caret at (node, offset) moves to, or null when it cannot move. */
export function moveCaret(
  document: Document,
  node: Node,
  offset: number,
  forward: boolean,
  granularity: ModifyGranularity
): ModifyPoint | null {
  const view = document.defaultView;
  const editing = editingScope(document, node);
  if (!view || !editing) {
    return null;
  }
  const model = scopeModel(view, editing);
  const index = model.indexOf(node, offset);
  const target = moveIndex(model, index, forward, granularity);
  return model.pointAt(target, forward && granularity === "character");
}

function scopeModel(
  view: NonNullable<Document["defaultView"]>,
  [scope, editable]: [Element, boolean]
): TextModel {
  const styles = new Map<Element, CSSStyleDeclarationLike>();
  return new TextModel(scope, editable, (element) => {
    let style = styles.get(element);
    if (!style) {
      style = view.getComputedStyle(element) as unknown as CSSStyleDeclarationLike;
      styles.set(element, style);
    }
    return style;
  });
}

/**
 * Where the caret at (node, offset) is on its laid-out line, or null without layout or
 * when it is on no line; see `caretLineOf`.
 */
export function caretLine(
  node: Node,
  offset: number,
  downstream: boolean
): { x: number; lineStart: boolean } | null {
  return caretLineOf(node, offset, downstream) ?? null;
}

/**
 * Where a caret at (node, offset) moves by a laid-out line, to the caret position nearest
 * `x` (null: its own x) on the next or previous line, and the x used; null without layout
 * or when the caret is on no line. As in Chromium, past the last line in the editing host
 * (or the body) the caret goes to the end of its line, and before the first to its start;
 * when that line's position is outside the host (an inline host), or the next (previous)
 * line has no position as editable as the caret, to the host's end (start). Past the last
 * line from a caret in a table, to the host's end too.
 */
export function moveByLine(
  document: Document,
  node: Node,
  offset: number,
  forward: boolean,
  x: number | null,
  downstream: boolean
): { point: ModifyPoint; x: number } | null {
  const moved = lineMoveOf(node, offset, forward, x, downstream);
  if (!moved) {
    return null;
  }
  const editing = editingScope(document, node);
  if (!editing) {
    return null;
  }
  const scope = editing[0];
  const wrap = (id: number) => document._wrap(id);
  // The next (previous) line's position is outside the scope (an inline editing host):
  // the scope's end (start).
  const toScopeEdge = () => {
    const end = moveCaret(document, node, offset, forward, "documentboundary");
    return end ? { point: end, x: moved.x } : null;
  };
  if (moved.node !== 0) {
    const target = wrap(moved.node);
    return scope.contains(target)
      ? { point: { node: target, offset: moved.offset }, x: moved.x }
      : toScopeEdge();
  }
  // No line after the caret's in the editing host, from an editable caret in a <table>
  // that ends the host: Chromium goes to the host's end, after the table.
  if (forward && (editing[1] || designModeDocuments.has(document))) {
    const table = enclosingTable(scope, node);
    const view = document.defaultView;
    if (table && view) {
      const model = scopeModel(view, editing);
      if ((model.ends.get(table) ?? 0) > lastContent(model)) {
        const end = moveIndex(model, 0, true, "documentboundary");
        return { point: model.pointAt(end, false), x: moved.x };
      }
    }
  }
  // No line after (before) the caret's: the end (start) of its own line.
  if (moved.edgeNode !== 0) {
    const edge = wrap(moved.edgeNode);
    return scope.contains(edge)
      ? { point: { node: edge, offset: moved.edgeOffset }, x: moved.x }
      : toScopeEdge();
  }
  // Without one, for a caret that native-core moves only to editable positions (not under
  // designMode): the next (previous) line holds only content of another editability, such
  // as a contenteditable=false widget, and Chromium goes to the scope's end (start).
  if (editing[1] && !designModeDocuments.has(document)) {
    return toScopeEdge();
  }
  // Otherwise the caret's line has no position at its far x: its line boundary.
  const end = moveCaret(document, node, offset, forward, "lineboundary");
  return end ? { point: end, x: moved.x } : null;
}

// The <table> element around `node` inside `scope`, if no contenteditable=false element
// (under designMode) is between them.
function enclosingTable(scope: Element, node: Node): Element | null {
  let table: Element | null = null;
  for (let n: Node | null = node; n && n !== scope; n = n.parentNode) {
    if (n.nodeType !== ELEMENT_NODE) {
      continue;
    }
    const element = n as Element;
    if (getAttributeOf(element, "contenteditable")?.toLowerCase() === "false") {
      return null;
    }
    if (!table && element.localName === "table") {
      table = element;
    }
  }
  return table;
}

// The unit index after the scope's last rendered content: before the boundaries that
// close its last block.
function lastContent(model: TextModel): number {
  let target = model.length;
  while (target > 0 && model.isBreak(target - 1) && model.nodes[target - 1] === null) {
    target--;
  }
  return target;
}

// Whether a table in the scope ends after unit `index`, past the scope's last rendered
// content (which is in its last cell, or before it when its cells render nothing).
function tableEndsAfter(model: TextModel, index: number): boolean {
  for (const [node, end] of model.ends) {
    if (
      end > index &&
      node !== model.scope &&
      node.nodeType === ELEMENT_NODE &&
      model.getStyle(node as Element).display === "table"
    ) {
      return true;
    }
  }
  return false;
}

function moveIndex(
  model: TextModel,
  index: number,
  forward: boolean,
  granularity: ModifyGranularity
): number {
  const length = model.length;
  switch (granularity) {
    case "character":
      return forward ? nextGrapheme(model.text, index) : previousGrapheme(model.text, index);
    case "word":
      return forward ? nextWordEnd(model.text, index) : previousWordStart(model.text, index);
    case "lineboundary":
    case "paragraphboundary": {
      if (forward) {
        let target = index;
        while (target < length && !model.isBreak(target) && model.text[target] !== "\n") {
          target++;
        }
        return target;
      }
      let target = index;
      while (target > 0 && !model.isBreak(target - 1) && model.text[target - 1] !== "\n") {
        target--;
      }
      return target;
    }
    case "documentboundary": {
      if (!forward) {
        return 0;
      }
      // Before the boundary that closes the scope's last block: Chromium's canonical
      // end is the last caret position in that block, not the scope's end. When a table
      // ends after that content (in its last cell, or before it when its cells render
      // nothing), the end is after the table: the scope's end here, which Chromium places
      // right after the table when empty blocks follow it.
      const target = lastContent(model);
      return tableEndsAfter(model, target) ? length : target;
    }
  }
}

let graphemes: Intl.Segmenter | undefined;
let words: Intl.Segmenter | undefined;

function nextGrapheme(text: string, index: number): number {
  if (index >= text.length) {
    return text.length;
  }
  graphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const segment = graphemes.segment(text).containing(index);
  return segment ? segment.index + segment.segment.length : index + 1;
}

function previousGrapheme(text: string, index: number): number {
  if (index <= 0) {
    return 0;
  }
  graphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const segment = graphemes.segment(text).containing(index - 1);
  return segment ? segment.index : index - 1;
}

// Words for caret movement: word-like segments, and runs of other characters
// that are not white space or breaks, so that symbols move as one word.
function* wordSpans(text: string): Generator<[start: number, end: number]> {
  words ??= new Intl.Segmenter(undefined, { granularity: "word" });
  let symbolStart = -1;
  let symbolEnd = -1;
  for (const { segment, index, isWordLike } of words.segment(text)) {
    if (isWordLike) {
      if (symbolStart >= 0) {
        yield [symbolStart, symbolEnd];
        symbolStart = -1;
      }
      yield [index, index + segment.length];
      continue;
    }
    if (/^[\s￼]+$/u.test(segment)) {
      if (symbolStart >= 0) {
        yield [symbolStart, symbolEnd];
        symbolStart = -1;
      }
      continue;
    }
    if (symbolStart < 0) {
      symbolStart = index;
    }
    symbolEnd = index + segment.length;
  }
  if (symbolStart >= 0) {
    yield [symbolStart, symbolEnd];
  }
}

function nextWordEnd(text: string, index: number): number {
  for (const [, end] of wordSpans(text)) {
    if (end > index) {
      return end;
    }
  }
  return text.length;
}

function previousWordStart(text: string, index: number): number {
  let target = 0;
  for (const [start] of wordSpans(text)) {
    if (start >= index) {
      break;
    }
    target = start;
  }
  return target;
}
