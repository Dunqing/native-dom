import {
  Element,
  HTMLElement,
  HTMLInputElement,
  type Document,
  type Node,
  type NodeId
} from "./index.js";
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
    } else {
      this.#range = null;
      this.#ids = ids;
    }
    this.#namedItemMode = options?.namedItemMode ?? "first";
    this.#treeOnly = options?.treeOnly ?? false;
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
        const value = Reflect.get(target, property, target);
        // Object.prototype's methods, such as hasOwnProperty(), see the proxy, so
        // index and named properties count as own; the class's own methods get
        // the target, for its private fields.
        return typeof value === "function" && !isObjectPrototypeMethod(property, value)
          ? value.bind(target)
          : value;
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
    return proxy;
  }

  get length(): number {
    return this.#range === null ? this.#currentIds().length : this.#range.length;
  }

  item(index: number): T | null {
    const range = this.#range;
    if (range !== null) {
      const position = rangePosition(index, range.length);
      return position < 0 ? null : (this.#document()._wrap(range.idAt(position)) as T);
    }
    const id = this.#currentIds()[index];
    return id == null ? null : (this.#document()._wrap(id) as T);
  }

  namedItem(name: string): T | T[] | null {
    if (this.#namedItemMode === "none") {
      return null;
    }
    const matches: T[] = [];
    for (let index = 0; index < this.length; index += 1) {
      const item = this.item(index);
      if (
        item instanceof Element &&
        (item.id === name || (item instanceof HTMLElement && item.getAttribute("name") === name))
      ) {
        matches.push(item);
      }
    }
    if (matches.length === 0) {
      return null;
    }
    if (matches.length === 1 || this.#namedItemMode === "first") {
      return matches[0];
    }
    return new RadioNodeList(matches);
  }

  /** NodeList's forEach(), which HTMLCollection does not have. */
  _forEach(
    callback: (value: T, index: number, list: NodeCollection<T>) => void,
    thisArg?: unknown
  ): void {
    const receiver = thisArg ?? this.#document().defaultView;
    const list = this.#proxy ?? this;
    for (let index = 0; index < this.length; index++) {
      const value = this.item(index);
      if (value) {
        callback.call(receiver, value, index, list);
      }
    }
  }

  [Symbol.iterator](): Iterator<T> {
    let index = 0;
    return {
      next: (): IteratorResult<T> => {
        const value = this.item(index++);
        return value == null ? { done: true, value: undefined } : { done: false, value };
      }
    };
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
      for (const key of [item.id, item.getAttribute("name")]) {
        if (key && !Reflect.has(this, key) && !isNodeListIndex(key, this.length)) {
          keys.add(key);
        }
      }
    }
    return [...keys];
  }
}

export class NativeNodeList<T extends Node = Node> extends NodeCollection<T> {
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
