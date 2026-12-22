import {
  notifyCustomElementAdopted,
  setRegistryOverride,
  registryOf
} from "./custom-element-lifecycle.js";
import { noteShadowRootAdopted } from "./layout/rendering.js";
import { captureLiveRanges, restoreLiveRanges } from "./range.js";
import { adoptMutationRegistrations } from "./mutation.js";
import { syncSelectorFormState } from "./html-state.js";
import { flushPendingElementInit } from "./pending-element-init.js";
import { adoptAttributeNodes } from "./attribute-nodes.js";
import { Element, HTMLElement, ShadowRoot, type Document, type Node } from "./index.js";
import type { NodeId } from "./node-id.js";
import { documentOf, NODE_DOCUMENT, NODE_ID } from "./internal-symbols.js";

/**
 * Adopts `node`, from another document, into `document`: the store copies its subtree, shadow
 * trees and template contents included, into `document`'s store in one native call, and each
 * wrapper moves to its node's copy, keeping its identity and what it holds (listeners,
 * expandos, form state). The original nodes are freed with the old document's wrappers.
 */
export function adoptNodeIntoDocument<T extends Node>(document: Document, node: T): T {
  node.parentNode?._removeChild(node);
  const oldDocument = documentOf(node);
  // Live ranges in the subtree move with it to the new document's store.
  const ranges = captureLiveRanges(node);
  flushPendingElementInit(node);
  if (node instanceof Element && node._hasDirtyStyle()) {
    node._flushDirtyStyle();
  }
  if (oldDocument._hasDirtyStyles()) {
    oldDocument._flushDirtyStyles();
  }
  const allPairs = oldDocument._hasRecordedElementNames();
  const pairs = document._native.importNodeFrom(
    oldDocument._native,
    node._nativeId,
    true,
    true,
    allPairs
  );
  if (allPairs) {
    document._copyImportedElementNames(oldDocument, pairs);
  }
  for (let index = 1; index < pairs.length; index += 2) {
    const wrapper = oldDocument._existingWrapper(pairs[index]);
    if (wrapper !== undefined) {
      moveWrapper(document, oldDocument, wrapper, pairs[index + 1]);
    }
  }
  restoreLiveRanges(ranges);
  if (oldDocument._textareaSelectionSet) {
    document._textareaSelectionSet = true;
  }
  document._detailsFlags |= oldDocument._detailsFlags;
  if (oldDocument._mayRunCustomElementReactions()) {
    document._hasAdoptedCustomElements = true;
    notifyCustomElementAdopted(node, oldDocument, document);
  }
  return node;
}

/** Points `wrapper`, of a node `oldDocument` holds, at `id`, its copy in `document`. */
function moveWrapper(document: Document, oldDocument: Document, wrapper: Node, id: NodeId): void {
  const mutable = wrapper as unknown as { [NODE_DOCUMENT]: Document; [NODE_ID]: NodeId };
  const registry =
    oldDocument._hasScopedRegistries &&
    (wrapper instanceof Element || wrapper instanceof ShadowRoot)
      ? registryOf(wrapper)
      : undefined;
  oldDocument._wrapperAdoptedAway(wrapper);
  adoptMutationRegistrations(wrapper, oldDocument, document, id);
  mutable[NODE_DOCUMENT] = document;
  mutable[NODE_ID] = id;
  document._storeWrapper(id, wrapper);
  if (registry && !registry._document()) setRegistryOverride(wrapper, registry);
  if (wrapper instanceof Element) {
    adoptAttributeNodes(wrapper, document);
  }
  if (wrapper instanceof HTMLElement) {
    syncSelectorFormState(wrapper);
  } else if (wrapper instanceof ShadowRoot) {
    wrapper._adopted();
    noteShadowRootAdopted(wrapper);
  }
}
