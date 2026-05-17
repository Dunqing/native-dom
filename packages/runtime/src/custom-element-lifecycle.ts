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
    return element;
  } finally {
    customElementConstruction = previousConstruction;
  }
}

function customElementDefinitionFor(element: Element): CustomElementDefinition | undefined {
  const registry = element.ownerDocument?._associatedWindow.customElements;
  return typeof registry?._definitionFor === "function"
    ? registry._definitionFor(element.localName)
    : undefined;
}

const pendingCustomElementUpgrades = new WeakMap<HTMLElement, () => void>();

export function queueCustomElementUpgradesInSubtree(node: Node): void {
  if (!(node instanceof Element) && !(node instanceof DocumentFragment)) {
    return;
  }
  if (!customElementSubtreeMayHaveCandidates(node)) {
    return;
  }
  const candidateIds = node.ownerDocument?._native.customElementCandidateIds(node._nativeId) ?? [];
  for (const id of candidateIds) {
    queueCustomElementUpgrade(node.ownerDocument!._wrap(id));
  }
}

function queueCustomElementUpgrade(node: Node): void {
  if (!(node instanceof HTMLElement) || !node.localName.includes("-") || !node.isConnected) {
    return;
  }
  const registry = node.ownerDocument?._associatedWindow.customElements;
  if (
    typeof registry?._definitionFor !== "function" ||
    typeof registry?._enqueueUpgrade !== "function"
  ) {
    return;
  }
  const existingDefinition = registry._definitionFor(node.localName);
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
  registry._enqueueUpgrade(node.localName, callback);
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
    registry._cancelUpgrade(node.localName, callback);
  }
}

function upgradeCustomElement(element: HTMLElement): void {
  pendingCustomElementUpgrades.delete(element);
  if (!element.isConnected) {
    return;
  }
  const definition = customElementDefinitionFor(element);
  if (!definition || definition.extends !== undefined) {
    return;
  }
  const upgraded = constructCustomElement(
    element.ownerDocument!,
    element._nativeId,
    element.nodeName,
    definition
  );
  transferUpgradedElementState(element, upgraded);
  notifyCustomElementConnected(upgraded);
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
    if (descriptor?.configurable) {
      Object.defineProperty(target, key, descriptor);
    }
  }
}

export function notifyCustomElementReparented(
  node: Node,
  oldParent: Node | null,
  wasConnected: boolean
): void {
  const movedBetweenParents = oldParent !== null && oldParent !== node.parentNode;
  const isConnected = node.isConnected;
  if (wasConnected && (movedBetweenParents || !isConnected)) {
    notifyCustomElementDisconnected(node);
  }
  if (isConnected && (!wasConnected || movedBetweenParents)) {
    notifyCustomElementConnected(node);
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

export function notifyCustomElementAttributeChanged(
  element: Element,
  name: string,
  oldValue: string | null,
  newValue: string | null
): void {
  const definition = customElementDefinitionFor(element);
  if (!definition?.observedAttributes.includes(name)) {
    return;
  }
  const callback = definition.attributeChangedCallback;
  if (typeof callback === "function") {
    callback.call(element as HTMLElement, name, oldValue, newValue);
  }
}
