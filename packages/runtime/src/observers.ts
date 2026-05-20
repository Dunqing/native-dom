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

  observe(target: Element, _options: ResizeObserverOptions = {}): void {
    assertElementTarget(target, "observe");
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
    assertElementTarget(target, "unobserve");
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
  readonly root: Element | Document | null;
  readonly rootMargin: string;
  readonly thresholds: number[];

  constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
    this.#callback = callback;
    this.root = options.root ?? null;
    this.rootMargin = options.rootMargin ?? "0px";
    this.thresholds = Array.isArray(options.threshold)
      ? [...options.threshold]
      : [options.threshold ?? 0];
  }

  observe(target: Element): void {
    this.#observed.add(target);
    void this.#callback;
  }

  unobserve(target: Element): void {
    this.#observed.delete(target);
  }

  disconnect(): void {
    this.#observed.clear();
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

function assertElementTarget(target: Element, method: string): void {
  if (
    typeof target !== "object" ||
    target === null ||
    (target as { nodeType?: unknown }).nodeType !== 1
  ) {
    throw new TypeError(
      `Failed to execute '${method}' on 'ResizeObserver': parameter 1 is not of type 'Element'.`
    );
  }
}
