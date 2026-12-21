import { getAttributeOf } from "./attribute-access.js";
import { DOMException } from "./errors.js";
import type { Document, Element } from "./index.js";
import { documentOf, PENDING_INIT } from "./internal-symbols.js";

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

type UncheckedAttributeSetter = (
  element: Element,
  namespaceURI: string | null,
  qualifiedName: string,
  value: string
) => void;
let setAttributeUnchecked: UncheckedAttributeSetter;

/** Element registers its setAttributeNS() without the namespace checks, for the Attr setters. */
export function registerUncheckedAttributeSetter(setter: UncheckedAttributeSetter): void {
  setAttributeUnchecked = setter;
}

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
    // Only createAttribute(NS)() and an element's attributes make one, as in Chromium.
    if (arguments.length < 4) {
      throw new TypeError("Illegal constructor");
    }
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

  isSameNode(other: unknown): boolean {
    return this === other;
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
      // The DOM Standard's "set an existing attribute value" checks no names: skip
      // setAttributeNS()'s namespace checks, so a parsed p:id or xmlns:v with no
      // namespace (or createAttribute("q:x")) can change.
      setAttributeUnchecked(owner, this.namespaceURI, this.name, this[attrValueSymbol]);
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

  // Attr is a Node with no parent and no children (`installAttrNodeMembers` puts
  // Node.prototype on its chain); these are the Node members that would otherwise read a
  // tree position it doesn't have.
  get parentNode(): null {
    return null;
  }

  get parentElement(): null {
    return null;
  }

  get firstChild(): null {
    return null;
  }

  get lastChild(): null {
    return null;
  }

  get previousSibling(): null {
    return null;
  }

  get nextSibling(): null {
    return null;
  }

  get isConnected(): boolean {
    return false;
  }

  hasChildNodes(): boolean {
    return false;
  }

  getRootNode(): Attr {
    return this;
  }

  contains(other: unknown): boolean {
    return other === this;
  }

  normalize(): void {}

  isEqualNode(other: unknown): boolean {
    return (
      other instanceof Attr &&
      other.namespaceURI === this.namespaceURI &&
      other.localName === this.localName &&
      other.value === this.value
    );
  }

  compareDocumentPosition(other: unknown): number {
    return compareDocumentPositionWithAttributes(this, other as AttrOrNode);
  }

  /** An event dispatched at an Attr has a path of the Attr alone. */
  _eventPath(): Attr[] {
    return [this];
  }
}

/** A node compareDocumentPosition() takes: an Attr or a Node of the tree. */
type AttrOrNode = Attr | (Element & { compareDocumentPosition(other: unknown): number });

const DOCUMENT_POSITION_DISCONNECTED = 0x01;
const DOCUMENT_POSITION_PRECEDING = 0x02;
const DOCUMENT_POSITION_FOLLOWING = 0x04;
const DOCUMENT_POSITION_CONTAINS = 0x08;
const DOCUMENT_POSITION_CONTAINED_BY = 0x10;
const DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC = 0x20;

let nextDisconnectedSerial = 0;
const disconnectedSerials = new WeakMap<object, number>();

/** A per-object number that orders nodes of different trees the same way every time. */
function disconnectedSerial(node: object): number {
  let serial = disconnectedSerials.get(node);
  if (serial === undefined) {
    serial = ++nextDisconnectedSerial;
    disconnectedSerials.set(node, serial);
  }
  return serial;
}

/**
 * The DOM Standard's compareDocumentPosition(other) when `reference` or `other` is an Attr:
 * an attribute sits right after its element, before the element's children, and attributes
 * of one element are in the element's attribute order (implementation-specific).
 */
export function compareDocumentPositionWithAttributes(
  reference: AttrOrNode,
  other: AttrOrNode
): number {
  if (reference === other) {
    return 0;
  }
  let node1: AttrOrNode | null = other;
  let node2: AttrOrNode | null = reference;
  let attr1: Attr | null = null;
  let attr2: Attr | null = null;
  if (node1 instanceof Attr) {
    attr1 = node1;
    node1 = attr1.ownerElement as AttrOrNode | null;
  }
  if (node2 instanceof Attr) {
    attr2 = node2;
    node2 = attr2.ownerElement as AttrOrNode | null;
    if (attr1 !== null && node1 !== null && node2 === node1) {
      for (const attribute of (node2 as Element).attributes) {
        if (attribute === attr1) {
          return DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC | DOCUMENT_POSITION_PRECEDING;
        }
        if (attribute === attr2) {
          return DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC | DOCUMENT_POSITION_FOLLOWING;
        }
      }
    }
  }
  if (node1 === null || node2 === null) {
    return (
      DOCUMENT_POSITION_DISCONNECTED |
      DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC |
      (disconnectedSerial(reference) < disconnectedSerial(other)
        ? DOCUMENT_POSITION_FOLLOWING
        : DOCUMENT_POSITION_PRECEDING)
    );
  }
  if (node1 === node2) {
    // An element contains its attributes and comes before them.
    return attr2 !== null
      ? DOCUMENT_POSITION_CONTAINS | DOCUMENT_POSITION_PRECEDING
      : DOCUMENT_POSITION_CONTAINED_BY | DOCUMENT_POSITION_FOLLOWING;
  }
  const position = node2.compareDocumentPosition(node1);
  if (position & DOCUMENT_POSITION_CONTAINS && attr1 !== null) {
    // node1 is an ancestor of node2, but the attribute isn't: it comes before.
    return DOCUMENT_POSITION_PRECEDING;
  }
  if (position & DOCUMENT_POSITION_CONTAINED_BY && attr2 !== null) {
    return DOCUMENT_POSITION_FOLLOWING;
  }
  return position;
}

/**
 * Gives the Attr nodes of `element`, adopted into `document`, their new node document, as
 * the DOM's adopt steps do for an element's attributes. Their `ownerDocument` reads the
 * element's document while they are attached; this is the document they keep once removed,
 * and holding the old one kept it alive.
 */
export function adoptAttributeNodes(element: Element, document: Document): void {
  const attributes = elementAttributeNodes.get(element);
  if (attributes === undefined) {
    return;
  }
  for (const attribute of attributes.values()) {
    attribute[attrOwnerDocumentSymbol] = document;
  }
}

/** Adopts `attribute` into `document`: it leaves its element and takes the document. */
export function adoptAttr(document: Document, attribute: Attr): Attr {
  attribute.ownerElement?.removeAttributeNode(attribute);
  attribute[attrOwnerDocumentSymbol] = document;
  return attribute;
}

/**
 * Puts Node.prototype on Attr's chain, as Attr is a Node, and the members that have no
 * meaning for one. Called once from element.ts, which can import Node: this module can't,
 * as node.ts imports it.
 */
export function installAttrNodeMembers(
  nodePrototype: object,
  emptyNodeList: (attribute: Attr) => object
): void {
  Object.setPrototypeOf(Attr.prototype, nodePrototype);
  const childNodeLists = new WeakMap<Attr, object>();
  const hierarchyError = (method: string): DOMException =>
    new DOMException(
      `Failed to execute '${method}' on 'Node': This node type does not support this method.`,
      "HierarchyRequestError"
    );
  const members: PropertyDescriptorMap = {
    childNodes: {
      configurable: true,
      enumerable: true,
      get(this: Attr): object {
        let list = childNodeLists.get(this);
        if (list === undefined) {
          list = emptyNodeList(this);
          childNodeLists.set(this, list);
        }
        return list;
      }
    },
    removeChild: {
      configurable: true,
      writable: true,
      value(): never {
        throw new DOMException(
          "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.",
          "NotFoundError"
        );
      }
    }
  };
  for (const method of ["appendChild", "insertBefore", "replaceChild"]) {
    members[method] = {
      configurable: true,
      writable: true,
      value(): never {
        throw hierarchyError(method);
      }
    };
  }
  Object.defineProperties(Attr.prototype, members);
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

// One handler for every map; NamedNodeMap's static block sets it.
// oxlint-disable-next-line prefer-const
let namedNodeMapHandler: ProxyHandler<NamedNodeMap>;

export class NamedNodeMap {
  [index: number]: Attr;

  readonly #ownerElement: Element | null;
  readonly #items: Attr[] = [];
  // Small maps are faster to scan and avoid an allocation per fill. Large maps retain an index
  // so repeated named lookups do not become unbounded linear scans.
  #byName: Map<string, Attr> | null = null;
  // The owner's document (its `_serial`, -1 for a static map) and its mutation version when
  // the map was last filled. The map is live: every access refills it when an attribute has
  // changed since. A serial, not the document, so an adopted element doesn't keep its old one.
  #filledDocumentSerial = -1;
  #filledVersion = -1;
  #filledNodesVersion = -1;
  // The owner's attribute names when the map was filled (`_attributeNamesKey`): a mutation
  // elsewhere in the document costs one native call that finds them unchanged, not a refill.
  #filledNamesKey: string | null = null;
  #lowercaseNamesDocumentSerial = -1;
  #lowercaseNamesValue = false;

  /**
   * A static map of `attributes`, or with `live`, the live map of `ownerElement`'s attributes,
   * which reads them through `_attributeNodes()`; an element keeps one for its lifetime.
   */
  constructor(attributes: Iterable<Attr> = [], ownerElement: Element | null = null, live = false) {
    this.#ownerElement = ownerElement;
    if (live && ownerElement) {
      this.#filledDocumentSerial = documentOf(ownerElement)._serial;
    } else {
      this.#fill(attributes);
    }
    const proxy = new Proxy(this, namedNodeMapHandler);
    namedNodeMapTargets.set(proxy, this);
    return proxy;
  }

  static #target(value: NamedNodeMap): NamedNodeMap {
    if (value !== null && typeof value === "object" && #items in value) {
      return value;
    }
    const target = namedNodeMapTargets.get(value);
    if (target === undefined) {
      throw new TypeError("Illegal invocation");
    }
    return target;
  }

  get [Symbol.toStringTag](): string {
    return "NamedNodeMap";
  }

  get length(): number {
    const self = NamedNodeMap.#target(this);
    self.#sync();
    return self.#items.length;
  }

  item(index: number): Attr | null {
    const self = NamedNodeMap.#target(this);
    self.#sync();
    // WebIDL's unsigned long conversion.
    return self.#items[Number(index) >>> 0] ?? null;
  }

  getNamedItem(name: string): Attr | null {
    const self = NamedNodeMap.#target(this);
    const normalized = self.#normalizeName(String(name));
    if (self.#filledDocumentSerial !== -1 && !self.#current()) {
      return attrForElement(self.#ownerElement!, normalized);
    }
    if (self.#byName !== null) {
      return self.#byName.get(normalized) ?? null;
    }
    for (const attribute of self.#items) {
      if (attribute.name === normalized) {
        return attribute;
      }
    }
    return null;
  }

  getNamedItemNS(namespaceURI: string | null, localName: string): Attr | null {
    const self = NamedNodeMap.#target(this);
    self.#sync();
    // The *NS lookups match the local name exactly, without HTML's lowercasing.
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    const normalizedName = String(localName);
    for (const attribute of self.#items) {
      if (
        attribute.localName === normalizedName &&
        attribute.namespaceURI === normalizedNamespace
      ) {
        return attribute;
      }
    }
    return null;
  }

  setNamedItem(attribute: Attr): Attr | null {
    return NamedNodeMap.#target(this).#setNamedItem(attribute);
  }

  setNamedItemNS(attribute: Attr): Attr | null {
    return NamedNodeMap.#target(this).#setNamedItem(attribute);
  }

  removeNamedItem(name: string): Attr {
    const self = NamedNodeMap.#target(this);
    const attribute = self.getNamedItem(name);
    if (!attribute || !self.#ownerElement) {
      throw new DOMException(
        `Failed to execute 'removeNamedItem' on 'NamedNodeMap': No item with name '${String(
          name
        )}' was found.`,
        "NotFoundError"
      );
    }
    self.#ownerElement.removeAttributeNode(attribute);
    return attribute;
  }

  removeNamedItemNS(namespaceURI: string | null, localName: string): Attr {
    const self = NamedNodeMap.#target(this);
    const attribute = self.getNamedItemNS(namespaceURI, localName);
    if (!attribute || !self.#ownerElement) {
      throw new DOMException(
        `Failed to execute 'removeNamedItemNS' on 'NamedNodeMap': No item with namespace '${String(
          namespaceURI
        )}' and local name '${String(localName)}' was found.`,
        "NotFoundError"
      );
    }
    self.#ownerElement.removeAttributeNode(attribute);
    return attribute;
  }

  [Symbol.iterator](): IterableIterator<Attr> {
    const self = NamedNodeMap.#target(this);
    self.#sync();
    // A refill changes the array in place, so the iterator sees it.
    return self.#items.values();
  }

  #current(): boolean {
    const document = documentOf(this.#ownerElement!);
    return (
      document._mutationVersion() === this.#filledVersion &&
      attributeNodesVersion === this.#filledNodesVersion &&
      document._serial === this.#filledDocumentSerial
    );
  }

  /** Refills a live map whose owner's attributes changed since it was last filled. */
  #sync(): void {
    const filledDocument = this.#filledDocumentSerial;
    if (filledDocument === -1 || this.#current()) {
      return;
    }
    const owner = this.#ownerElement!;
    const document = documentOf(owner);
    if (attributeNodesVersion === this.#filledNodesVersion && document._serial === filledDocument) {
      // Only the document's version moved: refill only if this element's names changed.
      const namesKey = owner._attributeNamesKey();
      if (namesKey !== null && namesKey === this.#filledNamesKey) {
        this.#filledVersion = document._mutationVersion();
        return;
      }
    }
    // Reading them can flush the owner's deferred attributes, which advances the version.
    const attributes = owner._attributeNodes();
    const filled = documentOf(owner);
    this.#filledDocumentSerial = filled._serial;
    this.#filledVersion = filled._mutationVersion();
    this.#filledNodesVersion = attributeNodesVersion;
    this.#fill(attributes);
    this.#filledNamesKey = owner[PENDING_INIT] === null ? namesKeyOf(this.#items) : null;
  }

  #fill(attributes: Iterable<Attr>): void {
    const items = this.#items;
    items.length = 0;
    for (const attribute of attributes) {
      items.push(attribute);
    }
    if (items.length <= 8) {
      this.#byName = null;
      return;
    }
    const byName = new Map<string, Attr>();
    for (const attribute of items) {
      if (!byName.has(attribute.name)) {
        byName.set(attribute.name, attribute);
      }
    }
    this.#byName = byName;
  }

  #setNamedItem(attribute: Attr): Attr | null {
    if (!this.#ownerElement) {
      return null;
    }
    return this.#ownerElement.setAttributeNode(attribute);
  }

  /** Named lookups lowercase only for an HTML element in an HTML document. */
  #lowercaseNames(): boolean {
    const owner = this.#ownerElement;
    if (owner === null) {
      return false;
    }
    const document = documentOf(owner);
    if (document._serial !== this.#lowercaseNamesDocumentSerial) {
      this.#lowercaseNamesDocumentSerial = document._serial;
      this.#lowercaseNamesValue =
        owner.namespaceURI === HTML_NAMESPACE && owner.ownerDocument?.contentType === "text/html";
    }
    return this.#lowercaseNamesValue;
  }

  #normalizeName(name: string): string {
    return this.#lowercaseNames() ? name.toLowerCase() : name;
  }

  /**
   * The supported property names: each attribute's qualified name once, in order, leaving
   * out, on an HTML element, names with ASCII uppercase, which a lookup can't reach.
   */
  #supportedNames(): string[] {
    const names: string[] = [];
    const lowercaseNames = this.#lowercaseNames();
    for (const attribute of this.#items) {
      const name = attribute.name;
      if (lowercaseNames && /[A-Z]/.test(name)) {
        continue;
      }
      if (!names.includes(name)) {
        names.push(name);
      }
    }
    return names;
  }

  /** The attribute `property` names through the proxy, or null when it isn't one. */
  #namedProperty(property: string): Attr | null {
    // As WebIDL's named property visibility has it, an attribute never shadows a property
    // of the map or its prototypes, such as item() or length.
    if (
      arrayIndex(property) >= 0 ||
      namedNodeMapVisibleNames.has(property) ||
      Object.hasOwn(this, property)
    ) {
      return null;
    }
    return this.getNamedItem(property);
  }

  static {
    namedNodeMapHandler = {
      get(target, property): unknown {
        if (typeof property === "string") {
          const index = arrayIndex(property);
          if (index >= 0) {
            target.#sync();
            const attribute = target.#items[index];
            if (attribute !== undefined) {
              return attribute;
            }
          } else {
            const attribute = target.#namedProperty(property);
            if (attribute !== null) {
              return attribute;
            }
          }
        }
        // Methods come back unbound; they find the map behind the proxy themselves.
        return Reflect.get(target, property, target);
      },
      has(target, property): boolean {
        if (typeof property === "string") {
          const index = arrayIndex(property);
          if (index >= 0) {
            target.#sync();
            return index < target.#items.length;
          }
          if (target.#namedProperty(property) !== null) {
            return true;
          }
        }
        return Reflect.has(target, property);
      },
      getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
        if (typeof property === "string") {
          const index = arrayIndex(property);
          if (index >= 0) {
            target.#sync();
            const attribute = target.#items[index];
            return attribute === undefined
              ? undefined
              : { configurable: true, enumerable: true, value: attribute, writable: false };
          }
          const attribute = target.#namedProperty(property);
          if (attribute !== null) {
            return { configurable: true, enumerable: false, value: attribute, writable: false };
          }
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      ownKeys(target): (string | symbol)[] {
        target.#sync();
        const keys: (string | symbol)[] = [];
        for (let index = 0; index < target.#items.length; index++) {
          keys.push(String(index));
        }
        const own = Reflect.ownKeys(target);
        for (const name of target.#supportedNames()) {
          if (!keys.includes(name) && !own.includes(name)) {
            keys.push(name);
          }
        }
        return keys.concat(own);
      },
      set(target, property, value): boolean {
        if (typeof property === "string") {
          if (arrayIndex(property) >= 0 || target.#namedProperty(property) !== null) {
            return false;
          }
        }
        return Reflect.set(target, property, value);
      },
      defineProperty(target, property, descriptor): boolean {
        if (typeof property === "string") {
          if (arrayIndex(property) >= 0 || target.#namedProperty(property) !== null) {
            return false;
          }
        }
        return Reflect.defineProperty(target, property, descriptor);
      },
      deleteProperty(target, property): boolean {
        if (typeof property === "string") {
          const index = arrayIndex(property);
          if (index >= 0) {
            target.#sync();
            return index >= target.#items.length;
          }
          if (target.#namedProperty(property) !== null) {
            return false;
          }
        }
        return Reflect.deleteProperty(target, property);
      },
      preventExtensions(): boolean {
        return false;
      }
    };
  }
}

const namedNodeMapTargets = new WeakMap<object, NamedNodeMap>();

/**
 * The names an attribute cannot shadow: those of NamedNodeMap's prototype and
 * Object.prototype, which is its chain.
 */
const namedNodeMapVisibleNames = new Set<string>([
  ...Object.getOwnPropertyNames(NamedNodeMap.prototype),
  ...Object.getOwnPropertyNames(Object.prototype)
]);

/**
 * The key `_attributeNamesKey()` gives for these attributes, made without a native call:
 * the store lists each qualified name once, as these do unless two namespaces share one,
 * when the keys differ and the next check refills, as it must.
 */
function namesKeyOf(attributes: readonly Attr[]): string {
  let key = "";
  for (let index = 0; index < attributes.length; index++) {
    key = index === 0 ? attributes[index]!.name : `${key}\0${attributes[index]!.name}`;
  }
  return key;
}

/**
 * The array index (in ECMAScript's sense: a canonical integer below 2 ** 32 - 1) that
 * `property` is, or -1. Most property names don't start with a digit and return at once.
 */
export function arrayIndex(property: string): number {
  const length = property.length;
  const first = property.charCodeAt(0);
  if (length === 0 || first < 48 || first > 57 || length > 10 || (first === 48 && length > 1)) {
    return -1;
  }
  let value = 0;
  for (let index = 0; index < length; index++) {
    const code = property.charCodeAt(index);
    if (code < 48 || code > 57) {
      return -1;
    }
    value = value * 10 + (code - 48);
  }
  return value < 4294967295 ? value : -1;
}

export const elementAttributeNodes = new WeakMap<Element, Map<string, Attr>>();
export let hasAnyStoredAttributeNodes = false;

/**
 * Advances whenever some element's Attr records change. The native store keeps attributes by
 * qualified name only, so a change to namespaced attributes that share a name can leave the
 * document's mutation version alone; live NamedNodeMaps check both.
 */
let attributeNodesVersion = 0;

export function noteAttributeNodesChanged(): void {
  attributeNodesVersion++;
}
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
    const value = getAttributeOf(element, name);
    if (value !== null) {
      setStoredAttributeNode(element, name, attributeNamespace, value);
    }
  }
}

/**
 * The DOM Standard's "validate and extract" for an attribute: throws InvalidCharacterError
 * for an invalid prefix or local name and NamespaceError for a prefix without a namespace,
 * xml outside the XML namespace, or xmlns outside (or another name inside) the XMLNS one.
 */
export function validateAndExtractAttributeName(
  namespaceURI: string | null | undefined,
  qualifiedName: string,
  method: string
): void {
  const namespace = normalizeAttributeNamespace(namespaceURI ?? null);
  const colon = qualifiedName.indexOf(":");
  const prefix = colon === -1 ? null : qualifiedName.slice(0, colon);
  if (prefix !== null && (prefix === "" || !validNameCharacters(prefix, false))) {
    throw nameError(method, "InvalidCharacterError", `The prefix '${prefix}' is not valid.`);
  }
  // A valid attribute local name: not empty, without ASCII whitespace, NUL, "/", "=" or ">".
  if (colon === qualifiedName.length - 1 || !validNameCharacters(qualifiedName, true, colon + 1)) {
    throw nameError(
      method,
      "InvalidCharacterError",
      `The qualified name '${qualifiedName}' is not valid.`
    );
  }
  if (prefix !== null && namespace === null) {
    throw nameError(method, "NamespaceError", "A prefix requires a namespace.");
  }
  if (prefix === "xml" && namespace !== XML_NAMESPACE) {
    throw nameError(method, "NamespaceError", "The 'xml' prefix requires the XML namespace.");
  }
  const xmlns = qualifiedName === "xmlns" || prefix === "xmlns";
  if (xmlns !== (namespace === XMLNS_NAMESPACE)) {
    throw nameError(
      method,
      "NamespaceError",
      xmlns
        ? "The 'xmlns' name or prefix requires the XMLNS namespace."
        : "The XMLNS namespace requires the 'xmlns' name or prefix."
    );
  }
}

function nameError(
  method: string,
  name: "InvalidCharacterError" | "NamespaceError",
  detail: string
): DOMException {
  return new DOMException(`Failed to execute '${method}' on 'Element': ${detail}`, name);
}

/**
 * Whether `value` from `start` has no ASCII whitespace, NUL, "/" or ">" (nor "=" with
 * `equals`), and isn't empty.
 */
function validNameCharacters(value: string, equals: boolean, start = 0): boolean {
  if (start >= value.length) {
    return false;
  }
  for (let index = start; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code > 0x3e) {
      continue;
    }
    if (
      code === 0x20 ||
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0c ||
      code === 0x0d ||
      code === 0x00 ||
      code === 0x2f ||
      code === 0x3e ||
      (equals && code === 0x3d)
    ) {
      return false;
    }
  }
  return true;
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
    hasAnyStoredAttributeNodes = true;
  }
  return attributes;
}

export function detachStoredAttributeNode(
  element: Element,
  namespaceURI: string | null,
  localName: string
): void {
  const attributes = elementAttributeNodes.get(element);
  if (!attributes) {
    return;
  }
  const key = attributeNodeKey(namespaceURI, localName);
  const attribute = attributes.get(key);
  if (attribute) {
    attribute[attrOwnerElementSymbol] = null;
    attributes.delete(key);
    attributeNodesVersion++;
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
      attributeNodesVersion++;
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
  attributeNodesVersion++;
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
  const attributes = storedAttributeNodesFor(element);
  const stored = attributes.get(key);
  if (stored) {
    stored[attrValueSymbol] = value;
    stored[attrOwnerElementSymbol] = element;
    return stored;
  }
  const attribute = new Attr(name, normalizedNamespace, value, element.ownerDocument);
  attribute[attrOwnerElementSymbol] = element;
  attributes.set(key, attribute);
  return attribute;
}
