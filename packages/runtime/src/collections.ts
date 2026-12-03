import { getAttributeOf } from "./attribute-access.js";
import { Element, HTMLElement, HTMLInputElement, type Document, type Node } from "./index.js";
import type { NodeId } from "./node-id.js";
import { NodeIdRange } from "./query-results.js";

type NativeNodeListNamedItemMode = "none" | "first" | "radio";

interface NativeNodeListOptions {
  namedItemMode?: NativeNodeListNamedItemMode;
  /** The list depends on tree structure only, so attribute changes keep it. */
  treeOnly?: boolean;
  /**
   * The node whose list this is: the list then follows it to the document it is adopted
   * into, which gives it new native ids, so the node can keep one list for its lifetime.
   */
  owner?: Node;
  /** The list depends on state outside the tree, so it is recomputed on every read. */
  uncached?: boolean;
  /** An indexed setter, as HTMLOptionsCollection has. */
  setIndex?: (index: number, value: unknown) => void;
  /**
   * What a static list holds besides its pinned ids: the context node (or the wrapped nodes)
   * it was made from. The pins keep the nodes but not their wrappers, and a detached tree's
   * wrappers live in a group the document holds weakly once a sweep has run, so without the
   * context's wrapper, which holds that group, the nodes would come back as new wrappers
   * without their expandos and listeners (docs/design/node-lifetime.md).
   */
  keep?: object;
}

/** A node's document, which `Node` keeps protected; a document's is itself. */
type NodeWithDocument = { readonly _document: Document };

/**
 * The live or static list of nodes behind NodeList and HTMLCollection, which
 * share it but are separate interfaces: neither is an instance of the other.
 */
export class NodeCollection<T extends Node = Node> {
  readonly #initialDocument: Document;
  readonly #owner: NodeWithDocument | null;
  readonly #ids: readonly NodeId[] | (() => readonly NodeId[]);
  /** A static list over a published query result range. */
  readonly #range: NodeIdRange | null;
  readonly #namedItemMode: NativeNodeListNamedItemMode;
  #proxy: NodeCollection<T> | null = null;
  #cachedIds: readonly NodeId[] | null = null;
  #cachedVersion = -1;
  #cachedDocument: Document | null = null;
  readonly #treeOnly: boolean;
  readonly #uncached: boolean;
  /** `keep`: never read, only held for the list's lifetime. */
  // oxlint-disable-next-line eslint/no-unused-private-class-members
  readonly #keep: object | null;

  constructor(
    document: Document,
    ids: readonly NodeId[] | (() => readonly NodeId[]) | NodeIdRange,
    initialIds?: readonly NodeId[],
    options?: NativeNodeListOptions
  ) {
    this.#initialDocument = document;
    this.#owner = (options?.owner as NodeWithDocument | undefined) ?? null;
    if (ids instanceof NodeIdRange) {
      this.#range = ids;
      this.#ids = EMPTY_IDS;
      // A static list keeps its nodes, wrapped or not, as long as it lives.
      document._links.pinWhileAlive(this, ids);
    } else {
      this.#range = null;
      this.#ids = ids;
      if (typeof ids !== "function") {
        document._links.pinWhileAlive(this, ids);
      }
    }
    this.#namedItemMode = options?.namedItemMode ?? "first";
    this.#treeOnly = options?.treeOnly ?? false;
    this.#uncached = options?.uncached ?? false;
    this.#keep = options?.keep ?? null;
    const setIndex = options?.setIndex;
    if (typeof ids === "function" && initialIds) {
      this.#cachedIds = initialIds;
      this.#cachedDocument = document;
      this.#cachedVersion = this.#version(document);
    }
    const proxy = new Proxy(this, {
      get(target, property): unknown {
        if (typeof property === "string" && isNodeListIndex(property, target.length)) {
          return target.item(Number(property));
        }
        if (
          target.#namedItemMode !== "none" &&
          typeof property === "string" &&
          !Reflect.has(target, property)
        ) {
          const namedItem = target.namedItem(property);
          if (namedItem !== null) {
            return namedItem;
          }
        }
        // Methods come back unbound, so `list.item === HTMLCollection.prototype.item`; they
        // find the target behind the proxy themselves.
        return Reflect.get(target, property, target);
      },
      // Only HTMLOptionsCollection has an indexed setter; elsewhere an index cannot be
      // set or defined, and a strict-mode assignment throws.
      set(target, property, value): boolean {
        if (typeof property === "string" && isArrayIndex(property)) {
          if (!setIndex) {
            return false;
          }
          setIndex(Number(property), value);
          return true;
        }
        return Reflect.set(target, property, value);
      },
      defineProperty(target, property, descriptor): boolean {
        if (typeof property === "string" && isArrayIndex(property)) {
          return false;
        }
        return Reflect.defineProperty(target, property, descriptor);
      },
      getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
        if (typeof property === "string" && isNodeListIndex(property, target.length)) {
          return {
            configurable: true,
            enumerable: true,
            value: target.item(Number(property))
          };
        }
        if (
          target.#namedItemMode !== "none" &&
          typeof property === "string" &&
          !Reflect.has(target, property)
        ) {
          const namedItem = target.namedItem(property);
          if (namedItem !== null) {
            return {
              configurable: true,
              enumerable: false,
              value: namedItem
            };
          }
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      has(target, property): boolean {
        return (
          (typeof property === "string" && isNodeListIndex(property, target.length)) ||
          (typeof property === "string" &&
            target.#namedItemMode !== "none" &&
            !Reflect.has(target, property) &&
            target.namedItem(property) !== null) ||
          Reflect.has(target, property)
        );
      },
      ownKeys(target): ArrayLike<string | symbol> {
        return [
          ...Array.from({ length: target.length }, (_value, index) => String(index)),
          ...target.#namedKeys(),
          ...Reflect.ownKeys(target)
        ];
      }
    });
    this.#proxy = proxy as NodeCollection<T>;
    collectionTargets.set(proxy, this);
    return proxy;
  }

  /** The collection behind `value`, which is usually its proxy. */
  static #target<T extends Node>(value: NodeCollection<T>): NodeCollection<T> {
    if (#range in value) {
      return value;
    }
    const target = collectionTargets.get(value);
    if (target === undefined) {
      throw new TypeError("Illegal invocation");
    }
    return target as NodeCollection<T>;
  }

  get length(): number {
    return this.#range === null ? this.#currentIds().length : this.#range.length;
  }

  item(index: number): T | null {
    const self = NodeCollection.#target(this);
    // WebIDL's unsigned long conversion: "foo" is 0 and -1 is 2 ** 32 - 1.
    const position =
      typeof index === "number" && index >>> 0 === index ? index : Number(index) >>> 0;
    const range = self.#range;
    if (range !== null) {
      return position < range.length ? (self.#document()._wrap(range.idAt(position)) as T) : null;
    }
    const id = self.#currentIds()[position];
    return id == null ? null : (self.#document()._wrap(id) as T);
  }

  namedItem(name: string): T | T[] | null {
    const self = NodeCollection.#target(this);
    if (self.#namedItemMode === "none") {
      return null;
    }
    name = String(name);
    if (name === "") {
      return null;
    }
    const matches: T[] = [];
    for (let index = 0; index < self.length; index += 1) {
      const item = self.item(index);
      if (
        item instanceof Element &&
        (item.id === name || (isHTMLNamespaced(item) && getAttributeOf(item, "name") === name))
      ) {
        matches.push(item);
      }
    }
    if (matches.length === 0) {
      return null;
    }
    if (matches.length === 1 || self.#namedItemMode === "first") {
      return matches[0];
    }
    return new RadioNodeList(matches);
  }

  /** NodeList's forEach(), which HTMLCollection does not have. */
  _forEach(
    callback: (value: T, index: number, list: NodeCollection<T>) => void,
    thisArg?: unknown
  ): void {
    const self = NodeCollection.#target(this);
    const receiver = thisArg ?? self.#document().defaultView;
    const list = self.#proxy ?? self;
    for (let index = 0; index < self.length; index++) {
      const value = self.item(index);
      if (value) {
        callback.call(receiver, value, index, list);
      }
    }
  }

  [Symbol.iterator](): Iterator<T> {
    const self = NodeCollection.#target(this);
    let index = 0;
    return {
      next: (): IteratorResult<T> => {
        const value = self.item(index++);
        return value == null ? { done: true, value: undefined } : { done: false, value };
      },
      [Symbol.iterator]() {
        return this;
      }
    } as IterableIterator<T>;
  }

  #document(): Document {
    return this.#owner === null ? this.#initialDocument : this.#owner._document;
  }

  #version(document: Document): number {
    return this.#treeOnly ? document._treeVersion() : document._mutationVersion();
  }

  #currentIds(): readonly NodeId[] {
    if (typeof this.#ids !== "function") {
      return this.#ids;
    }
    if (this.#uncached) {
      return this.#ids();
    }
    // Versions count per document, so a list whose owner was adopted reads its ids again.
    const document = this.#document();
    const version = this.#version(document);
    if (this.#cachedVersion !== version || this.#cachedDocument !== document) {
      this.#cachedIds = this.#ids();
      this.#cachedVersion = version;
      this.#cachedDocument = document;
    }
    return this.#cachedIds ?? [];
  }

  #namedKeys(): string[] {
    if (this.#namedItemMode === "none") {
      return [];
    }
    const keys = new Set<string>();
    for (let index = 0; index < this.length; index += 1) {
      const item = this.item(index);
      if (!(item instanceof Element)) {
        continue;
      }
      const id = item.id;
      if (id && !Reflect.has(this, id) && !isNodeListIndex(id, this.length)) {
        keys.add(id);
      }
      const name = isHTMLNamespaced(item) ? getAttributeOf(item, "name") : null;
      if (name && !Reflect.has(this, name) && !isNodeListIndex(name, this.length)) {
        keys.add(name);
      }
    }
    return [...keys];
  }
}

export class NativeNodeList<T extends Node = Node> extends NodeCollection<T> {
  // keys() and entries() are Array.prototype's, as WebIDL defines for an iterable with an
  // indexed getter. values(), forEach() and iteration keep their own versions: Array's
  // read every index through the proxy, which made iterating a NodeList about 9x slower.
  declare keys: () => IterableIterator<number>;
  declare entries: () => IterableIterator<[number, T]>;

  values(): IterableIterator<T> {
    return this[Symbol.iterator]() as IterableIterator<T>;
  }

  forEach(
    callback: (value: T, index: number, list: NativeNodeList<T>) => void,
    thisArg?: unknown
  ): void {
    this._forEach(callback as (value: T, index: number, list: NodeCollection<T>) => void, thisArg);
  }
}

export class HTMLCollection<T extends Node = Node> extends NodeCollection<T> {}

for (const [collection, name] of [
  [NativeNodeList, "NodeList"],
  [HTMLCollection, "HTMLCollection"]
] as const) {
  Object.defineProperty(collection, "name", { configurable: true, value: name });
  Object.defineProperty(collection.prototype, Symbol.toStringTag, {
    configurable: true,
    value: name
  });
}
for (const method of ["keys", "entries"] as const) {
  Object.defineProperty(NativeNodeList.prototype, method, {
    configurable: true,
    enumerable: true,
    writable: true,
    value: Array.prototype[method]
  });
}

export class RadioNodeList<T extends Node = Node> extends Array<T> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  constructor(items: T[] = []) {
    super(...items);
  }

  get [Symbol.toStringTag](): string {
    return "RadioNodeList";
  }

  get value(): string {
    const checked = this.find(
      (item): item is T & HTMLInputElement =>
        item instanceof HTMLInputElement && item.type === "radio" && item.checked
    );
    return checked?.value ?? "";
  }

  set value(value: string) {
    for (const item of this) {
      if (
        item instanceof HTMLInputElement &&
        item.type === "radio" &&
        item.value === String(value)
      ) {
        item.checked = true;
        return;
      }
    }
  }

  item(index: number): T | null {
    return this[index] ?? null;
  }
}

const EMPTY_IDS: readonly NodeId[] = Object.freeze([]);

/**
 * The position `index` names in a range of `length` ids, or -1. Matches reading
 * `ids[index]` from an array: an integer, or a string that is the canonical form
 * of one, below the length.
 */
function rangePosition(index: unknown, length: number): number {
  let position: number;
  if (typeof index === "number") {
    position = index;
  } else {
    const key = typeof index === "symbol" ? "" : String(index);
    position = Number(key);
    if (String(position) !== key) {
      return -1;
    }
  }
  return Number.isInteger(position) && position >= 0 && position < length ? position + 0 : -1;
}

const collectionTargets = new WeakMap<object, NodeCollection<Node>>();

const HTML_NAMESPACE_URI = "http://www.w3.org/1999/xhtml";

function isHTMLNamespaced(element: Element): boolean {
  return element.namespaceURI === HTML_NAMESPACE_URI;
}

/** An array index in ECMAScript's sense: a canonical integer below 2 ** 32 - 1. */
function isArrayIndex(property: string): boolean {
  if (!/^(0|[1-9]\d*)$/.test(property)) {
    return false;
  }
  return Number(property) < 4294967295;
}

export function isNodeListIndex(property: string, length: number): boolean {
  if (!/^(0|[1-9]\d*)$/.test(property)) {
    return false;
  }
  const index = Number(property);
  return Number.isSafeInteger(index) && index >= 0 && index < length;
}

/** Whether `value` is the Object.prototype method named `property`, which a proxy must not bind. */
export function isObjectPrototypeMethod(property: string | symbol, value: unknown): boolean {
  return (Object.prototype as unknown as Record<string | symbol, unknown>)[property] === value;
}
