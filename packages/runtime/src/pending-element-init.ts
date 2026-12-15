import { Element, Node, type Document } from "./index.js";
import { mayObserveParentlessNode } from "./mutation.js";
import { NODE_DOCUMENT, NODE_ID, PENDING_INIT } from "./internal-symbols.js";
import { FLAG_HAS_STYLE_ATTR } from "./tree-links.js";

export interface PendingElementInit {
  // Parallel arrays rather than a Map: most elements get a few attributes before insertion.
  // Removals aren't deferred: a removed attribute set again goes last, as in Chromium, which
  // an entry kept in place can't express.
  attributeNames: string[];
  attributeValues: string[];
  hasTextContent: boolean;
  textContent: string;
  hasDirtyStyle: boolean;
  // Whether an inline style write created the `"style"` entry and script hasn't read it:
  // Chromium adds that attribute only when it is first read, so until then it stays last
  // (the store's `unsynced_style_attributes` once the init is applied).
  styleUnsynced: boolean;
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
      textContent: "",
      hasDirtyStyle: false,
      styleUnsynced: false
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
    init.hasDirtyStyle = false;
    init.styleUnsynced = false;
    initPool.push(init);
  }
}

/** Ensures a `"style"` slot exists in `element`'s pending init and marks it dirty for lazy serialization. */
/**
 * Whether the store, as opposed to the pending init, holds a `"style"` attribute (a clone
 * keeps its source's), without counting as script reading it.
 */
export function storeHasStyleAttribute(element: Element): boolean {
  const document = element[NODE_DOCUMENT];
  const id = element[NODE_ID];
  const flags = document._links.flags(id);
  if (flags !== undefined && (flags & FLAG_HAS_STYLE_ATTR) === 0) {
    return false;
  }
  return document._native.hasStyleAttributeUnobserved(id);
}

export function markPendingElementStyleDirty(element: Element): void {
  const init = pendingElementInitFor(element);
  if (init.attributeNames.indexOf("style") === -1) {
    init.attributeNames.push("style");
    init.attributeValues.push("");
    init.styleUnsynced = !storeHasStyleAttribute(element);
  }
  init.hasDirtyStyle = true;
}

/** Materializes a dirty inline `style` declaration into `init`'s `"style"` slot once. */
function materializePendingStyle(node: Node, init: PendingElementInit): void {
  if (!init.hasDirtyStyle) {
    return;
  }
  init.hasDirtyStyle = false;
  const cssText = (node as unknown as Element)._materializePendingStyleCssText();
  if (cssText !== null) {
    const index = init.attributeNames.indexOf("style");
    if (index !== -1) {
      init.attributeValues[index] = cssText;
    } else {
      init.attributeNames.push("style");
      init.attributeValues.push(cssText);
    }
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
  hasObservers: boolean,
  hasCustomElements: boolean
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
    if (init.styleUnsynced) {
      // Before the unread `"style"` entry, which is last.
      const last = init.attributeNames.length - 1;
      init.attributeNames.splice(last, 0, name);
      init.attributeValues.splice(last, 0, value);
    } else {
      init.attributeNames.push(name);
      init.attributeValues.push(value);
    }
  } else {
    init.attributeValues[index] = value;
  }
  if (name === "style") {
    init.hasDirtyStyle = false;
    init.styleUnsynced = false;
  }
}

/** `setPendingElementAttribute` of `"style"` for a write through the element's declaration. */
export function setPendingElementStyleFromDeclaration(element: Element, value: string): void {
  const init = pendingElementInitFor(element);
  const index = init.attributeNames.indexOf("style");
  if (index === -1) {
    init.attributeNames.push("style");
    init.attributeValues.push(value);
    init.styleUnsynced = !storeHasStyleAttribute(element);
  } else {
    init.attributeValues[index] = value;
  }
  init.hasDirtyStyle = false;
}

/**
 * After `setAttribute("style")` on behalf of an inline style write that created the attribute:
 * keeps it last until script reads it, as Chromium adds it only then.
 */
export function notePendingElementStyleUnsynced(element: Element): void {
  const init = element[PENDING_INIT];
  if (init !== null && init.attributeNames[init.attributeNames.length - 1] === "style") {
    init.styleUnsynced = true;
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
  if (name === "style") {
    init.hasDirtyStyle = false;
    init.styleUnsynced = false;
  }
}

export function pendingElementAttribute(element: Element, name: string): string | undefined {
  const init = element[PENDING_INIT];
  if (init === null) {
    return undefined;
  }
  if (name === "style") {
    if (init.hasDirtyStyle) {
      materializePendingStyle(element, init);
    }
    init.styleUnsynced = false;
  }
  const index = init.attributeNames.indexOf(name);
  return index === -1 ? undefined : init.attributeValues[index];
}

export function appendPendingElementInit(
  parent: Node,
  child: Node,
  // The parent's document when the caller has read it: appendChild passes it, so the parent's
  // NODE_DOCUMENT, a megamorphic load across element classes, is read once per append (t683
  // step b; the reason is at appendChildSteps in dom/node.ts).
  parentDocument?: Document
): boolean {
  const init = child[PENDING_INIT];
  if (init === null) {
    return false;
  }
  if (init.hasDirtyStyle) {
    materializePendingStyle(child, init);
  }

  const textContent = init.hasTextContent ? init.textContent : undefined;
  const document =
    parentDocument ?? (parent as unknown as { [NODE_DOCUMENT]: Document | null })[NODE_DOCUMENT];
  if (!document) {
    return false;
  }
  const native = document._native;
  const { attributeNames, attributeValues } = init;
  // Converting a JavaScript array to a Vec costs napi calls per entry, more than the
  // setAttribute calls it saves (t282: 5-15% slower per element with 2 to 6 attributes), so
  // the insertion takes the last attribute and the text as arguments, after a setAttribute
  // call for each other attribute.
  const parentId = (parent as unknown as { [NODE_ID]: number })[NODE_ID];
  const childId = (child as unknown as { [NODE_ID]: number })[NODE_ID];
  const last = attributeNames.length - 1;
  if (last === -1) {
    native.appendChildWithTextInit(parentId, childId, textContent);
  } else {
    for (let index = 0; index < last; index++) {
      native.setAttribute(childId, attributeNames[index], attributeValues[index]);
    }
    native.appendChildWithAttributeAndTextInit(
      parentId,
      childId,
      attributeNames[last],
      attributeValues[last],
      textContent
    );
  }
  if (init.styleUnsynced) {
    native.noteStyleAttributeUnsynced(childId);
  }
  releasePendingElementInit(child, init);
  return true;
}

export function insertBeforePendingElementInit(
  parent: Node,
  child: Node,
  referenceNode: Node | null
): boolean {
  if (referenceNode === null) {
    return appendPendingElementInit(parent, child);
  }
  const init = child[PENDING_INIT];
  if (init === null) {
    return false;
  }
  if (init.hasDirtyStyle) {
    materializePendingStyle(child, init);
  }
  const document = (parent as unknown as { [NODE_DOCUMENT]: Document | null })[NODE_DOCUMENT];
  if (!document) {
    return false;
  }
  const native = document._native as typeof document._native & {
    insertBeforeWithTextInit?(
      parentId: number,
      childId: number,
      referenceId: number | null,
      textContent?: string
    ): number;
    insertBeforeWithAttributeAndTextInit?(
      parentId: number,
      childId: number,
      referenceId: number | null,
      attributeName: string,
      attributeValue: string,
      textContent?: string
    ): number;
  };
  if (!native.insertBeforeWithTextInit || !native.insertBeforeWithAttributeAndTextInit) {
    return false;
  }
  const textContent = init.hasTextContent ? init.textContent : undefined;
  const { attributeNames, attributeValues } = init;
  const parentId = (parent as unknown as { [NODE_ID]: number })[NODE_ID];
  const childId = (child as unknown as { [NODE_ID]: number })[NODE_ID];
  const refId = (referenceNode as unknown as { [NODE_ID]: number })[NODE_ID];
  const last = attributeNames.length - 1;
  if (last === -1) {
    native.insertBeforeWithTextInit(parentId, childId, refId, textContent);
  } else {
    for (let index = 0; index < last; index++) {
      native.setAttribute(childId, attributeNames[index], attributeValues[index]);
    }
    native.insertBeforeWithAttributeAndTextInit(
      parentId,
      childId,
      refId,
      attributeNames[last],
      attributeValues[last],
      textContent
    );
  }
  if (init.styleUnsynced) {
    native.noteStyleAttributeUnsynced(childId);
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
  if (init.hasDirtyStyle) {
    materializePendingStyle(node, init);
  }
  const document = (node as unknown as { [NODE_DOCUMENT]: Document | null })[NODE_DOCUMENT];
  if (!document) {
    return;
  }

  const nodeId = (node as unknown as { [NODE_ID]: number })[NODE_ID];
  const { attributeNames, attributeValues } = init;
  for (let index = 0; index < attributeNames.length; index++) {
    document._native.setAttribute(nodeId, attributeNames[index], attributeValues[index]);
  }
  if (init.styleUnsynced) {
    document._native.noteStyleAttributeUnsynced(nodeId);
  }
  if (init.hasTextContent) {
    document._native.setTextContent(nodeId, init.textContent);
  }
  releasePendingElementInit(node, init);
  document._bumpMutationVersion();
}
