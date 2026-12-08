// DocumentType.
import type { NodeId } from "../node-id.js";
import { installNodeMixins, childNodeMembers, Node } from "./node.js";
import type { Document } from "./document.js";

export class DocumentType extends Node {
  constructor(document: Document, id: NodeId, nodeName: string | null = null) {
    // Only the runtime makes doctypes (createDocumentType, the parser), as in Chromium.
    if (typeof id !== "number") {
      throw new TypeError("Illegal constructor");
    }
    super(document, id, nodeName);
  }

  get name(): string {
    return this._document._native.documentTypeName(this._id);
  }

  get publicId(): string {
    return this._document._native.documentTypePublicId(this._id);
  }

  get systemId(): string {
    return this._document._native.documentTypeSystemId(this._id);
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
    return this._document._native.serializeNode(this._id);
  }
}

installNodeMixins(DocumentType.prototype, childNodeMembers);
