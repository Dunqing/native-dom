import { DOMRectReadOnly } from "./geometry.js";
import { computedStyleFor } from "./rendering.js";
import { isInlineBox, layoutBoxOf } from "./layout.js";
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

type ResizeObserverBox = NonNullable<ResizeObserverOptions["box"]>;
type ObservedBox = {
  box: ResizeObserverBox;
  snapshot: ResizeBoxSnapshot;
};
type ResizeBoxSnapshot = {
  borderHeight: number;
  borderWidth: number;
  contentHeight: number;
  contentWidth: number;
  devicePixelContentHeight: number;
  devicePixelContentWidth: number;
};

const resizeObserversByTarget = new WeakMap<Element, Set<ResizeObserver>>();
const validResizeObserverBoxes = new Set(["border-box", "content-box", "device-pixel-content-box"]);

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
    const box = normalizeResizeObserverBox(options);
    const snapshot = resizeBoxFor(target);
    const previous = this.#observed.get(target);
    if (previous?.box === box) {
      return;
    }
    this.#observed.set(target, { box, snapshot });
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
    const observed = this.#observed.get(target);
    if (!observed) {
      return;
    }
    const snapshot = resizeBoxFor(target);
    this.#observed.set(target, { ...observed, snapshot });
    for (let index = this.#records.length - 1; index >= 0; index--) {
      if (this.#records[index].target === target) {
        this.#records.splice(index, 1);
      }
    }
    this.#records.push(new ResizeObserverEntry(target, snapshot));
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
    const observed = this.#observed.get(target);
    if (!observed) {
      return;
    }
    const current = resizeBoxFor(target);
    if (resizeBoxChanged(observed.snapshot, current, observed.box)) {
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

  constructor(target: Element, snapshot = resizeBoxFor(target)) {
    this.target = target;
    this.contentRect = new DOMRectReadOnly(0, 0, snapshot.contentWidth, snapshot.contentHeight);
    this.borderBoxSize = [new ResizeObserverSize(snapshot.borderWidth, snapshot.borderHeight)];
    this.contentBoxSize = [new ResizeObserverSize(snapshot.contentWidth, snapshot.contentHeight)];
    this.devicePixelContentBoxSize = [
      new ResizeObserverSize(snapshot.devicePixelContentWidth, snapshot.devicePixelContentHeight)
    ];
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

function resizeBoxFor(target: Element): ResizeBoxSnapshot {
  const devicePixelRatio = target.ownerDocument?.defaultView?.devicePixelRatio ?? 1;
  const box = layoutBoxOf(target);
  if (box !== undefined) {
    // Native layout: sizes come from the laid-out box. Non-replaced inline boxes have
    // no content box size.
    const inline = box ? isInlineBox(target) : true;
    const borderWidth = box && !inline ? box.width : 0;
    const borderHeight = box && !inline ? box.height : 0;
    const contentWidth =
      box && !inline
        ? Math.max(
            0,
            box.width - box.borderLeft - box.borderRight - box.paddingLeft - box.paddingRight
          )
        : 0;
    const contentHeight =
      box && !inline
        ? Math.max(
            0,
            box.height - box.borderTop - box.borderBottom - box.paddingTop - box.paddingBottom
          )
        : 0;
    return {
      borderHeight,
      borderWidth,
      contentHeight,
      contentWidth,
      devicePixelContentHeight: contentHeight * devicePixelRatio,
      devicePixelContentWidth: contentWidth * devicePixelRatio
    };
  }
  const rect =
    typeof target.getBoundingClientRect === "function"
      ? target.getBoundingClientRect()
      : new DOMRectReadOnly();
  const style = computedStyleForElement(target);
  const horizontalPadding =
    sidePixels(style, "padding", "left") + sidePixels(style, "padding", "right");
  const verticalPadding =
    sidePixels(style, "padding", "top") + sidePixels(style, "padding", "bottom");
  const horizontalBorder = borderSidePixels(style, "left") + borderSidePixels(style, "right");
  const verticalBorder = borderSidePixels(style, "top") + borderSidePixels(style, "bottom");
  const borderBoxSizing = style?.getPropertyValue("box-sizing") === "border-box";
  const contentWidth = borderBoxSizing
    ? Math.max(0, rect.width - horizontalPadding - horizontalBorder)
    : rect.width;
  const contentHeight = borderBoxSizing
    ? Math.max(0, rect.height - verticalPadding - verticalBorder)
    : rect.height;
  const borderWidth = borderBoxSizing
    ? rect.width
    : rect.width + horizontalPadding + horizontalBorder;
  const borderHeight = borderBoxSizing
    ? rect.height
    : rect.height + verticalPadding + verticalBorder;
  return {
    borderHeight,
    borderWidth,
    contentHeight,
    contentWidth,
    devicePixelContentHeight: contentHeight * devicePixelRatio,
    devicePixelContentWidth: contentWidth * devicePixelRatio
  };
}

function normalizeResizeObserverBox(
  options: ResizeObserverOptions | null | undefined
): ResizeObserverBox {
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
  return normalized as ResizeObserverBox;
}

function resizeBoxChanged(
  previous: ResizeBoxSnapshot,
  current: ResizeBoxSnapshot,
  box: ResizeObserverBox
): boolean {
  const previousSize = resizeObservedSize(previous, box);
  const currentSize = resizeObservedSize(current, box);
  return (
    previousSize.inlineSize !== currentSize.inlineSize ||
    previousSize.blockSize !== currentSize.blockSize
  );
}

function resizeObservedSize(
  snapshot: ResizeBoxSnapshot,
  box: ResizeObserverBox
): { blockSize: number; inlineSize: number } {
  if (box === "border-box") {
    return { blockSize: snapshot.borderHeight, inlineSize: snapshot.borderWidth };
  }
  if (box === "device-pixel-content-box") {
    return {
      blockSize: snapshot.devicePixelContentHeight,
      inlineSize: snapshot.devicePixelContentWidth
    };
  }
  return { blockSize: snapshot.contentHeight, inlineSize: snapshot.contentWidth };
}

function computedStyleForElement(
  target: Element
): { getPropertyValue(name: string): string } | null {
  // Read the cascade directly: pages and tests replace window.getComputedStyle
  // with mocks that browsers' own box sizing never consults.
  return target.ownerDocument ? computedStyleFor(target) : null;
}

function sidePixels(
  style: { getPropertyValue(name: string): string } | null,
  property: string,
  side: "bottom" | "left" | "right" | "top"
): number {
  if (!style) {
    return 0;
  }
  const direct = pixelValue(style.getPropertyValue(`${property}-${side}`));
  if (direct !== 0) {
    return direct;
  }
  const [top, right, bottom, left] = cssQuadPixels(style.getPropertyValue(property));
  switch (side) {
    case "top":
      return top;
    case "right":
      return right;
    case "bottom":
      return bottom;
    case "left":
      return left;
  }
}

function borderSidePixels(
  style: { getPropertyValue(name: string): string } | null,
  side: "bottom" | "left" | "right" | "top"
): number {
  if (!style) {
    return 0;
  }
  return (
    pixelValue(style.getPropertyValue(`border-${side}-width`)) ||
    pixelValue(style.getPropertyValue(`border-${side}`)) ||
    cssQuadPixels(style.getPropertyValue("border-width"))[sideIndex(side)] ||
    pixelValue(style.getPropertyValue("border"))
  );
}

function cssQuadPixels(value: string): [number, number, number, number] {
  const parts = value.trim().split(/\s+/).filter(Boolean).map(pixelValue);
  if (parts.length === 0) {
    return [0, 0, 0, 0];
  }
  const [top, right = top, bottom = top, left = right] = parts;
  return [top, right, bottom, left];
}

function sideIndex(side: "bottom" | "left" | "right" | "top"): number {
  switch (side) {
    case "top":
      return 0;
    case "right":
      return 1;
    case "bottom":
      return 2;
    case "left":
      return 3;
  }
}

function pixelValue(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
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
    this.rootMargin = normalizeIntersectionRootMargin(options.rootMargin);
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

function normalizeIntersectionRootMargin(rootMargin: string | undefined): string {
  const margin = rootMargin ?? "0px";
  const parts = String(margin).trim().split(/\s+/).filter(Boolean);
  if (
    parts.length < 1 ||
    parts.length > 4 ||
    parts.some((part) => !/^[-+]?(?:\d+|\d*\.\d+)(?:px|%)$/i.test(part))
  ) {
    throw new SyntaxError("IntersectionObserver rootMargin must use px or % lengths.");
  }
  const [top, right = top, bottom = top, left = right] = parts;
  return [top, right, bottom, left].join(" ");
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
