import type { Node } from "./index.js";

const customElementCandidateSubtrees = new WeakSet<Node>();

export function markCustomElementCandidateSubtree(node: Node): void {
  customElementCandidateSubtrees.add(node);
}

export function customElementSubtreeMayHaveCandidates(node: Node): boolean {
  return customElementCandidateSubtrees.has(node);
}
