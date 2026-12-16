// The CSS Custom Highlight API's objects: Highlight, a set of ranges, and the
// HighlightRegistry behind CSS.highlights. Nothing paints them: Stylo's Servo build has no
// ::highlight() (docs/design/stylo-servo-gaps.md), so registering a highlight only stores it.
import { activeWindow } from "../character-data-utils.js";
import { ShadowRoot } from "../dom/shadow-root.js";
import { assertIllegalConstructor, ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";
import { AbstractRange, defineToStringTags } from "../window/window-members.js";
import { setHighlightRegistryResolver } from "./css-namespace.js";

type HighlightType = "highlight" | "spelling-error" | "grammar-error";

function assertAbstractRange(value: unknown, operation: string, index: number): void {
  if (!(value instanceof AbstractRange)) {
    throw new TypeError(
      `Failed to ${operation} 'Highlight': parameter ${index} is not of type 'AbstractRange'.`
    );
  }
}

function assertCallback(callback: unknown, interfaceName: string): void {
  if (typeof callback !== "function") {
    throw new TypeError(
      `Failed to execute 'forEach' on '${interfaceName}': parameter 1 is not of type 'Function'.`
    );
  }
}

/** A set of ranges that ::highlight(name) would style once registered in CSS.highlights. */
export class Highlight {
  readonly #ranges = new Set<AbstractRange>();
  #priority = 0;
  #type: HighlightType = "highlight";

  constructor(...initialRanges: AbstractRange[]) {
    for (let index = 0; index < initialRanges.length; index++) {
      const range = initialRanges[index];
      assertAbstractRange(range, "construct", index + 1);
      this.#ranges.add(range!);
    }
  }

  get priority(): number {
    return this.#priority;
  }

  set priority(value: number) {
    // WebIDL `long`: ToInt32, so 3.7 is 3, NaN is 0 and 2 ** 31 wraps to -2 ** 31.
    this.#priority = Number(value) | 0;
  }

  get type(): HighlightType {
    return this.#type;
  }

  set type(value: HighlightType) {
    const type = `${value}`;
    // WebIDL enum attributes ignore values outside the enum.
    if (type === "highlight" || type === "spelling-error" || type === "grammar-error") {
      this.#type = type;
    }
  }

  get size(): number {
    return this.#ranges.size;
  }

  add(range: AbstractRange): this {
    assertAbstractRange(range, "execute 'add' on", 1);
    this.#ranges.add(range);
    return this;
  }

  delete(range: AbstractRange): boolean {
    assertAbstractRange(range, "execute 'delete' on", 1);
    return this.#ranges.delete(range);
  }

  has(range: AbstractRange): boolean {
    assertAbstractRange(range, "execute 'has' on", 1);
    return this.#ranges.has(range);
  }

  clear(): void {
    this.#ranges.clear();
  }

  forEach(
    callback: (value: AbstractRange, key: AbstractRange, highlight: Highlight) => void,
    thisArg?: unknown
  ): void {
    assertCallback(callback, "Highlight");
    for (const range of this.#ranges) {
      callback.call(thisArg, range, range, this);
    }
  }

  entries(): SetIterator<[AbstractRange, AbstractRange]> {
    return this.#ranges.entries();
  }

  keys(): SetIterator<AbstractRange> {
    return this.#ranges.keys();
  }

  values(): SetIterator<AbstractRange> {
    return this.#ranges.values();
  }

  declare [Symbol.iterator]: () => SetIterator<AbstractRange>;
}

/** The registry behind CSS.highlights: highlights by name, in registration order. */
export class HighlightRegistry {
  readonly #highlights = new Map<string, Highlight>();

  constructor(illegalConstructorSymbol?: symbol) {
    assertIllegalConstructor(illegalConstructorSymbol);
  }

  get size(): number {
    return this.#highlights.size;
  }

  set(name: string, highlight: Highlight): this {
    // A template literal, unlike String(), throws on a Symbol, as WebIDL's DOMString does.
    const key = `${name}`;
    if (!(highlight instanceof Highlight)) {
      throw new TypeError(
        "Failed to execute 'set' on 'HighlightRegistry': parameter 2 is not of type 'Highlight'."
      );
    }
    this.#highlights.set(key, highlight);
    return this;
  }

  get(name: string): Highlight | undefined {
    return this.#highlights.get(`${name}`);
  }

  has(name: string): boolean {
    return this.#highlights.has(`${name}`);
  }

  delete(name: string): boolean {
    return this.#highlights.delete(`${name}`);
  }

  clear(): void {
    this.#highlights.clear();
  }

  forEach(
    callback: (value: Highlight, key: string, registry: HighlightRegistry) => void,
    thisArg?: unknown
  ): void {
    assertCallback(callback, "HighlightRegistry");
    for (const [name, highlight] of this.#highlights) {
      callback.call(thisArg, highlight, name, this);
    }
  }

  entries(): MapIterator<[string, Highlight]> {
    return this.#highlights.entries();
  }

  keys(): MapIterator<string> {
    return this.#highlights.keys();
  }

  values(): MapIterator<Highlight> {
    return this.#highlights.values();
  }

  /**
   * The highlights whose ranges cover the point, highest priority first. Ranges have no
   * geometry here (Range.getClientRects() returns no rects), so after checking the arguments
   * as Chromium does this returns an empty array.
   */
  highlightsFromPoint(
    x: number,
    y: number,
    options?: { shadowRoots?: Iterable<ShadowRoot> }
  ): { highlight: Highlight; ranges: AbstractRange[] }[] {
    const prefix = "Failed to execute 'highlightsFromPoint' on 'HighlightRegistry'";
    if (arguments.length < 2) {
      throw new TypeError(`${prefix}: 2 arguments required, but only ${arguments.length} present.`);
    }
    if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(y))) {
      throw new TypeError(`${prefix}: The provided float value is non-finite.`);
    }
    if (options !== undefined && options !== null) {
      if (typeof options !== "object" && typeof options !== "function") {
        throw new TypeError(
          `${prefix}: The provided value is not of type 'HighlightsFromPointOptions'.`
        );
      }
      const shadowRoots = options.shadowRoots;
      if (shadowRoots !== undefined) {
        const message = `${prefix}: Failed to read the 'shadowRoots' property from 'HighlightsFromPointOptions'`;
        if (
          (typeof shadowRoots !== "object" && typeof shadowRoots !== "function") ||
          shadowRoots === null ||
          typeof (shadowRoots as Partial<Iterable<unknown>>)[Symbol.iterator] !== "function"
        ) {
          throw new TypeError(`${message}: The provided value cannot be converted to a sequence.`);
        }
        for (const root of shadowRoots) {
          if (!(root instanceof ShadowRoot)) {
            throw new TypeError(`${message}: Failed to convert value to 'ShadowRoot'.`);
          }
        }
      }
    }
    return [];
  }

  declare [Symbol.iterator]: () => MapIterator<[string, Highlight]>;
}

// Web IDL's setlike and maplike make @@iterator the same function as values() and entries().
Object.defineProperty(Highlight.prototype, Symbol.iterator, {
  configurable: true,
  writable: true,
  value: Highlight.prototype.values
});
Object.defineProperty(HighlightRegistry.prototype, Symbol.iterator, {
  configurable: true,
  writable: true,
  value: HighlightRegistry.prototype.entries
});
defineToStringTags({ Highlight, HighlightRegistry });

// Chromium keeps a registry per window. Every window in a worker shares the CSS object, so
// CSS.highlights reads the active window's registry: a test file's highlights don't reach
// the next file's window.
const registries = new WeakMap<object, HighlightRegistry>();

/**
 * Empties the window's registry, keeping the object, for the next test file in a reused
 * worker (window-reset.ts).
 */
export function clearHighlights(window: { readonly document: object }): void {
  registries.get(window.document)?.clear();
}

setHighlightRegistryResolver(() => {
  const window = activeWindow();
  if (window === null) {
    // With every window closed there is nothing to highlight in. A fresh registry per read
    // holds nothing past it: a kept one would keep its ranges' documents for the worker's life.
    return new HighlightRegistry(ILLEGAL_CONSTRUCTOR_SYMBOL);
  }
  // Keyed by the document: in Vitest activeWindow() returns the global, whose document is the
  // Window's, and resetWindow() gets the Window.
  let registry = registries.get(window.document);
  if (registry === undefined) {
    registry = new HighlightRegistry(ILLEGAL_CONSTRUCTOR_SYMBOL);
    registries.set(window.document, registry);
  }
  return registry;
});
