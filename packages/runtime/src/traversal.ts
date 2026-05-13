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
  currentNode: Node;
  readonly root: Node;
  readonly whatToShow: number;
  readonly filter: NodeFilterCallback | null;
  readonly #document: Document;
  readonly #nodeIds: readonly NodeId[];
  #index = 0;

  constructor(
    root: Node,
    whatToShow: number = NodeFilter.SHOW_ALL,
    filter: NodeFilterCallback | null = null
  ) {
    this.root = root;
    this.currentNode = root;
    this.whatToShow = whatToShow;
    this.filter = filter;
    const order = nativeDocumentOrder(root, whatToShow);
    this.#document = order.document;
    this.#nodeIds = order.ids;
  }

  nextNode(): Node | null {
    for (let index = this.#index + 1; index < this.#nodeIds.length; index++) {
      const node = this.#document._wrap(this.#nodeIds[index]);
      if (this.#accepts(node)) {
        this.#index = index;
        this.currentNode = node;
        return node;
      }
    }
    return null;
  }

  previousNode(): Node | null {
    for (let index = this.#index - 1; index >= 0; index--) {
      const node = this.#document._wrap(this.#nodeIds[index]);
      if (this.#accepts(node)) {
        this.#index = index;
        this.currentNode = node;
        return node;
      }
    }
    return null;
  }

  #accepts(node: Node): boolean {
    if (!(this.whatToShow & nodeFilterMaskFor(node))) {
      return false;
    }
    if (!this.filter) {
      return true;
    }
    const result =
      typeof this.filter === "function" ? this.filter(node) : this.filter.acceptNode(node);
    return result === NodeFilter.FILTER_ACCEPT;
  }
}

export class NodeIterator {
  readonly root: Node;
  readonly whatToShow: number;
  readonly filter: NodeFilterCallback | null;
  readonly #document: Document;
  readonly #nodeIds: readonly NodeId[];
  #index = -1;

  constructor(
    root: Node,
    whatToShow: number = NodeFilter.SHOW_ALL,
    filter: NodeFilterCallback | null = null
  ) {
    this.root = root;
    this.whatToShow = whatToShow;
    this.filter = filter;
    const order = nativeDocumentOrder(root, whatToShow);
    this.#document = order.document;
    this.#nodeIds = order.ids;
  }

  nextNode(): Node | null {
    for (let index = this.#index + 1; index < this.#nodeIds.length; index++) {
      const node = this.#document._wrap(this.#nodeIds[index]);
      if (this.#accepts(node)) {
        this.#index = index;
        return node;
      }
    }
    return null;
  }

  previousNode(): Node | null {
    for (let index = this.#index - 1; index >= 0; index--) {
      const node = this.#document._wrap(this.#nodeIds[index]);
      if (this.#accepts(node)) {
        this.#index = index;
        return node;
      }
    }
    return null;
  }

  detach(): void {}

  #accepts(node: Node): boolean {
    if (!(this.whatToShow & nodeFilterMaskFor(node))) {
      return false;
    }
    if (!this.filter) {
      return true;
    }
    const result =
      typeof this.filter === "function" ? this.filter(node) : this.filter.acceptNode(node);
    return result === NodeFilter.FILTER_ACCEPT;
  }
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
