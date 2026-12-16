import { afterEach, expect, it } from "vite-plus/test";
import { Window } from "../index.js";
import { register, unregister } from "../register-globals.js";
import { resetWindow } from "../window-reset.js";

interface HighlightLike extends Iterable<unknown> {
  priority: number;
  type: string;
  readonly size: number;
  add(range: unknown): HighlightLike;
  delete(range: unknown): boolean;
  has(range: unknown): boolean;
  clear(): void;
  forEach(callback: (value: unknown, key: unknown, set: unknown) => void, thisArg?: unknown): void;
  entries(): IterableIterator<[unknown, unknown]>;
  values(): IterableIterator<unknown>;
}

interface RegistryLike extends Iterable<[string, HighlightLike]> {
  readonly size: number;
  set(name: unknown, highlight: unknown): RegistryLike;
  get(name: unknown): HighlightLike | undefined;
  has(name: unknown): boolean;
  delete(name: unknown): boolean;
  clear(): void;
  keys(): IterableIterator<string>;
  forEach(callback: (value: unknown, key: string, map: unknown) => void, thisArg?: unknown): void;
  highlightsFromPoint(...args: unknown[]): unknown[];
}

type HighlightConstructor = new (...ranges: unknown[]) => HighlightLike;

function highlightApi(window: Window) {
  const record = window as unknown as Record<string, unknown>;
  return {
    Highlight: record.Highlight as HighlightConstructor,
    HighlightRegistry: record.HighlightRegistry as new () => RegistryLike,
    registry: (record.CSS as { highlights: RegistryLike }).highlights
  };
}

afterEach(() => unregister());

it("exposes Highlight and CSS.highlights as Chromium 158 does", () => {
  const window = register();
  const { Highlight, HighlightRegistry, registry } = highlightApi(window);
  const css = (window as unknown as { CSS: object }).CSS;
  expect([typeof Highlight, typeof registry, "highlights" in css]).toEqual([
    "function",
    "object",
    true
  ]);
  const descriptor = Object.getOwnPropertyDescriptor(css, "highlights")!;
  expect([typeof descriptor.get, descriptor.set, descriptor.enumerable]).toEqual([
    "function",
    undefined,
    true
  ]);
  expect((globalThis as Record<string, unknown>).Highlight).toBe(Highlight);
  expect(Object.prototype.toString.call(registry)).toBe("[object HighlightRegistry]");
  expect(Object.prototype.toString.call(new Highlight())).toBe("[object Highlight]");
  expect(registry).toBeInstanceOf(HighlightRegistry);
  expect(() => new HighlightRegistry()).toThrow(TypeError);
  expect(Highlight.length).toBe(0);
  expect(Highlight.prototype[Symbol.iterator]).toBe(Highlight.prototype.values);
  expect(HighlightRegistry.prototype[Symbol.iterator]).toBe(
    (HighlightRegistry.prototype as RegistryLike & { entries: unknown }).entries
  );
});

it("keeps a set of ranges with a priority and a type", () => {
  const window = register();
  const { Highlight } = highlightApi(window);
  const document = window.document;
  const range = document.createRange();
  const staticRange = new window.StaticRange({
    startContainer: document.body,
    startOffset: 0,
    endContainer: document.body,
    endOffset: 0
  });

  const highlight = new Highlight(range, staticRange, range);
  expect([highlight.size, highlight.priority, highlight.type]).toEqual([2, 0, "highlight"]);
  expect([highlight.has(range), highlight.has(staticRange)]).toEqual([true, true]);
  expect([...highlight]).toEqual([range, staticRange]);
  expect([...highlight.entries()][0]).toEqual([range, range]);
  const seen: unknown[] = [];
  highlight.forEach(function (this: unknown, value, key, set) {
    seen.push([value === key, set === highlight, this]);
  }, 7);
  expect(seen).toEqual([
    [true, true, 7],
    [true, true, 7]
  ]);
  expect(highlight.delete(range)).toBe(true);
  expect(highlight.add(range)).toBe(highlight);
  expect([...highlight]).toEqual([staticRange, range]);
  highlight.clear();
  expect(highlight.size).toBe(0);

  expect(() => new Highlight(range, {})).toThrow(
    "Failed to construct 'Highlight': parameter 2 is not of type 'AbstractRange'."
  );
  expect(() => highlight.add(1)).toThrow(
    "Failed to execute 'add' on 'Highlight': parameter 1 is not of type 'AbstractRange'."
  );
  expect(() => highlight.has(1)).toThrow(TypeError);
  expect(() => highlight.delete(1)).toThrow(TypeError);
  expect(() => highlight.forEach(1 as never)).toThrow(
    "Failed to execute 'forEach' on 'Highlight': parameter 1 is not of type 'Function'."
  );

  // WebIDL `long` and enum conversions, as Chromium 158 applies them.
  const priorities = [3.7, -5, 2 ** 31, Number.NaN, "x"].map((value) => {
    highlight.priority = value as number;
    return highlight.priority;
  });
  expect(priorities).toEqual([3, -5, -(2 ** 31), 0, 0]);
  highlight.type = "spelling-error";
  highlight.type = "bogus";
  expect(highlight.type).toBe("spelling-error");
});

it("maps names to highlights in CSS.highlights", () => {
  const window = register();
  const { Highlight, registry } = highlightApi(window);
  const highlight = new Highlight(window.document.createRange());

  expect(registry.set("b", highlight)).toBe(registry);
  registry.set(5, new Highlight());
  registry.set("b", highlight);
  expect([...registry.keys()]).toEqual(["b", "5"]);
  expect([registry.size, registry.get("b"), registry.has(5), registry.get("x")]).toEqual([
    2,
    highlight,
    true,
    undefined
  ]);
  expect([...registry][0]).toEqual(["b", highlight]);
  const seen: unknown[] = [];
  registry.forEach((value, key, map) => seen.push([key, value instanceof Highlight, map]));
  expect(seen).toEqual([
    ["b", true, registry],
    ["5", true, registry]
  ]);
  expect([registry.delete("5"), registry.delete("5")]).toEqual([true, false]);
  expect(() => registry.set("x", {})).toThrow(
    "Failed to execute 'set' on 'HighlightRegistry': parameter 2 is not of type 'Highlight'."
  );
  expect(() => registry.set(Symbol("x"), highlight)).toThrow(TypeError);
  registry.clear();
  expect(registry.size).toBe(0);
});

it("checks highlightsFromPoint's arguments and finds no ranges without range geometry", () => {
  const window = register();
  const { Highlight, registry } = highlightApi(window);
  registry.set("h", new Highlight(window.document.createRange()));
  expect(registry.highlightsFromPoint(0, 0)).toEqual([]);
  const shadowRoot = window.document.createElement("div").attachShadow({ mode: "open" });
  expect(registry.highlightsFromPoint(1, 1, { shadowRoots: [shadowRoot] })).toEqual([]);
  expect(() => registry.highlightsFromPoint(1)).toThrow(
    "Failed to execute 'highlightsFromPoint' on 'HighlightRegistry': 2 arguments required, but only 1 present."
  );
  expect(() => registry.highlightsFromPoint(Number.NaN, 1)).toThrow(
    "The provided float value is non-finite."
  );
  expect(() => registry.highlightsFromPoint(1, 1, 5)).toThrow(
    "The provided value is not of type 'HighlightsFromPointOptions'."
  );
  expect(() => registry.highlightsFromPoint(1, 1, { shadowRoots: [window.document.body] })).toThrow(
    "Failed to convert value to 'ShadowRoot'."
  );
});

it("gives each window its own registry", () => {
  const first = register();
  const { Highlight, registry } = highlightApi(first);
  registry.set("first", new Highlight());
  expect(highlightApi(first).registry).toBe(registry);
  unregister();

  const second = register();
  expect(highlightApi(second).registry).not.toBe(registry);
  expect(highlightApi(second).registry.size).toBe(0);
});

it("empties the registry when the window is reset for the next file", () => {
  // Vitest's isolate: false reuses the window; the last file's ranges must not carry over.
  const window = register();
  // As the Vitest environment does, which makes activeWindow() return the global.
  const global = { document: window.document };
  Object.defineProperty(window.document, "defaultView", { configurable: true, get: () => global });
  const { Highlight, registry } = highlightApi(window);
  registry.set("search", new Highlight(window.document.createRange()));
  resetWindow(window);
  expect(highlightApi(window).registry).toBe(registry);
  expect(registry.size).toBe(0);
});
