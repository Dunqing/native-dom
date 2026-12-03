import { Element, Node } from "./index.js";
import { hasMutationObservers, mayObserveParentlessNode } from "./mutation.js";

export interface PendingElementInit {
  // Parallel arrays rather than a Map: most elements get a few attributes before insertion,
  // and the arrays go to the native call as they are. A null value is a pending removal.
  attributeNames: string[];
  attributeValues: (string | null)[];
  hasTextContent: boolean;
  textContent: string;
}

// A node keeps its pending init in its `_pendingInit` field, not in a WeakMap: a side-table
// entry per created element is an ephemeron that outlives scavenges, and the field read is
// cheaper on every tree read. Applied inits go back to a small pool, as trees are built
// one element at a time and each init is applied before the next is needed.
const initPool: PendingElementInit[] = [];

function pendingElementInitFor(element: Element): PendingElementInit {
  let init = element._pendingInit;
  if (init === null) {
    init = initPool.pop() ?? {
      attributeNames: [],
      attributeValues: [],
      hasTextContent: false,
      textContent: ""
    };
    element._pendingInit = init;
  }
  return init;
}

function releasePendingElementInit(node: Node, init: PendingElementInit): void {
  node._pendingInit = null;
  if (initPool.length < 8) {
    init.attributeNames.length = 0;
    init.attributeValues.length = 0;
    init.hasTextContent = false;
    init.textContent = "";
    initPool.push(init);
  }
}

/** Whether `target`, any object, is a node with a deferred init. */
export function hasPendingElementInit(target: object): boolean {
  return (target as { _pendingInit?: PendingElementInit | null })._pendingInit != null;
}

/**
 * Whether a change to `node` can wait in its pending init: an element without a parent or
 * children, which no custom element reaction, mutation observer or selector can see.
 * Observers of other nodes don't see it, as it has no ancestors, and a selector run from
 * another node doesn't reach it, as it has no descendants. Inserting a child or attaching a
 * shadow root applies the init, so an element with one has neither.
 */
export function canDeferElementInit(
  node: Node,
  hasObservers = hasMutationObservers(),
  hasCustomElements = node.ownerDocument?._hasCustomElementDefinitions() ?? false
): boolean {
  const document = node.ownerDocument;
  return (
    node instanceof Element &&
    document !== null &&
    !hasCustomElements &&
    (node._pendingInit !== null || node._isIsolated()) &&
    !(hasObservers && mayObserveParentlessNode(node))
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
  const init = element._pendingInit;
  if (init === null) {
    return undefined;
  }
  const index = init.attributeNames.indexOf(name);
  return index === -1 ? undefined : init.attributeValues[index];
}

export function appendPendingElementInit(parent: Node, child: Node): boolean {
  const init = child._pendingInit;
  if (init === null || init.attributeValues.includes(null)) {
    return false;
  }

  const textContent = init.hasTextContent ? init.textContent : undefined;
  const document = parent.ownerDocument;
  if (!document) {
    return false;
  }
  const native = document._native;
  const { attributeNames, attributeValues } = init;
  // Converting a JavaScript array to a Vec costs napi calls per entry, so the common
  // shapes, no attribute or one, pass their strings as arguments.
  if (attributeNames.length === 0) {
    native.appendChildWithTextInit(parent._nativeId, child._nativeId, textContent);
  } else if (attributeNames.length === 1) {
    native.appendChildWithAttributeAndTextInit(
      parent._nativeId,
      child._nativeId,
      attributeNames[0],
      attributeValues[0] as string,
      textContent
    );
  } else {
    native.appendChildWithElementInit(
      parent._nativeId,
      child._nativeId,
      attributeNames,
      attributeValues as string[],
      textContent
    );
  }
  releasePendingElementInit(child, init);
  return true;
}

export function flushPendingElementInit(node: Node): void {
  // Only elements get an init, so this needs no type check first; it runs on every tree read.
  const init = node._pendingInit;
  if (init === null) {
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
  releasePendingElementInit(node, init);
  document._bumpMutationVersion();
}
