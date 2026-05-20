import { DOMRectReadOnly } from "./geometry.js";
import type { Document, Element } from "./index.js";

export type IntersectionObserverCallback = (
  entries: readonly IntersectionObserverEntry[],
  observer: IntersectionObserver
) => void;
export type ResizeObserverCallback = (
  entries: readonly ResizeObserverEntry[],
  observer: ResizeObserver
) => void;
export interface ResizeObserverOptions {
  box?: "border-box" | "content-box" | "device-pixel-content-box";
}

type ObservedBox = {
  height: number;
  width: number;
};

const resizeObserversByTarget = new WeakMap<Element, Set<ResizeObserver>>();
const validResizeObserverBoxes = new Set([
  "border-box",
  "content-box",
  "device-pixel-content-box"
]);

export class ResizeObserver {
  readonly #callback: ResizeObserverCallback;
  readonly #observed = new Map<Element, ObservedBox>();
  readonly #records: ResizeObserverEntry[] = [];
  #scheduled = false;

  constructor(callback: ResizeObserverCallback) {
    if (typeof callback !== "function") {
      throw new TypeError("ResizeObserver callback must be a function.");
    }
    this.#callback = callback;
  }

  observe(target: Element, options: ResizeObserverOptions = {}): void {
    assertElementTarget(target, "observe", "ResizeObserver");
    normalizeResizeObserverBox(options);
    if (this.#observed.has(target)) {
      return;
    }
    this.#observed.set(target, resizeBoxFor(target));
    let observers = resizeObserversByTarget.get(target);
    if (!observers) {
      observers = new Set();
      resizeObserversByTarget.set(target, observers);
    }
    observers.add(this);
    this.#queueRecord(target);
  }

  unobserve(target: Element): void {
    assertElementTarget(target, "unobserve", "ResizeObserver");
    this.#observed.delete(target);
    const observers = resizeObserversByTarget.get(target);
    observers?.delete(this);
    for (let index = this.#records.length - 1; index >= 0; index--) {
      if (this.#records[index].target === target) {
        this.#records.splice(index, 1);
      }
    }
  }

  disconnect(): void {
    for (const target of this.#observed.keys()) {
      resizeObserversByTarget.get(target)?.delete(this);
    }
    this.#observed.clear();
    this.#records.length = 0;
  }

  takeRecords(): ResizeObserverEntry[] {
    return this.#records.splice(0);
  }

  #queueRecord(target: Element): void {
    const box = resizeBoxFor(target);
    this.#observed.set(target, box);
    for (let index = this.#records.length - 1; index >= 0; index--) {
      if (this.#records[index].target === target) {
        this.#records.splice(index, 1);
      }
    }
    this.#records.push(new ResizeObserverEntry(target));
    if (this.#scheduled) {
      return;
    }
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      const records = this.takeRecords().filter((record) => this.#observed.has(record.target));
      if (records.length > 0) {
        this.#callback(records, this);
      }
    });
  }

  _notifyTargetMayHaveResized(target: Element): void {
    const previous = this.#observed.get(target);
    if (!previous) {
      return;
    }
    const current = resizeBoxFor(target);
    if (current.width !== previous.width || current.height !== previous.height) {
      this.#queueRecord(target);
    }
  }
}

export class ResizeObserverEntry {
  readonly target: Element;
  readonly contentRect: DOMRectReadOnly;
  readonly borderBoxSize: readonly ResizeObserverSize[];
  readonly contentBoxSize: readonly ResizeObserverSize[];
  readonly devicePixelContentBoxSize: readonly ResizeObserverSize[];

  constructor(target: Element) {
    this.target = target;
    this.contentRect =
      typeof target.getBoundingClientRect === "function"
        ? target.getBoundingClientRect()
        : new DOMRectReadOnly();
    const size = new ResizeObserverSize(this.contentRect.width, this.contentRect.height);
    this.borderBoxSize = [size];
    this.contentBoxSize = [size];
    this.devicePixelContentBoxSize = [size];
  }
}

export class ResizeObserverSize {
  readonly inlineSize: number;
  readonly blockSize: number;

  constructor(inlineSize = 0, blockSize = 0) {
    this.inlineSize = inlineSize;
    this.blockSize = blockSize;
  }
}

export function notifyResizeObservers(target: Element): void {
  const observers = resizeObserversByTarget.get(target);
  if (!observers) {
    return;
  }
  for (const observer of [...observers]) {
    observer._notifyTargetMayHaveResized(target);
  }
}

function resizeBoxFor(target: Element): ObservedBox {
  const rect =
    typeof target.getBoundingClientRect === "function"
      ? target.getBoundingClientRect()
      : new DOMRectReadOnly();
  return {
    height: rect.height,
    width: rect.width
  };
}

function normalizeResizeObserverBox(options: ResizeObserverOptions | null | undefined): string {
  if (options == null) {
    return "content-box";
  }
  const box = (options as { box?: unknown }).box;
  if (box === undefined) {
    return "content-box";
  }
  const normalized = String(box);
  if (!validResizeObserverBoxes.has(normalized)) {
    throw new TypeError(`Invalid ResizeObserver box option: ${normalized}`);
  }
  return normalized;
}

export interface IntersectionObserverInit {
  root?: Element | Document | null;
  rootMargin?: string;
  threshold?: number | number[];
}

export class IntersectionObserverEntry {
  readonly time: number;
  readonly rootBounds: DOMRectReadOnly | null;
  readonly boundingClientRect: DOMRectReadOnly;
  readonly intersectionRect: DOMRectReadOnly;
  readonly isIntersecting: boolean;
  readonly intersectionRatio: number;
  readonly target: Element;

  constructor(init: {
    target: Element;
    time?: number;
    rootBounds?: DOMRectReadOnly | null;
    boundingClientRect?: DOMRectReadOnly;
    intersectionRect?: DOMRectReadOnly;
    isIntersecting?: boolean;
    intersectionRatio?: number;
  }) {
    this.time = init.time ?? Date.now();
    this.rootBounds = init.rootBounds ?? null;
    this.boundingClientRect = init.boundingClientRect ?? new DOMRectReadOnly();
    this.intersectionRect = init.intersectionRect ?? new DOMRectReadOnly();
    this.isIntersecting = init.isIntersecting ?? false;
    this.intersectionRatio = init.intersectionRatio ?? 0;
    this.target = init.target;
  }
}

export class IntersectionObserver {
  readonly #callback: IntersectionObserverCallback;
  readonly #observed = new Set<Element>();
  readonly #records: IntersectionObserverEntry[] = [];
  readonly root: Element | Document | null;
  readonly rootMargin: string;
  readonly thresholds: number[];
  #scheduled = false;

  constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
    if (typeof callback !== "function") {
      throw new TypeError("IntersectionObserver callback must be a function.");
    }
    this.#callback = callback;
    this.root = normalizeIntersectionRoot(options.root);
    this.rootMargin = options.rootMargin ?? "0px";
    this.thresholds = normalizeIntersectionThresholds(options.threshold);
  }

  observe(target: Element): void {
    assertElementTarget(target, "observe", "IntersectionObserver");
    if (this.#observed.has(target)) {
      return;
    }
    this.#observed.add(target);
    this.#queueRecord(target);
  }

  unobserve(target: Element): void {
    assertElementTarget(target, "unobserve", "IntersectionObserver");
    this.#observed.delete(target);
    for (let index = this.#records.length - 1; index >= 0; index--) {
      if (this.#records[index].target === target) {
        this.#records.splice(index, 1);
      }
    }
  }

  disconnect(): void {
    this.#observed.clear();
    this.#records.length = 0;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return this.#records.splice(0);
  }

  #queueRecord(target: Element): void {
    this.#records.push(createIntersectionObserverEntry(target, this.root));
    if (this.#scheduled) {
      return;
    }
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      const records = this.takeRecords().filter((record) => this.#observed.has(record.target));
      if (records.length > 0) {
        this.#callback(records, this);
      }
    });
  }
}

function createIntersectionObserverEntry(
  target: Element,
  root: Element | Document | null
): IntersectionObserverEntry {
  const boundingClientRect =
    typeof target.getBoundingClientRect === "function"
      ? target.getBoundingClientRect()
      : new DOMRectReadOnly();
  return new IntersectionObserverEntry({
    boundingClientRect,
    intersectionRect: new DOMRectReadOnly(),
    intersectionRatio: 0,
    isIntersecting: false,
    rootBounds: intersectionRootBounds(root),
    target
  });
}

function intersectionRootBounds(root: Element | Document | null): DOMRectReadOnly | null {
  if (root == null) {
    return null;
  }
  const element =
    (root as { nodeType?: unknown }).nodeType === 9
      ? (root as Document).documentElement
      : (root as Element);
  return typeof element.getBoundingClientRect === "function"
    ? element.getBoundingClientRect()
    : new DOMRectReadOnly();
}

function normalizeIntersectionRoot(
  root: Element | Document | null | undefined
): Element | Document | null {
  if (root == null) {
    return null;
  }
  const nodeType = (root as { nodeType?: unknown }).nodeType;
  if (nodeType === 1 || nodeType === 9) {
    return root;
  }
  throw new TypeError("IntersectionObserver root must be an Element or Document.");
}

function normalizeIntersectionThresholds(threshold: number | number[] | undefined): number[] {
  const thresholds = Array.isArray(threshold) ? threshold : [threshold ?? 0];
  if (thresholds.length === 0) {
    return [0];
  }
  for (const value of thresholds) {
    if (typeof value !== "number" || Number.isNaN(value) || value < 0 || value > 1) {
      throw new RangeError("IntersectionObserver threshold must be a number between 0 and 1.");
    }
  }
  return [...thresholds].sort((a, b) => a - b);
}

function assertElementTarget(target: Element, method: string, observerName: string): void {
  if (
    typeof target !== "object" ||
    target === null ||
    (target as { nodeType?: unknown }).nodeType !== 1
  ) {
    throw new TypeError(
      `Failed to execute '${method}' on '${observerName}': parameter 1 is not of type 'Element'.`
    );
  }
}
