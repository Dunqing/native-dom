import { Element, Node } from "./index.js";
import { hasMutationObservers } from "./mutation.js";

export interface PendingElementInit {
  // Parallel arrays rather than a Map: most elements get a few attributes before insertion,
  // and the arrays go to the native call as they are. A null value is a pending removal.
  attributeNames: string[];
  attributeValues: (string | null)[];
  hasTextContent: boolean;
  textContent: string;
}

export const pendingElementInits = new WeakMap<object, PendingElementInit>();

function pendingElementInitFor(element: Element): PendingElementInit {
  let init = pendingElementInits.get(element);
  if (!init) {
    init = {
      attributeNames: [],
      attributeValues: [],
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
  const init = pendingElementInitFor(element);
  const index = init.attributeNames.indexOf(name);
  if (index === -1) {
    init.attributeNames.push(name);
    init.attributeValues.push(value);
  } else {
    init.attributeValues[index] = value;
  }
}

export function pendingElementAttribute(element: Element, name: string): string | null | undefined {
  const init = pendingElementInits.get(element);
  if (init === undefined) {
    return undefined;
  }
  const index = init.attributeNames.indexOf(name);
  return index === -1 ? undefined : init.attributeValues[index];
}

export function appendPendingElementInit(parent: Node, child: Node): boolean {
  // Only elements are keys.
  const init = pendingElementInits.get(child);
  if (!init || init.attributeValues.includes(null)) {
    return false;
  }

  const textContent = init.hasTextContent ? init.textContent : undefined;
  const document = parent.ownerDocument;
  if (!document) {
    return false;
  }
  document._native.appendChildWithElementInit(
    parent._nativeId,
    child._nativeId,
    init.attributeNames,
    init.attributeValues as string[],
    textContent
  );
  pendingElementInits.delete(child);
  return true;
}

export function flushPendingElementInit(node: Node): void {
  // Only elements are keys, so this needs no type check first; it runs on every tree read.
  const init = pendingElementInits.get(node);
  if (!init) {
    return;
  }
  const document = node.ownerDocument;
  if (!document) {
    return;
  }

  const { attributeNames, attributeValues } = init;
  for (let index = 0; index < attributeNames.length; index++) {
    const name = attributeNames[index];
    const value = attributeValues[index];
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
