import { attrOwnerElementSymbol, elementAttributeNodes } from "./attribute-nodes.js";
import { copyHTMLElementState } from "./clone-state.js";
import type { CustomElementDefinition } from "./custom-elements.js";
import {
  DocumentFragment,
  Element,
  HTMLElement,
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
}

let customElementConstruction: CustomElementConstruction | null = null;

export function currentCustomElementConstruction(): CustomElementConstruction | null {
  return customElementConstruction;
}

export function constructCustomElement(
  document: Document,
  id: NodeId,
  nodeName: string,
  definition: CustomElementDefinition
): HTMLElement {
  const previousConstruction = customElementConstruction;
  customElementConstruction = {
    document,
    id,
    nodeName
  };
  try {
    const element = new definition.constructor();
    document._storeWrapper(id, element);
    // The element is now in the "custom" state, which :defined matches. A
    // constructor that throws leaves it undefined, as a failed upgrade does.
    if (document._native.setCustomElementDefined(id)) {
      document._bumpMutationVersion(true, false);
    }
    return element;
  } finally {
    customElementConstruction = previousConstruction;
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
  definition: CustomElementDefinition
): HTMLElement | null {
  try {
    return constructCustomElement(document, id, nodeName, definition);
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
  const definitionName = customElementDefinitionNameFor(element);
  if (!definitionName) {
    return undefined;
  }
  const definition = registry._definitionFor(definitionName);
  if (!definition) {
    return undefined;
  }
  return definition.extends === undefined || definition.extends === element.localName
    ? definition
    : undefined;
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
    queueCustomElementUpgrade(document._wrap(id));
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
  registry._enqueueUpgrade(definitionName, callback);
}

export function cancelCustomElementUpgradesInSubtree(node: Node): void {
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
  pendingCustomElementUpgrades.delete(node);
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
  if (node instanceof HTMLElement) {
    upgradeCustomElement(node, false);
  }
  for (const id of ids) {
    const candidate = document._wrap(id);
    if (candidate instanceof HTMLElement) {
      upgradeCustomElement(candidate, false);
    }
  }
}

function ownerDocumentForCustomElementScan(node: Node): Document | null {
  return node.nodeType === Node.DOCUMENT_NODE ? (node as unknown as Document) : node.ownerDocument;
}

function upgradeCustomElement(element: HTMLElement, requireConnected = true): void {
  pendingCustomElementUpgrades.delete(element);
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
    definition
  );
  if (!upgraded) {
    return;
  }
  transferUpgradedElementState(element, upgraded);
  if (upgraded.isConnected) {
    notifyCustomElementConnected(upgraded);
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
  const movedBetweenParents = oldParent !== null && oldParent !== node.parentNode;
  const isConnected = node.isConnected;
  if (node === movingNode && wasConnected && isConnected) {
    notifyCustomElementMoved(node);
    return;
  }
  if (wasConnected && (movedBetweenParents || !isConnected)) {
    notifyCustomElementDisconnected(node);
  }
  if (isConnected && (!wasConnected || movedBetweenParents)) {
    notifyCustomElementConnected(node);
  }
}

/**
 * A connected move: each custom element runs its connectedMoveCallback, or
 * its disconnected and connected callbacks if it has none.
 */
function notifyCustomElementMoved(node: Node): void {
  if (node instanceof Element) {
    const definition = customElementDefinitionFor(node);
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
  for (const child of node.childNodes) {
    notifyCustomElementMoved(child);
  }
}

/** Runs one element's own connected or disconnected callback, not its subtree's. */
function notifyElementCallback(node: Element, kind: "connected" | "disconnected"): void {
  const definition = customElementDefinitionFor(node);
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

export function notifyCustomElementConnected(node: Node): void {
  if (node instanceof Element) {
    const callback =
      customElementDefinitionFor(node)?.connectedCallback ??
      (node as HTMLElement & { connectedCallback?: () => unknown }).connectedCallback;
    if (typeof callback === "function") {
      const result = callback.call(node as HTMLElement);
      const window = node.ownerDocument?._associatedWindow;
      const trackAsyncTask = window?._trackAsyncTask;
      if (typeof trackAsyncTask === "function") {
        trackAsyncTask.call(window, result);
      }
    }
  }
  for (const child of node.childNodes) {
    notifyCustomElementConnected(child);
  }
}

export function notifyCustomElementDisconnected(node: Node): void {
  if (node instanceof Element) {
    const callback =
      customElementDefinitionFor(node)?.disconnectedCallback ??
      (node as HTMLElement & { disconnectedCallback?: () => void }).disconnectedCallback;
    if (typeof callback === "function") {
      callback.call(node as HTMLElement);
    }
  }
  for (const child of node.childNodes) {
    notifyCustomElementDisconnected(child);
  }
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
  if (!definition?.observedAttributes.includes(name)) {
    return;
  }
  const callback = definition.attributeChangedCallback;
  if (typeof callback === "function") {
    callback.call(element as HTMLElement, name, oldValue, newValue, namespace);
  }
}
