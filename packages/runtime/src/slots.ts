import { afterCustomElementReactions } from "./custom-element-lifecycle.js";
import { Event } from "./events/event.js";
import { Comment, Element, HTMLSlotElement, ShadowRoot, type Node } from "./index.js";

const elementShadowRootSymbol = Symbol.for("shadowRoot");
const manuallyAssignedSlot = new WeakMap<Node, HTMLSlotElement>();

export type SlotChangeSnapshot = Map<HTMLSlotElement, Node[]>;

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

export function slotChangeSnapshotForHost(
  host: Node,
  changedNode?: Node
): SlotChangeSnapshot | null {
  if (changedNode instanceof Comment || !(host instanceof Element)) {
    return null;
  }
  const shadowRoot = (host as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
  if (!(shadowRoot instanceof ShadowRoot)) {
    return null;
  }
  if (!host.isConnected) {
    return null;
  }
  return slotSnapshot(shadowRoot);
}

export function slotChangeSnapshotForSlottable(node: Node): SlotChangeSnapshot | null {
  return node.parentNode ? slotChangeSnapshotForHost(node.parentNode, node) : null;
}

export function slotChangeSnapshotForSlot(slot: HTMLSlotElement): SlotChangeSnapshot | null {
  const root = slot.getRootNode();
  if (!(root instanceof ShadowRoot) || !root.host.isConnected) {
    return null;
  }
  return new Map([[slot, slot.assignedNodes()]]);
}

function slotSnapshot(root: ShadowRoot): SlotChangeSnapshot {
  const snapshot: SlotChangeSnapshot = new Map();
  for (const slot of root.querySelectorAll("slot")) {
    if (slot instanceof HTMLSlotElement) {
      snapshot.set(slot, slot.assignedNodes());
    }
  }
  return snapshot;
}

export function notifySlotChanges(snapshot: SlotChangeSnapshot | null): void {
  if (!snapshot) {
    return;
  }
  for (const [slot, before] of snapshot) {
    if (!sameNodeList(before, slot.assignedNodes())) {
      dispatchSlotChange(slot);
    }
  }
}

export function notifyConnectedSlotChanges(node: Node): void {
  if (!(node instanceof Element)) {
    return;
  }
  const shadowRoot = (node as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
  if (!(shadowRoot instanceof ShadowRoot)) {
    return;
  }
  if (!node.isConnected) {
    return;
  }
  for (const slot of shadowRoot.querySelectorAll("slot")) {
    if (
      slot instanceof HTMLSlotElement &&
      slot.assignedNodes().some((assigned) => !(assigned instanceof Comment))
    ) {
      dispatchSlotChange(slot);
    }
  }
}

function sameNodeList(left: Node[], right: Node[]): boolean {
  return left.length === right.length && left.every((node, index) => node === right[index]);
}

function dispatchSlotChange(slot: HTMLSlotElement): void {
  // After the operation's custom element reactions, as Chromium's microtask runs it.
  afterCustomElementReactions(() => slot.dispatchEvent(new Event("slotchange", { bubbles: true })));
}
