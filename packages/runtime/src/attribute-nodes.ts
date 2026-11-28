import { DOMException } from "./errors.js";
import type { Document, Element } from "./index.js";

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/";
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";

// The HTML parser's "adjust foreign attributes" table: on SVG and MathML
// elements, these attributes (and no others) get a namespace.
const FOREIGN_ATTRIBUTE_NAMESPACES = new Map<string, string>([
  ["xlink:actuate", XLINK_NAMESPACE],
  ["xlink:arcrole", XLINK_NAMESPACE],
  ["xlink:href", XLINK_NAMESPACE],
  ["xlink:role", XLINK_NAMESPACE],
  ["xlink:show", XLINK_NAMESPACE],
  ["xlink:title", XLINK_NAMESPACE],
  ["xlink:type", XLINK_NAMESPACE],
  ["xml:lang", XML_NAMESPACE],
  ["xml:space", XML_NAMESPACE],
  ["xmlns", XMLNS_NAMESPACE],
  ["xmlns:xlink", XMLNS_NAMESPACE]
]);

const attrLocalNameSymbol = Symbol.for("localName");
const attrNameSymbol = Symbol.for("name");
const attrNamespaceURISymbol = Symbol.for("namespaceURI");
export const attrOwnerElementSymbol = Symbol.for("ownerElement");
const attrOwnerDocumentSymbol = Symbol.for("ownerDocument");
const attrPrefixSymbol = Symbol.for("prefix");
const attrSpecifiedSymbol = Symbol.for("specified");
export const attrValueSymbol = Symbol.for("value");

export class Attr {
  [attrLocalNameSymbol]: string;
  [attrNameSymbol]: string;
  [attrNamespaceURISymbol]: string | null;
  [attrOwnerElementSymbol]: Element | null = null;
  [attrOwnerDocumentSymbol]: Document | null;
  [attrPrefixSymbol]: string | null;
  [attrSpecifiedSymbol] = true;
  [attrValueSymbol]: string | null;

  constructor(
    name: string,
    namespaceURI: string | null = null,
    value: string | null = null,
    ownerDocument: Document | null = null
  ) {
    const { localName, prefix } =
      namespaceURI === null
        ? { localName: String(name), prefix: null }
        : parseQualifiedAttributeName(name);
    this[attrLocalNameSymbol] = localName;
    this[attrNameSymbol] = String(name);
    this[attrNamespaceURISymbol] = namespaceURI;
    this[attrOwnerDocumentSymbol] = ownerDocument;
    this[attrPrefixSymbol] = prefix;
    this[attrValueSymbol] = value === null ? null : String(value);
  }

  get [Symbol.toStringTag](): string {
    return "Attr";
  }

  get nodeType(): number {
    return 2;
  }

  get nodeName(): string {
    return this.name;
  }

  get namespaceURI(): string | null {
    return this[attrNamespaceURISymbol];
  }

  get name(): string {
    return this[attrNameSymbol];
  }

  get localName(): string {
    return this[attrLocalNameSymbol];
  }

  get prefix(): string | null {
    return this[attrPrefixSymbol];
  }

  get value(): string | null {
    const owner = this.ownerElement;
    if (!owner) {
      return this[attrValueSymbol];
    }
    return owner.getAttributeNS(this.namespaceURI, this.localName) ?? this[attrValueSymbol];
  }

  set value(value: string) {
    this[attrValueSymbol] = String(value);
    const owner = this.ownerElement;
    if (owner) {
      owner.setAttributeNS(this.namespaceURI, this.name, this[attrValueSymbol]);
    }
  }

  get nodeValue(): string | null {
    return this.value;
  }

  set nodeValue(value: string) {
    this.value = String(value);
  }

  get textContent(): string | null {
    return this.value;
  }

  set textContent(value: string) {
    this.value = String(value);
  }

  get specified(): boolean {
    return this[attrSpecifiedSymbol];
  }

  get ownerElement(): Element | null {
    return this[attrOwnerElementSymbol];
  }

  get ownerDocument(): Document | null {
    return this.ownerElement?.ownerDocument ?? this[attrOwnerDocumentSymbol];
  }

  /** The document's base URL, which an attribute's baseURI is. */
  get baseURI(): string {
    return this.ownerDocument?.baseURI ?? "about:blank";
  }

  cloneNode(): Attr {
    const clone = new Attr(this.name, this.namespaceURI, this.value, this.ownerDocument);
    clone[attrLocalNameSymbol] = this.localName;
    clone[attrPrefixSymbol] = this.prefix;
    clone[attrSpecifiedSymbol] = this.specified;
    return clone;
  }
}

function parseQualifiedAttributeName(name: string): { localName: string; prefix: string | null } {
  const stringName = String(name);
  const colonIndex = stringName.indexOf(":");
  if (colonIndex === -1) {
    return { localName: stringName, prefix: null };
  }
  return {
    localName: stringName.slice(colonIndex + 1),
    prefix: stringName.slice(0, colonIndex)
  };
}

export class NamedNodeMap extends Array<Attr> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  readonly #ownerElement: Element | null;
  // The first attribute with each name, which named lookups return.
  readonly #byName = new Map<string, Attr>();
  readonly #lowercaseNames: boolean;
  #namedPropertiesDefined = false;
  #boundMethods: Map<Function, Function> | null = null;

  constructor(attributes: Iterable<Attr> = [], ownerElement: Element | null = null) {
    super();
    this.#ownerElement = ownerElement;
    this.#lowercaseNames = ownerElement?.namespaceURI === HTML_NAMESPACE;
    for (const attribute of attributes) {
      this.push(attribute);
      if (!this.#byName.has(attribute.name)) {
        this.#byName.set(attribute.name, attribute);
      }
    }
    // Named properties are defined only when something inspects own
    // properties; reads go through the get trap. Most maps are only indexed.
    const defineNamedProperties = (target: NamedNodeMap): void => {
      if (!target.#namedPropertiesDefined) {
        target.#namedPropertiesDefined = true;
        target.#defineNamedProperties();
      }
    };
    return new Proxy(this, {
      get(target, property, receiver) {
        if (typeof property === "string" && !isArrayIndex(property)) {
          const attribute = target.getNamedItem(property);
          if (attribute) {
            return attribute;
          }
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? target.#bound(value) : value;
      },
      has(target, property) {
        return (
          (typeof property === "string" && target.getNamedItem(property) !== null) ||
          Reflect.has(target, property)
        );
      },
      ownKeys(target) {
        defineNamedProperties(target);
        return Reflect.ownKeys(target);
      },
      getOwnPropertyDescriptor(target, property) {
        defineNamedProperties(target);
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      defineProperty(target, property, descriptor) {
        defineNamedProperties(target);
        return Reflect.defineProperty(target, property, descriptor);
      },
      deleteProperty(target, property) {
        defineNamedProperties(target);
        return Reflect.deleteProperty(target, property);
      }
    });
  }

  get [Symbol.toStringTag](): string {
    return "NamedNodeMap";
  }

  toString(): string {
    return "[object NamedNodeMap]";
  }

  item(index: number): Attr | null {
    return this[index] ?? null;
  }

  getNamedItem(name: string): Attr | null {
    return this.#byName.get(this.#normalizeName(String(name))) ?? null;
  }

  getNamedItemNS(namespaceURI: string | null, localName: string): Attr | null {
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    const normalizedName =
      normalizedNamespace === null ? this.#normalizeName(String(localName)) : String(localName);
    return (
      this.find(
        (attribute) =>
          attribute.localName === normalizedName && attribute.namespaceURI === normalizedNamespace
      ) ?? null
    );
  }

  setNamedItem(attribute: Attr): Attr | null {
    return this.#setNamedItem(attribute);
  }

  setNamedItemNS(attribute: Attr): Attr | null {
    return this.#setNamedItem(attribute);
  }

  removeNamedItem(name: string): Attr {
    const attribute = this.getNamedItem(name);
    if (!attribute || !this.#ownerElement) {
      throw new DOMException(
        `Failed to execute 'removeNamedItem' on 'NamedNodeMap': No item with name '${String(
          name
        )}' was found.`,
        "NotFoundError"
      );
    }
    this.#ownerElement.removeAttributeNode(attribute);
    return attribute;
  }

  removeNamedItemNS(namespaceURI: string | null, localName: string): Attr {
    const attribute = this.getNamedItemNS(namespaceURI, localName);
    if (!attribute || !this.#ownerElement) {
      throw new DOMException(
        `Failed to execute 'removeNamedItemNS' on 'NamedNodeMap': No item with namespace '${String(
          namespaceURI
        )}' and local name '${String(localName)}' was found.`,
        "NotFoundError"
      );
    }
    this.#ownerElement.removeAttributeNode(attribute);
    return attribute;
  }

  #setNamedItem(attribute: Attr): Attr | null {
    if (!this.#ownerElement) {
      return null;
    }
    return this.#ownerElement.setAttributeNode(attribute);
  }

  #normalizeName(name: string): string {
    return this.#lowercaseNames ? name.toLowerCase() : name;
  }

  #defineNamedProperties(): void {
    for (const attribute of this) {
      if (this.getNamedItem(attribute.name) !== attribute || attribute.name in this) {
        continue;
      }
      Object.defineProperty(this, attribute.name, {
        configurable: true,
        enumerable: false,
        get: () => this.getNamedItem(attribute.name)
      });
    }
  }

  #bound(method: Function): Function {
    this.#boundMethods ??= new Map();
    let bound = this.#boundMethods.get(method);
    if (!bound) {
      bound = method.bind(this);
      this.#boundMethods.set(method, bound!);
    }
    return bound!;
  }
}

/** Whether `property` is an array index: a canonical non-negative integer. */
function isArrayIndex(property: string): boolean {
  const length = property.length;
  if (length === 0 || length > 10 || (length > 1 && property.charCodeAt(0) === 48)) {
    return false;
  }
  for (let index = 0; index < length; index++) {
    const code = property.charCodeAt(index);
    if (code < 48 || code > 57) {
      return false;
    }
  }
  return length < 10 || Number(property) < 4294967295;
}

export const elementAttributeNodes = new WeakMap<Element, Map<string, Attr>>();
export const suppressedAttributeNodeSync = new WeakSet<Element>();
const foreignElementsWithParsedNamespaces = new WeakSet<Element>();

/**
 * The native store keeps attributes by qualified name only, so an attribute
 * the parser put in a namespace has no Attr record here until one is made.
 * Make them before the first namespace-aware access to an SVG or MathML
 * element, or `getAttributeNS(XLINK, "href")` would miss a parsed `xlink:href`
 * and `setAttributeNS` would add a second `xlink:href` beside it. Attributes
 * set from script already have records, so only names without one are added.
 */
export function recordParsedAttributeNamespaces(element: Element): void {
  const namespaceURI = element.namespaceURI;
  if (
    (namespaceURI !== SVG_NAMESPACE && namespaceURI !== MATHML_NAMESPACE) ||
    foreignElementsWithParsedNamespaces.has(element)
  ) {
    return;
  }
  foreignElementsWithParsedNamespaces.add(element);
  for (const name of element.getAttributeNames()) {
    const attributeNamespace = FOREIGN_ATTRIBUTE_NAMESPACES.get(name);
    if (attributeNamespace === undefined || storedAttributeNodeByName(element, name)) {
      continue;
    }
    const value = element.getAttribute(name);
    if (value !== null) {
      setStoredAttributeNode(element, name, attributeNamespace, value);
    }
  }
}

export function normalizeAttributeNamespace(namespaceURI: string | null): string | null {
  if (namespaceURI === null || namespaceURI === undefined || namespaceURI === "") {
    return null;
  }
  return String(namespaceURI);
}

export function inferredAttributeNamespace(name: string): string | null {
  if (name === "xmlns" || name.startsWith("xmlns:")) {
    return XMLNS_NAMESPACE;
  }
  if (name.startsWith("xml:")) {
    return XML_NAMESPACE;
  }
  if (name.startsWith("xlink:")) {
    return XLINK_NAMESPACE;
  }
  return null;
}

export function attributeNodeKey(namespaceURI: string | null, localName: string): string {
  return `${namespaceURI ?? ""}\u0000${localName}`;
}

export function storedAttributeNodesFor(element: Element): Map<string, Attr> {
  let attributes = elementAttributeNodes.get(element);
  if (!attributes) {
    attributes = new Map();
    elementAttributeNodes.set(element, attributes);
  }
  return attributes;
}

export function detachStoredAttributeNode(
  element: Element,
  namespaceURI: string | null,
  localName: string
): void {
  const attributes = elementAttributeNodes.get(element);
  const attribute = attributes?.get(attributeNodeKey(namespaceURI, localName));
  if (attribute) {
    attribute[attrOwnerElementSymbol] = null;
    attributes?.delete(attributeNodeKey(namespaceURI, localName));
  }
}

export function detachStoredAttributeNodesByName(element: Element, name: string): void {
  const attributes = elementAttributeNodes.get(element);
  if (!attributes) {
    return;
  }
  for (const [key, attribute] of attributes) {
    if (attribute.name === name) {
      attribute[attrOwnerElementSymbol] = null;
      attributes.delete(key);
    }
  }
}

export function storedAttributeNode(
  element: Element,
  namespaceURI: string | null,
  localName: string
): Attr | null {
  return elementAttributeNodes.get(element)?.get(attributeNodeKey(namespaceURI, localName)) ?? null;
}

function storedAttributeNodeByName(element: Element, name: string): Attr | null {
  const attributes = elementAttributeNodes.get(element);
  if (!attributes) {
    return null;
  }
  for (const attribute of attributes.values()) {
    if (attribute.name === name) {
      return attribute;
    }
  }
  return null;
}

export function setStoredAttributeNode(
  element: Element,
  name: string,
  namespaceURI: string | null,
  value: string
): Attr {
  const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
  const { localName, prefix } =
    normalizedNamespace === null
      ? { localName: name, prefix: null }
      : parseQualifiedAttributeName(name);
  const key = attributeNodeKey(normalizedNamespace, localName);
  const attributes = storedAttributeNodesFor(element);
  let attribute = attributes.get(key);
  if (!attribute) {
    attribute = new Attr(name, normalizedNamespace, value, element.ownerDocument);
    attributes.set(key, attribute);
  }
  attribute[attrNameSymbol] = name;
  attribute[attrLocalNameSymbol] = localName;
  attribute[attrNamespaceURISymbol] = normalizedNamespace;
  attribute[attrPrefixSymbol] = prefix;
  attribute[attrValueSymbol] = value;
  attribute[attrOwnerElementSymbol] = element;
  return attribute;
}

export function attrForElement(
  element: Element,
  name: string,
  namespaceURI: string | null = null
): Attr | null {
  recordParsedAttributeNamespaces(element);
  const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
  if (normalizedNamespace === null) {
    const storedByName = storedAttributeNodeByName(element, name);
    if (storedByName) {
      return storedByName;
    }
  }
  const value = element.getAttributeNS(normalizedNamespace, name);
  if (value === null) {
    return null;
  }
  const { localName } =
    normalizedNamespace === null ? { localName: name } : parseQualifiedAttributeName(name);
  const key = attributeNodeKey(normalizedNamespace, localName);
  const stored = storedAttributeNodesFor(element).get(key);
  if (stored) {
    stored[attrValueSymbol] = value;
    stored[attrOwnerElementSymbol] = element;
    return stored;
  }
  const attribute = new Attr(name, normalizedNamespace, value, element.ownerDocument);
  attribute[attrOwnerElementSymbol] = element;
  storedAttributeNodesFor(element).set(key, attribute);
  return attribute;
}
