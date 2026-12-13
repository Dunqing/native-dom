import { getAttributeOf } from "./attribute-access.js";
import { arrayIndex } from "./attribute-nodes.js";
import { Element, HTMLElement, HTMLInputElement, type Document, type Node } from "./index.js";
import type { NodeId } from "./node-id.js";
import { NodeIdRange } from "./query-results.js";
import { NODE_DOCUMENT } from "./internal-symbols.js";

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
  /** Optional O(1) length reader (e.g. LinkMirror child_count for childNodes.length). */
  count?: () => number | undefined;
  /**
   * What a static list holds besides its pinned ids: the context node (or the wrapped nodes)
   * it was made from. The pins keep the nodes but not their wrappers, and a detached tree's
   * wrappers live in a group the document holds weakly once a sweep has run, so without the
   * context's wrapper, which holds that group, the nodes would come back as new wrappers
   * without their expandos and listeners (docs/design/node-lifetime.md).
   */
  keep?: object;
}

/** The proxy handler every list shares; NodeCollection's static block sets it. */
// oxlint-disable-next-line prefer-const
let collectionHandler: ProxyHandler<NodeCollection<Node>>;

/** A node's document, which `Node` keeps protected; a document's is itself. */
type NodeWithDocument = { readonly [NODE_DOCUMENT]: Document };

// A base class whose constructor returns its argument, so that a subclass adds its private
// field to that object (here, a Proxy) instead of a new one.
class ReturnArgument {
  constructor(value: object) {
    return value;
  }
}

// A static list's collection behind its Proxy, as a private field of the Proxy itself.
// querySelectorAll makes one list per call, and a WeakMap entry was most of the cost of a
// short result, plus an ephemeron for every GC to trace. The field costs more bytes than the
// entry (docs/design/performance.md), so live lists, which a node keeps for its lifetime,
// keep the WeakMap. A private brand check runs no trap, so a Proxy around the Proxy or an
// object inheriting from it still isn't a list.
class StaticListProxy extends ReturnArgument {
  readonly #collection: NodeCollection<Node>;

  constructor(proxy: object, collection: NodeCollection<Node>) {
    super(proxy);
    this.#collection = collection;
  }

  static collectionOf(value: unknown): NodeCollection<Node> | undefined {
    return typeof value === "object" && value !== null && #collection in value
      ? (value as StaticListProxy).#collection
      : undefined;
  }
}

/**
 * The live or static list of nodes behind NodeList and HTMLCollection, which
 * share it but are separate interfaces: neither is an instance of the other, and
 * each prototype inherits from Object.prototype, as WebIDL has it (the members
 * are copied onto each prototype below).
 */
export class NodeCollection<T extends Node = Node> {
  /** The list's document when it has no owner; a list with an owner follows its document. */
  readonly #initialDocument: Document | null;
  readonly #owner: NodeWithDocument | null;
  readonly #ids: readonly NodeId[] | (() => readonly NodeId[]);
  /** A static list over a published query result range. */
  readonly #range: NodeIdRange | null;
  /** "none" for a NodeList, which has no named properties. */
  readonly #namedItemMode: NativeNodeListNamedItemMode;
  readonly #isList: boolean;
  #proxy: NodeCollection<T> | null = null;
  #cachedIds: readonly NodeId[] | null = null;
  #cachedVersion = -1;
  /**
   * The `_serial` of the document `#cachedIds` were read from. A serial, not the document:
   * a cached list of a node adopted into another document would otherwise keep the old
   * document, its tree and its native store alive.
   */
  #cachedDocumentSerial = -1;
  /**
   * The first element with each id or name, made on the first named read and kept until
   * the ids or the document's version change, so a named miss (`list.then`, `"x" in list`)
   * doesn't read every element's attributes.
   */
  #namedIndex: Map<string, NodeId> | null = null;
  #namedIndexIds: readonly NodeId[] | null = null;
  #namedIndexVersion = -1;
  #namedIndexDocumentSerial = -1;
  readonly #treeOnly: boolean;
  readonly #uncached: boolean;
  readonly #setIndex: ((index: number, value: unknown) => void) | null;
  readonly #count: (() => number | undefined) | null;
  /** A static list's pins (TreeLinks.pinForList): never read, only held for its lifetime. */
  // oxlint-disable-next-line eslint/no-unused-private-class-members
  readonly #pins: object | null;
  /** `keep`: never read, only held for the list's lifetime. */
  // oxlint-disable-next-line eslint/no-unused-private-class-members
  readonly #keep: object | null;

  constructor(
    document: Document,
    ids: readonly NodeId[] | (() => readonly NodeId[]) | NodeIdRange,
    initialIds?: readonly NodeId[],
    options?: NativeNodeListOptions
  ) {
    this.#owner = (options?.owner as NodeWithDocument | undefined) ?? null;
    this.#initialDocument = this.#owner === null ? document : null;
    if (ids instanceof NodeIdRange) {
      this.#range = ids;
      this.#ids = EMPTY_IDS;
      // A static list keeps its nodes, wrapped or not, as long as it lives.
      this.#pins = document._links.pinForList(ids, document._mutationVersion());
    } else {
      this.#range = null;
      this.#ids = ids;
      this.#pins =
        typeof ids === "function"
          ? null
          : document._links.pinForList(ids, document._mutationVersion());
    }
    this.#isList = this instanceof NativeNodeList;
    this.#namedItemMode = this.#isList ? "none" : (options?.namedItemMode ?? "first");
    this.#treeOnly = options?.treeOnly ?? false;
    this.#uncached = options?.uncached ?? false;
    this.#keep = options?.keep ?? null;
    this.#setIndex = options?.setIndex ?? null;
    this.#count = options?.count ?? null;
    if (typeof ids === "function" && initialIds) {
      this.#cachedIds = initialIds;
      this.#cachedDocumentSerial = document._serial;
      this.#cachedVersion = this.#version(document);
    }
    // One handler for every list: a handler per list was a closure and an object each.
    const proxy = new Proxy(this, collectionHandler as ProxyHandler<NodeCollection<T>>);
    this.#proxy = proxy;
    if (typeof ids === "function") {
      collectionTargets.set(proxy, this);
    } else {
      new StaticListProxy(proxy, this as unknown as NodeCollection<Node>);
    }
    return proxy;
  }

  /** The collection behind `value`, which is usually its proxy. */
  static #target<T extends Node>(value: NodeCollection<T>, list: boolean): NodeCollection<T> {
    let target: NodeCollection<T> | undefined;
    if (value !== null && typeof value === "object" && #range in value) {
      target = value;
    } else {
      target = (collectionTargets.get(value) ?? StaticListProxy.collectionOf(value)) as
        | NodeCollection<T>
        | undefined;
    }
    if (target === undefined || target.#isList !== list) {
      throw new TypeError("Illegal invocation");
    }
    return target;
  }

  /** The length, for the members copied onto each prototype. */
  static _length(value: NodeCollection, list: boolean): number {
    return NodeCollection.#target(value, list).#length();
  }

  /** item(), for the members copied onto each prototype. */
  static _item<T extends Node>(value: NodeCollection<T>, list: boolean, index: unknown): T | null {
    // WebIDL's unsigned long conversion: "foo" is 0 and -1 is 2 ** 32 - 1.
    const position =
      typeof index === "number" && index >>> 0 === index ? index : Number(index) >>> 0;
    return NodeCollection.#target(value, list).#itemAt(position);
  }

  /** namedItem(), for HTMLCollection.prototype. */
  static _namedItem<T extends Node>(value: NodeCollection<T>, name: unknown): T | T[] | null {
    return NodeCollection.#target(value, false).#namedItem(String(name));
  }

  /**
   * NodeList's forEach(), as Array.prototype.forEach runs it: the length is read once, so
   * a callback that appends to a live list doesn't make it run forever, and an index the
   * list no longer has is skipped.
   */
  static _forEach<T extends Node>(
    value: NodeCollection<T>,
    callback: (value: T, index: number, list: NodeCollection<T>) => void,
    thisArg: unknown
  ): void {
    const self = NodeCollection.#target(value, true);
    if (typeof callback !== "function") {
      throw new TypeError(
        "Failed to execute 'forEach' on 'NodeList': The callback provided as parameter 1 is not a function."
      );
    }
    const list = self.#proxy ?? self;
    // A sloppy-mode callback called without a this sees the window, as in a browser.
    const receiver = thisArg ?? self.#document().defaultView;
    const length = self.#length();
    for (let index = 0; index < length; index++) {
      const item = self.#itemAt(index);
      if (item !== null) {
        callback.call(receiver, item, index, list);
      }
    }
  }

  /** The iterator behind values() and [Symbol.iterator](), live like the list. */
  static _values<T extends Node>(value: NodeCollection<T>, list: boolean): IterableIterator<T> {
    const self = NodeCollection.#target(value, list);
    let index = 0;
    return {
      next: (): IteratorResult<T> => {
        const item = self.#itemAt(index++);
        return item === null ? { done: true, value: undefined } : { done: false, value: item };
      },
      [Symbol.iterator]() {
        return this;
      }
    } as IterableIterator<T>;
  }

  #length(): number {
    if (this.#range !== null) {
      return this.#range.length;
    }
    if (this.#count !== null) {
      const count = this.#count();
      if (count !== undefined) {
        return count;
      }
    }
    return this.#currentIds().length;
  }

  #itemAt(position: number): T | null {
    const range = this.#range;
    if (range !== null) {
      return position < range.length ? (this.#document()._wrap(range.idAt(position)) as T) : null;
    }
    const id = this.#currentIds()[position];
    return id === undefined ? null : (this.#document()._wrap(id) as T);
  }

  #namedItem(name: string): T | T[] | null {
    if (this.#namedItemMode === "none" || name === "") {
      return null;
    }
    const id = this.#namedIds().get(name);
    if (id === undefined) {
      return null;
    }
    if (this.#namedItemMode === "first") {
      return this.#document()._wrap(id) as T;
    }
    // "radio": every element with the name, as a RadioNodeList when there are several.
    const matches: T[] = [];
    for (let index = 0, length = this.#length(); index < length; index += 1) {
      const item = this.#itemAt(index);
      if (
        item instanceof Element &&
        (item.id === name || (isHTMLNamespaced(item) && getAttributeOf(item, "name") === name))
      ) {
        matches.push(item);
      }
    }
    return matches.length === 1 ? matches[0] : new RadioNodeList(matches);
  }

  /** The first element with each id or (HTML elements only) name, in tree order. */
  #namedIds(): Map<string, NodeId> {
    const document = this.#document();
    const ids = this.#range === null ? this.#currentIds() : null;
    const version = document._mutationVersion();
    if (
      this.#namedIndex !== null &&
      this.#namedIndexVersion === version &&
      this.#namedIndexDocumentSerial === document._serial &&
      (ids === null || ids === this.#namedIndexIds)
    ) {
      return this.#namedIndex;
    }
    const index = new Map<string, NodeId>();
    const length = this.#length();
    for (let position = 0; position < length; position += 1) {
      const id = ids === null ? this.#range!.idAt(position) : ids[position];
      // Read through an existing wrapper (which may hold deferred attributes), else natively,
      // so the index wraps no node.
      const wrapper = document._existingWrapper(id);
      let elementId: string | null;
      let name: string | null = null;
      if (wrapper !== undefined) {
        if (!(wrapper instanceof Element)) {
          continue;
        }
        elementId = getAttributeOf(wrapper, "id");
        if (isHTMLNamespaced(wrapper)) {
          name = getAttributeOf(wrapper, "name");
        }
      } else {
        elementId = document._native.getAttribute(id, "id");
        if (document._namespaceFor(id) === HTML_NAMESPACE_URI) {
          name = document._native.getAttribute(id, "name");
        }
      }
      if (elementId && !index.has(elementId)) {
        index.set(elementId, id);
      }
      if (name && !index.has(name)) {
        index.set(name, id);
      }
    }
    this.#namedIndex = index;
    this.#namedIndexIds = ids;
    this.#namedIndexVersion = document._mutationVersion();
    this.#namedIndexDocumentSerial = document._serial;
    return index;
  }

  /**
   * Whether `name` is a supported property name that shows through the proxy: no own or
   * inherited property of the list shadows it.
   */
  #isVisibleName(name: string): boolean {
    return (
      this.#namedItemMode !== "none" && name !== "" && !(name in this) && this.#namedIds().has(name)
    );
  }

  #document(): Document {
    return this.#owner === null ? this.#initialDocument! : this.#owner[NODE_DOCUMENT];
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
    if (this.#cachedVersion !== version || this.#cachedDocumentSerial !== document._serial) {
      this.#cachedIds = this.#ids();
      this.#cachedVersion = version;
      this.#cachedDocumentSerial = document._serial;
    }
    return this.#cachedIds ?? EMPTY_IDS;
  }

  static {
    // WebIDL's legacy platform object steps: indices and (for HTMLCollection) named
    // properties are read-only, can't be defined or deleted, and the object can't be made
    // non-extensible.
    collectionHandler = {
      get(target, property): unknown {
        if (typeof property === "string") {
          const index = arrayIndex(property);
          if (index >= 0) {
            const item = target.#itemAt(index);
            if (item !== null) {
              return item;
            }
          } else if (target.#namedItemMode !== "none" && property !== "" && !(property in target)) {
            const namedItem = target.#namedItem(property);
            if (namedItem !== null) {
              return namedItem;
            }
          }
        }
        // Methods come back unbound, so `list.item === HTMLCollection.prototype.item`; they
        // find the target behind the proxy themselves.
        return Reflect.get(target, property, target);
      },
      set(target, property, value): boolean {
        if (typeof property === "string") {
          const index = arrayIndex(property);
          if (index >= 0) {
            // Only HTMLOptionsCollection has an indexed setter.
            if (target.#setIndex === null) {
              return false;
            }
            target.#setIndex(index, value);
            return true;
          }
          if (target.#isVisibleName(property)) {
            return false;
          }
        }
        return Reflect.set(target, property, value);
      },
      defineProperty(target, property, descriptor): boolean {
        if (typeof property === "string") {
          if (arrayIndex(property) >= 0) {
            return false;
          }
          if (target.#isVisibleName(property)) {
            return false;
          }
        }
        return Reflect.defineProperty(target, property, descriptor);
      },
      deleteProperty(target, property): boolean {
        if (typeof property === "string") {
          const index = arrayIndex(property);
          if (index >= 0) {
            return index >= target.#length();
          }
          if (target.#isVisibleName(property)) {
            return false;
          }
        }
        return Reflect.deleteProperty(target, property);
      },
      getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
        if (typeof property === "string") {
          const index = arrayIndex(property);
          if (index >= 0) {
            const item = index < target.#length() ? target.#itemAt(index) : null;
            return item === null
              ? undefined
              : {
                  configurable: true,
                  enumerable: true,
                  value: item,
                  writable: target.#setIndex !== null
                };
          }
          if (target.#isVisibleName(property)) {
            return {
              configurable: true,
              enumerable: false,
              value: target.#namedItem(property),
              writable: false
            };
          }
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      has(target, property): boolean {
        if (typeof property === "string") {
          const index = arrayIndex(property);
          if (index >= 0) {
            return index < target.#length() || Reflect.has(target, property);
          }
          if (target.#isVisibleName(property)) {
            return true;
          }
        }
        return Reflect.has(target, property);
      },
      ownKeys(target): ArrayLike<string | symbol> {
        const keys: (string | symbol)[] = [];
        const length = target.#length();
        for (let index = 0; index < length; index++) {
          keys.push(String(index));
        }
        const own = Reflect.ownKeys(target);
        if (target.#namedItemMode !== "none") {
          // Chromium lists every supported name, shadowed or not, after the indices.
          const seen = new Set<string | symbol>(keys);
          for (const key of own) {
            seen.add(key);
          }
          for (const name of target.#namedIds().keys()) {
            if (!seen.has(name)) {
              seen.add(name);
              keys.push(name);
            }
          }
        }
        for (const key of own) {
          keys.push(key);
        }
        return keys;
      },
      preventExtensions(): boolean {
        return false;
      }
    };
  }
}

export class NativeNodeList<T extends Node = Node> extends NodeCollection<T> {
  [index: number]: T;
  declare readonly length: number;
  declare item: (index: number) => T | null;
  declare forEach: (
    callback: (value: T, index: number, list: NativeNodeList<T>) => void,
    thisArg?: unknown
  ) => void;
  declare values: () => IterableIterator<T>;
  declare keys: () => IterableIterator<number>;
  declare entries: () => IterableIterator<[number, T]>;
  declare [Symbol.iterator]: () => IterableIterator<T>;
}

export class HTMLCollection<T extends Node = Node> extends NodeCollection<T> {
  [index: number]: T;
  declare readonly length: number;
  declare item: (index: number) => T | null;
  declare namedItem: (name: string) => T | T[] | null;
  declare [Symbol.iterator]: () => IterableIterator<T>;
}

/** Defines the members WebIDL gives each interface on its prototype. */
function defineMembers(
  prototype: object,
  name: string,
  list: boolean,
  methods: Record<string, Function>
): void {
  // Neither interface inherits from the other or from a shared one.
  Object.setPrototypeOf(prototype, Object.prototype);
  Object.defineProperty(prototype, "length", {
    configurable: true,
    enumerable: true,
    get: Object.getOwnPropertyDescriptor(
      {
        get length(): number {
          return NodeCollection._length(this as unknown as NodeCollection, list);
        }
      },
      "length"
    )!.get
  });
  for (const [key, value] of Object.entries(methods)) {
    Object.defineProperty(prototype, key, {
      configurable: true,
      enumerable: true,
      writable: true,
      value
    });
  }
  Object.defineProperty(prototype, Symbol.toStringTag, { configurable: true, value: name });
}

const listValues = {
  values<T extends Node>(this: NodeCollection<T>): IterableIterator<T> {
    return NodeCollection._values(this, true);
  }
}.values;
defineMembers(NativeNodeList.prototype, "NodeList", true, {
  item: {
    item<T extends Node>(this: NodeCollection<T>, index: number): T | null {
      if (arguments.length === 0) {
        throw missingArgument("item", "NodeList");
      }
      return NodeCollection._item(this, true, index);
    }
  }.item,
  // keys() and entries() are Array.prototype's, as WebIDL defines for an iterable with an
  // indexed getter. values(), forEach() and iteration keep their own versions: Array's
  // read every index through the proxy, which made iterating a NodeList about 9x slower.
  entries: Array.prototype.entries,
  forEach: {
    forEach<T extends Node>(
      this: NodeCollection<T>,
      callback: (value: T, index: number, list: NodeCollection<T>) => void,
      thisArg?: unknown
    ): void {
      NodeCollection._forEach(this, callback, thisArg);
    }
  }.forEach,
  keys: Array.prototype.keys,
  values: listValues
});
Object.defineProperty(NativeNodeList.prototype, Symbol.iterator, {
  configurable: true,
  writable: true,
  value: listValues
});

defineMembers(HTMLCollection.prototype, "HTMLCollection", false, {
  item: {
    item<T extends Node>(this: NodeCollection<T>, index: number): T | null {
      if (arguments.length === 0) {
        throw missingArgument("item", "HTMLCollection");
      }
      return NodeCollection._item(this, false, index);
    }
  }.item,
  namedItem: {
    namedItem<T extends Node>(this: NodeCollection<T>, name: string): T | T[] | null {
      if (arguments.length === 0) {
        throw missingArgument("namedItem", "HTMLCollection");
      }
      return NodeCollection._namedItem(this, name);
    }
  }.namedItem
});
Object.defineProperty(HTMLCollection.prototype, Symbol.iterator, {
  configurable: true,
  writable: true,
  value: {
    values<T extends Node>(this: NodeCollection<T>): IterableIterator<T> {
      return NodeCollection._values(this, false);
    }
  }.values
});
for (const [collection, name] of [
  [NativeNodeList, "NodeList"],
  [HTMLCollection, "HTMLCollection"]
] as const) {
  Object.defineProperty(collection, "name", { configurable: true, value: name });
}

function missingArgument(method: string, interfaceName: string): TypeError {
  return new TypeError(
    `Failed to execute '${method}' on '${interfaceName}': 1 argument required, but only 0 present.`
  );
}

/**
 * The collection a getter returns for `owner` and `key`, made by `create` on the first read
 * and the same object after (`table.rows === table.rows`), as the DOM and HTML Standards
 * require of these getters. The owner keeps it for its lifetime.
 */
export function cachedCollection<C extends object>(owner: object, key: string, create: () => C): C {
  let collections = ownerCollections.get(owner);
  if (collections === undefined) {
    collections = new Map();
    ownerCollections.set(owner, collections);
  }
  let collection = collections.get(key) as C | undefined;
  if (collection === undefined) {
    collection = create();
    collections.set(key, collection);
  }
  return collection;
}

/**
 * The list getElementsBy*() returns for `owner` and `key`: the same object while something
 * holds it, as Chromium caches these lists weakly per node and name. A strong cache would
 * keep a list for every name a page ever asked for.
 */
export function weaklyCachedCollection<C extends object>(
  owner: object,
  key: string,
  create: () => C
): C {
  let collections = weakOwnerCollections.get(owner);
  if (collections === undefined) {
    collections = new Map();
    weakOwnerCollections.set(owner, collections);
  }
  const existing = collections.get(key)?.deref() as C | undefined;
  if (existing !== undefined) {
    return existing;
  }
  const collection = create();
  const reference = new WeakRef(collection);
  collections.set(key, reference);
  collectedListCleanup.register(collection, { collections, key, reference });
  return collection;
}

const weakOwnerCollections = new WeakMap<object, Map<string, WeakRef<object>>>();

/** Drops a collected list's entry, unless a newer list took its key. */
const collectedListCleanup = new FinalizationRegistry<{
  collections: Map<string, WeakRef<object>>;
  key: string;
  reference: WeakRef<object>;
}>(({ collections, key, reference }) => {
  if (collections.get(key) === reference) {
    collections.delete(key);
  }
});
const ownerCollections = new WeakMap<object, Map<string, object>>();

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

const collectionTargets = new WeakMap<object, NodeCollection<Node>>();

/**
 * Defines own members on a collection's target, past the proxy: its defineProperty trap
 * refuses a supported name that isn't already own, so a member named like an element's id
 * or name (an option with id "remove") would otherwise throw.
 */
export function defineCollectionMembers(collection: object, members: PropertyDescriptorMap): void {
  Object.defineProperties(
    collectionTargets.get(collection) ?? StaticListProxy.collectionOf(collection) ?? collection,
    members
  );
}

const HTML_NAMESPACE_URI = "http://www.w3.org/1999/xhtml";

function isHTMLNamespaced(element: Element): boolean {
  return element.namespaceURI === HTML_NAMESPACE_URI;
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
