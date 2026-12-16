// Helpers shared by the DOM core classes: name validation, pre-insertion checks, namespace
// lookups, mutation records and the constants they use.
import { ariaReferenceAttributeChanged } from "../aria-element-references.js";
import { bodyEventHandlerAttributeChanged } from "../events/event.js";
import { getAttributeOf, resetCanvasBitmap } from "../attribute-access.js";
import { createRequire } from "node:module";
import { Attr } from "../attribute-nodes.js";
import {
  normalizeCharacterDataCount,
  normalizeCharacterDataOffset
} from "../character-data-utils.js";
import { closeUnterminatedSelector, normalizeSelectorInput } from "../dom-utils.js";
import { DOMException } from "../errors.js";
import { elementShadowRootSymbol } from "../element-symbols.js";
import { NODE_DOCUMENT, NODE_ID, PENDING_INIT } from "../internal-symbols.js";
import { LINK_PARENT } from "../tree-links.js";
import { htmlElementToStringTag } from "../html-state.js";
import type { NodeId } from "../node-id.js";
import type { notifyMutation } from "../mutation.js";
import { notifyResizeObservers } from "../layout/observers.js";
import { optionSelectedAttributeChanged } from "../select-options.js";
import { manualSlotForNode } from "../slots.js";
import { nativeCore } from "../native-binding.js";
import type { HTMLSlotElement } from "../index.js";
import type { Document } from "./document.js";
import { Element, HTMLElement, HTMLMediaElement, Node, ShadowRoot, Text } from "../index.js";

export const require = createRequire(import.meta.url);
export { nativeCore };
export const { parseHtmlDocumentNative } = nativeCore;
let otherElementNamePattern: RegExp | null = null;

/**
 * Uppercase forms of validated lowercase ASCII HTML names shared by createElement and
 * createElementNS. Exclude colons and xmlns because namespaced creation treats them
 * specially. Bounded, as names come from callers.
 */
export const htmlNodeNames = new Map<string, string>();

/**
 * Throws the InvalidCharacterError the DOM Standard gives for a name that is not a
 * "valid attribute local name": empty, or containing ASCII whitespace, NUL, "/", "=" or ">".
 */
export function validateAttributeName(name: unknown, method: string, interfaceName: string): void {
  const value = typeof name === "string" ? name : String(name);
  if (!isValidAttributeLocalName(value)) {
    throw new DOMException(
      `Failed to execute '${method}' on '${interfaceName}': '${value}' is not a valid attribute name.`,
      "InvalidCharacterError"
    );
  }
}

/** Whether `value` is a "valid attribute local name" (Blink's Document::IsValidAttributeLocalName). */
export function isValidAttributeLocalName(value: string): boolean {
  let valid = value.length > 0;
  for (let index = 0; valid && index < value.length; index++) {
    const code = value.charCodeAt(index);
    // Letters, digits and "-" in the common case; the rest checked one by one.
    if (code > 0x3e || (code >= 0x30 && code <= 0x39) || code === 0x2d) {
      continue;
    }
    valid = !(
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0c ||
      code === 0x0d ||
      code === 0x20 ||
      code === 0x00 ||
      code === 0x2f ||
      code === 0x3d ||
      code === 0x3e
    );
  }
  return valid;
}

/** WebIDL's TypeError for a call with fewer than `required` arguments. */
export function requireArguments(
  count: number,
  required: number,
  method: string,
  interfaceName: string
): void {
  if (count < required) {
    throw new TypeError(
      `Failed to execute '${method}' on '${interfaceName}': ${required} argument${required === 1 ? "" : "s"} required, but only ${count} present.`
    );
  }
}

/** WebIDL's DOMString conversion, which throws for a Symbol as String() doesn't. */
export function toDOMString(value: unknown): string {
  if (typeof value === "symbol") {
    throw new TypeError("Cannot convert a Symbol value to a string");
  }
  return String(value);
}

/**
 * WebIDL's TypeError for a nullable Node argument that isn't a Node: callers pass only
 * values that failed `instanceof Node`, so anything but null and undefined throws.
 */
export function requireNodeArgument(value: unknown, method: string, interfaceName: string): void {
  if (value != null) {
    throw new TypeError(
      `Failed to execute '${method}' on '${interfaceName}': parameter 1 is not of type 'Node'.`
    );
  }
}

/** The DOM Standard's "valid element local name". */
export function isValidElementLocalName(name: string): boolean {
  const len = name.length;
  if (len === 0) {
    return false;
  }
  const first = name.charCodeAt(0);
  // Fast charCode path for ASCII-alpha-started names (matches simpleElementNamePattern and
  // asciiAlphaStartedNamePattern without compiling any RegExp on first createElement).
  if ((first >= 0x61 && first <= 0x7a) || (first >= 0x41 && first <= 0x5a)) {
    for (let i = 1; i < len; i++) {
      const code = name.charCodeAt(i);
      if (code > 0x3e || (code >= 0x30 && code <= 0x39) || code === 0x2d) {
        continue;
      }
      if (
        code === 0x09 ||
        code === 0x0a ||
        code === 0x0c ||
        code === 0x0d ||
        code === 0x20 ||
        code === 0x00 ||
        code === 0x2f ||
        code === 0x3e
      ) {
        return false;
      }
    }
    return true;
  }
  if (first !== 0x3a && first !== 0x5f && first < 0x80) {
    return false;
  }
  otherElementNamePattern ??= /^[:_\u0080-\u{10ffff}][a-z0-9\-.:_\u0080-\u{10ffff}]*$/iu;
  return otherElementNamePattern.test(name);
}

export function hierarchyRequestError(method: string, detail: string): DOMException {
  return new DOMException(
    `Failed to execute '${method}' on 'Node': ${detail}`,
    "HierarchyRequestError"
  );
}

/**
 * The DOM Standard's "ensure pre-insertion validity" of inserting `input`
 * into `parent` before `child`, and with `replaced` set, its variant for
 * replacing `replaced`. It throws the DOMException the standard names, so
 * no mutation starts that the native tree would reject.
 */
export function ensurePreInsertionValidity(
  parent: Node,
  input: NodeInput,
  child: Node | null,
  method: string,
  replaced: Node | null
): void {
  const parentType = parent.nodeType;
  if (
    parentType !== Node.DOCUMENT_NODE &&
    parentType !== Node.DOCUMENT_FRAGMENT_NODE &&
    parentType !== Node.ELEMENT_NODE
  ) {
    throw hierarchyRequestError(method, `This node type does not support this method.`);
  }
  if (typeof input === "string") {
    if (parentType === Node.DOCUMENT_NODE) {
      throw hierarchyRequestError(
        method,
        "Nodes of type '#text' may not be inserted inside nodes of type '#document'."
      );
    }
    return;
  }
  if (!(input instanceof Node)) {
    throw new TypeError(
      `Failed to execute '${method}' on 'Node': parameter 1 is not of type 'Node'.`
    );
  }
  const node = input;
  // The node must not be a host-including inclusive ancestor of the parent.
  // Only nodes that can have children can be ancestors, and only in the
  // parent's document. One native call walks up from the parent through its
  // ancestors and the shadow hosts above them, without wrapping any of them.
  // An element with no children, shadow root or template contents, the usual
  // inserted node, contains only itself: no walk, so insertion costs the same
  // at any depth.
  if (node === parent) {
    throw hierarchyRequestError(method, "The new child element contains the parent.");
  }
  const nodeType = node.nodeType;
  const parentDocument = (parent as unknown as { [NODE_DOCUMENT]: Document })[NODE_DOCUMENT];
  const parentId = (parent as unknown as { [NODE_ID]: NodeId })[NODE_ID];
  if (
    nodeType === Node.ELEMENT_NODE ||
    nodeType === Node.DOCUMENT_FRAGMENT_NODE ||
    nodeType === Node.DOCUMENT_NODE
  ) {
    if (nodeType !== Node.ELEMENT_NODE || node[PENDING_INIT] === null) {
      const document = (node as unknown as { [NODE_DOCUMENT]: Document })[NODE_DOCUMENT];
      const nodeId = (node as unknown as { [NODE_ID]: NodeId })[NODE_ID];
      if (
        document === parentDocument &&
        !(
          nodeType === Node.ELEMENT_NODE &&
          (!document._hasShadowRoots() ||
            (node as unknown as Record<symbol, ShadowRoot | undefined>)[elementShadowRootSymbol] ===
              undefined) &&
          document._links.isChildlessOutsideTemplates(nodeId)
        ) &&
        (document._links.isHostIncludingInclusiveAncestor(nodeId, parentId) ??
          document._native.hostIncludingContains(nodeId, parentId))
      ) {
        throw hierarchyRequestError(method, "The new child element contains the parent.");
      }
    }
  }
  if (child) {
    const childDocument = (child as unknown as { [NODE_DOCUMENT]: Document })[NODE_DOCUMENT];
    const childParentId =
      childDocument === parentDocument
        ? parentDocument._links.read(
            (child as unknown as { [NODE_ID]: NodeId })[NODE_ID],
            LINK_PARENT
          )
        : undefined;
    const parentMismatch =
      childDocument !== parentDocument
        ? true
        : childParentId === undefined
          ? child.parentNode !== parent
          : childParentId !== parentId;
    if (parentMismatch) {
      throw new DOMException(
        `Failed to execute '${method}' on 'Node': The node before which the new node is to be inserted is not a child of this node.`,
        "NotFoundError"
      );
    }
  }
  if (
    parentType !== Node.DOCUMENT_NODE &&
    (nodeType === Node.ELEMENT_NODE ||
      nodeType === Node.TEXT_NODE ||
      nodeType === Node.COMMENT_NODE)
  ) {
    return;
  }
  if (
    nodeType !== Node.DOCUMENT_FRAGMENT_NODE &&
    nodeType !== Node.DOCUMENT_TYPE_NODE &&
    nodeType !== Node.ELEMENT_NODE &&
    !isCharacterDataNodeType(nodeType)
  ) {
    throw hierarchyRequestError(
      method,
      `Nodes of type '${node.nodeName}' may not be inserted inside nodes of type '${parent.nodeName}'.`
    );
  }
  const isText = nodeType === Node.TEXT_NODE || nodeType === Node.CDATA_SECTION_NODE;
  if (
    (isText && parentType === Node.DOCUMENT_NODE) ||
    (nodeType === Node.DOCUMENT_TYPE_NODE && parentType !== Node.DOCUMENT_NODE)
  ) {
    throw hierarchyRequestError(
      method,
      `Nodes of type '${node.nodeName}' may not be inserted inside nodes of type '${parent.nodeName}'.`
    );
  }
  if (parentType !== Node.DOCUMENT_NODE) {
    return;
  }
  // A document has at most one element and one doctype, the doctype first.
  const children = Array.from(parent.childNodes).filter((existing) => existing !== replaced);
  const hasElement = children.some((existing) => existing.nodeType === Node.ELEMENT_NODE);
  const hasDoctype = children.some((existing) => existing.nodeType === Node.DOCUMENT_TYPE_NODE);
  const doctypeFollowsChild = child !== null && doctypeFollows(child);
  const elementPrecedesChild =
    child !== null &&
    Array.from(parent.childNodes)
      .slice(0, Array.prototype.indexOf.call(parent.childNodes, child))
      .some((sibling) => sibling !== replaced && sibling.nodeType === Node.ELEMENT_NODE);
  const childIsDoctype = child?.nodeType === Node.DOCUMENT_TYPE_NODE && child !== replaced;
  const elementRejected = () => hasElement || childIsDoctype || doctypeFollowsChild;
  if (nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
    const fragmentChildren = Array.from(node.childNodes);
    const elements = fragmentChildren.filter((item) => item.nodeType === Node.ELEMENT_NODE).length;
    if (
      elements > 1 ||
      fragmentChildren.some(
        (item) => item.nodeType === Node.TEXT_NODE || item.nodeType === Node.CDATA_SECTION_NODE
      ) ||
      (elements === 1 && elementRejected())
    ) {
      throw hierarchyRequestError(
        method,
        "Only one element and no text can be children of a document."
      );
    }
  } else if (nodeType === Node.ELEMENT_NODE) {
    if (elementRejected()) {
      throw hierarchyRequestError(method, "Only one element on document allowed.");
    }
  } else if (nodeType === Node.DOCUMENT_TYPE_NODE) {
    const doctypeRejected = hasDoctype || elementPrecedesChild || (child === null && hasElement);
    if (doctypeRejected) {
      throw hierarchyRequestError(
        method,
        "Only one doctype on document allowed, before the element."
      );
    }
  }
}

/**
 * The slot `node` is assigned to: for named assignment, the first slot in
 * its parent's shadow tree whose name matches its slot name; for manual
 * assignment, the slot it was assigned to. With `openOnly`, slots in
 * closed shadow trees are not found, as `assignedSlot` requires.
 */
export function assignedSlotFor(node: Node, openOnly: boolean): HTMLSlotElement | null {
  if (!(node instanceof Element) && !(node instanceof Text)) {
    return null;
  }
  const parent = node.parentNode;
  const root =
    parent instanceof Element
      ? ((parent as unknown as Record<symbol, ShadowRoot | undefined>)[elementShadowRootSymbol] ??
        null)
      : null;
  if (!root || (openOnly && root.mode !== "open")) {
    return null;
  }
  if (root.slotAssignment === "manual") {
    const slot = manualSlotForNode(node);
    return slot && slot.getRootNode() === root ? slot : null;
  }
  const name = node instanceof Element ? (getAttributeOf(node, "slot") ?? "") : "";
  for (const slot of root.querySelectorAll("slot")) {
    if ((slot as HTMLSlotElement).name === name) {
      return slot as HTMLSlotElement;
    }
  }
  return null;
}
export const evaluateScriptSymbol = Symbol.for("evaluateScript");
/** Passed by `Document` to `Node` in place of the document, which it is itself. */
export const ownDocument = Symbol("ownDocument") as unknown as Document;
/** IDs of unwrapped event ancestors and the document they belong to. */
export const lazyEventPaths = new WeakMap<object, { document: Document; ids: readonly NodeId[] }>();

export type NodeInput = Node | string;
export const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
/** Stands for "no node" in cached node ids; native ids are never negative. */
export const NO_NODE: NodeId = -1;
export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
export const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
export const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
export const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/";
/**
 * The SVG element names the HTML parser adjusts to camel case ("adjust SVG tag names"), by
 * their lowercase form, which is how the native store keeps them.
 */
export const SVG_ADJUSTED_TAG_NAMES: ReadonlyMap<string, string> = new Map(
  [
    "altGlyph",
    "altGlyphDef",
    "altGlyphItem",
    "animateColor",
    "animateMotion",
    "animateTransform",
    "clipPath",
    "feBlend",
    "feColorMatrix",
    "feComponentTransfer",
    "feComposite",
    "feConvolveMatrix",
    "feDiffuseLighting",
    "feDisplacementMap",
    "feDistantLight",
    "feDropShadow",
    "feFlood",
    "feFuncA",
    "feFuncB",
    "feFuncG",
    "feFuncR",
    "feGaussianBlur",
    "feImage",
    "feMerge",
    "feMergeNode",
    "feMorphology",
    "feOffset",
    "fePointLight",
    "feSpecularLighting",
    "feSpotLight",
    "feTile",
    "feTurbulence",
    "foreignObject",
    "glyphRef",
    "linearGradient",
    "radialGradient",
    "textPath"
  ].map((name) => [name.toLowerCase(), name])
);

// `elementNamespaceCode` results 0 to 2; other codes have no entry.
export const NATIVE_NAMESPACE_URIS: readonly (string | undefined)[] = [
  HTML_NAMESPACE,
  SVG_NAMESPACE,
  MATHML_NAMESPACE
];
const elementIsValueSymbol = Symbol.for("isValue");

/**
 * The DOM Standard's "validate and extract" for an element: the namespace
 * (null for ""), prefix and local name of `qualifiedName`, throwing
 * InvalidCharacterError for an invalid prefix or local name and
 * NamespaceError for a prefix the namespace does not allow.
 */
export function validateAndExtractElementName(
  namespace: string | null,
  qualifiedName: string,
  method: string
): { namespace: string | null; prefix: string | null; localName: string } {
  const normalizedNamespace = namespace === "" ? null : namespace;
  const [prefix, localName] = splitQualifiedName(qualifiedName);
  const fail = (name: "InvalidCharacterError" | "NamespaceError", detail: string) =>
    new DOMException(`Failed to execute '${method}' on 'Document': ${detail}`, name);
  if (prefix !== null && (prefix === "" || /[\t\n\f\r \0/>]/.test(prefix))) {
    throw fail("InvalidCharacterError", `The prefix '${prefix}' is not valid.`);
  }
  if (!isValidElementLocalName(localName)) {
    throw fail("InvalidCharacterError", `The qualified name '${qualifiedName}' is not valid.`);
  }
  if (prefix !== null && normalizedNamespace === null) {
    throw fail("NamespaceError", "A prefix requires a namespace.");
  }
  if (prefix === "xml" && normalizedNamespace !== XML_NAMESPACE) {
    throw fail("NamespaceError", "The 'xml' prefix requires the XML namespace.");
  }
  const xmlns = qualifiedName === "xmlns" || prefix === "xmlns";
  if (xmlns !== (normalizedNamespace === XMLNS_NAMESPACE)) {
    throw fail(
      "NamespaceError",
      xmlns
        ? "The 'xmlns' name or prefix requires the XMLNS namespace."
        : "The XMLNS namespace requires the 'xmlns' name or prefix."
    );
  }
  return { namespace: normalizedNamespace, prefix, localName };
}

/** Splits a qualified name into its prefix (null when unprefixed) and local name. */
export function splitQualifiedName(
  qualifiedName: string
): [prefix: string | null, localName: string] {
  const colon = qualifiedName.indexOf(":");
  return colon === -1
    ? [null, qualifiedName]
    : [qualifiedName.slice(0, colon), qualifiedName.slice(colon + 1)];
}

/** A name that is its own ASCII lowercase, so a node name lowercases back to it. */
export const LOWERCASE_ASCII_NAME = /^[a-z0-9-]+$/;

export function storeElementIsValue(element: Element, value: unknown): Element {
  if (value !== undefined) {
    Object.defineProperty(element, elementIsValueSymbol, {
      configurable: true,
      value: String(value)
    });
    element.ownerDocument?._native.setIsValue(element._nativeId, String(value));
  }
  return element;
}

/** Whether a selector may contain `:target`, which needs the indicated element synced first. */
export function selectorMayMatchTarget(selector: string): boolean {
  return selector.length >= 7 && /:target/i.test(selector);
}

export function selectorMayMatchTargetOrDirection(selector: string): boolean {
  return /:(?:target|dir\()/i.test(selector);
}

export function invalidSelectorError(
  method: string,
  receiverName: string,
  normalizedSelector: string
): DOMException {
  // Report the selector as written, before its unterminated parts were closed.
  const selector =
    normalizedSelector === lastClosedSelector.closed
      ? lastClosedSelector.written
      : normalizedSelector;
  return new DOMException(
    `Failed to execute '${method}' on '${receiverName}': '${selector}' is not a valid selector.`,
    "SyntaxError"
  );
}

/** The last selector whose unterminated parts were closed, for error messages. */
let lastClosedSelector = { closed: "", written: "" };

/**
 * Selectors as written, closed where they were unterminated, so a repeated selector is
 * looked up instead of scanned again. Bounded, since pages choose the strings.
 */
const closedSelectors = new Map<string, string>();
const CLOSED_SELECTOR_LIMIT = 1024;

export function normalizeSelectorForMethod(
  selector: unknown,
  method: string,
  receiverName: string | Element
): string {
  if (typeof selector === "string") {
    const known = closedSelectors.get(selector);
    if (known !== undefined) {
      if (known !== selector) {
        lastClosedSelector = { closed: known, written: selector };
      }
      return known;
    }
  }
  try {
    const written = normalizeSelectorInput(selector);
    const closed = closeUnterminatedSelector(written);
    if (closed !== written) {
      lastClosedSelector = { closed, written };
    }
    if (typeof selector === "string") {
      if (closedSelectors.size >= CLOSED_SELECTOR_LIMIT) {
        closedSelectors.clear();
      }
      closedSelectors.set(selector, closed);
    }
    return closed;
  } catch (error) {
    if (typeof receiverName !== "string") {
      receiverName = selectorReceiverName(receiverName);
    }
    if (error instanceof TypeError) {
      if (method === "matches" && typeof selector === "symbol") {
        throw new SyntaxError(error.message);
      }
      throw new TypeError(`Failed to execute '${method}' on '${receiverName}': ${error.message}`);
    }
    throw error;
  }
}

export function selectorReceiverName(element: Element): string {
  return element instanceof HTMLElement
    ? (htmlElementToStringTag(element.localName) ?? element.constructor.name)
    : element.constructor.name;
}

/** The root of `node`, following shadow roots out to their hosts. */
export function shadowIncludingRoot(node: Node): Node {
  let root = node.getRootNode();
  while (root instanceof ShadowRoot) {
    root = root.host.getRootNode();
  }
  return root;
}

/** Whether a doctype follows `child` among its siblings. */
export function doctypeFollows(child: Node): boolean {
  for (let next = child.nextSibling; next; next = next.nextSibling) {
    if (next.nodeType === Node.DOCUMENT_TYPE_NODE) {
      return true;
    }
  }
  return false;
}

/**
 * The childList record for taking `child` out of its current parent, which
 * inserting it elsewhere does first. Read before the move, queued after it.
 */
export function removalRecordForMove(child: Node): Parameters<typeof notifyMutation>[0] | null {
  const oldParent = child.parentNode;
  if (!oldParent) {
    return null;
  }
  return {
    type: "childList",
    target: oldParent,
    addedNodes: [],
    removedNodes: [child],
    attributeName: null,
    oldValue: null,
    previousSibling: child.previousSibling,
    nextSibling: child.nextSibling
  };
}

export function childListRecord(
  target: Node,
  addedNodes: readonly Node[],
  removedNodes: readonly Node[],
  previousSibling: Node | null,
  nextSibling: Node | null
): Parameters<typeof notifyMutation>[0] {
  return {
    type: "childList",
    target,
    addedNodes,
    removedNodes,
    attributeName: null,
    oldValue: null,
    previousSibling,
    nextSibling
  };
}

/**
 * Steps that follow every attribute change: ARIA element references, image requests, resize
 * observers and option selectedness.
 */
// Nonzero while a namespaced attribute changes (setAttributeNS and removeAttributeNS with a
// namespace), whose steps go through the null-namespace attribute of the same name.
let namespacedAttributeChanges = 0;

/** Runs `change`, a namespaced attribute's change, which isn't an `on*` handler's. */
export function withNamespacedAttributeChange<T>(change: () => T): T {
  namespacedAttributeChanges++;
  try {
    return change();
  } finally {
    namespacedAttributeChanges--;
  }
}

export function runAttributeChangeSteps(element: Element, name: string): void {
  if (name.length > 5 && name.charCodeAt(0) === 97 && name.startsWith("aria-")) {
    ariaReferenceAttributeChanged(element, name);
  }
  // An img's relevant mutations restart its image request (html/image-loading.ts).
  if (
    name === "src" ||
    name === "srcset" ||
    name === "sizes" ||
    name === "crossorigin" ||
    name === "referrerpolicy" ||
    name === "loading"
  ) {
    (element as { _imageSourceChanged?: (name: string) => void })._imageSourceChanged?.(name);
    if (name === "src" && element instanceof HTMLMediaElement) element._mediaSourceChanged();
  }
  if (
    name === "style" ||
    name === "hidden" ||
    name === "open" ||
    name === "class" ||
    name === "id"
  ) {
    notifyResizeObservers(element);
  }
  if (name === "width" || name === "height") {
    resetCanvasBitmap(element);
  }
  if (name === "selected" && element.localName === "option") {
    optionSelectedAttributeChanged(element);
  }
  if (
    namespacedAttributeChanges === 0 &&
    name.charCodeAt(0) === 111 &&
    name.charCodeAt(1) === 110
  ) {
    bodyEventHandlerAttributeChanged(element, name);
  }
}

export function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

// A number per document, in creation order of first comparison, which orders
// nodes of different documents in compareDocumentPosition().
const documentSerials = new WeakMap<Document, number>();
let nextDocumentSerial = 0;
export function documentSerial(document: Document): number {
  let serial = documentSerials.get(document);
  if (serial === undefined) {
    serial = nextDocumentSerial++;
    documentSerials.set(document, serial);
  }
  return serial;
}

// The arguments of append(), before() and the like are (Node or DOMString):
// anything but a node converts to a string.
export function nodesOrStrings(nodes: readonly unknown[]): NodeInput[] {
  return nodes.map((node) => (node instanceof Node ? node : String(node)));
}

// The element a node's namespace lookups start from: itself for an element,
// the document element, an attribute's element, or the parent element.
function namespaceLookupElement(node: Node | Attr): Element | null {
  if (node instanceof Attr) {
    return node.ownerElement;
  }
  switch (node.nodeType) {
    case 1:
      return node as Element;
    case 9:
      return (node as Document).documentElement;
    case 10:
    case 11:
      return null;
    default:
      return node.parentElement;
  }
}

// The DOM Standard's "locate a namespace".
function locateNamespace(node: Node | Attr, prefix: string | null): string | null {
  if (prefix === "xml") {
    return XML_NAMESPACE;
  }
  if (prefix === "xmlns") {
    return XMLNS_NAMESPACE;
  }
  for (let element = namespaceLookupElement(node); element; element = element.parentElement) {
    if (element.namespaceURI !== null && element.prefix === prefix) {
      return element.namespaceURI;
    }
    for (const attribute of element.attributes) {
      if (
        attribute.namespaceURI === XMLNS_NAMESPACE &&
        (prefix === null
          ? attribute.prefix === null && attribute.localName === "xmlns"
          : attribute.prefix === "xmlns" && attribute.localName === prefix)
      ) {
        return attribute.value === "" ? null : attribute.value;
      }
    }
  }
  return null;
}

export function lookupNamespaceURIFor(node: Node | Attr, prefix: string | null): string | null {
  const normalized =
    prefix === null || prefix === undefined || prefix === "" ? null : String(prefix);
  return locateNamespace(node, normalized);
}

export function isDefaultNamespaceOf(node: Node | Attr, namespace: string | null): boolean {
  const normalized =
    namespace === null || namespace === undefined || namespace === "" ? null : String(namespace);
  return locateNamespace(node, null) === normalized;
}

// The DOM Standard's "locate a namespace prefix", from the node's lookup element.
export function lookupNamespacePrefix(node: Node | Attr, namespace: string | null): string | null {
  if (namespace === null || namespace === undefined || namespace === "") {
    return null;
  }
  const value = String(namespace);
  for (let element = namespaceLookupElement(node); element; element = element.parentElement) {
    if (element.namespaceURI === value && element.prefix !== null) {
      return element.prefix;
    }
    for (const attribute of element.attributes) {
      if (attribute.prefix === "xmlns" && attribute.value === value) {
        return attribute.localName;
      }
    }
  }
  return null;
}

// Text, CDATA section, processing instruction and comment nodes.
export function isCharacterDataNodeType(nodeType: number): boolean {
  return nodeType === 3 || nodeType === 4 || nodeType === 7 || nodeType === 8;
}

// Replace data, the algorithm behind every CharacterData edit.
export function replaceCharacterData(
  node: Node,
  offset: number,
  count: number,
  data: string
): void {
  const value = node.nodeValue ?? "";
  const start = normalizeCharacterDataOffset(value, offset);
  const replaced = Math.min(normalizeCharacterDataCount(count), value.length - start);
  node._replaceData(
    `${value.slice(0, start)}${data}${value.slice(start + replaced)}`,
    start,
    replaced,
    data.length
  );
}
