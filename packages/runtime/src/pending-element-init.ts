import { Element, Node } from "./index.js";
import { hasMutationObservers } from "./mutation.js";

export interface PendingElementInit {
  attributes: Map<string, string | null>;
  hasTextContent: boolean;
  textContent: string;
}

export const pendingElementInits = new WeakMap<object, PendingElementInit>();

function pendingElementInitFor(element: Element): PendingElementInit {
  let init = pendingElementInits.get(element);
  if (!init) {
    init = {
      attributes: new Map(),
      hasTextContent: false,
      textContent: ""
    };
    pendingElementInits.set(element, init);
  }
  return init;
}

export function canDeferElementInit(
  node: Node,
  hasObservers = hasMutationObservers(),
  hasCustomElements = node.ownerDocument?._hasCustomElementDefinitions() ?? false
): boolean {
  const document = node.ownerDocument;
  return (
    node instanceof Element &&
    document !== null &&
    !hasObservers &&
    !hasCustomElements &&
    (pendingElementInits.has(node) || document._native.parentNode(node._nativeId) === null)
  );
}

export function setPendingElementTextContent(element: Element, value: string): void {
  const init = pendingElementInitFor(element);
  init.hasTextContent = true;
  init.textContent = value;
}

export function setPendingElementAttribute(
  element: Element,
  name: string,
  value: string | null
): void {
  pendingElementInitFor(element).attributes.set(name, value);
}

export function pendingElementAttribute(element: Element, name: string): string | null | undefined {
  const init = pendingElementInits.get(element);
  return init?.attributes.has(name) ? (init.attributes.get(name) ?? null) : undefined;
}

export function appendPendingElementInit(parent: Node, child: Node): boolean {
  if (!(child instanceof Element)) {
    return false;
  }
  const init = pendingElementInits.get(child);
  if (!init) {
    return false;
  }

  const attributeNames: string[] = [];
  const attributeValues: string[] = [];
  for (const [name, value] of init.attributes) {
    if (value === null) {
      return false;
    }
    attributeNames.push(name);
    attributeValues.push(value);
  }

  const textContent = init.hasTextContent ? init.textContent : undefined;
  const document = parent.ownerDocument;
  if (!document) {
    return false;
  }
  document._native.appendChildWithElementInit(
    parent._nativeId,
    child._nativeId,
    attributeNames,
    attributeValues,
    textContent
  );
  pendingElementInits.delete(child);
  return true;
}

export function flushPendingElementInit(node: Node): void {
  if (!(node instanceof Element)) {
    return;
  }
  const init = pendingElementInits.get(node);
  if (!init) {
    return;
  }
  const document = node.ownerDocument;
  if (!document) {
    return;
  }

  for (const [name, value] of init.attributes) {
    if (value === null) {
      document._native.removeAttribute(node._nativeId, name);
    } else {
      document._native.setAttribute(node._nativeId, name, value);
    }
  }
  if (init.hasTextContent) {
    document._native.setTextContent(node._nativeId, init.textContent);
  }
  pendingElementInits.delete(node);
  document._bumpMutationVersion();
}
