import { Element, HTMLElement, type Document, type Node, type NodeId } from "./index.js";

type NativeNodeListNamedItemMode = "none" | "first" | "radio";

interface NativeNodeListOptions {
  namedItemMode?: NativeNodeListNamedItemMode;
}

export class NativeNodeList<T extends Node = Node> {
  readonly #document: Document;
  readonly #ids: readonly NodeId[] | (() => readonly NodeId[]);
  readonly #namedItemMode: NativeNodeListNamedItemMode;
  #proxy: NativeNodeList<T> | null = null;
  #cachedIds: readonly NodeId[] | null = null;
  #cachedVersion = -1;

  constructor(
    document: Document,
    ids: readonly NodeId[] | (() => readonly NodeId[]),
    initialIds?: readonly NodeId[],
    options?: NativeNodeListOptions
  ) {
    this.#document = document;
    this.#ids = ids;
    this.#namedItemMode = options?.namedItemMode ?? "first";
    if (typeof ids === "function" && initialIds) {
      this.#cachedIds = initialIds;
      this.#cachedVersion = document._mutationVersion();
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
        return typeof value === "function" ? value.bind(target) : value;
      },
      getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
        if (typeof property === "string" && isNodeListIndex(property, target.length)) {
          return {
            configurable: true,
            enumerable: true,
            value: target.item(Number(property))
          };
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      has(target, property): boolean {
        return (
          (typeof property === "string" && isNodeListIndex(property, target.length)) ||
          Reflect.has(target, property)
        );
      },
      ownKeys(target): ArrayLike<string | symbol> {
        return [
          ...Array.from({ length: target.length }, (_value, index) => String(index)),
          ...Reflect.ownKeys(target)
        ];
      }
    });
    this.#proxy = proxy as NativeNodeList<T>;
    return proxy;
  }

  get length(): number {
    return this.#currentIds().length;
  }

  item(index: number): T | null {
    const id = this.#currentIds()[index];
    return id == null ? null : (this.#document._wrap(id) as T);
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
        (item.id === name || (item instanceof HTMLElement && item.name === name))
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
    return createRadioNodeList(matches);
  }

  forEach(
    callback: (value: T, index: number, list: NativeNodeList<T>) => void,
    thisArg?: unknown
  ): void {
    const receiver = thisArg ?? this.#document.defaultView;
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

  #currentIds(): readonly NodeId[] {
    if (typeof this.#ids !== "function") {
      return this.#ids;
    }
    const version = this.#document._mutationVersion();
    if (this.#cachedVersion !== version) {
      this.#cachedIds = this.#ids();
      this.#cachedVersion = version;
    }
    return this.#cachedIds ?? [];
  }
}

function createRadioNodeList<T extends Node>(items: T[]): T[] {
  Object.defineProperty(items, "value", {
    configurable: true,
    enumerable: false,
    get(): string {
      const checked = items.find(
        (item): item is T & HTMLElement => item instanceof HTMLElement && item.checked
      );
      const selected = checked ?? (items[0] instanceof HTMLElement ? items[0] : null);
      return selected?.value ?? "";
    },
    set(value: string): void {
      for (const item of items) {
        if (item instanceof HTMLElement && item.value === String(value)) {
          item.checked = true;
          return;
        }
      }
    }
  });
  return items;
}

export function isNodeListIndex(property: string, length: number): boolean {
  if (!/^(0|[1-9]\d*)$/.test(property)) {
    return false;
  }
  const index = Number(property);
  return Number.isSafeInteger(index) && index >= 0 && index < length;
}
