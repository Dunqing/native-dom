// Selection.toString() as Chromium 158 serializes a selection (its TextIterator for
// selection toString), not the range's text data: rendered text only, with collapsible
// white space collapsed and text-transform applied, a line break at block edges and for
// each <br> or preserved newline, a second one after a <p> in flow, and a tab between
// table cells. display:none and visibility:hidden text, form controls' and replaced
// elements' content, options, a closed <details> after its summary, unslotted light
// children and shadow trees give nothing. A line break at the range's end is left out.
// The cases and Chromium's results are in range.test.ts.
import { isTextNode } from "../character-data-utils.js";
import { assignedSlotFor } from "../dom/node-helpers.js";
import { elementShadowRootSymbol } from "../element-symbols.js";
import type { CSSStyleDeclaration, Element, Node, Range } from "../index.js";
import { computedStyleFor } from "../layout/rendering.js";

const ELEMENT_NODE = 1;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

// Elements whose children aren't rendered as text: replaced elements and form controls
// (content, not children), script and style, and options outside a select's popup.
const NO_TEXT_ELEMENTS = new Set([
  "script",
  "style",
  "template",
  "noscript",
  "option",
  "optgroup",
  "datalist",
  "head",
  "title"
]);
// Inline content that holds no text: it separates white space as a character would.
const ATOMIC_ELEMENTS = new Set([
  "img",
  "input",
  "textarea",
  "select",
  "video",
  "audio",
  "canvas",
  "iframe",
  "embed",
  "object",
  "meter",
  "progress"
]);
const INLINE_DISPLAYS = new Set(["contents", "ruby", "ruby-base", "ruby-text"]);

interface Point {
  node: Node;
  offset: number;
}

// A walk ends once it is past the range's end and no collapsible space waits for the
// character that decides whether it is rendered.
class Done extends Error {}

class SelectionTextWriter {
  #out = "";
  // 0 before the range's start, 1 inside, 2 past its end.
  #phase = 0;
  // A line break owed before the next content inside the range (a block's edge).
  #newline = false;
  // The extra line break after a <p>, owed before the next text, <br> or atomic element.
  #paragraphBreak = false;
  // Collapsible white space seen after content on this line: rendered if more content
  // follows on the line. Records whether the space was inside the range.
  #space: boolean | null = null;
  #atLineStart = true;
  // Whether anything inside the range was written (Chromium's "has emitted").
  #emitted = false;
  // Whether the current table row has had a cell: the next one gets a tab before it.
  #cellInRow = false;
  readonly #startBlocks = new Set<Node>();

  constructor(
    readonly start: Point,
    readonly end: Point
  ) {
    for (let node: Node | null = start.node; node; node = node.parentNode) {
      this.#startBlocks.add(node);
    }
  }

  get text(): string {
    return this.#out;
  }

  // Updates the phase at the boundary point (node, offset).
  #at(node: Node, offset: number): void {
    if (this.#phase === 0 && node === this.start.node && offset === this.start.offset) {
      this.#phase = 1;
    }
    if (this.#phase === 1 && node === this.end.node && offset === this.end.offset) {
      this.#phase = 2;
    }
    if (this.#phase === 2 && this.#space === null) {
      throw new Done();
    }
  }

  // A subtree the walk doesn't enter: a range boundary inside it still counts.
  #skip(node: Node): void {
    if (this.#phase === 0 && node.contains(this.start.node)) {
      this.#phase = 1;
    }
    if (this.#phase === 1 && node.contains(this.end.node)) {
      this.#phase = 2;
    }
    if (this.#phase === 2 && this.#space === null) {
      throw new Done();
    }
  }

  #write(text: string): void {
    this.#out += text;
    this.#emitted = true;
  }

  // Before content inside the range: the line breaks owed.
  #flushBreaks(content: boolean): void {
    if (this.#newline) {
      this.#write("\n");
      this.#newline = false;
    }
    if (content && this.#paragraphBreak) {
      this.#write("\n");
      this.#paragraphBreak = false;
    }
  }

  #lineBreakPending(): boolean {
    return this.#newline || this.#out.endsWith("\n");
  }

  // Content that ends a run of collapsible white space: the space is rendered.
  #content(inside: boolean): void {
    if (this.#space !== null) {
      if (this.#space) {
        this.#write(" ");
      }
      this.#space = null;
      if (this.#phase === 2) {
        throw new Done();
      }
    }
    if (inside) {
      this.#flushBreaks(true);
    }
    this.#atLineStart = false;
  }

  // A hard line break (<br>, a preserved newline): white space before it isn't rendered.
  #lineBreak(): void {
    this.#space = null;
    this.#atLineStart = true;
    if (this.#phase === 1) {
      this.#flushBreaks(true);
      this.#write("\n");
    }
  }

  #blockEdge(): void {
    this.#space = null;
    this.#atLineStart = true;
  }

  #enterBlock(): void {
    this.#blockEdge();
    if (this.#phase === 1 && this.#emitted && !this.#lineBreakPending()) {
      this.#newline = true;
    }
    if (this.#phase === 1) {
      this.#flushBreaks(false);
    }
  }

  // Chromium writes no line break when it leaves a block at the range's end, nor when it
  // leaves one before writing anything, unless the range starts inside it.
  #exitBlock(element: Element, paragraph: boolean, hadText: boolean): void {
    this.#blockEdge();
    if (
      this.#phase === 1 &&
      !this.#lineBreakPending() &&
      (this.#emitted || this.#startBlocks.has(element))
    ) {
      this.#newline = true;
    }
    if (this.#phase === 1 && paragraph && hadText) {
      this.#paragraphBreak = true;
    }
  }

  walk(node: Node): void {
    // A shadow root's text inherits from its host (t791 S-4).
    const styled = isShadowRoot(node) ? node.host : node;
    if (styled.nodeType !== ELEMENT_NODE) {
      this.#children(node, null, "collapse", "none", true);
      return;
    }
    const style = computedStyleFor(styled as Element);
    this.#children(
      node,
      node === styled ? style : null,
      style.getPropertyValue("white-space-collapse") || "collapse",
      style.getPropertyValue("text-transform") || "none",
      style.visibility !== "hidden" && style.visibility !== "collapse"
    );
  }

  // Visits the rendered children of `node`: with a shadow tree, only light children
  // assigned to a slot; in a closed <details>, its first <summary> only.
  #children(
    node: Node,
    style: CSSStyleDeclaration | null,
    whiteSpace: string,
    transform: string,
    visible: boolean
  ): boolean {
    if (style?.getPropertyValue("content-visibility") === "hidden") {
      this.#skip(node);
      return false;
    }
    const element = node.nodeType === ELEMENT_NODE ? (node as Element) : null;
    const shadow = element && hasShadowRoot(element);
    const closedDetails = element !== null && isClosedDetails(element);
    let summarySeen = false;
    let hadText = false;
    // A slotted child renders where its slot is: not at all under a display:none slot or
    // ancestor in the shadow tree, and with the slot's inherited style (t791 S-5).
    let slotStyles: Map<Element, CSSStyleDeclaration | null> | null = null;
    for (let child = node.firstChild, index = 0; ; child = child.nextSibling, index++) {
      this.#at(node, index);
      if (!child) {
        return hadText;
      }
      let rendered = true;
      let slotStyle: CSSStyleDeclaration | null = null;
      if (shadow) {
        const slot = assignedSlotFor(child, false);
        if (slot) {
          slotStyles ??= new Map();
          if (!slotStyles.has(slot)) {
            const style = computedStyleFor(slot);
            slotStyles.set(
              slot,
              style.display !== "none" && renderedByAncestors(slot) ? style : null
            );
          }
          slotStyle = slotStyles.get(slot)!;
        }
        rendered = slotStyle !== null;
      } else if (closedDetails) {
        rendered = !summarySeen && isSummary(child);
        summarySeen ||= rendered;
      }
      if (!rendered) {
        this.#skip(child);
        continue;
      }
      hadText =
        (slotStyle
          ? this.#visit(
              child,
              slotStyle.getPropertyValue("white-space-collapse") || "collapse",
              slotStyle.getPropertyValue("text-transform") || "none",
              slotStyle.visibility !== "hidden" && slotStyle.visibility !== "collapse"
            )
          : this.#visit(child, whiteSpace, transform, visible)) || hadText;
    }
  }

  #visit(node: Node, whiteSpace: string, transform: string, visible: boolean): boolean {
    if (isTextNode(node)) {
      return this.#textNode(node, whiteSpace, transform, visible);
    }
    if (node.nodeType !== ELEMENT_NODE) {
      // A comment or processing instruction: a range boundary in it still counts.
      this.#skip(node);
      return false;
    }
    const element = node as Element;
    const name = element.localName;
    const style = computedStyleFor(element);
    const display = style.display;
    if (display === "none" || NO_TEXT_ELEMENTS.has(name)) {
      this.#skip(element);
      return false;
    }
    const isVisible = style.visibility !== "hidden" && style.visibility !== "collapse";
    if (name === "br") {
      this.#skip(element);
      if (isVisible) this.#lineBreak();
      return isVisible;
    }
    if (ATOMIC_ELEMENTS.has(name)) {
      this.#content(this.#phase === 1);
      this.#skip(element);
      return false;
    }
    const svgText = element.namespaceURI === SVG_NAMESPACE && name === "text";
    const cell = display === "table-cell";
    const row = display === "table-row";
    const block =
      svgText || (!cell && !display.startsWith("inline") && !INLINE_DISPLAYS.has(display));
    // An inline-block (inline-flex, inline-grid, inline-table) is one unit of its line and
    // has lines of its own: white space at their edges isn't rendered (t791 S-6).
    const atomic = isAtomicInline(display);
    if (block) {
      this.#enterBlock();
    } else if (atomic) {
      this.#content(this.#phase === 1);
      this.#blockEdge();
    }
    if (cell) {
      if (this.#cellInRow) {
        this.#space = null;
        // No tab after a line break (a cell after a nested table), as in Chromium.
        if (this.#phase === 1 && this.#emitted && !this.#lineBreakPending()) {
          this.#write("\t");
        }
      }
      this.#cellInRow = true;
    }
    const outerCellInRow = this.#cellInRow;
    if (row) {
      this.#cellInRow = false;
    }
    const hadText = this.#children(
      element,
      style,
      style.getPropertyValue("white-space-collapse") || "collapse",
      style.getPropertyValue("text-transform") || "none",
      isVisible
    );
    if (row) {
      this.#cellInRow = outerCellInRow;
    }
    if (atomic) {
      this.#space = null;
      this.#atLineStart = false;
    }
    if (block) {
      const position = style.position;
      this.#exitBlock(
        element,
        name === "p" && position !== "absolute" && position !== "fixed",
        hadText
      );
    }
    return hadText;
  }

  #textNode(node: Node, whiteSpace: string, transform: string, visible: boolean): boolean {
    const data = (node as unknown as { data: string }).data;
    const collapseSpaces = whiteSpace === "collapse" || whiteSpace === "preserve-breaks";
    const keepNewlines = whiteSpace !== "collapse";
    let hadText = false;
    for (let offset = 0; offset < data.length; offset++) {
      this.#at(node, offset);
      if (!visible) {
        continue;
      }
      const char = data[offset]!;
      if (char === "\n" && keepNewlines) {
        this.#lineBreak();
        hadText = true;
        continue;
      }
      if (collapseSpaces && (char === " " || char === "\t" || char === "\n" || char === "\r")) {
        if (!this.#atLineStart && this.#space === null) {
          this.#space = this.#phase === 1;
        }
        continue;
      }
      const inside = this.#phase === 1;
      this.#content(inside);
      hadText = true;
      if (inside) {
        this.#write(applyTextTransform(char, transform));
      }
    }
    this.#at(node, data.length);
    return hadText;
  }
}

function applyTextTransform(text: string, transform: string): string {
  switch (transform) {
    case "uppercase":
      return text.toUpperCase();
    case "lowercase":
      return text.toLowerCase();
    default:
      return text;
  }
}

/** The text of a selection's range, as Chromium's Selection.toString() gives it. */
export function selectionText(range: Range): string {
  if (range.collapsed) {
    return "";
  }
  const start = { node: range.startContainer, offset: range.startOffset };
  const end = { node: range.endContainer, offset: range.endOffset };
  const writer = new SelectionTextWriter(start, end);
  // White space collapses from the start of the block the range starts in.
  let scope: Node = range.commonAncestorContainer;
  if (isTextNode(scope)) {
    scope = scope.parentNode ?? scope;
  }
  while (scope.parentNode && scope.nodeType === ELEMENT_NODE && isInline(scope as Element)) {
    scope = scope.parentNode;
  }
  // A selection inside a subtree that isn't rendered gives nothing, as in Chromium.
  if (!renderedByAncestors(scope)) {
    return "";
  }
  if (scope.nodeType === ELEMENT_NODE && computedStyleFor(scope as Element).display === "none") {
    return "";
  }
  try {
    writer.walk(scope);
  } catch (error) {
    if (!(error instanceof Done)) {
      throw error;
    }
  }
  return writer.text;
}

const hasShadowRoot = (element: Element): boolean =>
  (element as unknown as Record<symbol, unknown>)[elementShadowRootSymbol] != null;

const isClosedDetails = (element: Element): boolean =>
  element.localName === "details" &&
  element.namespaceURI !== SVG_NAMESPACE &&
  !element.hasAttribute("open");

const isSummary = (node: Node): boolean =>
  node.nodeType === ELEMENT_NODE && (node as Element).localName === "summary";

function firstSummary(element: Element): Node | null {
  for (let child = element.firstChild; child; child = child.nextSibling) {
    if (isSummary(child)) return child;
  }
  return null;
}

// Whether `node`'s ancestors render it: none is display:none, holds no text, hides its
// content, or leaves it out (an unslotted light child, a closed <details>' content).
function renderedByAncestors(node: Node): boolean {
  for (let child = node; ;) {
    // From a shadow root on to its host, which renders the shadow tree (t791 S-4).
    const parent = isShadowRoot(child) ? child.host : child.parentNode;
    if (!parent) {
      return true;
    }
    if (parent.nodeType === ELEMENT_NODE) {
      const element = parent as Element;
      const style = computedStyleFor(element);
      if (
        style.display === "none" ||
        NO_TEXT_ELEMENTS.has(element.localName) ||
        ATOMIC_ELEMENTS.has(element.localName) ||
        style.getPropertyValue("content-visibility") === "hidden" ||
        (!isShadowRoot(child) &&
          hasShadowRoot(element) &&
          assignedSlotFor(child, false) === null) ||
        (isClosedDetails(element) && child !== firstSummary(element))
      ) {
        return false;
      }
    }
    child = parent;
  }
}

const isShadowRoot = (node: Node): node is Node & { host: Element } =>
  node.nodeType === 11 && (node as unknown as { host?: Element }).host != null;

function isInline(element: Element): boolean {
  const display = computedStyleFor(element).display;
  return (display.startsWith("inline") && !isAtomicInline(display)) || INLINE_DISPLAYS.has(display);
}

const isAtomicInline = (display: string): boolean =>
  display === "inline-block" ||
  display === "inline-flex" ||
  display === "inline-grid" ||
  display === "inline-table";
