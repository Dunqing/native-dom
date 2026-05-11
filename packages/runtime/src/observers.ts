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

export class ResizeObserver {
  readonly #callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
  }

  observe(_target: Element): void {
    void this.#callback;
  }

  unobserve(_target: Element): void {}

  disconnect(): void {}
}

export interface ResizeObserverEntry {
  target: Element;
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

