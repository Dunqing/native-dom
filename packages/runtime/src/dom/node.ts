// Node: the tree, insertion and removal, and the members every node shares.
import { beginPrototypeSetup } from "../prototype-setup.js";
import {
  FLAG_IS_ACTIVATION_TAG,
  FLAG_NODE_TYPE_MASK,
  LINK_FIRST_CHILD,
  LINK_LAST_CHILD,
  LINK_NEXT_SIBLING,
  LINK_PARENT,
  LINK_PREVIOUS_SIBLING
} from "../tree-links.js";
import type { WrapperGroup } from "../wrapper-groups.js";
import { isShadowIncludingInclusiveAncestor } from "../dom-utils.js";
import {
  Attr,
  compareDocumentPositionWithAttributes,
  elementAttributeNodes
} from "../attribute-nodes.js";
import type { CustomElementRegistry } from "../custom-elements.js";
import { copyCloneState } from "../clone-state.js";
import { NativeNodeList } from "../collections.js";
import {
  notifyCustomElementDisconnected,
  notifyCustomElementReparented,
  queueCustomElementUpgradesInSubtree,
  customElementsBelow,
  enterCustomElementReactions,
  leaveCustomElementReactions,
  notifyCustomElementsDisconnected,
  runAsMove,
  upgradeCustomElementsInSubtree,
  withCustomElementReactions,
  wrapCustomElementCandidatesUnupgraded
} from "../custom-element-lifecycle.js";
import { customElementsDefined } from "../custom-element-definitions.js";
import {
  customElementSubtreeMayHaveCandidates,
  markCustomElementCandidateSubtree
} from "../custom-element-candidates.js";
import { adoptNodeIntoDocument } from "../document-node-helpers.js";
import { DOMException } from "../errors.js";
import { ACTIVATION_LOCAL_NAMES, addFormNamedProperties } from "../forms.js";
import { type Event, EventTarget } from "../events/event.js";
import { getAttributeOf } from "../attribute-access.js";
import { hasActiveElements, removeActive } from "../events/active-state.js";
import {
  blurRemovedFocus,
  blurRemovedFocusInChildren,
  textareaChildrenChanges,
  textareasChildrenChanged
} from "../html-interaction.js";
import type { NodeId } from "../node-id.js";
import { hasMutationObservers, notifyMutation } from "../mutation.js";
import { recordOperation, runtimeStats } from "../stats.js";
import {
  appendPendingElementInit,
  canDeferElementInit,
  flushPendingElementInit,
  insertBeforePendingElementInit,
  type PendingElementInit,
  setPendingElementTextContent
} from "../pending-element-init.js";
import {
  HTMLInputElement,
  HTMLMediaElement,
  HTMLSourceElement,
  HTMLStyleElement
} from "../index.js";
import {
  assignedSlotFor,
  childListRecord,
  doctypeFollows,
  documentSerial,
  ensurePreInsertionValidity,
  hierarchyRequestError,
  isCharacterDataNodeType,
  isDefaultNamespaceOf,
  lazyEventPaths,
  lookupNamespacePrefix,
  lookupNamespaceURIFor,
  type NodeInput,
  nodesOrStrings,
  ownDocument,
  removalRecordForMove,
  replaceCharacterData,
  requireArguments,
  requireNodeArgument,
  shadowIncludingRoot
} from "./node-helpers.js";
import { runOptInScripts } from "../html/script-running.js";
import type { DocumentType } from "./document-type.js";
import {
  CharacterData,
  Document,
  DocumentFragment,
  Element,
  HTMLElement,
  ShadowRoot,
  Text,
  Window
} from "../index.js";
import { NODE_DOCUMENT, NODE_ID, PENDING_INIT, LIFETIME_GROUP } from "../internal-symbols.js";

/** Removes a node from its parent, if any, without calling the page-visible remove(). */
export function removeNode(node: Node | null | undefined): void {
  node?.parentNode?._removeChild(node);
}

/** The node moveBefore() is moving: it keeps focus, and its iframes keep their frames. */
let nodeMovingWithFocus: Node | null = null;

/**
 * Chromium: inserting a node that is already in the document removes it first, so the focused
 * element loses focus (blur, then focusout) when it or an ancestor moves, except with
 * moveBefore(). Returns whether it did, since the listeners can change the tree.
 */
function blurMovedFocus(node: Node): boolean {
  if (node === nodeMovingWithFocus || node._parentId() === null) {
    return false;
  }
  // A moved active element stops being :active as a removed one does.
  removeActive(node);
  return node[NODE_DOCUMENT]._activeElementRaw() !== null && blurRemovedFocus(node);
}

function nodeTypeFromHashName(name: string): number {
  switch (name) {
    case "#text":
      return 3;
    case "#comment":
      return 8;
    case "#document":
      return 9;
    case "#document-type":
      return 10;
    case "#document-fragment":
      return 11;
    case "#cdata-section":
      return 4;
    default:
      return 1;
  }
}

// Node's hot insertion steps, set in its static block. They were private methods; these
// functions keep them private to this module and can still read Node's private members.
//
// Reason (t678 finding 1, t683 step b): every call of an instance private method first loads
// the class's brand from the receiver (BytecodeGenerator::BuildPrivateBrandCheck,
// src/interpreter/bytecode-generator.cc:5845 in V8 12.4, :6315 in 13.6, :6583 in 14.6), a
// keyed load with its own feedback slot. Each HTML interface is its own class, so on
// insertion paths that load sees more than 4 maps and goes megamorphic (V8 flag
// max_valid_polymorphic_map_count = 4, src/ic/ic.cc:688 in 12.4), which TurboFan lowers to a
// KeyedLoadIC_Megamorphic call (src/compiler/js-generic-lowering.cc:293 in 12.4). appendChild
// made five such checks, and read the parent's `NODE_DOCUMENT` up to six times, each also a
// megamorphic load; the functions below read it once and pass it on. Measurement:
// docs/design/performance.md, "Call hot node steps without brand checks".
let appendChildSteps: <T extends Node>(parent: Node, child: T, suppressObservers: boolean) => T;
let assertInsertable: (
  parent: Node,
  node: NodeInput,
  method: string,
  child?: Node | null,
  replaced?: Node | null
) => void;
let adoptForMutation: <T extends Node>(parent: Node, node: T) => T;
let finishInsertion: (
  parent: Node,
  child: Node,
  uncheckedRadios: NodeId[] | null,
  appendedPendingInit: boolean
) => Element[] | null;
let runInsertionSteps: (parent: Node, node: Node | null, steps: Element[] | null) => void;
let noteInsertedNode: (parent: Node, document: Document, node: Node) => Element[] | null;
let addInsertedFormNamedProperties: (parent: Node, document: Document, inserted: Node) => void;

export class Node extends EventTarget {
  static readonly ELEMENT_NODE = 1;
  static readonly ATTRIBUTE_NODE = 2;
  static readonly CDATA_SECTION_NODE = 4;
  static readonly ENTITY_REFERENCE_NODE = 5;
  static readonly ENTITY_NODE = 6;
  static readonly NOTATION_NODE = 12;
  static readonly PROCESSING_INSTRUCTION_NODE = 7;
  static readonly TEXT_NODE = 3;
  static readonly COMMENT_NODE = 8;
  static readonly DOCUMENT_NODE = 9;
  static readonly DOCUMENT_TYPE_NODE = 10;
  static readonly DOCUMENT_FRAGMENT_NODE = 11;
  static readonly DOCUMENT_POSITION_DISCONNECTED = 1;
  static readonly DOCUMENT_POSITION_PRECEDING = 2;
  static readonly DOCUMENT_POSITION_FOLLOWING = 4;
  static readonly DOCUMENT_POSITION_CONTAINS = 8;
  static readonly DOCUMENT_POSITION_CONTAINED_BY = 16;
  static readonly DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC = 32;

  declare readonly ELEMENT_NODE: typeof Node.ELEMENT_NODE;
  declare readonly PROCESSING_INSTRUCTION_NODE: typeof Node.PROCESSING_INSTRUCTION_NODE;
  declare readonly TEXT_NODE: typeof Node.TEXT_NODE;
  declare readonly COMMENT_NODE: typeof Node.COMMENT_NODE;
  declare readonly ATTRIBUTE_NODE: typeof Node.ATTRIBUTE_NODE;
  declare readonly CDATA_SECTION_NODE: typeof Node.CDATA_SECTION_NODE;
  declare readonly ENTITY_REFERENCE_NODE: typeof Node.ENTITY_REFERENCE_NODE;
  declare readonly ENTITY_NODE: typeof Node.ENTITY_NODE;
  declare readonly NOTATION_NODE: typeof Node.NOTATION_NODE;
  declare readonly DOCUMENT_NODE: typeof Node.DOCUMENT_NODE;
  declare readonly DOCUMENT_TYPE_NODE: typeof Node.DOCUMENT_TYPE_NODE;
  declare readonly DOCUMENT_FRAGMENT_NODE: typeof Node.DOCUMENT_FRAGMENT_NODE;
  declare readonly DOCUMENT_POSITION_DISCONNECTED: typeof Node.DOCUMENT_POSITION_DISCONNECTED;
  declare readonly DOCUMENT_POSITION_PRECEDING: typeof Node.DOCUMENT_POSITION_PRECEDING;
  declare readonly DOCUMENT_POSITION_FOLLOWING: typeof Node.DOCUMENT_POSITION_FOLLOWING;
  declare readonly DOCUMENT_POSITION_CONTAINS: typeof Node.DOCUMENT_POSITION_CONTAINS;
  declare readonly DOCUMENT_POSITION_CONTAINED_BY: typeof Node.DOCUMENT_POSITION_CONTAINED_BY;
  declare readonly DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: typeof Node.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC;

  protected readonly [NODE_DOCUMENT]: Document;
  protected readonly [NODE_ID]: NodeId;
  #nodeName: string | null;
  #nodeType: number;
  #childNodesList: NativeNodeList<Node> | null = null;
  /** Attributes and text an element without a parent hasn't sent to native-core yet. */
  [PENDING_INIT]: PendingElementInit | null = null;
  /** The group the document holds this wrapper's detached tree in (wrapper-groups.ts). */
  [LIFETIME_GROUP]: WrapperGroup | null = null;

  constructor(document: Document, id: NodeId, nodeName: string | null = null) {
    super();
    if (arguments.length === 0) {
      const window = (this as unknown as Record<symbol, unknown>)[Symbol.for("window")];
      if (!(window instanceof Window)) {
        throw new TypeError("Illegal constructor");
      }
      document = window.document;
      id = document.createDocumentFragment()._nativeId;
      nodeName = "";
    }
    this[NODE_DOCUMENT] = document === ownDocument ? (this as unknown as Document) : document;
    this[NODE_ID] = id;
    this.#nodeName = nodeName;
    this.#nodeType =
      nodeName === null
        ? 0
        : nodeName.charCodeAt(0) !== 35 /* "#" */
          ? 1
          : nodeTypeFromHashName(nodeName);
  }

  get nodeName(): string {
    this.#nodeName ??= this[NODE_DOCUMENT]._native.nodeName(this[NODE_ID]);
    return this.#nodeName;
  }

  /** The native store's name: an element's local name in uppercase, whatever its namespace. */
  get _nativeNodeName(): string {
    this.#nodeName ??= this[NODE_DOCUMENT]._native.nodeName(this[NODE_ID]);
    return this.#nodeName;
  }

  get nodeType(): number {
    let type = this.#nodeType;
    if (type === 0) {
      const name = this._nativeNodeName;
      type = name.charCodeAt(0) !== 35 /* "#" */ ? 1 : nodeTypeFromHashName(name);
      this.#nodeType = type;
    }
    return type;
  }

  get nodeValue(): string | null {
    return this[NODE_DOCUMENT]._native.nodeValue(this[NODE_ID]);
  }

  set nodeValue(value: string | null) {
    if (runtimeStats.enabled) {
      recordOperation("nodeValueSet");
    }
    // A nullable DOMString: null and undefined both mean the empty string here.
    const nextValue = value == null ? "" : String(value);
    this._replaceData(nextValue, 0, 0xffffffff, nextValue.length);
  }

  /**
   * Sets character data to `nextValue`, the result of replacing `count` code
   * units at `offset` with `added` code units; the native store moves live
   * range boundary points as replace data does.
   */
  _replaceData(nextValue: string, offset: number, count: number, added: number): void {
    if (this[NODE_DOCUMENT]._textareaSelectionSet) {
      const changes = textareaChildrenChanges(this.parentNode, null, null, false);
      if (changes !== null) {
        this.#replaceData(nextValue, offset, count, added);
        textareasChildrenChanged(changes);
        return;
      }
    }
    this.#replaceData(nextValue, offset, count, added);
  }

  #replaceData(nextValue: string, offset: number, count: number, added: number): void {
    if (!hasMutationObservers(this[NODE_DOCUMENT])) {
      this[NODE_DOCUMENT]._native.replaceNodeData(this[NODE_ID], nextValue, offset, count, added);
      if (isCharacterDataNodeType(this.nodeType)) {
        this[NODE_DOCUMENT]._bumpMutationVersion();
      }
      return;
    }

    const oldValue = this.nodeValue;
    this[NODE_DOCUMENT]._native.replaceNodeData(this[NODE_ID], nextValue, offset, count, added);
    if (isCharacterDataNodeType(this.nodeType)) {
      this[NODE_DOCUMENT]._bumpMutationVersion();
      notifyMutation({
        type: "characterData",
        target: this,
        addedNodes: [],
        removedNodes: [],
        attributeName: null,
        oldValue
      });
    }
  }

  get textContent(): string {
    const nodeType = this.nodeType;
    if (isCharacterDataNodeType(nodeType)) {
      return this.nodeValue ?? "";
    }
    if (nodeType === 9 || nodeType === 10) {
      return null as unknown as string;
    }
    const pendingInit = this[PENDING_INIT];
    if (pendingInit?.hasTextContent) {
      return pendingInit.textContent;
    }
    const document = this[NODE_DOCUMENT];
    const cached = document._cachedTextContent(this);
    if (cached !== undefined) {
      return cached;
    }
    const value = document._native.textContent(this[NODE_ID]);
    document._cacheTextContent(this, value);
    return value;
  }

  set textContent(value: string) {
    if (runtimeStats.enabled) {
      recordOperation("textContentSet");
    }
    if (customElementsDefined()) {
      withCustomElementReactions(() => this._setTextContent(value));
      return;
    }
    this._setTextContent(value);
  }

  /** The textContent setter's steps. */
  _setTextContent(value: string): void {
    // Documents and doctypes have no text content to set.
    const nodeType = this.nodeType;
    if (nodeType === 9 || nodeType === 10) {
      return;
    }
    // A nullable DOMString: null and undefined both mean the empty string here.
    const nextValue = value == null ? "" : String(value);
    if (isCharacterDataNodeType(nodeType)) {
      const changes = this[NODE_DOCUMENT]._textareaSelectionSet
        ? textareaChildrenChanges(this.parentNode, null, null, false)
        : null;
      const observed = hasMutationObservers(this[NODE_DOCUMENT]);
      const oldValue = observed ? this.nodeValue : null;
      this[NODE_DOCUMENT]._native.setNodeValue(this[NODE_ID], nextValue);
      this[NODE_DOCUMENT]._bumpMutationVersion();
      if (observed) {
        notifyMutation({
          type: "characterData",
          target: this,
          addedNodes: [],
          removedNodes: [],
          attributeName: null,
          oldValue
        });
      }
      if (changes !== null) {
        textareasChildrenChanged(changes);
      }
      return;
    }
    blurRemovedFocusInChildren(this);

    const hasObservers = hasMutationObservers(this[NODE_DOCUMENT]);
    if (hasObservers) {
      this.#replaceAllObserved(
        nextValue === "" ? null : this[NODE_DOCUMENT].createTextNode(nextValue)
      );
      return;
    }

    const hasCustomElements = this[NODE_DOCUMENT]._hasCustomElementDefinitions();
    if (canDeferElementInit(this, hasObservers, hasCustomElements)) {
      setPendingElementTextContent(this as unknown as Element, nextValue);
      this[NODE_DOCUMENT]._bumpMutationVersion();
      this[NODE_DOCUMENT]._cacheTextContent(this, nextValue);
      return;
    }

    flushPendingElementInit(this);
    const disconnected = this.#childrenToDisconnect();
    this[NODE_DOCUMENT]._native.setTextContent(this[NODE_ID], nextValue);
    this[NODE_DOCUMENT]._bumpMutationVersion();
    if (disconnected) {
      notifyCustomElementsDisconnected(disconnected);
    }
  }

  get ownerDocument(): Document | null {
    return this[NODE_DOCUMENT];
  }

  get baseURI(): string {
    return this[NODE_DOCUMENT].baseURI;
  }

  get parentNode(): Node | null {
    const document = this[NODE_DOCUMENT];
    const id = document._links.read(this[NODE_ID], LINK_PARENT);
    if (id === undefined) {
      const nativeId = document._native.parentNode(this[NODE_ID]);
      return nativeId == null ? null : document._wrap(nativeId);
    }
    return id === null ? null : document._wrap(id);
  }

  /**
   * A copy of the children, in order: what `[...childNodes]` gives without making the live
   * `childNodes` list. A list is a Proxy with a WeakMap entry (see performance.md), and
   * React sets `textContent` on every new element that has text, so with a MutationObserver
   * around, replacing children made one for each such element only to copy no children.
   */
  _childArray(): Node[] {
    flushPendingElementInit(this);
    const document = this[NODE_DOCUMENT];
    const ids =
      document._links.childIds(this[NODE_ID]) ?? document._native.childNodes(this[NODE_ID]);
    const children: Node[] = new Array(ids.length);
    for (let i = 0; i < ids.length; i++) {
      children[i] = document._wrap(ids[i]!);
    }
    return children;
  }

  /** The id of this node's parent, or null, without making its wrapper. */
  _parentId(): NodeId | null {
    const id = this[NODE_DOCUMENT]._links.read(this[NODE_ID], LINK_PARENT);
    return id === undefined ? (this[NODE_DOCUMENT]._native.parentNode(this[NODE_ID]) ?? null) : id;
  }

  /**
   * Whether this node has no parent and no children, from the tree-link mirror when it
   * answers. Element adds that it hosts no shadow root.
   */
  _isIsolated(): boolean {
    const links = this[NODE_DOCUMENT]._links;
    const id = this[NODE_ID];
    const isolated = links.isIsolated(id);
    if (isolated !== undefined) {
      return isolated;
    }
    const native = this[NODE_DOCUMENT]._native;
    return native.parentNode(id) == null && native.firstChild(id) == null;
  }

  get parentElement(): Element | null {
    const document = this[NODE_DOCUMENT];
    const id = document._links.parentElementId(this[NODE_ID]);
    if (id === null) {
      return null;
    }
    if (id !== undefined) {
      return document._wrap(id) as Element;
    }
    const parent = this.parentNode;
    return parent instanceof Element ? parent : null;
  }

  get isConnected(): boolean {
    const document = this[NODE_DOCUMENT];
    return (
      document._links.isConnected(this[NODE_ID]) ?? document._native.isConnected(this[NODE_ID])
    );
  }

  get firstChild(): Node | null {
    flushPendingElementInit(this);
    const document = this[NODE_DOCUMENT];
    const id = document._links.read(this[NODE_ID], LINK_FIRST_CHILD);
    if (id === undefined) {
      const nativeId = document._native.firstChild(this[NODE_ID]);
      return nativeId == null ? null : document._wrap(nativeId);
    }
    return id === null ? null : document._wrap(id);
  }

  get lastChild(): Node | null {
    flushPendingElementInit(this);
    const document = this[NODE_DOCUMENT];
    const id = document._links.read(this[NODE_ID], LINK_LAST_CHILD);
    if (id === undefined) {
      const nativeId = document._native.lastChild(this[NODE_ID]);
      return nativeId == null ? null : document._wrap(nativeId);
    }
    return id === null ? null : document._wrap(id);
  }

  get nextSibling(): Node | null {
    const document = this[NODE_DOCUMENT];
    const id = document._links.read(this[NODE_ID], LINK_NEXT_SIBLING);
    if (id === undefined) {
      const nativeId = document._native.nextSibling(this[NODE_ID]);
      return nativeId == null ? null : document._wrap(nativeId);
    }
    return id === null ? null : document._wrap(id);
  }

  get previousSibling(): Node | null {
    const document = this[NODE_DOCUMENT];
    const id = document._links.read(this[NODE_ID], LINK_PREVIOUS_SIBLING);
    if (id === undefined) {
      const nativeId = document._native.previousSibling(this[NODE_ID]);
      return nativeId == null ? null : document._wrap(nativeId);
    }
    return id === null ? null : document._wrap(id);
  }

  get previousElementSibling(): Element | null {
    const document = this[NODE_DOCUMENT];
    const id = document._links.previousElementSibling(this[NODE_ID]);
    if (id === undefined) {
      const nativeId = document._native.previousElementSibling(this[NODE_ID]);
      return nativeId == null ? null : (document._wrap(nativeId) as Element);
    }
    return id === null ? null : (document._wrap(id) as Element);
  }

  get nextElementSibling(): Element | null {
    const document = this[NODE_DOCUMENT];
    const id = document._links.nextElementSibling(this[NODE_ID]);
    if (id === undefined) {
      const nativeId = document._native.nextElementSibling(this[NODE_ID]);
      return nativeId == null ? null : (document._wrap(nativeId) as Element);
    }
    return id === null ? null : (document._wrap(id) as Element);
  }

  get childNodes(): NativeNodeList<Node> {
    flushPendingElementInit(this);
    this.#childNodesList ??= new NativeNodeList(
      this[NODE_DOCUMENT],
      () => {
        flushPendingElementInit(this);
        const document = this[NODE_DOCUMENT];
        return (
          document._links.childIds(this[NODE_ID]) ?? document._native.childNodes(this[NODE_ID])
        );
      },
      undefined,
      {
        namedItemMode: "none",
        treeOnly: true,
        owner: this,
        count: () => {
          flushPendingElementInit(this);
          return this[NODE_DOCUMENT]._links.childCount(this[NODE_ID]);
        }
      }
    );
    return this.#childNodesList;
  }

  hasChildNodes(): boolean {
    const pendingInit = this[PENDING_INIT];
    if (pendingInit?.hasTextContent) {
      return pendingInit.textContent !== "";
    }
    return this.firstChild !== null;
  }

  appendChild<T extends Node>(child: T): T {
    if (runtimeStats.enabled) {
      recordOperation("appendChild");
    }
    if (customElementsDefined()) {
      const level = enterCustomElementReactions();
      try {
        return this._appendChild(child);
      } finally {
        leaveCustomElementReactions(level);
      }
    }
    return this._appendChild(child);
  }

  /** appendChild() for internal insertions; see _insertBefore(). */
  _appendChild<T extends Node>(child: T, suppressObservers = false): T {
    if (this[NODE_DOCUMENT]._textareaSelectionSet) {
      const changes = textareaChildrenChanges(this, child, null, false);
      if (changes !== null) {
        const appended = appendChildSteps(this, child, suppressObservers);
        textareasChildrenChanged(changes);
        return appended;
      }
    }
    return appendChildSteps(this, child, suppressObservers);
  }

  append(...nodes: NodeInput[]): void {
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#append(nodes));
      return;
    }
    this.#append(nodes);
  }

  #append(nodes: NodeInput[]): void {
    nodes = nodesOrStrings(nodes);
    this.#assertAllInsertable(nodes, "append");
    if (this.#blurMovedFocusIn(nodes)) {
      this.#assertAllInsertable(nodes, "append");
    }
    flushPendingElementInit(this);
    if (
      !hasMutationObservers(this[NODE_DOCUMENT]) &&
      !this[NODE_DOCUMENT]._hasCustomElementDefinitions()
    ) {
      const children = this.#toMutationNodes(nodes);
      if (children && children.length > 0) {
        for (const child of children) {
          flushPendingElementInit(child);
        }
        const changes = this[NODE_DOCUMENT]._textareaSelectionSet
          ? textareaChildrenChanges(this, children, null, false)
          : null;
        // False when nothing moved, else true or the radios the insertion unchecks.
        const moved = this[NODE_DOCUMENT]._native.appendChildren(
          this[NODE_ID],
          children.map((node) => node._nativeId)
        );
        if (changes !== null) {
          textareasChildrenChanged(changes);
        }
        this.#finishBatchInsertion(children, moved);
        return;
      }
    }
    if (nodes.length > 1 && hasMutationObservers(this[NODE_DOCUMENT])) {
      // Several nodes go in through one fragment, so observers get one record for them all.
      this._appendChild(this.#convertNodesIntoNode(nodes));
      return;
    }
    for (const node of nodes) {
      this._appendChild(this.#toNode(node));
    }
  }

  /**
   * blurMovedFocus for the nodes append() and replaceChildren() move: their native path
   * skips _appendChild. Without :active elements it walks up once from the focused
   * element, if any, looking for a moved node, rather than once per node. Returns whether
   * a blur ran, since its listeners can change the tree.
   */
  #blurMovedFocusIn(nodes: readonly NodeInput[]): boolean {
    let blurred = false;
    if (hasActiveElements()) {
      for (const node of nodes) {
        if (node instanceof Node && blurMovedFocus(node)) blurred = true;
      }
      return blurred;
    }
    let document: Document | null = null;
    for (const node of nodes) {
      if (!(node instanceof Node) || node[NODE_DOCUMENT] === document) continue;
      document = node[NODE_DOCUMENT];
      for (let current: Node | null = document._activeElementRaw(); current;) {
        if (nodes.includes(current)) {
          if (blurMovedFocus(current)) blurred = true;
          break;
        }
        current = current instanceof ShadowRoot ? current.host : current.parentNode;
      }
    }
    return blurred;
  }

  prepend(...nodes: NodeInput[]): void {
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#prepend(nodes));
      return;
    }
    this.#prepend(nodes);
  }

  #prepend(nodes: NodeInput[]): void {
    nodes = nodesOrStrings(nodes);
    this.#assertAllInsertable(nodes, "prepend");
    if (nodes.length > 1 && hasMutationObservers(this[NODE_DOCUMENT])) {
      const node = this.#convertNodesIntoNode(nodes);
      this._insertBefore(node, this.firstChild);
      return;
    }
    // The DOM Standard converts the nodes into a fragment first, which takes them out of
    // this node, so they go before the first child that isn't one of them.
    let reference = this.firstChild;
    while (reference !== null && nodes.includes(reference)) {
      reference = reference.nextSibling;
    }
    for (const node of nodes) {
      this._insertBefore(this.#toNode(node), reference);
    }
  }

  /**
   * Moves `node` before `child` (or to the end) keeping its state: focus
   * stays, and custom elements get connectedMoveCallback rather than being
   * disconnected and connected. Both must share a shadow-including root.
   */
  moveBefore<T extends Node>(node: T, child: Node | null): void {
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to execute 'moveBefore' on '${this.constructor.name}': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    if (!(node instanceof Node) || (child !== null && !(child instanceof Node))) {
      throw new TypeError(
        `Failed to execute 'moveBefore' on '${this.constructor.name}': parameter ${node instanceof Node ? 2 : 1} is not of type 'Node'.`
      );
    }
    const fail = (message: string, name: string): never => {
      throw new DOMException(
        `Failed to execute 'moveBefore' on '${this.constructor.name}': ${message}`,
        name
      );
    };
    if (!(
      this instanceof Element ||
      this instanceof Document ||
      this instanceof DocumentFragment
    )) {
      fail("This node type does not support this method.", "HierarchyRequestError");
    }
    if (shadowIncludingRoot(node) !== shadowIncludingRoot(this)) {
      fail(
        "The node to be moved and the new parent must be in the same shadow-including root.",
        "HierarchyRequestError"
      );
    }
    if (isShadowIncludingInclusiveAncestor(node, this)) {
      fail("The new child element contains the parent.", "HierarchyRequestError");
    }
    if (child && child.parentNode !== this) {
      fail(
        "The node before which the new node is to be inserted is not a child of this node.",
        "NotFoundError"
      );
    }
    if (!(node instanceof Element || node instanceof CharacterData)) {
      fail("The node to be moved must be an element or character data.", "HierarchyRequestError");
    }
    if (this instanceof Document) {
      if (node instanceof Text) {
        fail(
          "Nodes of type '#text' may not be inserted inside nodes of type '#document'.",
          "HierarchyRequestError"
        );
      }
      if (
        node instanceof Element &&
        (this.documentElement !== null ||
          child?.nodeType === Node.DOCUMENT_TYPE_NODE ||
          (child !== null && doctypeFollows(child)))
      ) {
        fail("Only one element on document allowed.", "HierarchyRequestError");
      }
    }
    const reference = child === node ? node.nextSibling : child;
    const previousMove = nodeMovingWithFocus;
    nodeMovingWithFocus = node;
    try {
      runAsMove(node, () =>
        customElementsDefined()
          ? withCustomElementReactions(() => this._insertBefore(node, reference))
          : this._insertBefore(node, reference)
      );
    } finally {
      nodeMovingWithFocus = previousMove;
    }
  }

  insertBefore<T extends Node>(child: T, referenceNode: Node | null): T {
    if (runtimeStats.enabled) {
      recordOperation("insertBefore");
    }
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to execute 'insertBefore' on 'Node': 2 arguments required, but only 1 present."
      );
    }
    if (!(child instanceof Node)) {
      throw new TypeError(
        "Failed to execute 'insertBefore' on 'Node': parameter 1 is not of type 'Node'."
      );
    }
    // Web IDL converts an explicit undefined to null for the required Node? argument.
    referenceNode ??= null;
    if (referenceNode !== null && !(referenceNode instanceof Node)) {
      throw new TypeError(
        "Failed to execute 'insertBefore' on 'Node': parameter 2 is not of type 'Node'."
      );
    }
    if (customElementsDefined()) {
      const level = enterCustomElementReactions();
      try {
        return this._insertBefore(child, referenceNode);
      } finally {
        leaveCustomElementReactions(level);
      }
    }
    return this._insertBefore(child, referenceNode);
  }

  /**
   * The DOM Standard's "pre-insert" with insertBefore()'s checks. Internal
   * insertions (before(), replaceChild(), textContent, ranges, cloning and the
   * other algorithms) call this, and _appendChild(), instead of the public
   * methods, so a page that patches insertBefore() or appendChild() sees only
   * its own calls, as in Chromium.
   */
  _insertBefore<T extends Node>(
    child: T,
    referenceNode: Node | null,
    suppressObservers = false
  ): T {
    if (this[NODE_DOCUMENT]._textareaSelectionSet) {
      const changes = textareaChildrenChanges(this, child, null, false);
      if (changes !== null) {
        const inserted = this.#insertBefore(child, referenceNode, suppressObservers);
        textareasChildrenChanged(changes);
        return inserted;
      }
    }
    return this.#insertBefore(child, referenceNode, suppressObservers);
  }

  #insertBefore<T extends Node>(
    child: T,
    referenceNode: Node | null,
    suppressObservers: boolean
  ): T {
    assertInsertable(this, child, "insertBefore", referenceNode);
    if (blurMovedFocus(child)) {
      assertInsertable(this, child, "insertBefore", referenceNode);
    }
    flushPendingElementInit(this);
    const document = this[NODE_DOCUMENT];
    const adopted = child[NODE_DOCUMENT] !== document;
    if (adopted) {
      child = adoptForMutation(this, child);
    }
    if (referenceNode && adopted) {
      this.#assertSameDocument(referenceNode);
      const refParentId = document._links.read(
        (referenceNode as unknown as { [NODE_ID]: NodeId })[NODE_ID],
        LINK_PARENT
      );
      if (
        refParentId === undefined
          ? referenceNode.parentNode !== this
          : refParentId !== this[NODE_ID]
      ) {
        throw new DOMException(
          "Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.",
          "NotFoundError"
        );
      }
    }
    const hasObservers = hasMutationObservers(document);
    const hasCustomElements = document._mayRunCustomElementReactions();
    if (child instanceof DocumentFragment) {
      if (!hasObservers && !hasCustomElements) {
        const connected = this.isConnected;
        // Read the fragment's controls and children before the insertion empties it.
        const formInsertion = this[NODE_DOCUMENT]._formNamedPropertiesForInsertion(this[NODE_ID], [
          child._nativeId
        ]);
        const firstId = connected ? child.#childId(LINK_FIRST_CHILD) : null;
        const lastId = connected ? child.#childId(LINK_LAST_CHILD) : null;
        // False when nothing moved, else true or the radios the insertion unchecks.
        const moved = this[NODE_DOCUMENT]._native.insertDocumentFragment(
          this[NODE_ID],
          child._nativeId,
          referenceNode?._nativeId ?? null
        );
        if (moved !== false) {
          this[NODE_DOCUMENT]._bumpMutationVersion();
          const steps =
            firstId === null
              ? null
              : this[NODE_DOCUMENT]._noteInsertedNodes(this[NODE_ID], firstId, lastId);
          if (formInsertion) {
            addFormNamedProperties(formInsertion);
          }
          if (moved !== true) {
            this[NODE_DOCUMENT]._uncheckRadios(moved);
          }
          runInsertionSteps(this, null, steps);
        }
        return child;
      }
      if (hasObservers) {
        const previousSibling = referenceNode ? referenceNode.previousSibling : this.lastChild;
        const nodes = this.#insertFragmentChildren(child, referenceNode);
        if (!suppressObservers && nodes.length > 0) {
          notifyMutation(childListRecord(this, nodes, [], previousSibling, referenceNode));
        }
        return child;
      }
      for (
        let next = fragmentChildToInsert(child, this, this[NODE_DOCUMENT]);
        next !== null;
        next = fragmentChildToInsert(child, this, this[NODE_DOCUMENT])
      ) {
        this._insertBefore(next, referenceNode);
      }
      return child;
    }
    if (!hasObservers && !hasCustomElements) {
      let uncheckedRadios: NodeId[] | null = null;
      const insertedPendingInit = insertBeforePendingElementInit(this, child, referenceNode);
      if (!insertedPendingInit) {
        flushPendingElementInit(child);
        uncheckedRadios = document._native.insertBefore(
          this[NODE_ID],
          (child as unknown as { [NODE_ID]: NodeId })[NODE_ID],
          referenceNode ? (referenceNode as unknown as { [NODE_ID]: NodeId })[NODE_ID] : null
        );
      }
      runInsertionSteps(
        this,
        child,
        finishInsertion(this, child, uncheckedRadios, insertedPendingInit)
      );
      return child;
    }
    flushPendingElementInit(child);
    const oldParent = hasCustomElements ? child.parentNode : null;
    const wasConnected = hasCustomElements && child.isConnected;
    const removal = hasObservers && !suppressObservers ? removalRecordForMove(child) : null;
    const uncheckedRadios = this[NODE_DOCUMENT]._native.insertBefore(
      this[NODE_ID],
      child._nativeId,
      referenceNode?._nativeId ?? null
    );
    const steps = finishInsertion(this, child, uncheckedRadios, false);
    if (hasCustomElements) {
      notifyCustomElementReparented(child, oldParent, wasConnected);
    }
    if (hasObservers && !suppressObservers) {
      if (removal) {
        notifyMutation(removal);
      }
      notifyMutation(
        childListRecord(
          this,
          [child],
          [],
          child.previousSibling,
          // insertBefore(x, x) inserts before x's next sibling.
          referenceNode === child ? child.nextSibling : (referenceNode ?? null)
        )
      );
    }
    runInsertionSteps(this, child, steps);
    return child;
  }

  removeChild<T extends Node>(child: T): T {
    if (runtimeStats.enabled) {
      recordOperation("removeChild");
    }
    if (!(child instanceof Node)) {
      throw new TypeError(
        "Failed to execute 'removeChild' on 'Node': parameter 1 is not of type 'Node'."
      );
    }
    // A blur or focusout listener may have moved the child already.
    let removed = false;
    if (child.parentNode === this) {
      if (customElementsDefined()) {
        const level = enterCustomElementReactions();
        try {
          removed = this._removeChild(child);
        } finally {
          leaveCustomElementReactions(level);
        }
      } else {
        removed = this._removeChild(child);
      }
    }
    if (!removed) {
      throw new DOMException(
        "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.",
        "NotFoundError"
      );
    }
    return child;
  }

  /**
   * The DOM Standard's "remove" algorithm for a child of this node. remove(),
   * replaceChild(), textContent, innerHTML, ranges and the other internal
   * removals call this instead of removeChild(), so a page that patches
   * removeChild() sees only its own calls, as in Chromium. Returns false when a
   * blur or focusout listener moved the child out of this node first.
   * `suppressObservers` is the DOM Standard's suppress observers flag: the
   * caller queues one record for the whole replacement.
   */
  _removeChild(child: Node, suppressObservers = false): boolean {
    if (this[NODE_DOCUMENT]._textareaSelectionSet) {
      const changes = textareaChildrenChanges(this, null, null, false);
      if (changes !== null) {
        const removed = this.#removeChild(child, suppressObservers);
        textareasChildrenChanged(changes);
        return removed;
      }
    }
    return this.#removeChild(child, suppressObservers);
  }

  #removeChild(child: Node, suppressObservers: boolean): boolean {
    flushPendingElementInit(this);
    flushPendingElementInit(child);
    if (this[NODE_DOCUMENT]._hasDirtyStyles()) {
      this[NODE_DOCUMENT]._flushDirtyStyles();
    }
    this.#assertSameDocument(child);
    blurRemovedFocus(child);
    if (child.parentNode !== this) {
      return false;
    }
    const hasCustomElements = this[NODE_DOCUMENT]._mayRunCustomElementReactions();
    const wasConnected = hasCustomElements && child.isConnected;
    const observed = !suppressObservers && hasMutationObservers(this[NODE_DOCUMENT]);
    const previousSibling = observed ? child.previousSibling : null;
    const nextSibling = observed ? child.nextSibling : null;
    this[NODE_DOCUMENT]._native.removeChild(this[NODE_ID], child._nativeId);
    this[NODE_DOCUMENT]._bumpMutationVersion();
    if (wasConnected) {
      notifyCustomElementDisconnected(child);
    }
    if (observed) {
      notifyMutation(childListRecord(this, [], [child], previousSibling, nextSibling));
    }
    return true;
  }

  replaceChild<T extends Node>(newChild: Node, oldChild: T): T {
    if (runtimeStats.enabled) {
      recordOperation("replaceChild");
    }
    if (arguments.length < 2) {
      requireArguments(arguments.length, 2, "replaceChild", "Node");
    }
    if (customElementsDefined()) {
      return withCustomElementReactions(() => this._replaceChild(newChild, oldChild));
    }
    return this._replaceChild(newChild, oldChild);
  }

  /** replaceChild() for internal replacements; see _insertBefore(). */
  _replaceChild<T extends Node>(newChild: Node, oldChild: T): T {
    if (this[NODE_DOCUMENT]._textareaSelectionSet) {
      const changes = textareaChildrenChanges(this, newChild, oldChild, false);
      if (changes !== null) {
        const replaced = this.#replaceChild(newChild, oldChild);
        textareasChildrenChanged(changes);
        return replaced;
      }
    }
    return this.#replaceChild(newChild, oldChild);
  }

  #replaceChild<T extends Node>(newChild: Node, oldChild: T): T {
    assertInsertable(this, newChild, "replaceChild", oldChild, oldChild);
    // The focused element loses focus when it, or an ancestor, is replaced or moved here.
    if (newChild !== oldChild) {
      if (oldChild instanceof Node) removeActive(oldChild);
      if (blurMovedFocus(newChild) || (oldChild instanceof Node && blurRemovedFocus(oldChild))) {
        assertInsertable(this, newChild, "replaceChild", oldChild, oldChild);
      }
    }
    flushPendingElementInit(this);
    flushPendingElementInit(oldChild);
    newChild = adoptForMutation(this, newChild);
    this.#assertSameDocument(oldChild);
    if (newChild === oldChild) {
      // The DOM Standard (and Chromium) still remove and reinsert the node, so live
      // ranges and mutation observers see both steps; the reference child is its next sibling.
      const next = oldChild.nextSibling;
      this._removeChild(oldChild);
      this._insertBefore(oldChild, next);
      return oldChild;
    }
    flushPendingElementInit(newChild);
    if (newChild instanceof Element && newChild._hasDirtyStyle()) {
      newChild._flushDirtyStyle();
    }
    if (this[NODE_DOCUMENT]._hasDirtyStyles()) {
      this[NODE_DOCUMENT]._flushDirtyStyles();
    }
    if (hasMutationObservers(this[NODE_DOCUMENT])) {
      this.#replaceChildObserved(newChild, oldChild);
      return oldChild;
    }
    if (newChild instanceof DocumentFragment) {
      // The DOM Standard removes the old child before it inserts, which live ranges and
      // NodeIterators observe (a fragment may also hold a document's replacement document
      // element, which it accepts only once the old one is gone).
      const next = oldChild.nextSibling;
      this._removeChild(oldChild);
      this._insertBefore(newChild, next);
      return oldChild;
    }
    const hasCustomElements =
      this[NODE_DOCUMENT]._mayRunCustomElementReactions() ||
      newChild[NODE_DOCUMENT]._mayRunCustomElementReactions();
    const oldWasConnected = hasCustomElements && oldChild.isConnected;
    const newOldParent = hasCustomElements ? newChild.parentNode : null;
    const newWasConnected = hasCustomElements && newChild.isConnected;
    const uncheckedRadios = this[NODE_DOCUMENT]._native.replaceChild(
      this[NODE_ID],
      newChild._nativeId,
      oldChild._nativeId
    );
    const steps = finishInsertion(this, newChild, uncheckedRadios, false);
    if (oldWasConnected) {
      notifyCustomElementDisconnected(oldChild);
    }
    if (hasCustomElements) {
      notifyCustomElementReparented(newChild, newOldParent, newWasConnected);
    }
    runInsertionSteps(this, newChild, steps);
    return oldChild;
  }

  /**
   * The DOM Standard's "replace" under observers: `newChild` leaves its old
   * parent (that record comes first), `oldChild` goes, and one record holds
   * both, with `oldChild`'s siblings, as in Chromium.
   */
  #replaceChildObserved(newChild: Node, oldChild: Node): void {
    let reference = oldChild.nextSibling;
    if (reference === newChild) {
      reference = newChild.nextSibling;
    }
    let previousSibling = oldChild.previousSibling;
    if (previousSibling === newChild) {
      previousSibling = newChild.previousSibling;
    }
    // Read before oldChild goes: newChild leaves its parent first.
    const removal = removalRecordForMove(newChild);
    const removed = this._removeChild(oldChild, true);
    const addedNodes = this.#insertSuppressed(newChild, reference, removal);
    notifyMutation(
      childListRecord(this, addedNodes, removed ? [oldChild] : [], previousSibling, reference)
    );
  }

  /**
   * The DOM Standard's "replace all" under observers: this node's children go
   * and `node` (a fragment's children, or none) comes in, with one record for
   * both and null siblings, as in Chromium.
   */
  #replaceAllObserved(node: Node | null): void {
    if (node) {
      node = adoptForMutation(this, node);
    }
    const removedNodes = this._childArray();
    for (const child of removedNodes) {
      this._removeChild(child, true);
    }
    const addedNodes =
      node === null ? [] : this.#insertSuppressed(node, null, removalRecordForMove(node));
    if (addedNodes.length > 0 || removedNodes.length > 0) {
      notifyMutation(childListRecord(this, addedNodes, removedNodes, null, null));
    }
  }

  /**
   * The DOM Standard's insert with the suppress observers flag, for callers
   * that queue one record themselves. A node other than a fragment leaves its
   * old parent first, with `removal`, the record its caller read for that.
   * Returns the inserted nodes.
   */
  #insertSuppressed(
    node: Node,
    reference: Node | null,
    removal: Parameters<typeof notifyMutation>[0] | null
  ): Node[] {
    if (node instanceof DocumentFragment) {
      return this.#insertFragmentChildren(node, reference);
    }
    if (removal) {
      notifyMutation(removal);
    }
    if (reference) {
      this._insertBefore(node, reference, true);
    } else {
      this._appendChild(node, true);
    }
    return [node];
  }

  /**
   * Moves `fragment`'s children before `reference` (or to the end) under
   * observers. The fragment gets its one removal record; the insertions queue
   * none, since the caller queues one record for all of them. Returns the moved
   * nodes.
   */
  #insertFragmentChildren(fragment: DocumentFragment, reference: Node | null): Node[] {
    const nodes = this.isConnected
      ? withoutCustomElementConstruction(this[NODE_DOCUMENT], () => Array.from(fragment.childNodes))
      : Array.from(fragment.childNodes);
    if (nodes.length === 0) {
      return nodes;
    }
    notifyMutation(childListRecord(fragment, [], nodes, null, null));
    for (const node of nodes) {
      // A connected callback may have taken a later node out already.
      if (node.parentNode !== fragment) {
        continue;
      }
      if (reference) {
        this._insertBefore(node, reference, true);
      } else {
        this._appendChild(node, true);
      }
    }
    return nodes;
  }

  replaceChildren(...nodes: NodeInput[]): void {
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#replaceChildren(nodes));
      return;
    }
    this.#replaceChildren(nodes);
  }

  #replaceChildren(nodes: NodeInput[]): void {
    nodes = nodesOrStrings(nodes);
    if (this[NODE_DOCUMENT]._textareaSelectionSet) {
      const changes = textareaChildrenChanges(this, nodes, null, true);
      if (changes !== null) {
        this.#replaceAllChildren(nodes);
        textareasChildrenChanged(changes);
        return;
      }
    }
    this.#replaceAllChildren(nodes);
  }

  #replaceAllChildren(nodes: NodeInput[]): void {
    if (runtimeStats.enabled) {
      recordOperation("replaceChildren");
    }
    this.#assertAllInsertable(nodes, "replaceChildren");
    // Chromium takes the nodes out before it removes the children.
    if (this.#blurMovedFocusIn(nodes)) {
      this.#assertAllInsertable(nodes, "replaceChildren");
    }
    flushPendingElementInit(this);
    blurRemovedFocusInChildren(this);
    const hasObservers = hasMutationObservers(this[NODE_DOCUMENT]);
    const hasCustomElements = this[NODE_DOCUMENT]._mayRunCustomElementReactions();
    if (!hasObservers && !hasCustomElements) {
      const children = this.#toMutationNodes(nodes);
      if (children) {
        for (const child of children) {
          flushPendingElementInit(child);
        }
        // False when nothing moved, else true or the radios the insertion unchecks.
        const moved = this[NODE_DOCUMENT]._native.replaceChildren(
          this[NODE_ID],
          children.map((node) => node._nativeId)
        );
        this.#finishBatchInsertion(children, moved);
        return;
      }
    }
    if (hasObservers) {
      this.#replaceAllObserved(nodes.length === 0 ? null : this.#convertNodesIntoNode(nodes));
      return;
    }

    const disconnected = this.#childrenToDisconnect();
    this[NODE_DOCUMENT]._native.clearChildren(this[NODE_ID]);
    this[NODE_DOCUMENT]._bumpMutationVersion();
    if (disconnected) {
      notifyCustomElementsDisconnected(disconnected);
    }
    this.#append(nodes);
  }

  /**
   * The custom elements a replace-all without observers (textContent, replaceChildren())
   * is about to disconnect: each runs disconnectedCallback after the removal, as
   * `_removeChild` does. Null when there is nothing to notify, the common case, without
   * wrapping the children: the store lists the candidates.
   */
  #childrenToDisconnect(): Element[] | null {
    const document = this[NODE_DOCUMENT];
    if (!document._mayRunCustomElementReactions() || !this.isConnected) {
      return null;
    }
    const elements = customElementsBelow(this);
    return elements.length === 0 ? null : elements;
  }

  cloneNode(subtree = false): Node {
    // IDL boolean: cloneNode(1) and cloneNode("") convert, as in browsers.
    return this._cloneInto(this[NODE_DOCUMENT], Boolean(subtree), true);
  }

  /**
   * The DOM Standard's clone of this node into `document`: cloneNode() and importNode().
   * The store copies the tree, in one native call across documents too; the clone steps
   * then copy what only wrappers keep, for wrapped source nodes alone. `cloneNode` says
   * whether a copy made in template contents stays un-upgraded, as cloneNode()'s does.
   */
  _cloneInto(
    document: Document,
    deep: boolean,
    cloneNode: boolean,
    fallback?: CustomElementRegistry
  ): Node {
    flushPendingElementInit(this);
    const source = this[NODE_DOCUMENT];
    if (this instanceof Element && this._hasDirtyStyle()) {
      this._flushDirtyStyle();
    }
    if (source._hasDirtyStyles()) {
      source._flushDirtyStyles();
    }
    let cloneId: NodeId;
    // Source and copy ids of the wrapped source nodes, after the copy's id, across documents.
    let pairs: readonly NodeId[] | null = null;
    if (document === source) {
      cloneId = source._native.cloneNode(this[NODE_ID], deep);
      source._copyClonedElementNames(this[NODE_ID], cloneId, deep);
    } else {
      const allPairs = source._hasRecordedElementNames();
      const imported = document._native.importNodeFrom(
        source._native,
        this[NODE_ID],
        deep,
        false,
        allPairs
      );
      cloneId = imported[0];
      if (allPairs) {
        document._copyImportedElementNames(source, imported);
      }
      pairs = imported;
    }
    // The copy's custom elements are created un-upgraded, then upgraded by
    // clone's upgrade reactions before cloneNode() returns.
    document._customElementConstructionSuppressed++;
    let clone: Node;
    try {
      clone = document._wrapNewTree(cloneId);
      copyCloneState(this, clone, deep, pairs, cloneNode ? null : fallback);
    } finally {
      document._customElementConstructionSuppressed--;
    }
    if (deep && customElementSubtreeMayHaveCandidates(this)) {
      markCustomElementCandidateSubtree(clone);
    }
    if (!document._hasCustomElementDefinitions()) {
      return clone;
    }
    if (cloneNode && source._native.isInTemplateContents(this[NODE_ID])) {
      // A copy made in template contents belongs to its inert document, which has no
      // registry: its elements stay un-upgraded until inserted where one applies, as in
      // Chromium (the store keeps template contents in the main document; design note in
      // docs/design/custom-elements.md). importNode() copies into its own document.
      wrapCustomElementCandidatesUnupgraded(clone);
      return clone;
    }
    withCustomElementReactions(() => upgradeCustomElementsInSubtree(clone));
    return document._wrap(cloneId);
  }

  contains(other: Node | null): boolean {
    if (!(other instanceof Node)) {
      requireArguments(arguments.length, 1, "contains", "Node");
      requireNodeArgument(other, "contains", "Node");
      return false;
    }
    if (other[NODE_DOCUMENT] !== this[NODE_DOCUMENT]) {
      return false;
    }
    return this[NODE_DOCUMENT]._contains(this[NODE_ID], other._nativeId);
  }

  getRootNode(options?: { composed?: boolean }): Node {
    if (options != null && typeof options !== "object" && typeof options !== "function") {
      throw new TypeError(
        "Failed to execute 'getRootNode' on 'Node': The provided value is not of type 'GetRootNodeOptions'."
      );
    }
    // WebIDL dictionary conversion runs before reading receiver state (a `composed` getter
    // can adopt `this` into another document) and is read once even on shadow fallback.
    const composed = Boolean(options?.composed);
    const document = this[NODE_DOCUMENT];
    const id = this[NODE_ID];
    const mirroredRoot = document._links.rootNodeId(id, composed);
    if (mirroredRoot !== undefined) {
      if (mirroredRoot === id) {
        return this as Node;
      }
      if (mirroredRoot === document[NODE_ID]) {
        return document;
      }
      return document._wrap(mirroredRoot) as Node;
    }
    // One native call per shadow root finds the root, instead of a wrapper per ancestor.
    let current: Node = this;
    while (true) {
      const currentDoc = current[NODE_DOCUMENT];
      const currentId = current[NODE_ID];
      const rootId = currentDoc._native.rootNode(currentId);
      current = rootId === currentId ? current : (currentDoc._wrap(rootId) as Node);
      if (composed && current instanceof ShadowRoot) {
        current = current.host;
        continue;
      }
      return current;
    }
  }

  isSameNode(other: Node | null): boolean {
    return this === other;
  }

  isEqualNode(other: Node | null): boolean {
    if (!(other instanceof Node)) {
      requireArguments(arguments.length, 1, "isEqualNode", "Node");
      requireNodeArgument(other, "isEqualNode", "Node");
      return false;
    }
    if (this.nodeType !== other.nodeType) {
      return false;
    }
    // The DOM standard's "equals": each node type compares its own fields.
    switch (this.nodeType) {
      case Node.DOCUMENT_TYPE_NODE: {
        const doctype = this as unknown as DocumentType;
        const otherDoctype = other as unknown as DocumentType;
        if (
          doctype.name !== otherDoctype.name ||
          doctype.publicId !== otherDoctype.publicId ||
          doctype.systemId !== otherDoctype.systemId
        ) {
          return false;
        }
        break;
      }
      case Node.ELEMENT_NODE: {
        const element = this as unknown as Element;
        const otherElement = other as unknown as Element;
        if (
          element.namespaceURI !== otherElement.namespaceURI ||
          element.prefix !== otherElement.prefix ||
          element.localName !== otherElement.localName
        ) {
          return false;
        }
        // Without stored Attr records every attribute is in no namespace, so names and
        // values are enough, and reading `attributes` would create the records.
        if (!elementAttributeNodes.has(element) && !elementAttributeNodes.has(otherElement)) {
          const names = element.getAttributeNames();
          if (names.length !== otherElement.getAttributeNames().length) {
            return false;
          }
          for (const name of names) {
            if (getAttributeOf(element, name) !== getAttributeOf(otherElement, name)) {
              return false;
            }
          }
          break;
        }
        const attributes = element.attributes;
        const otherAttributes = otherElement.attributes;
        if (attributes.length !== otherAttributes.length) {
          return false;
        }
        for (let index = 0; index < attributes.length; index++) {
          const attribute = attributes[index]!;
          const match = otherElement.getAttributeNodeNS(
            attribute.namespaceURI,
            attribute.localName
          );
          if (!match || match.value !== attribute.value) {
            return false;
          }
        }
        break;
      }
      case Node.PROCESSING_INSTRUCTION_NODE:
        if (
          (this as unknown as { target: string }).target !==
            (other as unknown as { target: string }).target ||
          this.nodeValue !== other.nodeValue
        ) {
          return false;
        }
        break;
      case Node.TEXT_NODE:
      case Node.CDATA_SECTION_NODE:
      case Node.COMMENT_NODE:
        if (this.nodeValue !== other.nodeValue) {
          return false;
        }
        break;
    }

    let child = this.firstChild;
    let otherChild = other.firstChild;
    while (child && otherChild) {
      if (!child.isEqualNode(otherChild)) {
        return false;
      }
      child = child.nextSibling;
      otherChild = otherChild.nextSibling;
    }
    return child === null && otherChild === null;
  }

  lookupPrefix(namespace: string | null): string | null {
    return lookupNamespacePrefix(this, namespace);
  }

  lookupNamespaceURI(prefix: string | null): string | null {
    return lookupNamespaceURIFor(this, prefix);
  }

  isDefaultNamespace(namespace: string | null): boolean {
    return isDefaultNamespaceOf(this, namespace);
  }

  compareDocumentPosition(other: Node): number {
    if (this === other) {
      return 0;
    }
    if (other instanceof Attr) {
      return compareDocumentPositionWithAttributes(this as unknown as Element, other);
    }
    if (other[NODE_DOCUMENT] !== this[NODE_DOCUMENT]) {
      // Nodes of different documents are in different trees, ordered by
      // document so that comparing the other way gives the opposite answer.
      return (
        Node.DOCUMENT_POSITION_DISCONNECTED |
        (documentSerial(this[NODE_DOCUMENT]) < documentSerial(other[NODE_DOCUMENT])
          ? Node.DOCUMENT_POSITION_FOLLOWING
          : Node.DOCUMENT_POSITION_PRECEDING) |
        Node.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC
      );
    }
    return this[NODE_DOCUMENT]._compareDocumentPosition(this[NODE_ID], other._nativeId);
  }

  normalize(): void {
    if (runtimeStats.enabled) {
      recordOperation("normalize");
    }
    // Once a textarea's selection is set, the steps below also run the children changed
    // steps of any clean textarea in the subtree (a merge resets the selection's direction).
    if (!hasMutationObservers(this[NODE_DOCUMENT]) && !this[NODE_DOCUMENT]._textareaSelectionSet) {
      if (this[NODE_DOCUMENT]._native.normalizeSubtree(this[NODE_ID])) {
        this[NODE_DOCUMENT]._bumpMutationVersion();
      }
      return;
    }

    // Text by text, so observers see its records in order. Chromium's order
    // (Text::MergeNextSiblingNodesIfPossible): each following text node's data is appended
    // and that node removed before the next, and an empty one is only removed; the DOM
    // Standard replaces the data once, then removes them all. Chromium-specific.
    let child = this.firstChild;
    while (child) {
      if (child.nodeType !== Node.TEXT_NODE) {
        child.normalize();
        child = child.nextSibling;
        continue;
      }
      const length = (child.nodeValue ?? "").length;
      if (length === 0) {
        const next = child.nextSibling;
        this._removeChild(child);
        child = next;
        continue;
      }
      let mergedLength = length;
      let sibling = child.nextSibling;
      while (sibling?.nodeType === Node.TEXT_NODE) {
        const data = sibling.nodeValue ?? "";
        if (data !== "") {
          replaceCharacterData(child, mergedLength, 0, data);
        }
        this[NODE_DOCUMENT]._native.mergeTextRanges(
          child._nativeId,
          sibling._nativeId,
          mergedLength
        );
        mergedLength += data.length;
        const next: Node | null = sibling.nextSibling;
        this._removeChild(sibling);
        sibling = next;
      }
      child = sibling;
    }
  }

  remove(): void {
    const parent = this.parentNode;
    if (parent === null) {
      return;
    }
    if (customElementsDefined()) {
      const level = enterCustomElementReactions();
      try {
        parent._removeChild(this);
      } finally {
        leaveCustomElementReactions(level);
      }
      return;
    }
    parent._removeChild(this);
  }

  // before(), after() and replaceWith() insert next to the first sibling that
  // is not among the nodes, as the DOM Standard has it, so passing the
  // context node's own siblings works.
  before(...nodes: NodeInput[]): void {
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#before(nodes));
      return;
    }
    this.#before(nodes);
  }

  #before(nodes: NodeInput[]): void {
    const only = nodes.length === 1 ? nodes[0] : undefined;
    if (only instanceof Node) {
      // One node, the common case: its viable previous sibling is this node's previous
      // sibling unless that is the node itself, so it goes right before this node. Compare
      // ids rather than wrap the sibling.
      const parent = this.parentNode;
      if (!parent) {
        return;
      }
      const document = this[NODE_DOCUMENT];
      let previousId = document._links.read(this[NODE_ID], LINK_PREVIOUS_SIBLING);
      if (previousId === undefined) {
        previousId = document._native.previousSibling(this[NODE_ID]);
      }
      if (previousId !== only._nativeId) {
        assertInsertable(parent, only, "before");
        parent._insertBefore(only, this);
        return;
      }
    }
    nodes = nodesOrStrings(nodes);
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    parent.#assertAllInsertable(nodes, "before");
    let previous = this.previousSibling;
    while (previous && nodes.includes(previous)) {
      previous = previous.previousSibling;
    }
    const node = parent.#convertNodesIntoNode(nodes);
    parent._insertBefore(node, previous ? previous.nextSibling : parent.firstChild);
  }

  after(...nodes: NodeInput[]): void {
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#after(nodes));
      return;
    }
    this.#after(nodes);
  }

  #after(nodes: NodeInput[]): void {
    nodes = nodesOrStrings(nodes);
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    parent.#assertAllInsertable(nodes, "after");
    const next = this.#viableNextSibling(nodes);
    parent._insertBefore(parent.#convertNodesIntoNode(nodes), next);
  }

  replaceWith(...nodes: NodeInput[]): void {
    if (customElementsDefined()) {
      withCustomElementReactions(() => this.#replaceWith(nodes));
      return;
    }
    this.#replaceWith(nodes);
  }

  #replaceWith(nodes: NodeInput[]): void {
    nodes = nodesOrStrings(nodes);
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    // Checked as a replacement of this node, so a document's element or doctype can be
    // replaced by another (the replace-child checks of the DOM Standard).
    parent.#assertAllInsertable(nodes, "replaceWith", this);
    const next = this.#viableNextSibling(nodes);
    const node = parent.#convertNodesIntoNode(nodes);
    if (this.parentNode === parent) {
      parent._replaceChild(node, this);
    } else {
      parent._insertBefore(node, next);
    }
  }

  #viableNextSibling(nodes: readonly NodeInput[]): Node | null {
    let next = this.nextSibling;
    while (next && nodes.includes(next)) {
      next = next.nextSibling;
    }
    return next;
  }

  // The DOM Standard's "convert nodes into a node": one node as is, several
  // in a fragment, strings as Text nodes.
  #convertNodesIntoNode(nodes: readonly NodeInput[]): Node {
    if (nodes.length === 1) {
      return this.#toNode(nodes[0]!);
    }
    const fragment = this[NODE_DOCUMENT].createDocumentFragment();
    for (const node of nodes) {
      fragment._appendChild(this.#toNode(node));
    }
    return fragment;
  }

  /**
   * The event path from this node to its root, then the window when the root is a document
   * shown in it.
   *
   * An ancestor without a wrapper cannot have listeners or handler properties, so while no
   * `on*` attribute or custom element could change that, it is left as a null entry and
   * created only if `_resolveEventPathEntry` finds it needed.
   */
  _eventPath(event?: Event): (EventTarget | null)[] {
    const document = this[NODE_DOCUMENT];
    // Without a shadow root in the document a composed event's path is the same, so it
    // shares the cache and the native walk.
    const canUseCache = !event?.composed || !document._hasShadowRoots();
    const cached = canUseCache ? document._cachedEventPath(this) : undefined;
    if (cached !== undefined) {
      const lazyPath = lazyEventPaths.get(cached);
      if (lazyPath !== undefined) {
        // This dispatch's listeners may free the skipped ancestors otherwise.
        lazyPath.document._links.pinBriefly(lazyPath.ids);
      }
      return cached;
    }
    // The native ancestor walk does not know slots, so documents with shadow
    // trees take the walk below, which follows each slottable to its slot.
    if (canUseCache && !document._hasShadowRoots()) {
      try {
        // The parent links are in the tree-link mirror; the native walk answers when it can't.
        const ids =
          document._links.ancestorIds(this[NODE_ID]) ??
          document._native.ancestorPathIds(this[NODE_ID]);
        const lastIndex = ids.length - 1;
        const skipUnwrapped =
          lastIndex > 1 &&
          !document._hasCustomElementDefinitions() &&
          !document._mayHaveEventHandlerAttribute(null);
        const path: (EventTarget | null)[] = [this];
        let skipped = false;
        for (let index = 1; index <= lastIndex; index++) {
          const id = ids[index];
          if (skipUnwrapped && index < lastIndex) {
            const wrapper = document._existingWrapper(id) ?? null;
            skipped ||= wrapper === null;
            path.push(wrapper);
          } else {
            path.push(document._wrap(id));
          }
        }
        if (skipped) {
          // Wrapped later, after listeners may have removed and freed them otherwise. Only
          // dispatches resolve them, and the path is reused only while the tree is unchanged,
          // when nothing in it can be freed: pinned per dispatch, not while the path lives,
          // which a dispatched event or a held path array can keep for long.
          document._links.pinBriefly(ids);
          lazyEventPaths.set(path, { document, ids });
        }
        if (path[lastIndex] === document && document._isShownInWindow()) {
          path.push(document._associatedWindow);
        }
        document._cacheEventPath(this, path);
        return path;
      } catch {
        // Fall back to the JS walk for detached or otherwise unusual native states.
      }
    }
    const path: EventTarget[] = [this];
    const root = this.getRootNode();
    let current: Node = this;
    while (true) {
      // An assigned slottable's parent in the event path is its slot.
      let next: Node | null = assignedSlotFor(current, false) ?? current.parentNode;
      if (!next && current instanceof ShadowRoot) {
        // A shadow root ends the path of an event that is not composed only
        // when the target is in its tree, not when the event came through a
        // slot from the host's light DOM.
        if (!event?.composed && current === root) {
          break;
        }
        next = current.host;
      }
      if (!next) {
        break;
      }
      path.push(next);
      current = next;
    }
    if (current === document && document._isShownInWindow()) {
      path.push(document._associatedWindow);
    }
    if (canUseCache) {
      document._cacheEventPath(this, path);
    }
    return path;
  }

  /**
   * The target at `path[index]` for a path from `_eventPath`, wrapping a skipped ancestor when
   * it is needed: always if `force`, otherwise once it has a wrapper or could have a handler.
   * Returns null for a skipped ancestor that still cannot observe the event.
   */
  _resolveEventPathEntry(
    path: (EventTarget | null)[],
    index: number,
    force: boolean
  ): EventTarget | null {
    const entry = path[index];
    if (entry) {
      return entry;
    }
    const lazyPath = lazyEventPaths.get(path);
    const id = lazyPath?.ids[index];
    if (!lazyPath || id === undefined) {
      return null;
    }
    const { document } = lazyPath;
    const wrapper =
      document._existingWrapper(id) ??
      (force ||
      document._hasCustomElementDefinitions() ||
      document._mayHaveEventHandlerAttribute(null)
        ? document._wrap(id)
        : null);
    if (wrapper) {
      path[index] = wrapper;
    }
    return wrapper;
  }

  /**
   * `path[index]` for a path from `_eventPath`, as `_resolveEventPathEntry` without `force`
   * gives it, or wrapped when it is an element whose local name, in any letter case, is in
   * `localNames`. Reads a skipped ancestor's name without wrapping it.
   */
  _resolveEventPathEntryNamed(
    path: (EventTarget | null)[],
    index: number,
    localNames: ReadonlySet<string>
  ): EventTarget | null {
    const wrapper = this._resolveEventPathEntry(path, index, false);
    if (wrapper !== null) {
      return wrapper;
    }
    const lazyPath = lazyEventPaths.get(path);
    const id = lazyPath?.ids[index];
    if (lazyPath === undefined || id === undefined) {
      return null;
    }
    const flags = lazyPath.document._links.flags(id);
    if (flags !== undefined) {
      if (localNames === ACTIVATION_LOCAL_NAMES) {
        return (flags & FLAG_IS_ACTIVATION_TAG) !== 0
          ? this._resolveEventPathEntry(path, index, true)
          : null;
      }
      if ((flags & FLAG_NODE_TYPE_MASK) !== 1) {
        return null;
      }
    }
    const name = lazyPath.document._native.nodeName(id);
    return localNames.has(name.toLowerCase())
      ? this._resolveEventPathEntry(path, index, true)
      : null;
  }

  _eventPathMayCrossShadowRoots(): boolean {
    return this[NODE_DOCUMENT]._hasShadowRoots();
  }

  get _nativeId(): NodeId {
    return this[NODE_ID];
  }

  #assertSameDocument(node: Node): void {
    if (node[NODE_DOCUMENT] !== this[NODE_DOCUMENT]) {
      throw new Error("Cross-document node mutations are not implemented");
    }
  }

  #assertAllInsertable(
    nodes: readonly NodeInput[],
    method: string,
    replaced: Node | null = null
  ): void {
    if (nodes.length === 1) {
      assertInsertable(this, nodes[0], method, replaced, replaced);
      return;
    }
    try {
      this.#assertFragmentInsertable(nodes, method, replaced);
    } catch (error) {
      // The nodes leave their parents before the insertion is checked, so a failed
      // one still removed them, with the removal's reactions (disconnectedCallback)
      // and records. The DOM Standard moves them into a fragment; Chromium
      // (ConvertNodeUnionsIntoNodes) removes them and leaves them parentless.
      for (const node of nodes) {
        const parent = node instanceof Node ? node.parentNode : null;
        if (parent !== null) {
          parent._removeChild(node as Node);
        }
      }
      throw error;
    }
  }

  #assertFragmentInsertable(
    nodes: readonly NodeInput[],
    method: string,
    replaced: Node | null
  ): void {
    // Several nodes are inserted as one fragment, which a document accepts
    // only with at most one element and no text.
    for (const node of nodes) {
      assertInsertable(this, node, method, replaced, replaced);
    }
    if (this instanceof Document) {
      const elements = nodes.filter((node) => node instanceof Element).length;
      const documentElement = this.documentElement;
      if (
        elements > 1 ||
        nodes.some((node) => typeof node === "string" || node instanceof Text) ||
        (elements === 1 && documentElement && documentElement !== replaced)
      ) {
        throw hierarchyRequestError(
          method,
          "Only one element and no text can be children of a document."
        );
      }
    }
  }

  #addInsertedFormNamedPropertiesForAll(inserted: readonly Node[]): void {
    if (this[NODE_DOCUMENT]._hasFormWrappers()) {
      this[NODE_DOCUMENT]._addFormNamedPropertiesForInsertion(
        this[NODE_ID],
        inserted.map((node) => node._nativeId)
      );
    }
  }

  /**
   * The steps after a native call moved `children` here, which returned false when nothing
   * moved, else true or the radios the insertion unchecks.
   */
  #finishBatchInsertion(children: readonly Node[], moved: boolean | NodeId[]): void {
    if (moved === false) {
      return;
    }
    const document = this[NODE_DOCUMENT];
    document._bumpMutationVersion();
    let steps: Element[] | null = null;
    for (const child of children) {
      const childSteps = noteInsertedNode(this, document, child);
      if (childSteps !== null) {
        steps = steps === null ? childSteps : steps.concat(childSteps);
      }
    }
    this.#addInsertedFormNamedPropertiesForAll(children);
    if (moved !== true) {
      document._uncheckRadios(moved);
    }
    runInsertionSteps(this, null, steps);
  }

  /**
   * After an append that applied the child's pending init: a checked radio in the child's
   * subtree unchecks its group. A childless element other than an input has none, and the
   * tree-link mirror tells without a napi call; React sets an element's attributes after
   * appending its children, so the child may have a subtree.
   */
  #uncheckRadiosForInitAppend(child: Node): void {
    const document = this[NODE_DOCUMENT];
    if (!document._mayHaveCheckedElements()) {
      return;
    }
    if (
      child instanceof HTMLInputElement ||
      document._links.read(child[NODE_ID], LINK_FIRST_CHILD) !== null
    ) {
      this.#uncheckRadiosForInsertedNode(child);
    }
  }

  /** Unchecks the radios an inserted checked radio takes out of their group. */
  #uncheckRadiosForInsertedNode(inserted: Node): void {
    this[NODE_DOCUMENT]._uncheckRadiosForInsertion(
      this[NODE_ID],
      inserted._nativeId,
      inserted._nativeId
    );
  }

  /** This node's first or last child (`slot`), from the link mirror when it has the node. */
  #childId(slot: typeof LINK_FIRST_CHILD | typeof LINK_LAST_CHILD): NodeId | null {
    const document = this[NODE_DOCUMENT];
    const linked = document._links.read(this[NODE_ID], slot);
    if (linked !== undefined) {
      return linked;
    }
    return (
      (slot === LINK_FIRST_CHILD
        ? document._native.firstChild(this[NODE_ID])
        : document._native.lastChild(this[NODE_ID])) ?? null
    );
  }

  #toNode(node: NodeInput): Node {
    if (typeof node !== "string") {
      return node;
    }
    const text = this[NODE_DOCUMENT].createTextNode(node);
    // It is inserted here next: a tree the document holds weakly takes it now.
    if (this[LIFETIME_GROUP] !== null) {
      this[NODE_DOCUMENT]._keepTreesForInsertion(this, text);
    }
    return text;
  }

  #toMutationNodes(nodes: NodeInput[]): Node[] | null {
    const children: Node[] = [];
    for (const node of nodes) {
      const child = adoptForMutation(this, this.#toNode(node));
      if (child instanceof DocumentFragment) {
        return null;
      }
      children.push(child);
    }
    return children;
  }

  #rethrowAppendMutationError(child: Node, error: unknown): never {
    const childCanContain =
      child.nodeType === Node.ELEMENT_NODE ||
      child.nodeType === Node.DOCUMENT_FRAGMENT_NODE ||
      child.nodeType === Node.DOCUMENT_NODE;
    if (childCanContain && child.contains(this)) {
      throw new DOMException(
        "Failed to execute 'appendChild' on 'Node': The new node is a parent of the node to insert to.",
        "HierarchyRequestError"
      );
    }
    throw error;
  }

  // The hot insertion steps, as functions rather than private methods: no brand check per
  // call (see appendChildSteps above the class).
  static {
    appendChildSteps = function <T extends Node>(
      parent: Node,
      child: T,
      suppressObservers: boolean
    ): T {
      assertInsertable(parent, child, "appendChild");
      if (blurMovedFocus(child)) {
        assertInsertable(parent, child, "appendChild");
      }
      flushPendingElementInit(parent);
      child = adoptForMutation(parent, child);
      // One load of the parent's document for the whole call: these loads are megamorphic
      // across element classes and TurboFan can't merge repeated ones (Node static block).
      const document = parent[NODE_DOCUMENT];
      const childMayHaveCustomElementCandidates = customElementSubtreeMayHaveCandidates(child);
      const hasObservers = hasMutationObservers(document);
      const hasCustomElements =
        document._mayRunCustomElementReactions() ||
        child[NODE_DOCUMENT]._mayRunCustomElementReactions();
      if (child instanceof DocumentFragment) {
        if (!hasObservers && !hasCustomElements) {
          const connected = parent.isConnected;
          // Read the fragment's controls and children before the insertion empties it.
          const formInsertion = document._formNamedPropertiesForInsertion(parent[NODE_ID], [
            child._nativeId
          ]);
          const firstId = connected ? child.#childId(LINK_FIRST_CHILD) : null;
          const lastId = connected ? child.#childId(LINK_LAST_CHILD) : null;
          // False when nothing moved, else true or the radios the insertion unchecks.
          let moved: boolean | NodeId[] = false;
          try {
            moved = document._native.appendDocumentFragment(parent[NODE_ID], child._nativeId);
          } catch (error) {
            parent.#rethrowAppendMutationError(child, error);
          }
          if (moved !== false) {
            document._bumpMutationVersion();
            const steps =
              firstId === null
                ? null
                : document._noteInsertedNodes(parent[NODE_ID], firstId, lastId);
            if (formInsertion) {
              addFormNamedProperties(formInsertion);
            }
            if (moved !== true) {
              document._uncheckRadios(moved);
            }
            if (childMayHaveCustomElementCandidates) {
              markCustomElementCandidateSubtree(parent);
              queueCustomElementUpgradesInSubtree(parent);
            }
            runInsertionSteps(parent, null, steps);
          }
          return child;
        }
        if (hasObservers) {
          const previousSibling = parent.lastChild;
          const nodes = parent.#insertFragmentChildren(child, null);
          if (!suppressObservers && nodes.length > 0) {
            notifyMutation(childListRecord(parent, nodes, [], previousSibling, null));
          }
          return child;
        }
        for (
          let next = fragmentChildToInsert(child, parent, document);
          next !== null;
          next = fragmentChildToInsert(child, parent, document)
        ) {
          parent._appendChild(next);
        }
        return child;
      }
      if (!hasObservers && !hasCustomElements) {
        let appendedPendingInit = false;
        let uncheckedRadios: NodeId[] | null = null;
        try {
          appendedPendingInit = appendPendingElementInit(parent, child, document);
          if (!appendedPendingInit) {
            flushPendingElementInit(child);
            uncheckedRadios = document._native.appendChild(parent[NODE_ID], child._nativeId);
          }
        } catch (error) {
          parent.#rethrowAppendMutationError(child, error);
        }
        const steps = finishInsertion(parent, child, uncheckedRadios, appendedPendingInit);
        if (childMayHaveCustomElementCandidates) {
          markCustomElementCandidateSubtree(parent);
        }
        if (
          childMayHaveCustomElementCandidates ||
          (!appendedPendingInit &&
            (!(child instanceof HTMLElement) || child.localName.includes("-")))
        ) {
          queueCustomElementUpgradesInSubtree(child);
        }
        runInsertionSteps(parent, child, steps);
        return child;
      }
      // A child that deferred its init while observers were active (it had no parent, so
      // none could see it) still takes it in the append's native call.
      const withPendingInit = !hasCustomElements && child[PENDING_INIT] !== null;
      if (!withPendingInit) {
        flushPendingElementInit(child);
      }
      const oldParent = hasCustomElements ? child.parentNode : null;
      const wasConnected = hasCustomElements && child.isConnected;
      const removal = hasObservers && !suppressObservers ? removalRecordForMove(child) : null;
      let uncheckedRadios: NodeId[] | null = null;
      let appendedPendingInit = false;
      try {
        if (withPendingInit && appendPendingElementInit(parent, child, document)) {
          appendedPendingInit = true;
        } else {
          flushPendingElementInit(child);
          uncheckedRadios = document._native.appendChild(parent[NODE_ID], child._nativeId);
        }
      } catch (error) {
        parent.#rethrowAppendMutationError(child, error);
      }
      const steps = finishInsertion(parent, child, uncheckedRadios, appendedPendingInit);
      if (hasCustomElements) {
        notifyCustomElementReparented(child, oldParent, wasConnected);
      }
      if (childMayHaveCustomElementCandidates) {
        markCustomElementCandidateSubtree(parent);
      }
      if (hasObservers && !suppressObservers) {
        if (removal) {
          notifyMutation(removal);
        }
        notifyMutation(childListRecord(parent, [child], [], child.previousSibling, null));
      }
      queueCustomElementUpgradesInSubtree(child);
      runInsertionSteps(parent, child, steps);
      return child;
    };

    /**
     * Rejects a document as a node to insert under this node, as pre-insertion validity requires.
     * Callers check before adopting the node or moving any node, so a rejected call changes nothing.
     */
    assertInsertable = function (
      parent: Node,
      node: NodeInput,
      method: string,
      child: Node | null = null,
      replaced: Node | null = null
    ): void {
      ensurePreInsertionValidity(parent, node, child, method, replaced);
      // An inserted node's tree and the parent's become one, with one state (wrapper-groups.ts).
      if (
        parent[LIFETIME_GROUP] !== null ||
        (typeof node !== "string" && (node as Node)[LIFETIME_GROUP] !== null)
      ) {
        parent[NODE_DOCUMENT]._keepTreesForInsertion(
          parent,
          typeof node === "string" ? null : (node as Node)
        );
      }
    };

    adoptForMutation = function <T extends Node>(parent: Node, node: T): T {
      const targetDocument = parent[NODE_DOCUMENT];
      if (!targetDocument || node[NODE_DOCUMENT] === targetDocument) {
        return node;
      }
      return adoptNodeIntoDocument(targetDocument, node);
    };

    /**
     * The steps after a native call inserted `child` here: named properties, and the radios
     * a checked radio in it unchecks, which the call returned or, when `appendedPendingInit`,
     * the child's applied init holds. Returns the elements whose own insertion steps the
     * caller runs with `runInsertionSteps` once its bookkeeping is done.
     */
    finishInsertion = function (
      parent: Node,
      child: Node,
      uncheckedRadios: NodeId[] | null,
      appendedPendingInit: boolean
    ): Element[] | null {
      // One load of the parent's document, passed on to the helpers (Node static block).
      const document = parent[NODE_DOCUMENT];
      document._bumpMutationVersion();
      const steps = noteInsertedNode(parent, document, child);
      addInsertedFormNamedProperties(parent, document, child);
      if (appendedPendingInit) {
        parent.#uncheckRadiosForInitAppend(child);
      } else if (uncheckedRadios !== null) {
        document._uncheckRadios(uncheckedRadios);
      }
      return steps;
    };

    /** No insertion work, including script evaluation, without elements with steps.
     * A batch has no single moved node. */
    runInsertionSteps = function (parent: Node, node: Node | null, steps: Element[] | null): void {
      if (steps === null) {
        return;
      }
      const document = parent[NODE_DOCUMENT];
      document._runInsertionSteps(steps, node !== null && node === nodeMovingWithFocus);
      runOptInScripts(parent, document, steps);
    };

    /**
     * The first insertion steps for `node`, just inserted here, over its subtree: the window's
     * named properties (Document's `_noteInsertedNodes`), and the load a style element fires
     * for new text. Returns the elements whose own steps `runInsertionSteps` runs.
     */
    noteInsertedNode = function (parent: Node, document: Document, node: Node): Element[] | null {
      if (!(node instanceof Element)) {
        // Text inserted into a style element updates its sheet, which fires load.
        if (parent instanceof HTMLStyleElement) {
          parent._queueLoadEvent((node as CharacterData).data ?? "");
        }
        return null;
      }
      if (node instanceof HTMLSourceElement && parent instanceof HTMLMediaElement) {
        parent._mediaSourceChanged(node);
      }
      // Frameworks build detached subtrees bottom-up before inserting the root, so the link
      // mirror answers most insertions without a native call. Otherwise one native call, which
      // also asks whether the parent is connected and returns null, allocating nothing, for the
      // many insertions with no ids, forms or elements with insertion steps.
      const parentId = parent[NODE_ID];
      if (document._links.isConnected(parentId) === false) {
        return null;
      }
      return document._noteInsertedNodes(parentId, node._nativeId, node._nativeId);
    };

    /** Installs named properties on the wrapped forms above this node for inserted controls. */
    addInsertedFormNamedProperties = function (
      parent: Node,
      document: Document,
      inserted: Node
    ): void {
      if (inserted instanceof Element && document._hasFormWrappers()) {
        document._addFormNamedPropertiesForInsertion(parent[NODE_ID], [inserted._nativeId]);
      }
    };
  }
}

Object.defineProperties(Node.prototype, {
  ELEMENT_NODE: { value: Node.ELEMENT_NODE },
  ATTRIBUTE_NODE: { value: Node.ATTRIBUTE_NODE },
  TEXT_NODE: { value: Node.TEXT_NODE },
  CDATA_SECTION_NODE: { value: Node.CDATA_SECTION_NODE },
  ENTITY_REFERENCE_NODE: { value: Node.ENTITY_REFERENCE_NODE },
  ENTITY_NODE: { value: Node.ENTITY_NODE },
  PROCESSING_INSTRUCTION_NODE: { value: Node.PROCESSING_INSTRUCTION_NODE },
  NOTATION_NODE: { value: Node.NOTATION_NODE },
  COMMENT_NODE: { value: Node.COMMENT_NODE },
  DOCUMENT_NODE: { value: Node.DOCUMENT_NODE },
  DOCUMENT_TYPE_NODE: { value: Node.DOCUMENT_TYPE_NODE },
  DOCUMENT_FRAGMENT_NODE: { value: Node.DOCUMENT_FRAGMENT_NODE },
  DOCUMENT_POSITION_DISCONNECTED: { value: Node.DOCUMENT_POSITION_DISCONNECTED },
  DOCUMENT_POSITION_PRECEDING: { value: Node.DOCUMENT_POSITION_PRECEDING },
  DOCUMENT_POSITION_FOLLOWING: { value: Node.DOCUMENT_POSITION_FOLLOWING },
  DOCUMENT_POSITION_CONTAINS: { value: Node.DOCUMENT_POSITION_CONTAINS },
  DOCUMENT_POSITION_CONTAINED_BY: { value: Node.DOCUMENT_POSITION_CONTAINED_BY },
  DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: {
    value: Node.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC
  }
});

/**
 * Runs `read` with first wraps creating un-upgraded elements: elements the parser made for
 * markup going into a connected tree (insertAdjacentHTML(), a parsed fragment) are then
 * upgraded by insertion's reactions, as Chromium upgrades what its fragment parser creates,
 * instead of being constructed in the fragment when first wrapped.
 */
function withoutCustomElementConstruction<T>(document: Document, read: () => T): T {
  document._customElementConstructionSuppressed++;
  try {
    return read();
  } finally {
    document._customElementConstructionSuppressed--;
  }
}

/** The next child of `fragment` to insert into `parent` one by one. */
function fragmentChildToInsert(fragment: Node, parent: Node, document: Document): Node | null {
  return parent.isConnected
    ? withoutCustomElementConstruction(document, () => fragment.firstChild)
    : fragment.firstChild;
}

/**
 * Takes the members of one of the DOM's mixins off Node.prototype: Node keeps their
 * implementations (they use its private steps), and each interface that includes the mixin
 * gets them from `installNodeMixins`, so `'append' in text` and `node.remove` are as in
 * Chromium.
 */
function takeNodeMembers(names: readonly string[]): PropertyDescriptorMap {
  const members: PropertyDescriptorMap = {};
  for (const name of names) {
    members[name] = Object.getOwnPropertyDescriptor(Node.prototype, name)!;
    delete (Node.prototype as unknown as Record<string, unknown>)[name];
  }
  return members;
}

/** ParentNode: Document, DocumentFragment and Element. */
export const parentNodeMembers = takeNodeMembers([
  "append",
  "prepend",
  "replaceChildren",
  "moveBefore"
]);
/** ChildNode: Element, CharacterData and DocumentType. */
export const childNodeMembers = takeNodeMembers(["before", "after", "replaceWith", "remove"]);
/** NonDocumentTypeChildNode: Element and CharacterData. */
export const nonDocumentTypeChildNodeMembers = takeNodeMembers([
  "previousElementSibling",
  "nextElementSibling"
]);

/** Gives `prototype` the mixins' members it doesn't define itself. */
export function installNodeMixins(prototype: object, ...mixins: PropertyDescriptorMap[]): void {
  beginPrototypeSetup(prototype);
  for (const members of mixins) {
    for (const [name, descriptor] of Object.entries(members)) {
      if (!Object.prototype.hasOwnProperty.call(prototype, name)) {
        Object.defineProperty(prototype, name, descriptor);
      }
    }
  }
}

/**
 * Node's textContent accessor, for subclasses that extend it. They call it directly rather
 * than through `super`, whose lookup TurboFan specializes on the map of the shared prototype
 * it starts at (HTMLElement.prototype for an HTML element): see setElementDispatchSteps in
 * events/event.ts.
 */
export const nodeTextContent = Object.getOwnPropertyDescriptor(Node.prototype, "textContent")!;
