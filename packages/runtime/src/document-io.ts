import { getAttributeOf } from "./attribute-access.js";
import { Document, DocumentType, DOMException, Element, Window, type Node } from "./index.js";

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const HTML_VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);

export class DOMImplementation {
  readonly #document: Document | null;

  constructor(document: Document) {
    // Only a document makes its implementation, as in Chromium.
    if (!(document instanceof Document)) {
      throw new TypeError("Illegal constructor");
    }
    this.#document = document;
  }

  createDocument(
    namespaceURI: string | null,
    qualifiedName: string | null,
    docType: DocumentType | null = null
  ): Document {
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to execute 'createDocument' on 'DOMImplementation': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    const document = createDetachedDocument(this.#document);
    // [LegacyNullToEmptyString]: a null name creates no document element.
    const name = qualifiedName === null ? "" : String(qualifiedName);
    document._replaceWithCreatedDocument(namespaceURI, name, docType);
    return document;
  }

  /** Always true, as the DOM Standard has it return for compatibility. */
  hasFeature(): boolean {
    return true;
  }

  // A doctype, then html with head and body, and a <title> when `title` is
  // given, as the DOM Standard creates them.
  createHTMLDocument(title?: string): Document {
    const document = createDetachedDocument(this.#document);
    document._native.setQuirksMode(false);
    if (!document.doctype) {
      document._insertBefore(
        document.implementation.createDocumentType("html", "", ""),
        document.firstChild
      );
    }
    if (title !== undefined) {
      const element = document.createElement("title");
      element._appendChild(document.createTextNode(String(title)));
      document.head._appendChild(element);
    }
    return document;
  }

  createDocumentType(name: string, publicId: string, systemId: string): DocumentType {
    if (arguments.length < 3) {
      throw new TypeError(
        `Failed to execute 'createDocumentType' on 'DOMImplementation': 3 arguments required, but only ${arguments.length} present.`
      );
    }
    // A valid doctype name has no ASCII whitespace, NULL or '>' (DOM Standard).
    if (/[\t\n\f\r \0>]/.test(String(name))) {
      throw new DOMException(
        `Failed to execute 'createDocumentType' on 'DOMImplementation': The qualified name provided ('${String(name)}') contains the invalid character.`,
        "InvalidCharacterError"
      );
    }
    const document = this.#document ?? new Window().document;
    return document._wrap(
      document._native.createDocumentType(String(name), String(publicId), String(systemId))
    ) as DocumentType;
  }
}

/**
 * `Document.parseHTMLUnsafe()`: a new HTML document without a browsing context, parsed
 * from `html` with declarative shadow roots attached and scripting disabled.
 */
export function parseHTMLUnsafeDocument(html: string, creator: Document | null): Document {
  const document = createDetachedDocument(creator);
  document._native.allowDeclarativeShadowRoots();
  document._replaceWithHtml(html);
  return document;
}

/**
 * A document without a browsing context or scripting, at about:blank. It shares the
 * creating document's window for its settings instead of making a Window of its own.
 */
function createDetachedDocument(creator: Document | null): Document {
  const window = creator?._associatedWindow ?? new Window();
  const document = new Document(window, "", false, false);
  document._urlOverride = "about:blank";
  return document;
}

export class DOMParser {
  readonly #window: Window | null;

  constructor(window: Window | null = null) {
    this.#window = window;
  }

  parseFromString(markup: string, type: string): Document {
    const contentType = String(type);
    // A parsed document has no browsing context, so scripting is disabled for it.
    const window = this.#window ?? new Window();
    const xml = isXmlContentType(contentType);
    // No browsing context, so no custom element registry: its custom elements stay
    // un-upgraded, as in Chromium. XML markup isn't parsed as HTML first.
    const document = new Document(window, xml ? "" : String(markup), false, false);
    if (xml) {
      document._replaceWithXml(String(markup), contentType);
    }
    return document;
  }
}

export function createDOMParserConstructor(window: Window): typeof DOMParser {
  return class WindowDOMParser extends DOMParser {
    constructor() {
      super(window);
    }
  } as typeof DOMParser;
}

export class XMLSerializer {
  serializeToString(node: Node): string {
    return serializeXmlNode(node, null, true);
  }
}

function serializeXmlNode(
  node: Node,
  inheritedDefaultNamespace: string | null,
  isRoot: boolean,
  inheritedPrefixes: ReadonlyMap<string, string> = new Map()
): string {
  if (node instanceof Document) {
    return Array.from(node.childNodes)
      .map((child) => serializeXmlNode(child, null, true))
      .join("");
  }
  if (node instanceof Element) {
    return serializeXmlElement(node, inheritedDefaultNamespace, isRoot, inheritedPrefixes);
  }
  if (node.nodeType === 11) {
    return Array.from(node.childNodes)
      .map((child) => serializeXmlNode(child, null, true))
      .join("");
  }
  if (node.nodeType === 3) {
    return escapeXmlText(node.nodeValue ?? "");
  }
  if (node.nodeType === 4) {
    return `<![CDATA[${node.nodeValue ?? ""}]]>`;
  }
  if (node.nodeType === 7) {
    return `<?${node.nodeName} ${node.nodeValue ?? ""}?>`;
  }
  const document = node.ownerDocument;
  return document?._native.serializeNode(node._nativeId) ?? "";
}

function serializeXmlElement(
  element: Element,
  inheritedDefaultNamespace: string | null,
  isRoot: boolean,
  inheritedPrefixes: ReadonlyMap<string, string>
): string {
  const namespace = element.namespaceURI;
  const prefix = element.prefix;
  const declaredDefaultNamespace = getAttributeOf(element, "xmlns");
  const localName = serializedXmlTagName(element);
  const tagName = prefix === null ? localName : `${prefix}:${localName}`;
  const defaultNamespace =
    prefix === null
      ? namespace === XML_NAMESPACE
        ? null
        : namespace
      : declaredDefaultNamespace === null
        ? inheritedDefaultNamespace
        : declaredDefaultNamespace || null;
  const attributes: string[] = [];
  if (defaultNamespace !== inheritedDefaultNamespace || (isRoot && defaultNamespace !== null)) {
    attributes.push(` xmlns="${escapeXmlAttribute(defaultNamespace ?? "")}"`);
  }

  let prefixes: Map<string, string> | undefined;
  const elementAttributes = Array.from(element.attributes);
  for (const attribute of elementAttributes) {
    if (attribute.name.startsWith("xmlns:")) {
      (prefixes ??= new Map(inheritedPrefixes)).set(attribute.name.slice(6), attribute.value ?? "");
    }
  }
  const ensurePrefixBinding = (prefix: string | null, uri: string | null): void => {
    if (!prefix || prefix === "xml" || prefix === "xmlns" || !uri) return;
    if ((prefixes ?? inheritedPrefixes).get(prefix) !== uri) {
      (prefixes ??= new Map(inheritedPrefixes)).set(prefix, uri);
      attributes.push(` xmlns:${prefix}="${escapeXmlAttribute(uri)}"`);
    }
  };
  ensurePrefixBinding(prefix, namespace);
  for (const attribute of elementAttributes) {
    if (attribute.name === "xmlns") continue;
    ensurePrefixBinding(attribute.prefix, attribute.namespaceURI);
    attributes.push(` ${attribute.name}="${escapeXmlAttribute(attribute.value ?? "")}"`);
  }

  const templateContent = (element as unknown as { content?: { childNodes: Iterable<Node> } })
    .content;
  const childSource: Iterable<Node> =
    namespace === HTML_NAMESPACE && element.localName === "template" && templateContent
      ? templateContent.childNodes
      : element.childNodes;
  // XML serialization escapes text everywhere, script and style included (DOM Parsing).
  const children = Array.from(childSource)
    .map((child) => serializeXmlNode(child, defaultNamespace, false, prefixes ?? inheritedPrefixes))
    .join("");
  if (
    namespace === HTML_NAMESPACE &&
    children === "" &&
    HTML_VOID_ELEMENTS.has(element.localName)
  ) {
    return `<${tagName}${attributes.join("")} />`;
  }
  if (namespace !== HTML_NAMESPACE && children === "") {
    return `<${tagName}${attributes.join("")}/>`;
  }
  return `<${tagName}${attributes.join("")}>${children}</${tagName}>`;
}

function serializedXmlTagName(element: Element): string {
  if (element.namespaceURI === SVG_NAMESPACE && element.localName.toLowerCase() === "clippath") {
    return "clipPath";
  }
  return element.localName;
}

// XML has no &nbsp;: a no-break space is written as itself, as Chromium does.
function escapeXmlText(value: string): string {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function escapeXmlAttribute(value: string): string {
  return escapeXmlText(value).replaceAll('"', "&quot;");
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
