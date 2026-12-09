// DocumentType.
import type { NodeId } from "../node-id.js";
import { installNodeMixins, childNodeMembers, Node } from "./node.js";
import type { Document } from "./document.js";
import { NODE_DOCUMENT, NODE_ID } from "../internal-symbols.js";

export class DocumentType extends Node {
  constructor(document: Document, id: NodeId, nodeName: string | null = null) {
    // Only the runtime makes doctypes (createDocumentType, the parser), as in Chromium.
    if (typeof id !== "number") {
      throw new TypeError("Illegal constructor");
    }
    super(document, id, nodeName);
  }

  get name(): string {
    return this[NODE_DOCUMENT]._native.documentTypeName(this[NODE_ID]);
  }

  get publicId(): string {
    return this[NODE_DOCUMENT]._native.documentTypePublicId(this[NODE_ID]);
  }

  get systemId(): string {
    return this[NODE_DOCUMENT]._native.documentTypeSystemId(this[NODE_ID]);
  }

  get nodeType(): number {
    return Node.DOCUMENT_TYPE_NODE;
  }

  get nodeValue(): null {
    return null;
  }

  set nodeValue(_value: string | null) {}

  get textContent(): string {
    // A doctype's textContent is null, as for documents.
    return null as unknown as string;
  }

  set textContent(_value: string) {}

  get outerHTML(): string {
    return this[NODE_DOCUMENT]._native.serializeNode(this[NODE_ID]);
  }
}

installNodeMixins(DocumentType.prototype, childNodeMembers);
