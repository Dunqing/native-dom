import { Element, Node } from "./index.js";
import { hasMutationObservers, mayObserveParentlessNode } from "./mutation.js";
import { PENDING_INIT } from "./internal-symbols.js";

export interface PendingElementInit {
  // Parallel arrays rather than a Map: most elements get a few attributes before insertion.
  // Removals aren't deferred: a removed attribute set again goes last, as in Chromium, which
  // an entry kept in place can't express.
  attributeNames: string[];
  attributeValues: string[];
  hasTextContent: boolean;
  textContent: string;
}

// A node keeps its pending init in its `PENDING_INIT` field, not in a WeakMap: a side-table
// entry per created element is an ephemeron that outlives scavenges, and the field read is
// cheaper on every tree read. Applied inits go back to a small pool, as trees are built
// one element at a time and each init is applied before the next is needed.
const initPool: PendingElementInit[] = [];

function pendingElementInitFor(element: Element): PendingElementInit {
  let init = element[PENDING_INIT];
  if (init === null) {
    init = initPool.pop() ?? {
      attributeNames: [],
      attributeValues: [],
      hasTextContent: false,
      textContent: ""
    };
    element[PENDING_INIT] = init;
  }
  return init;
}

function releasePendingElementInit(node: Node, init: PendingElementInit): void {
  node[PENDING_INIT] = null;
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
  return (target as { [PENDING_INIT]?: PendingElementInit | null })[PENDING_INIT] != null;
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
  hasObservers = node.ownerDocument !== null && hasMutationObservers(node.ownerDocument),
  hasCustomElements = node.ownerDocument?._hasCustomElementDefinitions() ?? false
): boolean {
  const document = node.ownerDocument;
  return (
    node instanceof Element &&
    document !== null &&
    !hasCustomElements &&
    (node[PENDING_INIT] !== null || node._isIsolated()) &&
    !(hasObservers && mayObserveParentlessNode(node))
  );
}

export function setPendingElementTextContent(element: Element, value: string): void {
  const init = pendingElementInitFor(element);
  init.hasTextContent = true;
  init.textContent = value;
}

export function setPendingElementAttribute(element: Element, name: string, value: string): void {
  const init = pendingElementInitFor(element);
  const index = init.attributeNames.indexOf(name);
  if (index === -1) {
    init.attributeNames.push(name);
    init.attributeValues.push(value);
  } else {
    init.attributeValues[index] = value;
  }
}

/** Drops `name` from `element`'s pending init; the caller removes it from the store too. */
export function removePendingElementAttribute(element: Element, name: string): void {
  const init = element[PENDING_INIT];
  if (init === null) {
    return;
  }
  const index = init.attributeNames.indexOf(name);
  if (index !== -1) {
    init.attributeNames.splice(index, 1);
    init.attributeValues.splice(index, 1);
  }
}

export function pendingElementAttribute(element: Element, name: string): string | undefined {
  const init = element[PENDING_INIT];
  if (init === null) {
    return undefined;
  }
  const index = init.attributeNames.indexOf(name);
  return index === -1 ? undefined : init.attributeValues[index];
}

export function appendPendingElementInit(parent: Node, child: Node): boolean {
  const init = child[PENDING_INIT];
  if (init === null) {
    return false;
  }

  const textContent = init.hasTextContent ? init.textContent : undefined;
  const document = parent.ownerDocument;
  if (!document) {
    return false;
  }
  const native = document._native;
  const { attributeNames, attributeValues } = init;
  // Converting a JavaScript array to a Vec costs napi calls per entry, more than the
  // setAttribute calls it saves (t282: 5-15% slower per element with 2 to 6 attributes), so
  // the insertion takes the last attribute and the text as arguments, after a setAttribute
  // call for each other attribute.
  const last = attributeNames.length - 1;
  if (last === -1) {
    native.appendChildWithTextInit(parent._nativeId, child._nativeId, textContent);
  } else {
    for (let index = 0; index < last; index++) {
      native.setAttribute(child._nativeId, attributeNames[index], attributeValues[index]);
    }
    native.appendChildWithAttributeAndTextInit(
      parent._nativeId,
      child._nativeId,
      attributeNames[last],
      attributeValues[last],
      textContent
    );
  }
  releasePendingElementInit(child, init);
  return true;
}

export function flushPendingElementInit(node: Node): void {
  // Only elements get an init, so this needs no type check first; it runs on every tree read.
  const init = node[PENDING_INIT];
  if (init === null) {
    return;
  }
  const document = node.ownerDocument;
  if (!document) {
    return;
  }

  const { attributeNames, attributeValues } = init;
  for (let index = 0; index < attributeNames.length; index++) {
    document._native.setAttribute(node._nativeId, attributeNames[index], attributeValues[index]);
  }
  if (init.hasTextContent) {
    document._native.setTextContent(node._nativeId, init.textContent);
  }
  releasePendingElementInit(node, init);
  document._bumpMutationVersion();
}
