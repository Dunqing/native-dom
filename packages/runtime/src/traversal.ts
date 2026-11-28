import { DOMException } from "./errors.js";
import type { Document, Node } from "./index.js";

export type NodeFilterCallback = ((node: Node) => number) | { acceptNode(node: Node): number };

export const NodeFilter = {
  FILTER_ACCEPT: 1,
  FILTER_REJECT: 2,
  FILTER_SKIP: 3,
  SHOW_ALL: 0xffffffff,
  SHOW_ELEMENT: 0x1,
  SHOW_ATTRIBUTE: 0x2,
  SHOW_TEXT: 0x4,
  SHOW_CDATA_SECTION: 0x8,
  SHOW_ENTITY_REFERENCE: 0x10,
  SHOW_ENTITY: 0x20,
  SHOW_PROCESSING_INSTRUCTION: 0x40,
  SHOW_COMMENT: 0x80,
  SHOW_DOCUMENT: 0x100,
  SHOW_DOCUMENT_TYPE: 0x200,
  SHOW_DOCUMENT_FRAGMENT: 0x400,
  SHOW_NOTATION: 0x800
} as const;

const FILTER_ACCEPT = NodeFilter.FILTER_ACCEPT;
const FILTER_REJECT = NodeFilter.FILTER_REJECT;
const FILTER_SKIP = NodeFilter.FILTER_SKIP;

// What TreeWalker and NodeIterator share: root, whatToShow, filter and the
// active flag that keeps a filter from re-entering its traverser.
interface Traverser {
  readonly root: Node;
  readonly whatToShow: number;
  readonly filter: NodeFilterCallback | null;
  active: boolean;
}

// The DOM Standard's "filter" a node: whatToShow first, then the filter,
// called as a Web IDL callback interface. Its result converts to unsigned short.
function filterNode(traverser: Traverser, node: Node, method: string, owner: string): number {
  if (traverser.active) {
    throw new DOMException(
      `Failed to execute '${method}' on '${owner}': The filter is already running.`,
      "InvalidStateError"
    );
  }
  if (((traverser.whatToShow >>> (node.nodeType - 1)) & 1) === 0) {
    return FILTER_SKIP;
  }
  const filter = traverser.filter;
  if (filter === null) {
    return FILTER_ACCEPT;
  }
  traverser.active = true;
  try {
    let result: unknown;
    if (typeof filter === "function") {
      result = (filter as (node: Node) => unknown).call(undefined, node);
    } else {
      const acceptNode = (filter as { acceptNode?: unknown }).acceptNode;
      if (typeof acceptNode !== "function") {
        throw new TypeError(
          `Failed to execute '${method}' on '${owner}': The provided callback is not callable.`
        );
      }
      result = acceptNode.call(filter, node);
    }
    const number = Number(result);
    return Number.isFinite(number) ? ((Math.trunc(number) % 65536) + 65536) % 65536 : 0;
  } finally {
    traverser.active = false;
  }
}

function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Node).nodeType === "number" &&
    typeof (value as Node)._nativeId !== "undefined"
  );
}

function assertRoot(root: unknown, owner: string): asserts root is Node {
  if (!isNode(root)) {
    throw new TypeError(
      `Failed to execute 'create${owner}' on 'Document': parameter 1 is not of type 'Node'.`
    );
  }
}

export class TreeWalker {
  // Readonly attributes, as accessors on the prototype like Web IDL's.
  readonly #state: Traverser;
  #currentNode: Node;

  constructor(
    root: Node,
    whatToShow: number = NodeFilter.SHOW_ALL,
    filter: NodeFilterCallback | null = null
  ) {
    assertRoot(root, "TreeWalker");
    this.#state = { root, whatToShow: whatToShow >>> 0, filter: filter ?? null, active: false };
    this.#currentNode = root;
  }

  get root(): Node {
    return this.#state.root;
  }

  get whatToShow(): number {
    return this.#state.whatToShow;
  }

  get filter(): NodeFilterCallback | null {
    return this.#state.filter;
  }

  get currentNode(): Node {
    return this.#currentNode;
  }

  set currentNode(node: Node) {
    if (!isNode(node)) {
      throw new TypeError(
        "Failed to set the 'currentNode' property on 'TreeWalker': Failed to convert value to 'Node'."
      );
    }
    this.#currentNode = node;
  }

  parentNode(): Node | null {
    let node: Node | null = this.#currentNode;
    while (node && node !== this.#state.root) {
      node = node.parentNode;
      if (node && this.#filter(node, "parentNode") === FILTER_ACCEPT) {
        this.#currentNode = node;
        return node;
      }
    }
    return null;
  }

  firstChild(): Node | null {
    return this.#traverseChildren(true, "firstChild");
  }

  lastChild(): Node | null {
    return this.#traverseChildren(false, "lastChild");
  }

  nextSibling(): Node | null {
    return this.#traverseSiblings(true, "nextSibling");
  }

  previousSibling(): Node | null {
    return this.#traverseSiblings(false, "previousSibling");
  }

  previousNode(): Node | null {
    const root = this.#state.root;
    let node: Node = this.#currentNode;
    while (node !== root) {
      let sibling = node.previousSibling;
      while (sibling) {
        node = sibling;
        let result = this.#filter(node, "previousNode");
        while (result !== FILTER_REJECT && node.lastChild) {
          node = node.lastChild;
          result = this.#filter(node, "previousNode");
        }
        if (result === FILTER_ACCEPT) {
          this.#currentNode = node;
          return node;
        }
        sibling = node.previousSibling;
      }
      const parent = node.parentNode;
      if (node === root || !parent) {
        return null;
      }
      node = parent;
      if (this.#filter(node, "previousNode") === FILTER_ACCEPT) {
        this.#currentNode = node;
        return node;
      }
    }
    return null;
  }

  nextNode(): Node | null {
    const root = this.#state.root;
    let node: Node = this.#currentNode;
    let result: number = FILTER_ACCEPT;
    for (;;) {
      while (result !== FILTER_REJECT && node.firstChild) {
        node = node.firstChild;
        result = this.#filter(node, "nextNode");
        if (result === FILTER_ACCEPT) {
          this.#currentNode = node;
          return node;
        }
      }
      let sibling: Node | null = null;
      let temporary: Node | null = node;
      while (temporary) {
        if (temporary === root) {
          return null;
        }
        sibling = temporary.nextSibling;
        if (sibling) {
          node = sibling;
          break;
        }
        temporary = temporary.parentNode;
      }
      if (!sibling) {
        return null;
      }
      result = this.#filter(node, "nextNode");
      if (result === FILTER_ACCEPT) {
        this.#currentNode = node;
        return node;
      }
    }
  }

  #filter(node: Node, method: string): number {
    return filterNode(this.#state, node, method, "TreeWalker");
  }

  #traverseChildren(first: boolean, method: string): Node | null {
    const current = this.#currentNode;
    const root = this.#state.root;
    let node = first ? current.firstChild : current.lastChild;
    while (node) {
      const result = this.#filter(node, method);
      if (result === FILTER_ACCEPT) {
        this.#currentNode = node;
        return node;
      }
      if (result === FILTER_SKIP) {
        const child = first ? node.firstChild : node.lastChild;
        if (child) {
          node = child;
          continue;
        }
      }
      while (node) {
        const sibling: Node | null = first ? node.nextSibling : node.previousSibling;
        if (sibling) {
          node = sibling;
          break;
        }
        const parent: Node | null = node.parentNode;
        if (!parent || parent === root || parent === current) {
          return null;
        }
        node = parent;
      }
    }
    return null;
  }

  #traverseSiblings(next: boolean, method: string): Node | null {
    const root = this.#state.root;
    let node: Node | null = this.#currentNode;
    if (node === root) {
      return null;
    }
    for (;;) {
      let sibling: Node | null = next ? node.nextSibling : node.previousSibling;
      while (sibling) {
        node = sibling;
        const result = this.#filter(node, method);
        if (result === FILTER_ACCEPT) {
          this.#currentNode = node;
          return node;
        }
        sibling = next ? node.firstChild : node.lastChild;
        if (result === FILTER_REJECT || !sibling) {
          sibling = next ? node.nextSibling : node.previousSibling;
        }
      }
      node = node.parentNode;
      if (!node || node === root) {
        return null;
      }
      if (this.#filter(node, method) === FILTER_ACCEPT) {
        return null;
      }
    }
  }
}

// A NodeIterator's reference and the candidate of a traversal in progress live
// in its root's native store, which moves them by the NodeIterator
// pre-removing steps whenever a node is removed. An iterator the program drops
// releases them when it is collected.
interface IteratorSlot {
  readonly store: Document;
  readonly handle: number;
}

const REFERENCE = 0;
const SHOW_COMMENT = NodeFilter.SHOW_COMMENT;
const SHOW_PROCESSING_INSTRUCTION = NodeFilter.SHOW_PROCESSING_INSTRUCTION;

const iteratorFinalizer = new FinalizationRegistry<IteratorSlot>(({ store, handle }) =>
  store._native.releaseNodeIterator(handle)
);

export class NodeIterator {
  // Readonly attributes, as accessors on the prototype like Web IDL's.
  readonly #state: Traverser;
  readonly #slot: IteratorSlot;

  constructor(
    root: Node,
    whatToShow: number = NodeFilter.SHOW_ALL,
    filter: NodeFilterCallback | null = null
  ) {
    assertRoot(root, "NodeIterator");
    this.#state = { root, whatToShow: whatToShow >>> 0, filter: filter ?? null, active: false };
    const store = (root as unknown as { _document: Document })._document;
    this.#slot = { store, handle: store._native.createNodeIterator(root._nativeId) };
    iteratorFinalizer.register(this, this.#slot);
  }

  get root(): Node {
    return this.#state.root;
  }

  get whatToShow(): number {
    return this.#state.whatToShow;
  }

  get filter(): NodeFilterCallback | null {
    return this.#state.filter;
  }

  get referenceNode(): Node {
    return this.#pointer(REFERENCE)[0];
  }

  get pointerBeforeReferenceNode(): boolean {
    return this.#pointer(REFERENCE)[1];
  }

  nextNode(): Node | null {
    return this.#traverse(true);
  }

  previousNode(): Node | null {
    return this.#traverse(false);
  }

  detach(): void {}

  #pointer(which: number): [Node, boolean] {
    const { store, handle } = this.#slot;
    const [id, before] = store._native.nodeIteratorPointer(handle, which) as [number, number];
    return [store._wrap(id), before === 1];
  }

  // The DOM Standard's traverse. The store steps the candidate past nodes
  // whatToShow rejects; a filter that removes nodes can move the candidate,
  // and an accepted candidate becomes the reference wherever it was moved to.
  #traverse(next: boolean): Node | null {
    const { store, handle } = this.#slot;
    const state = this.#state;
    const whatToShow = state.whatToShow;
    // The store shows comments for SHOW_PROCESSING_INSTRUCTION too, so with
    // only one of the two shown the runtime checks the node type.
    const commentOrInstruction = whatToShow & (SHOW_COMMENT | SHOW_PROCESSING_INSTRUCTION);
    const accept =
      state.filter === null &&
      (commentOrInstruction === 0 ||
        commentOrInstruction === (SHOW_COMMENT | SHOW_PROCESSING_INSTRUCTION));
    const method = next ? "nextNode" : "previousNode";
    let fromCandidate = false;
    for (;;) {
      const id = store._native.nodeIteratorStep(handle, next, whatToShow, fromCandidate, accept);
      if (id === null) {
        return null;
      }
      const node = store._wrap(id);
      if (accept) {
        return node;
      }
      fromCandidate = true;
      if (filterNode(state, node, method, "NodeIterator") === FILTER_ACCEPT) {
        store._native.acceptNodeIteratorCandidate(handle);
        return node;
      }
    }
  }
}
