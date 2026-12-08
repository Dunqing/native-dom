import type { Document } from "./dom/document.js";
import { Event, trustedEvent } from "./events/event.js";
import { HTMLSlotElement, ShadowRoot, type Node } from "./index.js";
import type { NodeId } from "./node-id.js";

const manuallyAssignedSlot = new WeakMap<Node, HTMLSlotElement>();

export function clearManualSlotAssignment(node: Node, slot: HTMLSlotElement): void {
  if (manuallyAssignedSlot.get(node) === slot) {
    manuallyAssignedSlot.delete(node);
  }
}

// Whether any slot has been assigned nodes manually in this runtime.
let manualSlotAssignments = false;

export function setManualSlotAssignment(node: Node, slot: HTMLSlotElement): void {
  manualSlotAssignments = true;
  manuallyAssignedSlot.set(node, slot);
}

/** Whether HTMLSlotElement.assign has assigned any node, which native-core doesn't see. */
export function hasManualSlotAssignments(): boolean {
  return manualSlotAssignments;
}

export function manualSlotForNode(node: Node): HTMLSlotElement | undefined {
  return manuallyAssignedSlot.get(node);
}

// Slots that HTMLSlotElement.assign() signaled, by document, until its next take. The store
// signals every other change (docs/design/shadow-dom.md, "slotchange").
const assignSignals = new WeakMap<Document, HTMLSlotElement[]>();

/**
 * Signals `slots` for a slotchange event at `document`'s next mutation observer microtask:
 * the slots whose assigned nodes an assign() call changed.
 */
export function signalSlotChanges(document: Document, slots: readonly HTMLSlotElement[]): void {
  if (slots.length === 0) {
    return;
  }
  let signaled = assignSignals.get(document);
  if (signaled === undefined) {
    signaled = [];
    assignSignals.set(document, signaled);
  }
  for (const slot of slots) {
    if (!signaled.includes(slot)) {
      signaled.push(slot);
    }
  }
  document._queueSlotChanges();
}

/**
 * The DOM Standard's signal slots list of `document`, which its mutation observer microtask
 * takes before it calls the observers back, and a function that fires each slot's
 * slotchange event after them; null when no slot was signaled.
 */
export function takeSlotChanges(document: Document): (() => void) | null {
  const signaled = assignSignals.get(document);
  if (signaled !== undefined) {
    assignSignals.delete(document);
  }
  const changes = document._native.takeSlotChanges() as NodeId[] | null;
  if (changes === null && signaled === undefined) {
    return null;
  }
  const slots: HTMLSlotElement[] = signaled ?? [];
  if (changes !== null) {
    for (let index = 0; index < changes.length; index += 2) {
      const kind = changes[index];
      const id = changes[index + 1];
      let slot: HTMLSlotElement | null | undefined;
      if (kind === 0) {
        slot = document._wrap(id) as HTMLSlotElement;
      } else if (kind === 1) {
        // Fallback content of a slot in a tree with manual assignment.
        const candidate = document._wrap(id) as HTMLSlotElement;
        slot = candidate.assignedNodes().length === 0 ? candidate : null;
      } else if (kind === 2) {
        // A host child inserted or removed: the slot it is manually assigned to, if that slot
        // is in the host's shadow tree (the root's id is in the next pair).
        const rootId = changes[index + 3];
        index += 2;
        const child = document._existingWrapper(id);
        const assigned = child && manualSlotForNode(child);
        const root = assigned?.getRootNode();
        slot = root instanceof ShadowRoot && root._nativeId === rootId ? assigned : null;
      } else {
        // A slot inserted into or removed from a tree with manual assignment: signaled if
        // nodes of that tree's host are manually assigned to it (the root is in the next pair).
        const root = document._existingWrapper(changes[index + 3]);
        index += 2;
        const candidate = document._existingWrapper(id);
        slot =
          candidate instanceof HTMLSlotElement &&
          root instanceof ShadowRoot &&
          candidate._hasManualNodesOf(root.host)
            ? candidate
            : null;
      }
      if (slot instanceof HTMLSlotElement && !slots.includes(slot)) {
        slots.push(slot);
      }
    }
  }
  if (slots.length === 0) {
    return null;
  }
  return () => {
    for (const slot of slots) {
      slot.dispatchEvent(trustedEvent(new Event("slotchange", { bubbles: true })));
    }
  };
}
