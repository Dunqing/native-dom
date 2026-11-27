import type { Document, Node, NodeId } from "./index.js";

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

export class TreeWalker {
  // Readonly attributes, as accessors on the prototype like Web IDL's.
  readonly #root: Node;
  readonly #whatToShow: number;
  readonly #filter: NodeFilterCallback | null;
  #currentNode: Node;

  constructor(
    root: Node,
    whatToShow: number = NodeFilter.SHOW_ALL,
    filter: NodeFilterCallback | null = null
  ) {
    if (!isNode(root)) {
      throw new TypeError("Parameter 1 was not of type Node.");
    }
    this.#root = root;
    this.#currentNode = root;
    this.#whatToShow = whatToShow >>> 0;
    this.#filter = filter;
  }

  get root(): Node {
    return this.#root;
  }

  get whatToShow(): number {
    return this.#whatToShow;
  }

  get filter(): NodeFilterCallback | null {
    return this.#filter;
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

  nextNode(): Node | null {
    let node: Node | null = this.#currentNode;
    let result: number = NodeFilter.FILTER_ACCEPT;

    while (node) {
      while (result !== NodeFilter.FILTER_REJECT && node.firstChild) {
        node = node.firstChild;
        result = this.#filterNode(node);
        if (result === NodeFilter.FILTER_ACCEPT) {
          this.#currentNode = node;
          return node;
        }
      }

      while (node) {
        if (node === this.root) {
          return null;
        }
        if (node.nextSibling) {
          node = node.nextSibling;
          break;
        }
        node = node.parentNode;
      }

      if (!node) {
        return null;
      }

      result = this.#filterNode(node);
      if (result === NodeFilter.FILTER_ACCEPT) {
        this.#currentNode = node;
        return node;
      }
    }

    return null;
  }

  previousNode(): Node | null {
    let node: Node | null = this.#currentNode;

    while (node && node !== this.root) {
      let sibling = node.previousSibling;
      while (sibling) {
        let candidate = sibling;
        let result = this.#filterNode(candidate);
        while (result !== NodeFilter.FILTER_REJECT && candidate.lastChild) {
          candidate = candidate.lastChild;
          result = this.#filterNode(candidate);
        }
        if (result === NodeFilter.FILTER_ACCEPT) {
          this.#currentNode = candidate;
          return candidate;
        }
        sibling = candidate.previousSibling;
      }

      if (!node.parentNode || node.parentNode === this.root) {
        return null;
      }

      node = node.parentNode;
      if (this.#filterNode(node) === NodeFilter.FILTER_ACCEPT) {
        this.#currentNode = node;
        return node;
      }
    }

    return null;
  }

  parentNode(): Node | null {
    let node: Node | null = this.#currentNode;
    while (node && node !== this.root) {
      node = node.parentNode;
      if (node && this.#filterNode(node) === NodeFilter.FILTER_ACCEPT) {
        this.#currentNode = node;
        return node;
      }
    }
    return null;
  }

  firstChild(): Node | null {
    return this.#traverseChildren("first");
  }

  lastChild(): Node | null {
    return this.#traverseChildren("last");
  }

  nextSibling(): Node | null {
    return this.#traverseSiblings("next");
  }

  previousSibling(): Node | null {
    return this.#traverseSiblings("previous");
  }

  #filterNode(node: Node): number {
    const mask = nodeFilterMaskFor(node);
    if (mask && (this.whatToShow & mask) === 0) {
      return NodeFilter.FILTER_SKIP;
    }
    if (!this.filter) {
      return NodeFilter.FILTER_ACCEPT;
    }
    return typeof this.filter === "function" ? this.filter(node) : this.filter.acceptNode(node);
  }

  #traverseChildren(type: "first" | "last"): Node | null {
    const start = this.#currentNode;
    let node = type === "first" ? start.firstChild : start.lastChild;

    while (node) {
      const result = this.#filterNode(node);
      if (result === NodeFilter.FILTER_ACCEPT) {
        this.#currentNode = node;
        return node;
      }

      if (result === NodeFilter.FILTER_SKIP) {
        const child = type === "first" ? node.firstChild : node.lastChild;
        if (child) {
          node = child;
          continue;
        }
      }

      while (node) {
        const sibling = type === "first" ? node.nextSibling : node.previousSibling;
        if (sibling) {
          node = sibling;
          break;
        }
        const parent: Node | null = node.parentNode;
        if (!parent || parent === this.root || parent === start) {
          return null;
        }
        node = parent;
      }
    }

    return null;
  }

  #traverseSiblings(type: "next" | "previous"): Node | null {
    let node: Node | null = this.#currentNode;
    if (node === this.root) {
      return null;
    }

    while (node) {
      let sibling = type === "next" ? node.nextSibling : node.previousSibling;
      while (sibling) {
        const candidate = sibling;
        const result = this.#filterNode(candidate);
        if (result === NodeFilter.FILTER_ACCEPT) {
          this.#currentNode = candidate;
          return candidate;
        }

        sibling = type === "next" ? candidate.firstChild : candidate.lastChild;
        if (result === NodeFilter.FILTER_REJECT || !sibling) {
          sibling = type === "next" ? candidate.nextSibling : candidate.previousSibling;
        }
      }

      node = node.parentNode;
      if (!node || node === this.root) {
        return null;
      }
      if (this.#filterNode(node) === NodeFilter.FILTER_ACCEPT) {
        return null;
      }
    }

    return null;
  }
}

function acceptsNode(node: Node, whatToShow: number, filter: NodeFilterCallback | null): boolean {
  if (!(whatToShow & nodeFilterMaskFor(node))) {
    return false;
  }
  if (!filter) {
    return true;
  }
  const result = typeof filter === "function" ? filter(node) : filter.acceptNode(node);
  return result === NodeFilter.FILTER_ACCEPT;
}

function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Node).nodeType === "number" &&
    typeof (value as Node)._nativeId !== "undefined"
  );
}

export class NodeIterator {
  // Readonly attributes, as accessors on the prototype like Web IDL's.
  readonly #root: Node;
  readonly #whatToShow: number;
  readonly #filter: NodeFilterCallback | null;
  readonly #document: Document;
  readonly #nodeIds: readonly NodeId[];
  #index = -1;

  constructor(
    root: Node,
    whatToShow: number = NodeFilter.SHOW_ALL,
    filter: NodeFilterCallback | null = null
  ) {
    this.#root = root;
    this.#whatToShow = whatToShow >>> 0;
    this.#filter = filter;
    const order = nativeDocumentOrder(root, this.#whatToShow);
    this.#document = order.document;
    this.#nodeIds = order.ids;
  }

  get root(): Node {
    return this.#root;
  }

  get whatToShow(): number {
    return this.#whatToShow;
  }

  get filter(): NodeFilterCallback | null {
    return this.#filter;
  }

  nextNode(): Node | null {
    for (let index = this.#index + 1; index < this.#nodeIds.length; index++) {
      const node = this.#document._wrap(this.#nodeIds[index]);
      if (acceptsNode(node, this.whatToShow, this.filter)) {
        this.#index = index;
        return node;
      }
    }
    return null;
  }

  previousNode(): Node | null {
    for (let index = this.#index - 1; index >= 0; index--) {
      const node = this.#document._wrap(this.#nodeIds[index]);
      if (acceptsNode(node, this.whatToShow, this.filter)) {
        this.#index = index;
        return node;
      }
    }
    return null;
  }

  detach(): void {}
}

function nativeDocumentOrder(
  root: Node,
  whatToShow: number = NodeFilter.SHOW_ALL
): { document: Document; ids: readonly NodeId[] } {
  const document = root.nodeType === 9 ? (root as Document) : root.ownerDocument;
  if (!document) {
    throw new Error("Node has no owner document");
  }
  return {
    document,
    ids:
      whatToShow === NodeFilter.SHOW_ALL
        ? document._native.documentOrderIds(root._nativeId)
        : document._native.documentOrderIdsByFilter(root._nativeId, whatToShow >>> 0)
  };
}

function nodeFilterMaskFor(node: Node): number {
  switch (node.nodeType) {
    case 1:
      return NodeFilter.SHOW_ELEMENT;
    case 3:
      return NodeFilter.SHOW_TEXT;
    case 8:
      return NodeFilter.SHOW_COMMENT;
    case 9:
      return NodeFilter.SHOW_DOCUMENT;
    case 10:
      return NodeFilter.SHOW_DOCUMENT_TYPE;
    case 11:
      return NodeFilter.SHOW_DOCUMENT_FRAGMENT;
    default:
      return 0;
  }
}
