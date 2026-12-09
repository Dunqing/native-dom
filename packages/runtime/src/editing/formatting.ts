// document.execCommand()'s formatting commands in an editing host: bold, italic, underline
// and strikeThrough (with styleWithCSS), createLink and unlink, formatBlock, the list
// commands and indent/outdent. Each produces the markup Chromium 158's editing commands
// produce for the common cases (formatting.fixture.ts; Chromium's results are in
// formatting.chromium.json); editing.ts runs them with their undo step and input event. See docs/design/editing.md.

import type { Document, DocumentFragment, Element, HTMLElement, Node, Text } from "../index.js";

type Selection = NonNullable<ReturnType<Document["getSelection"]>>;
type Range = ReturnType<Document["createRange"]>;

interface InlineStyle {
  /** Elements that carry the style. */
  tags: readonly string[];
  /** The element execCommand wraps with. */
  tag: string;
  /** The CSS property styleWithCSS sets, and its value. */
  property: string | null;
  value: string;
}

const INLINE_STYLES: Record<string, InlineStyle> = {
  bold: { tags: ["b", "strong"], tag: "b", property: "font-weight", value: "bold" },
  italic: { tags: ["i", "em"], tag: "i", property: "font-style", value: "italic" },
  underline: { tags: ["u"], tag: "u", property: "text-decoration-line", value: "underline" },
  strikethrough: {
    tags: ["s", "strike"],
    tag: "strike",
    property: "text-decoration-line",
    value: "line-through"
  }
};

const LINK: InlineStyle = { tags: ["a"], tag: "a", property: null, value: "" };

/** The input event's inputType of each command (Chromium 158: "" for unlink and formatBlock). */
const INPUT_TYPES: Record<string, string> = {
  bold: "formatBold",
  italic: "formatItalic",
  underline: "formatUnderline",
  strikethrough: "formatStrikeThrough",
  createlink: "insertLink",
  unlink: "",
  formatblock: "",
  insertorderedlist: "insertOrderedList",
  insertunorderedlist: "insertUnorderedList",
  indent: "formatIndent",
  outdent: "formatOutdent"
};

// formatBlock's elements (Chromium's FormatBlockCommand::IsElementForFormatBlock).
const FORMAT_BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "dd",
  "div",
  "dl",
  "dt",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hgroup",
  "main",
  "nav",
  "p",
  "pre",
  "section"
]);

const BLOCKS = new Set([
  ...FORMAT_BLOCK_TAGS,
  "details",
  "fieldset",
  "figcaption",
  "figure",
  "form",
  "hr",
  "li",
  "ol",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "ul"
]);

// The blockquote indent wraps paragraphs in, as Chromium writes it.
const INDENT_STYLE = "margin: 0 0 0 40px; border: none; padding: 0px;";

const styleWithCss = new WeakSet<Document>();

/** execCommand("styleWithCSS"): any value but "false" turns it on (Chromium). */
export function setStyleWithCss(document: Document, value: string | undefined): void {
  if (String(value).toLowerCase() === "false") {
    styleWithCss.delete(document);
  } else {
    styleWithCss.add(document);
  }
}

export function usesCss(document: Document): boolean {
  return styleWithCss.has(document);
}

function isElement(node: Node | null): node is Element {
  return node?.nodeType === 1;
}

function isBlock(node: Node | null): boolean {
  return isElement(node) && BLOCKS.has(node.localName);
}

function isList(node: Node | null): node is Element {
  return isElement(node) && (node.localName === "ul" || node.localName === "ol");
}

function isBreak(node: Node | null): boolean {
  return isElement(node) && node.localName === "br";
}

/** `node`'s index among its parent's children. */
export function indexOf(node: Node): number {
  return Array.prototype.indexOf.call(node.parentNode!.childNodes, node);
}

/** A <br> that is its parent's only child: what holds an empty line open. */
export function isPlaceholderBreak(node: Node | null): boolean {
  return isBreak(node) && node!.parentNode !== null && node!.parentNode.childNodes.length === 1;
}

function cssStyled(element: Element, style: InlineStyle): boolean {
  if (!style.property || !element.hasAttribute("style")) {
    return false;
  }
  const value = (element as HTMLElement).style?.getPropertyValue(style.property) ?? "";
  if (style.property === "font-weight") {
    return value === "bold" || value === "bolder" || Number(value) >= 600;
  }
  if (style.property === "font-style") {
    return value === "italic" || value.startsWith("oblique");
  }
  return value.split(/\s+/).includes(style.value);
}

function hasStyle(element: Element, style: InlineStyle): boolean {
  return style.tags.includes(element.localName) || cssStyled(element, style);
}

/** Whether `node` or an ancestor up to `host` carries `style` (its markup, not computed style). */
function styledAt(node: Node, host: Node, style: InlineStyle): boolean {
  for (let current: Node | null = node; current; current = current.parentNode) {
    if (isElement(current) && hasStyle(current, style)) {
      return true;
    }
    if (current === host) {
      break;
    }
  }
  return false;
}

// --- The selection's content ---

/** Whitespace between blocks, which shows nothing and takes no style. */
function invisible(text: Text): boolean {
  return (
    /^[ \t\n\r\f]*$/.test(text.data) &&
    (!text.previousSibling ||
      !text.nextSibling ||
      isBlock(text.previousSibling) ||
      isBlock(text.nextSibling))
  );
}

/**
 * The text and line breaks the range covers, in tree order. With `split`, text the range
 * covers in part is split first, so each leaf is covered whole and the range is reset to
 * the leaves' bounds.
 */
function selectedLeaves(host: Node, range: Range, split: boolean): Node[] {
  if (split) {
    let { startContainer: start, startOffset, endContainer: end, endOffset } = range;
    if (end.nodeType === 3 && endOffset > 0 && endOffset < (end as Text).length) {
      (end as Text).splitText(endOffset);
    }
    if (start.nodeType === 3 && startOffset > 0 && startOffset < (start as Text).length) {
      const rest = (start as Text).splitText(startOffset);
      if (end === start) {
        end = rest;
        endOffset -= startOffset;
      } else if (end === start.parentNode && endOffset > indexOf(start)) {
        // The split added a child before the end point.
        endOffset++;
      }
      start = rest;
      startOffset = 0;
    }
    range.setStart(start, startOffset);
    range.setEnd(end, endOffset);
  }
  const leaves: Node[] = [];
  const root = range.commonAncestorContainer;
  const visit = (node: Node): void => {
    if (node.nodeType === 3) {
      const text = node as Text;
      if (
        text.length &&
        range.intersectsNode(text) &&
        !(text === range.endContainer && range.endOffset === 0) &&
        !(text === range.startContainer && range.startOffset === text.length) &&
        !invisible(text)
      ) {
        leaves.push(text);
      }
      return;
    }
    if (isBreak(node) || (isElement(node) && node.localName === "img")) {
      // Visited nodes share the range's root, so contained() can't throw.
      if (contained(range, node)) {
        leaves.push(node);
      }
      return;
    }
    // Nothing inside an element the range misses intersects it.
    if (node !== root && !range.intersectsNode(node)) {
      return;
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      visit(child);
    }
  };
  visit(root);
  return host.contains(root) ? leaves : leaves.filter((leaf) => host.contains(leaf));
}

/** Whether the range holds all of `node` (the DOM's "contained"). */
function contained(range: Range, node: Node): boolean {
  const parent = node.parentNode;
  if (!parent) {
    return false;
  }
  const index = indexOf(node);
  return range.comparePoint(parent, index) === 0 && range.comparePoint(parent, index + 1) === 0;
}

/**
 * The nodes a style wraps: each leaf, or its highest inline ancestor the range holds
 * whole, grouped into runs of adjacent siblings.
 */
function selectedRuns(host: Node, range: Range, leaves: readonly Node[]): Node[][] {
  const units: Node[] = [];
  for (const leaf of leaves) {
    let unit = leaf;
    while (
      unit.parentNode &&
      unit.parentNode !== host &&
      !isBlock(unit.parentNode) &&
      contained(range, unit.parentNode)
    ) {
      unit = unit.parentNode;
    }
    const last = units.at(-1);
    if (!last || !last.contains(unit)) {
      units.push(unit);
    }
  }
  return runsOf(units);
}

function runsOf(units: readonly Node[]): Node[][] {
  const runs: Node[][] = [];
  for (const unit of units) {
    const run = runs.at(-1);
    if (run && unit.previousSibling === run.at(-1)) {
      run.push(unit);
    } else {
      runs.push([unit]);
    }
  }
  return runs;
}

function unwrap(element: Element): Node[] {
  const children = Array.from(element.childNodes);
  element.replaceWith(...children);
  return children;
}

/** Whether `node` holds text, a line break or an image. */
export function hasContent(node: DocumentFragment | Element): boolean {
  return node.textContent !== "" || node.querySelector("br, img") !== null;
}

/**
 * Splits `element` so that one copy holds `first` through `last` (descendants of it, in
 * order) and nothing else: what comes before and after goes into shallow clones beside it.
 */
function isolate(element: Element, first: Node, last: Node): void {
  const range = element.ownerDocument!.createRange();
  range.setStartAfter(last);
  range.setEnd(element, element.childNodes.length);
  if (!range.collapsed) {
    const after = range.extractContents();
    if (hasContent(after)) {
      const clone = element.cloneNode(false) as Element;
      clone.append(after);
      element.after(clone);
    }
  }
  range.setStart(element, 0);
  range.setEndBefore(first);
  if (!range.collapsed) {
    const before = range.extractContents();
    if (hasContent(before)) {
      const clone = element.cloneNode(false) as Element;
      clone.append(before);
      element.before(clone);
    }
  }
}

/** Takes `style` off `element`: unwraps its element, or removes its CSS property. */
function strip(element: Element, style: InlineStyle): Node[] {
  if (style.tags.includes(element.localName)) {
    return unwrap(element);
  }
  if (style.property) {
    const declaration = (element as HTMLElement).style;
    const remaining = declaration
      .getPropertyValue(style.property)
      .split(/\s+/)
      .filter((value) => value && value !== style.value);
    if (remaining.length && style.property === "text-decoration-line") {
      declaration.setProperty(style.property, remaining.join(" "));
    } else {
      declaration.removeProperty(style.property);
    }
    if (element.localName === "span" && !element.getAttribute("style")) {
      return unwrap(element);
    }
  }
  return [element];
}

/** Takes `style` off the elements inside `nodes`, and off themselves; returns what replaces them. */
function stripWithin(nodes: readonly Node[], style: InlineStyle): Node[] {
  const result: Node[] = [];
  for (const node of nodes) {
    if (!isElement(node)) {
      result.push(node);
      continue;
    }
    for (const inner of Array.from(node.querySelectorAll("*")).reverse()) {
      if (hasStyle(inner, style)) {
        strip(inner, style);
      }
    }
    result.push(...(hasStyle(node, style) ? strip(node, style) : [node]));
  }
  return result;
}

function wrapper(document: Document, style: InlineStyle, css: boolean): Element {
  if (css && style.property) {
    const span = document.createElement("span");
    (span as HTMLElement).style.setProperty(style.property, style.value);
    return span;
  }
  return document.createElement(style.tag);
}

function wrap(nodes: readonly Node[], element: Element): Element {
  nodes[0].parentNode!.insertBefore(element, nodes[0]);
  element.append(...nodes);
  return element;
}

/** Joins `element` with an attribute-less sibling of the same name before or after it. */
function mergeSiblings(element: Element): void {
  const same = (node: Node | null): node is Element =>
    isElement(node) && node.localName === element.localName && !node.attributes.length;
  if (element.attributes.length) {
    return;
  }
  const previous = element.previousSibling;
  if (same(previous)) {
    previous.append(...Array.from(element.childNodes));
    element.remove();
    element = previous;
  }
  const next = element.nextSibling;
  if (same(next)) {
    element.append(...Array.from(next.childNodes));
    next.remove();
  }
}

function applyInline(host: Node, runs: readonly Node[][], style: InlineStyle, css: boolean): void {
  const document = host.ownerDocument!;
  for (const run of runs) {
    const parent = run[0].parentNode!;
    if (styledAt(parent, host, style)) {
      continue;
    }
    const nodes = stripWithin(run, style);
    // With CSS, a span holding just these nodes takes the property (Chromium adds to it).
    if (
      css &&
      style.property &&
      parent !== host &&
      isElement(parent) &&
      parent.localName === "span" &&
      parent.childNodes.length === nodes.length
    ) {
      const declaration = (parent as HTMLElement).style;
      const current = declaration.getPropertyValue(style.property);
      declaration.setProperty(
        style.property,
        current && style.property === "text-decoration-line"
          ? `${current} ${style.value}`
          : style.value
      );
      continue;
    }
    const element = wrap(nodes, wrapper(document, style, css));
    if (!css) {
      mergeSiblings(element);
    }
  }
}

/** Takes `style` off the runs; returns the nodes that hold them now (unwrapped units give their children). */
function removeInline(host: Node, runs: readonly Node[][], style: InlineStyle): Node[] {
  const result: Node[] = [];
  for (const run of runs) {
    let ancestor = run[0].parentNode;
    while (ancestor && ancestor !== host) {
      const parent: Node | null = ancestor.parentNode;
      if (isElement(ancestor) && hasStyle(ancestor, style)) {
        isolate(ancestor, run[0], run.at(-1)!);
        strip(ancestor, style);
      }
      ancestor = parent;
    }
    result.push(...stripWithin(run, style));
  }
  return result;
}

function selectLeaves(selection: Selection, leaves: readonly Node[]): void {
  const last = leaves.at(-1)!;
  if (last.nodeType === 3) {
    selection.setBaseAndExtent(leaves[0], 0, last, (last as Text).length);
  } else {
    selection.setBaseAndExtent(leaves[0], 0, last.parentNode!, indexOf(last) + 1);
  }
}

// --- Typing style: a style toggled at a caret applies to what is typed there next ---

interface TypingStyle {
  node: Node;
  offset: number;
  styles: Map<InlineStyle, boolean>;
}

const typingStyles = new WeakMap<Document, TypingStyle>();

/** The selection moved: a typing style goes, as in Chromium (range.ts calls this). */
export function clearTypingStyle(document: Document): void {
  typingStyles.delete(document);
}

function caretTypingStyle(document: Document, selection: Selection): TypingStyle | null {
  const pending = typingStyles.get(document);
  if (
    pending &&
    selection.isCollapsed &&
    pending.node === selection.focusNode &&
    pending.offset === selection.focusOffset
  ) {
    return pending;
  }
  return null;
}

/** The typing style set at the caret, consumed: userEdit applies it to the text it types. */
export function takeTypingStyle(document: Document): TypingStyle | null {
  if (!typingStyles.has(document)) {
    return null;
  }
  const selection = document.getSelection();
  const pending = selection && caretTypingStyle(document, selection);
  typingStyles.delete(document);
  return pending ?? null;
}

/** Gives `text`'s characters `start` to `end` the pending typing style. */
export function applyTypingStyle(
  host: HTMLElement,
  pending: TypingStyle,
  text: Text,
  start: number,
  end: number
): void {
  if (end < text.length) {
    text.splitText(end);
  }
  const typed = start > 0 ? text.splitText(start) : text;
  const css = usesCss(host.ownerDocument!);
  for (const [style, on] of pending.styles) {
    if (on && !styledAt(typed, host, style)) {
      wrap([typed], wrapper(host.ownerDocument!, style, css));
    } else if (!on && styledAt(typed, host, style)) {
      removeInline(host, [[typed]], style);
    }
  }
  host.ownerDocument!.getSelection()?.collapse(typed, typed.length);
}

// --- Commands ---

/** queryCommandState of an inline style or list command in `host`. */
export function formattingState(document: Document, host: HTMLElement, command: string): boolean {
  const selection = document.getSelection();
  if (!selection?.rangeCount) {
    return false;
  }
  if (command === "insertorderedlist" || command === "insertunorderedlist") {
    const item = closest(host, selection.getRangeAt(0).startContainer, "li");
    return (
      item !== null &&
      isList(item.parentNode) &&
      item.parentNode.localName === (command === "insertorderedlist" ? "ol" : "ul")
    );
  }
  const style = INLINE_STYLES[command];
  if (!style) {
    return false;
  }
  if (selection.isCollapsed) {
    const pending = caretTypingStyle(document, selection)?.styles.get(style);
    return pending ?? styledAt(selection.focusNode!, host, style);
  }
  const leaves = selectedLeaves(host, selection.getRangeAt(0), false).filter(
    (leaf) => leaf.nodeType === 3
  );
  return leaves.length > 0 && leaves.every((leaf) => styledAt(leaf, host, style));
}

/** queryCommandValue("formatBlock"): the block element the selection starts in, by name. */
export function formatBlockValue(document: Document, host: HTMLElement): string {
  const selection = document.getSelection();
  if (!selection?.rangeCount) {
    return "";
  }
  for (
    let node: Node | null = selection.getRangeAt(0).startContainer;
    node && node !== host;
    node = node.parentNode
  ) {
    if (isElement(node) && FORMAT_BLOCK_TAGS.has(node.localName)) {
      return node.localName;
    }
  }
  return "";
}

function closest(host: Node, node: Node, name: string): Element | null {
  for (let current: Node | null = node; current && current !== host; current = current.parentNode) {
    if (isElement(current) && current.localName === name) {
      return current;
    }
  }
  return null;
}

/** What a formatting command did: its return value, and the input event's inputType and data (no event when null). */
export interface FormattingResult {
  result: boolean;
  inputType: string | null;
  data: string | null;
}

/** A command that fires no input event. */
function noInput(result: boolean): FormattingResult {
  return { result, inputType: null, data: null };
}

/** Runs formatting `command` (lower case) on the selection in `host`. */
export function runFormatting(
  host: HTMLElement,
  command: string,
  value: string | undefined
): FormattingResult {
  const document = host.ownerDocument!;
  const selection = document.getSelection()!;
  const range = selection.getRangeAt(0);
  const inputType = INPUT_TYPES[command];
  const done = (result = true, data: string | null = null): FormattingResult => ({
    result,
    inputType,
    data
  });
  const style = INLINE_STYLES[command];
  if (style) {
    const state = formattingState(document, host, command);
    if (range.collapsed) {
      // A caret takes the style for what is typed next; nothing changes and no input fires.
      let pending = caretTypingStyle(document, selection);
      if (!pending) {
        pending = { node: selection.focusNode!, offset: selection.focusOffset, styles: new Map() };
        typingStyles.set(document, pending);
      }
      pending.styles.delete(style);
      pending.styles.set(style, !state);
      return noInput(true);
    }
    const leaves = selectedLeaves(host, range, true);
    if (leaves.length) {
      const runs = selectedRuns(host, range, leaves);
      if (state) {
        removeInline(host, runs, style);
      } else {
        applyInline(host, runs, style, usesCss(document));
      }
      selectLeaves(selection, leaves);
    }
    return done();
  }
  switch (command) {
    case "createlink": {
      const url = value === undefined ? "" : String(value);
      if (!url) {
        return noInput(false);
      }
      if (range.collapsed) {
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.textContent = url;
        insertAtCaret(range, link);
        selection.setBaseAndExtent(link.firstChild!, 0, link.firstChild!, url.length);
        return done(true, url);
      }
      const leaves = selectedLeaves(host, range, true);
      if (leaves.length) {
        const units = removeInline(host, selectedRuns(host, range, leaves), LINK);
        for (const run of runsOf(units)) {
          wrap(run, document.createElement("a")).setAttribute("href", url);
        }
        selectLeaves(selection, leaves);
      }
      return done(true, url);
    }
    case "unlink": {
      if (range.collapsed) {
        return noInput(false);
      }
      const leaves = selectedLeaves(host, range, true);
      if (leaves.length) {
        removeInline(host, selectedRuns(host, range, leaves), LINK);
        selectLeaves(selection, leaves);
      }
      return done();
    }
    default:
      return done(blockCommand(host, selection, command, value));
  }
}

function insertAtCaret(range: Range, node: Node): void {
  let container = range.startContainer;
  let offset = range.startOffset;
  if (container.nodeType === 3) {
    const text = container as Text;
    if (offset > 0 && offset < text.length) {
      text.splitText(offset);
    }
    offset = indexOf(text) + (offset > 0 ? 1 : 0);
    container = text.parentNode!;
  }
  container.insertBefore(node, container.childNodes.item(offset) ?? null);
}

// --- Paragraph commands ---

/** A paragraph: a block holding inline content, or a line of inline nodes in `container`, with the <br> that ends it. */
type Paragraph = { block: Element } | { container: Node; nodes: Node[] };

function paragraphAt(host: Node, node: Node): Paragraph {
  if (node !== host && isBlock(node) && !hasBlockChild(node)) {
    return { block: node as Element };
  }
  let child = node;
  while (child !== host && child.parentNode !== host && !isBlock(child.parentNode)) {
    child = child.parentNode!;
  }
  if (child === host) {
    return { container: host, nodes: [] };
  }
  const container = child.parentNode!;
  if (container !== host && !hasBlockChild(container) && !hasLines(container)) {
    return { block: container as Element };
  }
  if (isBlock(child)) {
    return { block: child as Element };
  }
  let first = child;
  while (
    first.previousSibling &&
    !isBlock(first.previousSibling) &&
    !isBreak(first.previousSibling)
  ) {
    first = first.previousSibling;
  }
  const nodes: Node[] = [];
  for (
    let current: Node | null = first;
    current && !isBlock(current);
    current = current.nextSibling
  ) {
    nodes.push(current);
    if (isBreak(current)) {
      break;
    }
  }
  return { container, nodes };
}

/** Whether `node` holds more than one line: a <br> with something after it. */
function hasLines(node: Node): boolean {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (isBreak(child) && child.nextSibling) {
      return true;
    }
  }
  return false;
}

function hasBlockChild(node: Node): boolean {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (isBlock(child)) {
      return true;
    }
  }
  return false;
}

function paragraphsIn(host: Node, range: Range): Paragraph[] {
  const leaves = range.collapsed ? [] : selectedLeaves(host, range, false);
  if (!leaves.length) {
    let node = range.startContainer;
    if (node.nodeType !== 3) {
      node =
        node.childNodes.item(range.startOffset) ??
        node.childNodes.item(range.startOffset - 1) ??
        node;
    }
    // A selection starting outside the host: its paragraph is the host's first.
    leaves.push(host.contains(node) ? node : (host.firstChild ?? host));
  }
  const paragraphs: Paragraph[] = [];
  const seen = new Set<Node>();
  for (const leaf of leaves) {
    const paragraph = paragraphAt(host, leaf);
    const key =
      "block" in paragraph ? paragraph.block : (paragraph.nodes[0] ?? paragraph.container);
    if (!seen.has(key)) {
      seen.add(key);
      paragraphs.push(paragraph);
    }
  }
  return paragraphs;
}

/** The paragraph's content, taken out of it: a block's children, or a line without its <br>. */
function takeContent(paragraph: Paragraph): Node[] {
  if ("block" in paragraph) {
    return Array.from(paragraph.block.childNodes);
  }
  const nodes = paragraph.nodes.slice();
  const last = nodes.at(-1) ?? null;
  if (isBreak(last)) {
    nodes.pop();
    last!.parentNode!.removeChild(last!);
  }
  return nodes;
}

/** Where a paragraph starts: a node to insert before, in a parent. */
function placeOf(paragraph: Paragraph): [Node, Node | null] {
  if ("block" in paragraph) {
    return [paragraph.block.parentNode!, paragraph.block];
  }
  return paragraph.nodes.length
    ? [paragraph.container, paragraph.nodes[0]]
    : [paragraph.container, null];
}

interface SavedSelection {
  anchor: [Node, number] | null;
  focus: [Node, number] | null;
}

function saveSelection(selection: Selection): SavedSelection {
  return {
    anchor: selection.anchorNode ? [selection.anchorNode, selection.anchorOffset] : null,
    focus: selection.focusNode ? [selection.focusNode, selection.focusOffset] : null
  };
}

function restoreSelection(host: Node, selection: Selection, saved: SavedSelection): void {
  const { anchor, focus } = saved;
  if (anchor && focus && host.contains(anchor[0]) && host.contains(focus[0])) {
    selection.setBaseAndExtent(anchor[0], anchor[1], focus[0], focus[1]);
  }
}

/** formatBlock, the list commands, indent and outdent; returns the command's result. */
function blockCommand(
  host: HTMLElement,
  selection: Selection,
  command: string,
  value: string | undefined
): boolean {
  const document = host.ownerDocument!;
  const range = selection.getRangeAt(0);
  const collapsed = range.collapsed;
  const saved = saveSelection(selection);
  const paragraphs = paragraphsIn(host, range);
  let empty: Element | null = null;
  switch (command) {
    case "formatblock": {
      const name = String(value).replace(/^<|>$/g, "").toLowerCase();
      // An element formatBlock doesn't take: false, though input still fires (Chromium 158).
      if (!FORMAT_BLOCK_TAGS.has(name)) {
        return false;
      }
      empty = formatBlock(document, paragraphs, name);
      break;
    }
    case "insertorderedlist":
    case "insertunorderedlist": {
      const first = toggleList(document, paragraphs, command === "insertorderedlist" ? "ol" : "ul");
      restoreSelection(host, selection, saved);
      // A list made at a caret puts it at the item's start.
      if (first && collapsed) {
        const text = first.firstChild?.nodeType === 3 ? first.firstChild : null;
        selection.collapse(text ?? first, 0);
      }
      return true;
    }
    case "indent":
      empty = indent(document, paragraphs);
      break;
    case "outdent":
      outdent(host, paragraphs);
      break;
  }
  restoreSelection(host, selection, saved);
  if (empty) {
    selection.collapse(empty, 0);
  }
  return true;
}

/** formatBlock; returns the new element when it is empty (the caret goes into it). */
function formatBlock(
  document: Document,
  paragraphs: readonly Paragraph[],
  name: string
): Element | null {
  const element = document.createElement(name);
  const first = paragraphs[0];
  // A list item's paragraph: the list goes into the element (Chromium 158).
  if (paragraphs.length === 1 && "block" in first && first.block.localName === "li") {
    let list: Node = first.block.parentNode!;
    while (isNestedList(list)) {
      list = list.parentNode!;
    }
    wrap([list], element);
    return null;
  }
  const [parent, before] = placeOf(first);
  parent.insertBefore(element, before);
  paragraphs.forEach((paragraph, index) => {
    if (index > 0) {
      element.append(document.createElement("br"));
    }
    element.append(...takeContent(paragraph));
    if ("block" in paragraph) {
      paragraph.block.remove();
    }
  });
  if (!element.firstChild) {
    element.append(document.createElement("br"));
    return element;
  }
  return null;
}

/** The paragraph's list item, when it is an item of a list. */
function listItemOf(paragraph: Paragraph): Element | null {
  return "block" in paragraph &&
    paragraph.block.localName === "li" &&
    isList(paragraph.block.parentNode)
    ? paragraph.block
    : null;
}

function listItems(paragraphs: readonly Paragraph[]): Element[] | null {
  const items: Element[] = [];
  for (const paragraph of paragraphs) {
    const item = listItemOf(paragraph);
    if (!item) {
      return null;
    }
    items.push(item);
  }
  return items;
}

function byList(items: readonly Element[]): Map<Element, Element[]> {
  const lists = new Map<Element, Element[]>();
  for (const item of items) {
    const list = item.parentNode as Element;
    const listed = lists.get(list);
    if (listed) {
      listed.push(item);
    } else {
      lists.set(list, [item]);
    }
  }
  return lists;
}

/** Moves the items after `items` into a copy of their list after it; returns that copy. */
function splitListAfter(list: Element, last: Element): Element | null {
  if (!last.nextSibling) {
    return null;
  }
  const rest = list.cloneNode(false) as Element;
  while (last.nextSibling) {
    rest.append(last.nextSibling);
  }
  list.after(rest);
  return rest;
}

/** Takes `items` out of their list: their content as lines (a <br> after each but a last one at the end). */
function removeItems(document: Document, list: Element, items: readonly Element[]): void {
  const rest = splitListAfter(list, items.at(-1)!);
  const lines: Node[] = [];
  items.forEach((item, index) => {
    if (index > 0) {
      lines.push(document.createElement("br"));
    }
    lines.push(...Array.from(item.childNodes).filter((node) => !isPlaceholderBreak(node)));
    item.remove();
  });
  if (rest) {
    lines.push(document.createElement("br"));
  }
  list.after(...lines);
  removeIfEmpty(list);
}

/** Removes a list left with no items. */
function removeIfEmpty(list: Element): void {
  if (!list.querySelector("li")) {
    list.remove();
  }
}

function isNestedList(list: Node): boolean {
  const outer = list.parentNode;
  return isList(outer) || (isElement(outer) && outer.localName === "li");
}

/** A nested list's item moves out to the list (or item) holding it. */
function outdentItem(list: Element, item: Element): void {
  splitListAfter(list, item);
  list.after(item);
  removeIfEmpty(list);
}

/** Groups paragraphs that follow each other in one parent: the runs a blockquote or list takes. */
function adjacentGroups(paragraphs: readonly Paragraph[]): Paragraph[][] {
  const groups: Paragraph[][] = [];
  let end: Node | null = null;
  for (const paragraph of paragraphs) {
    const [parent, start] = placeOf(paragraph);
    const group = groups.at(-1);
    if (group && end && start && end.parentNode === parent && end.nextSibling === start) {
      group.push(paragraph);
    } else {
      groups.push([paragraph]);
    }
    end = "block" in paragraph ? paragraph.block : (paragraph.nodes.at(-1) ?? null);
  }
  return groups;
}

/** insertOrderedList and insertUnorderedList; returns the first item a new list got. */
function toggleList(
  document: Document,
  paragraphs: readonly Paragraph[],
  name: string
): Element | null {
  const items = listItems(paragraphs);
  if (items) {
    for (const [list, selected] of byList(items)) {
      if (list.localName === name && isNestedList(list)) {
        // A nested list's items go back to the list holding it (Chromium 158).
        for (const item of selected.reverse()) {
          outdentItem(list, item);
        }
      } else if (list.localName === name) {
        removeItems(document, list, selected);
      } else if (selected.length === list.querySelectorAll(":scope > li").length) {
        const renamed = document.createElement(name);
        renamed.append(...Array.from(list.childNodes));
        list.replaceWith(renamed);
      } else {
        splitListAfter(list, selected.at(-1)!);
        const converted = document.createElement(name);
        converted.append(...selected);
        list.after(converted);
        removeIfEmpty(list);
      }
    }
    return null;
  }
  let firstItem: Element | null = null;
  const others = paragraphs.filter(
    (paragraph) => !("block" in paragraph && paragraph.block.localName === "li")
  );
  for (const group of adjacentGroups(others)) {
    const list = document.createElement(name);
    const first = group[0];
    // Chromium puts the list where the first paragraph's line was, or into its block.
    if (!("block" in first)) {
      const [parent, before] = placeOf(first);
      parent.insertBefore(list, before);
    }
    for (const paragraph of group) {
      const item = document.createElement("li");
      item.append(...takeContent(paragraph));
      if (!item.firstChild) {
        item.append(document.createElement("br"));
      }
      list.append(item);
      if (paragraph !== first && "block" in paragraph) {
        paragraph.block.remove();
      }
    }
    if ("block" in first) {
      first.block.append(list);
    }
    firstItem ??= list.firstElementChild;
    // A list of the same kind beside it takes its items.
    const previous = list.previousSibling;
    if (isList(previous) && previous.localName === name) {
      previous.append(...Array.from(list.childNodes));
      list.remove();
    }
    const holder = list.parentNode ? list : (previous as Element);
    const next = holder.nextSibling;
    if (isList(next) && next.localName === name) {
      holder.append(...Array.from(next.childNodes));
      next.remove();
    }
  }
  return firstItem;
}

/** indent; returns a new, empty blockquote the caret goes into. */
function indent(document: Document, paragraphs: readonly Paragraph[]): Element | null {
  let empty: Element | null = null;
  const others: Paragraph[] = [];
  for (const paragraph of paragraphs) {
    const item = listItemOf(paragraph);
    if (item) {
      // A list item goes into a nested list of the same kind: the one before it, or a new one.
      const kind = (item.parentNode as Element).localName;
      const previous = item.previousSibling;
      if (isList(previous) && previous.localName === kind) {
        previous.append(item);
      } else {
        wrap([item], document.createElement(kind));
      }
    } else {
      others.push(paragraph);
    }
  }
  for (const group of adjacentGroups(others)) {
    const quote = document.createElement("blockquote");
    quote.setAttribute("style", INDENT_STYLE);
    const [parent, before] = placeOf(group[0]);
    parent.insertBefore(quote, before);
    group.forEach((paragraph, index) => {
      if ("block" in paragraph) {
        quote.append(paragraph.block);
      } else if (index === group.length - 1) {
        quote.append(...takeContent(paragraph));
      } else {
        quote.append(...paragraph.nodes);
      }
    });
    if (!quote.firstChild) {
      quote.append(document.createElement("br"));
      empty = quote;
    }
  }
  return empty;
}

function outdent(host: Node, paragraphs: readonly Paragraph[]): void {
  const document = host.ownerDocument!;
  const topItems: Element[] = [];
  const quoted = new Map<Element, Node[]>();
  for (const paragraph of paragraphs) {
    const item = listItemOf(paragraph);
    if (item) {
      const list = item.parentNode as Element;
      if (list.parentNode !== host && isNestedList(list)) {
        outdentItem(list, item);
      } else {
        topItems.push(item);
      }
      continue;
    }
    // The nearest blockquote holding the paragraph.
    let child: Node =
      "block" in paragraph ? paragraph.block : (paragraph.nodes[0] ?? paragraph.container);
    let quote: Node | null = isElement(child) && child.localName === "blockquote" ? child : null;
    while (!quote && child !== host && child.parentNode) {
      if (
        isElement(child.parentNode) &&
        child.parentNode.localName === "blockquote" &&
        child.parentNode !== host
      ) {
        quote = child.parentNode;
      } else {
        child = child.parentNode;
      }
    }
    if (quote) {
      let nodes = quoted.get(quote as Element);
      if (!nodes) {
        nodes = [];
        quoted.set(quote as Element, nodes);
      }
      // The quote's children the paragraph takes: its block, or its line's nodes.
      if (quote !== child) {
        nodes.push(
          ...("block" in paragraph
            ? [child]
            : paragraph.nodes.filter((node) => node.parentNode === quote))
        );
      }
    }
  }
  for (const [list, items] of byList(topItems)) {
    removeItems(document, list, items);
  }
  for (const [quote, nodes] of quoted) {
    const visible = Array.from(quote.childNodes).filter(
      (node) => node.nodeType !== 3 || !invisible(node as Text)
    );
    if (!nodes.length || visible.every((node) => nodes.includes(node))) {
      // Its last line ends with a break when inline content follows the quote.
      const last = quote.lastChild;
      const next = quote.nextSibling;
      unwrap(quote);
      if (last && next && !isBlock(last) && !isBreak(last) && !isBlock(next)) {
        last.after(document.createElement("br"));
      }
      continue;
    }
    // Part of the quote: it splits around the paragraphs, and their blocks become lines.
    isolate(quote, nodes[0], nodes.at(-1)!);
    const hasNext = quote.nextSibling !== null;
    nodes.forEach((node, index) => {
      if (isElement(node) && isBlock(node) && node.localName !== "blockquote") {
        const lines = unwrap(node);
        if (lines.length && (index < nodes.length - 1 || hasNext)) {
          lines.at(-1)!.after(document.createElement("br"));
        }
      }
    });
    unwrap(quote);
  }
}
