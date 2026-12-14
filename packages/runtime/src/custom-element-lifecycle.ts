import { storeElementIsValue } from "./dom/node-helpers.js";
import { getAttributeOf } from "./attribute-access.js";
import { DOMException } from "./errors.js";
import {
  customElementDefinitionOf,
  setCustomElementDefinition
} from "./custom-element-definitions.js";
import type {
  CustomElementConstructor,
  CustomElementDefinition,
  CustomElementRegistry
} from "./custom-elements.js";
import { elementIsValueSymbol, elementShadowRootSymbol } from "./element-symbols.js";
import {
  DocumentFragment,
  Element,
  HTMLElement,
  HTMLTemplateElement,
  Node,
  ShadowRoot,
  type Document
} from "./index.js";
import type { NodeId } from "./node-id.js";
import { customElementSubtreeMayHaveCandidates } from "./custom-element-candidates.js";
import { reportException } from "./events/event.js";
import { isDisabledFormElement, resyncUpgradedFormNamedProperties } from "./forms.js";
import { isFormAssociatedCustomElement } from "./element-internals.js";
import { documentOf } from "./internal-symbols.js";

interface CustomElementConstruction {
  readonly document: Document;
  readonly id: NodeId;
  readonly nodeName: string;
  readonly definition: CustomElementDefinition;
  /**
   * Whether this upgrades an existing element. Creating an autonomous custom
   * element runs the constructor as `new` would, without the construction stack.
   */
  readonly upgrade: boolean;
  /** The construction stack's AlreadyConstructed marker: super() already ran. */
  element: HTMLElement | null;
  /** The element an upgrade constructs: super() returns it, with the definition's prototype. */
  readonly previous: HTMLElement | null;
}

/**
 * How an element's custom element constructor runs: "upgrade" for an existing
 * element, "create" for createElement(), which checks and returns what the
 * constructor returned, and "wrap" for a parsed element getting its wrapper.
 */
export type CustomElementConstructionKind = "upgrade" | "create" | "wrap";

let customElementConstruction: CustomElementConstruction | null = null;

export function currentCustomElementConstruction(): CustomElementConstruction | null {
  return customElementConstruction;
}

function constructCustomElement(
  document: Document,
  id: NodeId,
  nodeName: string,
  definition: CustomElementDefinition,
  kind: CustomElementConstructionKind = "wrap",
  previous: HTMLElement | null = null
): HTMLElement {
  const previousConstruction = customElementConstruction;
  const construction: CustomElementConstruction = {
    document,
    id,
    nodeName,
    definition,
    // A customized built-in is created by upgrading the built-in element.
    upgrade: kind === "upgrade" || definition.extends !== undefined,
    element: null,
    previous
  };
  customElementConstruction = construction;
  // The constructor runs before super() stores the wrapper, and may remove the element.
  document._links.pinBriefly([id]);
  const restoreChain = previous ? skipNativeConstructors(definition.constructor, previous) : null;
  // The constructor is script run as a reaction: its own DOM calls run their reactions,
  // not the operation's that wrapped a parsed element and so ran it.
  enterReactionBarrier();
  try {
    const result: unknown = new definition.constructor();
    if (construction.upgrade) {
      if (construction.element === null || result !== construction.element) {
        throw new TypeError(
          `The constructor of custom element "${definition.name}" did not return the element being constructed.`
        );
      }
    } else if (kind === "create") {
      checkCreatedCustomElement(result, document, definition);
      // createElement() returns what the constructor returned.
      if (result !== construction.element) {
        return result;
      }
    }
    const element = construction.element ?? (result as HTMLElement);
    document._storeWrapper(id, element);
    setCustomElementDefinition(element, definition);
    // The element is now in the "custom" state, which :defined matches. A
    // constructor that throws leaves it undefined, as a failed upgrade does.
    if (document._native.setCustomElementDefined(id)) {
      document._bumpMutationVersion(true, false);
    }
    return element;
  } finally {
    leaveReactionBarrier();
    restoreChain?.();
    customElementConstruction = previousConstruction;
  }
}

/**
 * An upgrade constructs the existing element, which already ran the
 * constructors of its native class (HTMLButtonElement for a customized
 * built-in button) and initialized their fields; running them again would
 * initialize those private fields twice and reset their state. While the
 * constructor runs, the user class that extends the native class extends
 * HTMLElement directly, whose constructor returns the existing element.
 * Returns the function that restores the class, or null when nothing is
 * between the user's classes and HTMLElement (an autonomous custom element).
 */
function skipNativeConstructors(
  constructor: CustomElementConstructor,
  previous: HTMLElement
): (() => void) | null {
  const native: unknown = Reflect.getPrototypeOf(previous)?.constructor;
  if (native === HTMLElement) {
    return null;
  }
  for (
    let current: unknown = constructor;
    typeof current === "function";
    current = Reflect.getPrototypeOf(current)
  ) {
    const parent = Reflect.getPrototypeOf(current);
    if (parent === HTMLElement) {
      return null;
    }
    if (parent === native) {
      const target = current;
      Reflect.setPrototypeOf(target, HTMLElement);
      return () => Reflect.setPrototypeOf(target, parent);
    }
  }
  return null;
}

/**
 * The HTML Standard's checks on what an autonomous custom element's
 * constructor returned when an element is created synchronously.
 */
function checkCreatedCustomElement(
  result: unknown,
  document: Document,
  definition: CustomElementDefinition
): asserts result is HTMLElement {
  if (!(result instanceof HTMLElement)) {
    throw new TypeError(
      `The constructor of custom element "${definition.name}" did not return an HTMLElement.`
    );
  }
  const problem = result.hasAttributes()
    ? "has attributes"
    : result.hasChildNodes()
      ? "has children"
      : result.parentNode !== null
        ? "has a parent"
        : result.ownerDocument !== document
          ? "belongs to another document"
          : result.localName !== definition.name
            ? "has a different local name"
            : null;
  if (problem !== null) {
    throw new DOMException(
      `The result of constructing custom element "${definition.name}" ${problem}.`,
      "NotSupportedError"
    );
  }
}

// Elements whose constructor threw, by document: their custom element state
// is "failed", so no later define(), upgrade() or insertion runs it again.
const failedCustomElements = new WeakMap<Document, Set<NodeId>>();

export function customElementFailed(document: Document, id: NodeId): boolean {
  return failedCustomElements.get(document)?.has(id) ?? false;
}

/**
 * Constructs the element for `definition`, or, when the constructor throws,
 * reports the exception and marks the element failed, as the HTML Standard's
 * upgrade and create-an-element do. Returns null then.
 */
export function constructCustomElementOrReport(
  document: Document,
  id: NodeId,
  nodeName: string,
  definition: CustomElementDefinition,
  kind: CustomElementConstructionKind = "wrap",
  previous: HTMLElement | null = null
): HTMLElement | null {
  try {
    return constructCustomElement(document, id, nodeName, definition, kind, previous);
  } catch (error) {
    let failed = failedCustomElements.get(document);
    if (!failed) {
      failed = new Set();
      failedCustomElements.set(document, failed);
    }
    failed.add(id);
    if (document._native.setCustomElementFailed(id)) {
      document._bumpMutationVersion(true, false);
    }
    reportException(document.defaultView ?? document._associatedWindow, error);
    return null;
  }
}

/** The HTML Standard's look up a custom element definition for `element`. */
export function customElementDefinitionFor(element: Element): CustomElementDefinition | undefined {
  const document = element.ownerDocument;
  return lookUpCustomElementDefinition(
    document && document._hasCustomElementDefinitions() ? registryOf(element) : null,
    element
  );
}

function lookUpCustomElementDefinition(
  registry: CustomElementRegistry | null,
  element: Element
): CustomElementDefinition | undefined {
  if (typeof registry?._definitionFor !== "function") {
    return undefined;
  }
  // Look up a custom element definition: an autonomous definition named by the
  // local name wins over a customized built-in named by the is value.
  if (element.localName.includes("-")) {
    const autonomous = registry._definitionFor(element.localName);
    if (autonomous && autonomous.extends === undefined) {
      return autonomous;
    }
  }
  const definitionName = customElementDefinitionNameFor(element);
  if (!definitionName) {
    return undefined;
  }
  const definition = registry._definitionFor(definitionName);
  if (!definition) {
    return undefined;
  }
  return definition.extends === element.localName ? definition : undefined;
}

function customElementDefinitionNameFor(element: Element): string | null {
  const isValue =
    (element as unknown as Record<symbol, unknown>)[elementIsValueSymbol] ??
    getAttributeOf(element, "is");
  if (isValue !== null && isValue !== undefined) {
    const name = String(isValue).toLowerCase();
    return name.includes("-") ? name : null;
  }
  return element.localName.includes("-") ? element.localName : null;
}

// Custom element reactions (HTML Standard, "custom element reactions").
//
// Each element has a reaction queue; a running [CEReactions] operation has an element
// queue on the reactions stack. A reaction goes to its element's queue, and the element to
// the element queue on top of the stack; when the operation ends, it pops its element queue
// and runs each element's reactions in turn. So an operation inserts or removes every node
// first and runs the callbacks after, as in Chromium: connectedCallback of the first of
// several inserted nodes sees its siblings.
//
// Only some operations have a scope (insertions, removals, markup setters, cloning,
// adoption, define(), upgrade()); a reaction enqueued with no operation scope on top of the
// stack runs at once, after the ones already in its element's queue, where Chromium's own
// scope around that call would run it on return. Script run as a reaction or a constructor
// sits behind a barrier, so its own DOM calls run their reactions as they return.

type CustomElementReaction = () => void;

/** A reactions stack level whose reactions run as they are enqueued. */
const BARRIER = 0;

/** The reactions stack: an operation's element queue (null until it has one) or a barrier. */
const reactionStack: (Element[] | null | typeof BARRIER)[] = [];

/** The reaction queue of each element that has one. */
const reactionQueues = new Map<Element, CustomElementReaction[]>();

/**
 * Starts a [CEReactions] operation and returns its level. Pair with
 * leaveCustomElementReactions(level) in a `finally`: the reactions run even when the
 * operation throws, as the HTML Standard's do. Hot paths use these instead of
 * withCustomElementReactions(), which takes a closure.
 */
export function enterCustomElementReactions(): number {
  return reactionStack.push(null);
}

/**
 * Ends the [CEReactions] operation that enterCustomElementReactions() returned `_level` for:
 * runs the reactions it enqueued.
 */
export function leaveCustomElementReactions(_level: number): void {
  const queue = reactionStack.pop();
  if (queue) {
    for (let index = 0; index < queue.length; index++) {
      invokeElementReactions(queue[index]!);
    }
  }
}

/**
 * Runs `operation` as a [CEReactions] operation: the reactions it enqueues run when it
 * returns or throws. Callers skip it while customElementsDefined() is false.
 */
export function withCustomElementReactions<T>(operation: () => T): T {
  const level = enterCustomElementReactions();
  try {
    return operation();
  } finally {
    leaveCustomElementReactions(level);
  }
}

function enterReactionBarrier(): void {
  reactionStack.push(BARRIER);
}

function leaveReactionBarrier(): void {
  reactionStack.pop();
}

function enqueueReaction(element: Element, reaction: CustomElementReaction): void {
  let reactions = reactionQueues.get(element);
  if (reactions === undefined) {
    reactions = [];
    reactionQueues.set(element, reactions);
  }
  reactions.push(reaction);
  const top = reactionStack.length - 1;
  const queue = top < 0 ? BARRIER : reactionStack[top]!;
  if (queue === BARRIER) {
    invokeElementReactions(element);
  } else if (queue === null) {
    reactionStack[top] = [element];
  } else {
    queue.push(element);
  }
}

/** Runs `element`'s queued reactions, including those they enqueue for it. */
function invokeElementReactions(element: Element): void {
  const reactions = reactionQueues.get(element);
  if (reactions === undefined) {
    return;
  }
  enterReactionBarrier();
  try {
    while (reactions.length > 0) {
      reactions.shift()!();
    }
  } finally {
    leaveReactionBarrier();
  }
  if (reactionQueues.get(element) === reactions) {
    reactionQueues.delete(element);
  }
}

/** Queues `element`'s upgrade, which looks up its definition when it runs. */
function enqueueUpgradeReaction(element: HTMLElement): void {
  enqueueReaction(element, () => upgradeCustomElement(element));
}

/**
 * The upgrade candidates and custom elements among `node`'s shadow-including inclusive
 * descendants, in shadow-including tree order, from the store: only elements whose local
 * name has a `-` or that have an `is` value. Empty for a node that holds none.
 */
function customElementCandidateIds(document: Document, node: Node): readonly NodeId[] {
  const nodeType = node.nodeType;
  // Only these can hold elements. (Not `firstChild`: wrapping a child could construct it.)
  if (
    nodeType !== Node.ELEMENT_NODE &&
    nodeType !== Node.DOCUMENT_FRAGMENT_NODE &&
    nodeType !== Node.DOCUMENT_NODE
  ) {
    return [];
  }
  return document._native.customElementCandidateIds(node._nativeId) ?? [];
}

/** The candidates among `node`'s descendants: the inclusive ones, which list `node` first. */
function candidateIdsBelow(document: Document, node: Node): readonly NodeId[] {
  const ids = customElementCandidateIds(document, node);
  return ids.length !== 0 && ids[0] === node._nativeId ? ids.slice(1) : ids;
}

/**
 * Wraps the candidates `ids` names that have no wrapper as un-upgraded elements, and
 * returns every candidate's wrapper. The ids are held while reactions that may remove them
 * run.
 */
function wrapCandidates(document: Document, ids: readonly NodeId[]): Node[] {
  if (ids.length > 1) {
    document._holdIds(ids);
  }
  const candidates: Node[] = [];
  for (const id of ids) {
    candidates.push(document._existingWrapper(id) ?? wrapWithoutConstruction(document, id));
  }
  return candidates;
}

/**
 * Enqueues the upgrade of each element among `node`'s shadow-including inclusive
 * descendants that is not yet custom, in shadow-including tree order: clone's and import's
 * upgrades, and customElements.upgrade().
 */
export function upgradeCustomElementsInSubtree(node: Node, registry?: CustomElementRegistry): void {
  const document = documentOf(node);
  for (const candidate of wrapCandidates(document, customElementCandidateIds(document, node))) {
    if (
      candidate instanceof HTMLElement &&
      customElementDefinitionOf(candidate) === undefined &&
      (!registry || registryOf(candidate) === registry)
    ) {
      enqueueUpgradeReaction(candidate);
    }
  }
}

/**
 * Wraps the custom element candidates in `node`'s subtree as un-upgraded elements without
 * upgrading them: a clone made in template contents, whose document has no registry. Its
 * elements are upgraded once inserted where a registry applies, as in Chromium.
 */
export function wrapCustomElementCandidatesUnupgraded(node: Node): void {
  const document = documentOf(node);
  wrapCandidates(document, customElementCandidateIds(document, node));
}

/** Insertion's upgrade reactions for `node`'s subtree, where no reaction walk ran. */
export function queueCustomElementUpgradesInSubtree(node: Node): void {
  if (!(node instanceof Element) && !(node instanceof DocumentFragment)) {
    return;
  }
  if (!customElementSubtreeMayHaveCandidates(node)) {
    return;
  }
  const document = node.ownerDocument;
  if (!document) {
    return;
  }
  const ids = customElementCandidateIds(document, node);
  if (node.isConnected && document._hasCustomElementDefinitions()) {
    connectOrUpgradeCandidates(document, ids, false);
  } else {
    // Wrapped un-upgraded now, so a later first wrap doesn't construct them: they are
    // upgraded when inserted into a document whose registry defines them.
    wrapCandidates(document, ids);
  }
}

/**
 * define()'s upgrade candidates: the elements in `document`'s shadow-including
 * tree named `name` (by local name or `is` value), in shadow-including tree
 * order. The store finds them, so an undefined element that leaves the
 * document holds nothing that would keep it alive.
 */
export function queueCustomElementUpgradesForDefinition(
  document: Document,
  name: string,
  registry: CustomElementRegistry
): void {
  const candidateIds = document._native.customElementCandidateIdsNamed(document._nativeId, name);
  if (candidateIds.length === 0) {
    return;
  }
  for (const candidate of wrapCandidates(document, candidateIds)) {
    if (registryOf(candidate) === registry) tryToUpgrade(candidate);
  }
}

// Store only deviations from the document default. An explicit null survives
// insertion and is distinct from an omitted option until initialize() runs.
const overrides = new WeakMap<Node, CustomElementRegistry | null>();

export function setRegistryOverride(node: Node, registry: CustomElementRegistry | null): void {
  const document = documentOf(node);
  if (registry && registry._document()) {
    overrides.delete(node);
    return;
  }
  overrides.set(node, registry);
  // The store assumes that future candidates named by a global definition
  // are :defined. Undo that assumption for scoped candidates. Only the JS
  // failedCustomElements set prevents a later upgrade.
  if (
    node instanceof HTMLElement &&
    customElementConstruction?.element !== node &&
    !customElementDefinitionOf(node) &&
    node.localName.includes("-") &&
    document._associatedWindow.customElements._definitionFor(node.localName)
  ) {
    document._native.setCustomElementFailed(node._nativeId);
  }
  if (registry) registry._associate(document);
  else document._hasScopedRegistries = true;
}

export function registryOf(node: Node): CustomElementRegistry | null {
  const document = documentOf(node);
  const registry = overrides.get(node);
  if (registry !== undefined) return registry;
  if (node !== document) {
    if (
      document._links.mayHaveTemplateContents() &&
      document._native.isInTemplateContents(node._nativeId)
    )
      return null;
    return document.customElementRegistry;
  }
  return document._withoutBrowsingContext ? null : document._associatedWindow.customElements;
}

/** Ordinary descendants only. Snapshot before running any upgrade reactions. */
function registryDescendants(root: Node): Node[] {
  const document = documentOf(root);
  return wrapCandidates(document, document._querySelectorAll(root._nativeId, "*"));
}

export function initializeCustomElements(root: Node, registry: CustomElementRegistry): void {
  if (!(root instanceof Node)) throw new TypeError("Expected a Node.");
  const document = documentOf(root);
  if (registry._document() && registry !== document.customElementRegistry) {
    throw new DOMException(
      "Cannot initialize with another document's global registry.",
      "NotSupportedError"
    );
  }
  if (!(root instanceof Element || root instanceof DocumentFragment || root === document)) return;
  const descendants = registryDescendants(root);
  if ((root === document || root instanceof ShadowRoot) && registryOf(root) === null) {
    setRegistryOverride(root, registry);
  }
  if (root instanceof Element) descendants.unshift(root);
  for (const element of descendants) {
    const current = registryOf(element);
    if (current === null) setRegistryOverride(element, registry);
    else if (current !== registry) continue;
    if (
      element instanceof HTMLElement &&
      !customElementDefinitionOf(element) &&
      customElementDefinitionFor(element)
    ) {
      enqueueUpgradeReaction(element);
    }
  }
}

/** Bind newly parsed elements before first access can construct a global definition. */
export function associateParsedElements(context: Node, root: Node = context): void {
  const registry = overrides.get(context);
  if (registry === undefined) return;
  for (const child of registryDescendants(root)) {
    setRegistryOverride(child, registry);
    // Association wraps parsed built-ins before insertion. Save the parser's
    // is value so a subsequent attribute mutation cannot create a candidate.
    if (child instanceof HTMLElement && !child.localName.includes("-")) {
      const is = getAttributeOf(child, "is");
      if (is !== null) storeElementIsValue(child, is);
    }
  }
}

/**
 * Wraps `id` as an un-upgraded element. Without this, the first wrap of an
 * element whose name is already defined would run its constructor directly,
 * and the scan would then see it as upgraded and skip the upgrade reaction
 * that enqueues connectedCallback.
 */
export function wrapWithoutConstruction(document: Document, id: NodeId): Node {
  document._customElementConstructionSuppressed++;
  try {
    return document._wrap(id);
  } finally {
    document._customElementConstructionSuppressed--;
  }
}

/**
 * The HTML Standard's "try to upgrade an element" for a connected candidate: enqueues the
 * upgrade when its document's registry has a definition for it.
 */
function tryToUpgrade(node: Node): void {
  if (!(node instanceof HTMLElement) || customElementDefinitionOf(node) !== undefined) {
    return;
  }
  if (!node.isConnected) {
    return;
  }
  const document = node.ownerDocument;
  if (
    !document ||
    customElementFailed(document, node._nativeId) ||
    customElementDefinitionFor(node) === undefined
  ) {
    return;
  }
  enqueueUpgradeReaction(node);
}

function upgradeCustomElement(element: HTMLElement): void {
  if (customElementDefinitionOf(element) !== undefined) {
    return;
  }
  if (element.ownerDocument && customElementFailed(element.ownerDocument, element._nativeId)) {
    return;
  }
  const definition = customElementDefinitionFor(element);
  if (!definition) {
    return;
  }
  if (element instanceof definition.constructor) {
    return;
  }
  const upgraded = constructCustomElementOrReport(
    element.ownerDocument!,
    element._nativeId,
    element.nodeName,
    definition,
    "upgrade",
    element
  );
  // A failed upgrade leaves the element "failed", with the definition's
  // prototype if super() ran, as in Chromium; it gets no callbacks.
  if (!upgraded) {
    return;
  }
  resyncUpgradedFormNamedProperties(upgraded);
  // The upgrade enqueued attributeChangedCallback for each attribute the
  // element already had, ahead of connectedCallback; they run after the
  // constructor, as reactions do.
  notifyCustomElementExistingAttributes(upgraded);
  if (upgraded.isConnected) {
    // Only the upgraded element's own callback: its descendants are upgraded
    // as candidates in their own turn, in shadow-including tree order.
    enqueueConnected(upgraded);
  } else {
    // A connected upgrade checks the disabled state through its connectedCallback.
    syncFormDisabledState(upgraded);
  }
}

/**
 * Enqueues attributeChangedCallback for each observed attribute `element` already
 * has, after its constructor: an upgrade enqueues them, and a parsed element
 * gets its attributes appended once it is created.
 */
export function notifyCustomElementExistingAttributes(element: HTMLElement): void {
  const definition = customElementDefinitionOf(element);
  if (!definition?.observedAttributes.length || !element.hasAttributes()) {
    return;
  }
  // A snapshot: a callback that changes attributes runs its own reaction.
  for (const attribute of Array.from(element.attributes)) {
    notifyCustomElementAttributeChanged(
      element,
      attribute.localName,
      null,
      attribute.value,
      attribute.namespaceURI
    );
  }
}

/** The node moveBefore() is moving, whose reactions are move reactions. */
let movingNode: Node | null = null;

/** Runs `move` as moveBefore() of `node`, which keeps its state. */
export function runAsMove<T>(node: Node, move: () => T): T {
  const previous = movingNode;
  movingNode = node;
  try {
    return move();
  } finally {
    movingNode = previous;
  }
}

export function notifyCustomElementReparented(
  node: Node,
  oldParent: Node | null,
  wasConnected: boolean
): void {
  // Inserting a node that has a parent removes it first, even when it goes back to
  // the same place (insertBefore(x, x), appendChild(lastChild)): it is disconnected
  // and connected again.
  const removedFirst = oldParent !== null;
  const isConnected = node.isConnected;
  if (!wasConnected && !isConnected) {
    return;
  }
  const disconnects = wasConnected && (removedFirst || !isConnected);
  const connects = isConnected && (!wasConnected || removedFirst);
  const document = documentOf(node);
  if (document._hasAdoptedCustomElements) {
    if (node === movingNode && wasConnected && isConnected) {
      walkWrappers(node, enqueueMoved);
      return;
    }
    if (disconnects) {
      walkWrappers(node, enqueueDisconnected);
    }
    if (connects) {
      walkWrappers(node, connectedOrUpgrade);
    }
    return;
  }
  const ids = customElementCandidateIds(document, node);
  if (ids.length === 0) {
    return;
  }
  if (node === movingNode && wasConnected && isConnected) {
    forEachCustomElement(document, ids, enqueueMoved);
    return;
  }
  if (disconnects) {
    forEachCustomElement(document, ids, enqueueDisconnected);
  }
  if (connects) {
    connectOrUpgradeCandidates(document, ids, true);
  }
}

/**
 * Insertion's steps for the candidates `ids`: connectedCallback for each custom element
 * when `connect`, and the upgrade of each that is not custom yet.
 */
function connectOrUpgradeCandidates(
  document: Document,
  ids: readonly NodeId[],
  connect: boolean
): void {
  if (ids.length > 1) {
    document._holdIds(ids);
  }
  for (const id of ids) {
    const existing = document._existingWrapper(id);
    if (existing === undefined) {
      // An element without a wrapper is one the parser made (createElement() wraps
      // its element), so its `is` attribute is its is value. It is upgraded as
      // Chromium upgrades what the fragment parser creates, not constructed when
      // first wrapped.
      tryToUpgrade(wrapWithoutConstruction(document, id));
    } else if (customElementDefinitionOf(existing) !== undefined) {
      if (connect) {
        enqueueConnected(existing as Element);
      }
    } else if (
      (existing as Element).localName?.includes("-") ||
      Object.hasOwn(existing, elementIsValueSymbol)
    ) {
      // An `is` attribute set after creation is not an is value.
      tryToUpgrade(existing);
    }
  }
}

/** Whether `element` could be a custom element: one with a valid custom element name or an `is` value. */
function isCustomElementCandidate(element: Element): boolean {
  return element.localName.includes("-") || customElementDefinitionNameFor(element) !== null;
}

/**
 * Calls `visit` for each element among `ids` that is a custom element. One that has no
 * wrapper is not: an element becomes custom through its wrapper.
 */
function forEachCustomElement(
  document: Document,
  ids: readonly NodeId[],
  visit: (element: Element) => void
): void {
  if (ids.length > 1) {
    document._holdIds(ids);
  }
  for (const id of ids) {
    const existing = document._existingWrapper(id);
    if (existing !== undefined && customElementDefinitionOf(existing) !== undefined) {
      visit(existing as Element);
    }
  }
}

/**
 * Visits `node`'s shadow-including inclusive descendants through their wrappers: in a
 * document that adopted custom elements, whose store may not hold a moved host's shadow
 * tree.
 */
function walkWrappers(node: Node, visit: (element: Element) => void): void {
  if (node instanceof Element) {
    if (isCustomElementCandidate(node)) {
      visit(node);
    }
    const shadowRoot = (node as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
    if (shadowRoot instanceof Node) {
      walkWrappers(shadowRoot, visit);
    }
    // Template contents are not descendants.
    if (node instanceof HTMLTemplateElement) {
      return;
    }
  }
  for (const child of node.childNodes) {
    walkWrappers(child, visit);
  }
}

/**
 * A connected move: a custom element runs its connectedMoveCallback, or its
 * disconnected and connected callbacks if it has none.
 */
function enqueueMoved(element: Element): void {
  const definition = customElementDefinitionOf(element);
  if (definition === undefined) {
    return;
  }
  const callback = definition.connectedMoveCallback;
  if (typeof callback === "function") {
    enqueueReaction(element, () => invokeCustomElementCallback(element, callback));
  } else {
    enqueueDisconnected(element);
    enqueueConnected(element);
  }
}

/** Insertion's step for a connected candidate reached through its wrapper. */
function connectedOrUpgrade(node: Node): void {
  if (customElementDefinitionOf(node) !== undefined) {
    enqueueConnected(node as Element);
  } else if ((node as Element).localName.includes("-")) {
    tryToUpgrade(node);
  }
}

function enqueueConnected(element: Element): void {
  const definition = customElementDefinitionOf(element);
  if (definition === undefined) {
    return;
  }
  const callback = definition.connectedCallback;
  if (typeof callback === "function") {
    enqueueReaction(element, () => {
      const result = invokeCustomElementCallback(element, callback);
      if (result !== undefined) {
        const window = element.ownerDocument?._associatedWindow;
        const trackAsyncTask = window?._trackAsyncTask;
        if (typeof trackAsyncTask === "function") {
          trackAsyncTask.call(window, result);
        }
      }
    });
  }
  // Insertion into a disabled fieldset can change the disabled state.
  if (definition.formAssociated) {
    syncFormDisabledState(element);
  }
}

function enqueueDisconnected(element: Element): void {
  const definition = customElementDefinitionOf(element);
  if (definition === undefined) {
    return;
  }
  const callback = definition.disconnectedCallback;
  if (typeof callback === "function") {
    enqueueReaction(element, () => invokeCustomElementCallback(element, callback));
  }
  // Removal from a disabled fieldset can change the disabled state.
  if (definition.formAssociated) {
    syncFormDisabledState(element);
  }
}

/**
 * Runs a custom element reaction callback. As the HTML Standard's "invoke custom
 * element reactions" does, an exception is reported, not thrown: the DOM
 * operation that queued the reaction goes on, and the remaining reactions run.
 * Returns what the callback returned, or undefined when it threw.
 */
function invokeCustomElementCallback(
  element: Element,
  callback: (this: HTMLElement, ...args: never[]) => unknown,
  ...args: unknown[]
): unknown {
  try {
    return (callback as (...args: unknown[]) => unknown).apply(element, args);
  } catch (error) {
    const document = element.ownerDocument;
    if (document) {
      reportException(document._associatedWindow, error);
    }
    return undefined;
  }
}

/** Calls `visit` for `node`'s shadow-including children: its shadow root, then its children. */
function forEachShadowIncludingChild(node: Node, visit: (child: Node) => void): void {
  if (node instanceof Element) {
    const shadowRoot = (node as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
    if (shadowRoot instanceof Node) {
      visit(shadowRoot);
    }
    // Template contents are not descendants.
    if (node instanceof HTMLTemplateElement) {
      return;
    }
  }
  for (const child of node.childNodes) {
    visit(child);
  }
}

// An element whose custom element state isn't "custom" (an un-upgraded or
// failed one) has no callbacks: one moved out of template contents is
// upgraded on insertion, and the upgrade runs its connectedCallback.
export function notifyCustomElementConnected(node: Node): void {
  notifyCustomElementReparented(node, null, false);
}

export function notifyCustomElementDisconnected(node: Node): void {
  const document = documentOf(node);
  if (document._hasAdoptedCustomElements) {
    walkWrappers(node, enqueueDisconnected);
    return;
  }
  const ids = customElementCandidateIds(document, node);
  if (ids.length !== 0) {
    forEachCustomElement(document, ids, enqueueDisconnected);
  }
}

/**
 * The custom elements among `node`'s shadow-including descendants, not `node` itself, for
 * a replacement of its children (innerHTML, textContent, replaceChildren()) to disconnect
 * once they are gone.
 */
export function customElementsBelow(node: Node): Element[] {
  const document = documentOf(node);
  const elements: Element[] = [];
  if (document._hasAdoptedCustomElements) {
    // The store may not hold an adopted host's shadow tree.
    const collect = (element: Element) => {
      if (customElementDefinitionOf(element) !== undefined) {
        elements.push(element);
      }
    };
    forEachShadowIncludingChild(node, (child) => walkWrappers(child, collect));
    return elements;
  }
  for (const id of customElementCandidateIds(document, node)) {
    const existing = document._existingWrapper(id);
    if (
      existing !== undefined &&
      existing !== node &&
      customElementDefinitionOf(existing) !== undefined
    ) {
      elements.push(existing as Element);
    }
  }
  return elements;
}

/** Enqueues disconnectedCallback for `elements`, from customElementsBelow(). */
export function notifyCustomElementsDisconnected(elements: readonly Element[]): void {
  for (const element of elements) {
    enqueueDisconnected(element);
  }
}

/**
 * The reactions for the children innerHTML just parsed into `node`: insertion's when it is
 * connected; otherwise the upgrades Chromium enqueues for the elements its fragment parser
 * creates, which run when innerHTML returns.
 */
export function notifyCustomElementChildrenParsed(node: Node, connected: boolean): void {
  const document = documentOf(node);
  if (!connected) {
    for (const candidate of wrapCandidates(document, candidateIdsBelow(document, node))) {
      if (
        candidate instanceof HTMLElement &&
        customElementDefinitionOf(candidate) === undefined &&
        !customElementFailed(document, candidate._nativeId) &&
        customElementDefinitionFor(candidate) !== undefined
      ) {
        enqueueUpgradeReaction(candidate);
      }
    }
    return;
  }
  if (document._hasAdoptedCustomElements) {
    for (const child of node.childNodes) {
      walkWrappers(child, connectedOrUpgrade);
    }
    return;
  }
  connectOrUpgradeCandidates(document, candidateIdsBelow(document, node), true);
}

/**
 * Enqueues adoptedCallback(oldDocument, newDocument) for the custom elements among
 * `node`'s shadow-including inclusive descendants, in tree order, as adopting
 * a node does. Only elements in the "custom" state have callbacks.
 */
export function notifyCustomElementAdopted(
  node: Node,
  oldDocument: Document,
  newDocument: Document
): void {
  walkWrappers(node, (element) => {
    const callback = customElementDefinitionOf(element)?.adoptedCallback;
    if (typeof callback === "function") {
      enqueueReaction(element, () =>
        invokeCustomElementCallback(element, callback, oldDocument, newDocument)
      );
    }
  });
}

/**
 * Whether a change of attribute `name` on `element` enqueues a custom element reaction:
 * an observed attribute of a custom element, or `disabled`, which can change a
 * form-associated custom element's disabled state. Attribute setters take their fast path
 * otherwise.
 */
export function customElementReactsToAttribute(element: Element, name: string): boolean {
  if (name === "disabled") {
    return true;
  }
  const definition = customElementDefinitionOf(element);
  return definition !== undefined && definition.observedAttributes.includes(name);
}

/** Enqueues attributeChangedCallback(localName, oldValue, newValue, namespace). */
export function notifyCustomElementAttributeChanged(
  element: Element,
  name: string,
  oldValue: string | null,
  newValue: string | null,
  namespace: string | null = null
): void {
  if (name === "disabled" && namespace === null) {
    notifyDisabledAttributeChanged(element);
  }
  const definition = customElementDefinitionOf(element);
  if (definition === undefined || !definition.observedAttributes.includes(name)) {
    return;
  }
  const callback = definition.attributeChangedCallback;
  if (typeof callback === "function") {
    enqueueReaction(element, () =>
      invokeCustomElementCallback(element, callback, name, oldValue, newValue, namespace)
    );
  }
}

/**
 * The disabled state each form-associated custom element last reported through
 * formDisabledCallback; absent means enabled.
 */
const reportedFormDisabledStates = new WeakMap<HTMLElement, boolean>();

/**
 * Runs formDisabledCallback(disabled) when a `disabled` attribute change on the
 * element, or on a fieldset around it, changed whether it is disabled.
 */
function notifyDisabledAttributeChanged(element: Element): void {
  if (element.localName.includes("-")) {
    syncFormDisabledState(element);
  } else if (
    element.localName === "fieldset" &&
    element.ownerDocument?._hasCustomElementDefinitions()
  ) {
    const document = element.ownerDocument;
    forEachCustomElement(
      document,
      customElementCandidateIds(document, element),
      syncFormDisabledState
    );
  }
}

/**
 * Enqueues formDisabledCallback when a form-associated custom element's disabled state
 * differs from the one it last reported (HTML: its own `disabled` attribute or a
 * disabled fieldset ancestor), as Chromium does from
 * ListedElement::DisabledStateMightBeChanged.
 */
function syncFormDisabledState(element: Element): void {
  if (!(element instanceof HTMLElement) || !isFormAssociatedCustomElement(element)) {
    return;
  }
  const definition = customElementDefinitionOf(element);
  if (!definition?.formAssociated) {
    return;
  }
  const disabled = isDisabledFormElement(element);
  if ((reportedFormDisabledStates.get(element) ?? false) === disabled) {
    return;
  }
  reportedFormDisabledStates.set(element, disabled);
  const callback = definition.formCallbacks.formDisabledCallback;
  if (typeof callback === "function") {
    enqueueReaction(element, () => invokeCustomElementCallback(element, callback, disabled));
  }
}

/** Enqueues a form-associated custom element's formResetCallback, as form.reset() does. */
export function notifyCustomElementFormReset(element: HTMLElement): void {
  if (!isFormAssociatedCustomElement(element)) {
    return;
  }
  const definition = customElementDefinitionOf(element);
  const callback = definition?.formAssociated
    ? definition.formCallbacks.formResetCallback
    : undefined;
  if (typeof callback === "function") {
    enqueueReaction(element, () => invokeCustomElementCallback(element, callback));
  }
}
