import {
  attrOwnerElementSymbol,
  elementAttributeNodes,
  noteAttributeNodesChanged
} from "./attribute-nodes.js";
import { copyHTMLElementState } from "./clone-state.js";
import { DOMException } from "./errors.js";
import { definitionForConstructor, type CustomElementDefinition } from "./custom-elements.js";
import { elementShadowRootSymbol } from "./element-symbols.js";
import {
  DocumentFragment,
  Element,
  HTMLElement,
  HTMLTemplateElement,
  Node,
  type Document,
  type NodeId
} from "./index.js";
import { customElementSubtreeMayHaveCandidates } from "./custom-element-candidates.js";
import { reportException } from "./events.js";
import { isFormNamedPropertyDescriptor, syncFormNamedProperties } from "./forms.js";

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
  /** The wrapper an upgrade replaces, whose shadow root moves to the new one in super(). */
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

export function constructCustomElement(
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
    // The element is now in the "custom" state, which :defined matches. A
    // constructor that throws leaves it undefined, as a failed upgrade does.
    if (document._native.setCustomElementDefined(id)) {
      document._bumpMutationVersion(true, false);
    }
    return element;
  } catch (error) {
    // A failed upgrade keeps the old wrapper, so it gets its shadow root back.
    if (previous && construction.element && construction.element !== previous) {
      construction.element._moveShadowRootTo(previous);
    }
    throw error;
  } finally {
    customElementConstruction = previousConstruction;
  }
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

/**
 * The registry custom elements at `id` are looked up in: none for a document
 * without a browsing context (one from DOMParser) or inside template
 * contents, as in Chromium, so nothing there is upgraded.
 */
export function customElementRegistryAt(document: Document, id: NodeId) {
  if (!document._hasCustomElementDefinitions() || document._native.isInTemplateContents(id)) {
    return null;
  }
  return document._associatedWindow.customElements;
}

function customElementDefinitionFor(element: Element): CustomElementDefinition | undefined {
  const document = element.ownerDocument;
  const registry = document && customElementRegistryAt(document, element._nativeId);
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
    element.getAttribute("is");
  if (isValue !== null && isValue !== undefined) {
    const name = String(isValue).toLowerCase();
    return name.includes("-") ? name : null;
  }
  return element.localName.includes("-") ? element.localName : null;
}

const pendingCustomElementUpgrades = new WeakMap<HTMLElement, () => void>();
// Entries in `pendingCustomElementUpgrades`, so removal can skip its subtree walk when there
// are none. A queued callback holds its element, so entries leave only by these deletes.
let pendingCustomElementUpgradeCount = 0;

function deletePendingCustomElementUpgrade(element: HTMLElement): void {
  if (pendingCustomElementUpgrades.delete(element)) {
    pendingCustomElementUpgradeCount--;
  }
}
const elementIsValueSymbol = Symbol.for("isValue");

export function queueCustomElementUpgradesInSubtree(node: Node, forceScan = false): void {
  if (!(node instanceof Element) && !(node instanceof DocumentFragment) && !forceScan) {
    return;
  }
  if (!forceScan && !customElementSubtreeMayHaveCandidates(node)) {
    return;
  }
  const document = ownerDocumentForCustomElementScan(node);
  if (!document) {
    return;
  }
  const candidateIds = forceScan
    ? document._native
        .documentOrderIds(node._nativeId)
        .filter((id) => document._native.nodeType(id) === Node.ELEMENT_NODE)
    : (document._native.customElementCandidateIds(node._nativeId) ?? []);
  for (const id of candidateIds) {
    queueCustomElementUpgrade(wrapWithoutConstruction(document, id));
  }
}

/**
 * Wraps `id` as an un-upgraded element. Without this, the first wrap of an
 * element whose name is already defined would run its constructor directly,
 * and the scan would then see it as upgraded and skip the upgrade reaction
 * that enqueues connectedCallback.
 */
function wrapWithoutConstruction(document: Document, id: NodeId): Node {
  document._customElementConstructionSuppressed++;
  try {
    return document._wrap(id);
  } finally {
    document._customElementConstructionSuppressed--;
  }
}

function queueCustomElementUpgrade(node: Node): void {
  if (!(node instanceof HTMLElement) || !node.isConnected) {
    return;
  }
  const document = node.ownerDocument;
  if (
    !document ||
    document._withoutBrowsingContext ||
    customElementFailed(document, node._nativeId)
  ) {
    return;
  }
  const registry = document._associatedWindow.customElements;
  if (
    typeof registry?._definitionFor !== "function" ||
    typeof registry?._enqueueUpgrade !== "function"
  ) {
    return;
  }
  const definitionName = customElementDefinitionNameFor(node);
  if (!definitionName) {
    return;
  }
  const existingDefinition = registry._definitionFor(definitionName);
  if (existingDefinition) {
    if (node instanceof existingDefinition.constructor) {
      return;
    }
    upgradeCustomElement(node);
    return;
  }
  if (pendingCustomElementUpgrades.has(node)) {
    return;
  }
  const callback = () => upgradeCustomElement(node);
  pendingCustomElementUpgrades.set(node, callback);
  pendingCustomElementUpgradeCount++;
  registry._enqueueUpgrade(definitionName, callback);
}

export function cancelCustomElementUpgradesInSubtree(node: Node): void {
  if (pendingCustomElementUpgradeCount === 0) {
    return;
  }
  cancelCustomElementUpgrade(node);
  for (const child of node.childNodes) {
    cancelCustomElementUpgradesInSubtree(child);
  }
}

function cancelCustomElementUpgrade(node: Node): void {
  if (!(node instanceof HTMLElement)) {
    return;
  }
  const callback = pendingCustomElementUpgrades.get(node);
  if (!callback) {
    return;
  }
  deletePendingCustomElementUpgrade(node);
  const registry = node.ownerDocument?._associatedWindow.customElements;
  if (typeof registry?._cancelUpgrade === "function") {
    const definitionName = customElementDefinitionNameFor(node);
    if (definitionName) {
      registry._cancelUpgrade(definitionName, callback);
    }
  }
}

export function upgradeCustomElementsInSubtree(node: Node): void {
  const document = ownerDocumentForCustomElementScan(node);
  if (!document) {
    return;
  }
  const ids =
    node instanceof Element || node instanceof DocumentFragment
      ? document._native
          .documentOrderIds(node._nativeId)
          .filter((id) => document._native.nodeType(id) === Node.ELEMENT_NODE)
      : [];
  // Each is wrapped in turn, after constructors that may remove the others have run.
  document._holdIds(ids);
  if (node instanceof HTMLElement) {
    upgradeCustomElement(node, false);
  }
  for (const id of ids) {
    const candidate = wrapWithoutConstruction(document, id);
    if (candidate instanceof HTMLElement) {
      upgradeCustomElement(candidate, false);
    }
  }
}

function ownerDocumentForCustomElementScan(node: Node): Document | null {
  return node.nodeType === Node.DOCUMENT_NODE ? (node as unknown as Document) : node.ownerDocument;
}

function upgradeCustomElement(element: HTMLElement, requireConnected = true): void {
  deletePendingCustomElementUpgrade(element);
  if (requireConnected && !element.isConnected) {
    return;
  }
  if (element.ownerDocument && customElementFailed(element.ownerDocument, element._nativeId)) {
    return;
  }
  const definition = customElementDefinitionFor(element);
  if (!definition) {
    return;
  }
  if (definition.extends === undefined && !element.localName.includes("-")) {
    return;
  }
  if (definition.extends !== undefined && definition.extends !== element.localName) {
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
  if (!upgraded) {
    // A failed upgrade leaves the element as it was, wrapper included.
    element.ownerDocument!._storeWrapper(element._nativeId, element);
    return;
  }
  transferUpgradedElementState(element, upgraded);
  // The upgrade enqueued attributeChangedCallback for each attribute the
  // element already had, ahead of connectedCallback; they run after the
  // constructor, as reactions do.
  notifyCustomElementExistingAttributes(upgraded);
  if (upgraded.isConnected) {
    notifyCustomElementConnected(upgraded);
  }
}

/**
 * Runs attributeChangedCallback for each observed attribute `element` already
 * has, after its constructor: an upgrade enqueues them, and a parsed element
 * gets its attributes appended once it is created.
 */
export function notifyCustomElementExistingAttributes(element: HTMLElement): void {
  const definition = customElementDefinitionFor(element);
  if (!definition?.observedAttributes.length || !element.hasAttributes()) {
    return;
  }
  // A snapshot: a callback that changes attributes runs its own reaction.
  for (const attribute of Array.from(element.attributes)) {
    try {
      notifyCustomElementAttributeChanged(
        element,
        attribute.localName,
        null,
        attribute.value,
        attribute.namespaceURI
      );
    } catch (error) {
      reportException(element.ownerDocument!._associatedWindow, error);
    }
  }
}

function transferUpgradedElementState(source: HTMLElement, target: HTMLElement): void {
  copyHTMLElementState(source, target);
  const attributes = elementAttributeNodes.get(source);
  if (attributes) {
    elementAttributeNodes.set(target, attributes);
    for (const attribute of attributes.values()) {
      attribute[attrOwnerElementSymbol] = target;
    }
    noteAttributeNodesChanged();
  }
  for (const key of Reflect.ownKeys(source)) {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    // A copied form named property would not be tracked, so it would outlive its control.
    if (descriptor?.configurable && !isFormNamedPropertyDescriptor(key, descriptor)) {
      Object.defineProperty(target, key, descriptor);
    }
  }
  // Reinstall them on the new wrapper, which skips names its class defines.
  syncFormNamedProperties(target);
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
  if (node === movingNode && wasConnected && isConnected) {
    notifyCustomElementMoved(node);
    return;
  }
  if (wasConnected && (removedFirst || !isConnected)) {
    notifyCustomElementDisconnected(node);
  }
  if (isConnected && (!wasConnected || removedFirst)) {
    notifyCustomElementConnected(node);
  }
}

/**
 * A connected move: each custom element runs its connectedMoveCallback, or
 * its disconnected and connected callbacks if it has none.
 */
function notifyCustomElementMoved(node: Node): void {
  if (node instanceof Element) {
    notifyElementMoved(node);
  }
  for (const child of node.childNodes) {
    notifyCustomElementMoved(child);
  }
}

function notifyElementMoved(element: Element): void {
  const definition = customElementDefinitionFor(element);
  const node = definition ? customElementOf(element, definition) : element;
  if (!node) {
    return;
  }
  const callback =
    definition?.connectedMoveCallback ??
    (definition
      ? undefined
      : (node as HTMLElement & { connectedMoveCallback?: () => void }).connectedMoveCallback);
  if (typeof callback === "function") {
    callback.call(node as HTMLElement);
  } else {
    notifyElementCallback(node, "disconnected");
    notifyElementCallback(node, "connected");
  }
}

/**
 * `element` if it is in the "custom" state, else its current wrapper if that
 * is: an upgrade replaces the wrapper, so a reference taken before it (a node
 * moved out of template contents, then removed) names the un-upgraded one.
 * Null for an element that is not custom (un-upgraded or failed), which has
 * no callbacks.
 */
function customElementOf(element: Element, definition: CustomElementDefinition): Element | null {
  if (isCustomElement(element, definition)) {
    return element;
  }
  const current = element.ownerDocument?._existingWrapper(element._nativeId);
  return current instanceof Element && current !== element && isCustomElement(current, definition)
    ? current
    : null;
}

/** Runs one element's own connected or disconnected callback, not its subtree's. */
function notifyElementCallback(element: Element, kind: "connected" | "disconnected"): void {
  const definition = customElementDefinitionFor(element);
  const node = definition ? customElementOf(element, definition) : element;
  if (!node) {
    return;
  }
  const own = node as HTMLElement & {
    connectedCallback?: () => unknown;
    disconnectedCallback?: () => void;
  };
  const callback =
    kind === "connected"
      ? (definition?.connectedCallback ?? own.connectedCallback)
      : (definition?.disconnectedCallback ?? own.disconnectedCallback);
  if (typeof callback !== "function") {
    return;
  }
  const result = callback.call(node as HTMLElement);
  if (kind === "connected") {
    const window = node.ownerDocument?._associatedWindow;
    const trackAsyncTask = window?._trackAsyncTask;
    if (typeof trackAsyncTask === "function") {
      trackAsyncTask.call(window, result);
    }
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
  if (node instanceof Element) {
    notifyElementCallback(node, "connected");
  }
  forEachShadowIncludingChild(node, notifyCustomElementConnected);
}

export function notifyCustomElementDisconnected(node: Node): void {
  if (node instanceof Element) {
    notifyElementCallback(node, "disconnected");
  }
  forEachShadowIncludingChild(node, notifyCustomElementDisconnected);
}

/**
 * Runs adoptedCallback(oldDocument, newDocument) for the custom elements among
 * `node`'s shadow-including inclusive descendants, in tree order, as adopting
 * a node does. Only elements in the "custom" state have callbacks.
 */
export function notifyCustomElementAdopted(
  node: Node,
  oldDocument: Document,
  newDocument: Document
): void {
  if (node instanceof Element) {
    const callback = definitionForConstructor(node.constructor)?.definition.adoptedCallback;
    if (typeof callback === "function") {
      try {
        callback.call(node as HTMLElement, oldDocument, newDocument);
      } catch (error) {
        reportException(newDocument._associatedWindow, error);
      }
    }
  }
  forEachShadowIncludingChild(node, (child) =>
    notifyCustomElementAdopted(child, oldDocument, newDocument)
  );
}

/**
 * Whether `element`'s custom element state is "custom", the only state in
 * which attribute changes enqueue attributeChangedCallback. An un-upgraded
 * element (a clone or an import before its upgrade) and an element whose
 * upgrade constructor is still running are not.
 */
function isCustomElement(element: Element, definition: CustomElementDefinition): boolean {
  if (!(element instanceof definition.constructor)) {
    return false;
  }
  const construction = customElementConstruction;
  return !(construction?.upgrade && construction.element === element);
}

/** Runs attributeChangedCallback(localName, oldValue, newValue, namespace). */
export function notifyCustomElementAttributeChanged(
  element: Element,
  name: string,
  oldValue: string | null,
  newValue: string | null,
  namespace: string | null = null
): void {
  const definition = customElementDefinitionFor(element);
  if (!definition?.observedAttributes.includes(name) || !isCustomElement(element, definition)) {
    return;
  }
  const callback = definition.attributeChangedCallback;
  if (typeof callback === "function") {
    callback.call(element as HTMLElement, name, oldValue, newValue, namespace);
  }
}
