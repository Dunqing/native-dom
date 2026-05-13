import { Document, DocumentType, Element, Window, type Node } from "./index.js";

export class DOMImplementation {
  readonly #document: Document | null;

  constructor(document: Document | null = null) {
    this.#document = document;
  }

  createHTMLDocument(_title = ""): Document {
    return new Window().document;
  }

  createDocumentType(name: string, publicId = "", systemId = ""): DocumentType {
    const document = this.#document ?? new Window().document;
    return document._wrap(
      document._native.createDocumentType(String(name), String(publicId), String(systemId))
    ) as DocumentType;
  }
}

export class DOMParser {
  parseFromString(markup: string, type: string): Document {
    const contentType = String(type);
    const document = new Window(String(markup)).document;
    if (isXmlContentType(contentType)) {
      document._replaceWithXml(String(markup), contentType);
    }
    return document;
  }
}

export class XMLSerializer {
  serializeToString(node: Node): string {
    if (node instanceof Document) {
      return Array.from(node.childNodes)
        .map((child) => this.serializeToString(child))
        .join("");
    }
    if (node instanceof Element) {
      return addRootHtmlNamespace(node.outerHTML);
    }
    const document = node instanceof Document ? node : node.ownerDocument;
    return document?._native.serializeNode(node._nativeId) ?? "";
  }
}

function addRootHtmlNamespace(markup: string): string {
  if (/^<[^\s>]+[\s>]/.test(markup) && !/^<[^\s>]+\s[^>]*\bxmlns=/.test(markup)) {
    return markup.replace(/^<([^\s>]+)/, '<$1 xmlns="http://www.w3.org/1999/xhtml"');
  }
  return markup;
}

function isXmlContentType(contentType: string): boolean {
  const normalized = contentType.toLowerCase();
  return (
    normalized === "application/xml" ||
    normalized === "text/xml" ||
    normalized.endsWith("+xml") ||
    normalized === "image/svg+xml"
  );
}
