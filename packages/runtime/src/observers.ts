import { DOMRectReadOnly } from "./geometry.js";
import { computedStyleFor } from "./rendering.js";
import {
  isInlineBox,
  layoutBoxOf,
  layoutClientRect,
  layoutClientSize,
  layoutGenerationOf
} from "./layout.js";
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
  /** What the target's size was last checked against: its document's layout generation. */
  checked?: { document: Document | null; generation: number; devicePixelRatio: number };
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
    if (layoutBoxOf(target) !== undefined) {
      layoutResizeObservers.add(this);
    }
    this.#queueRecord(target);
  }

  /**
   * Re-checks every target's size (native layout: any mutation can resize a box), skipping
   * targets whose document laid no box out differently since their last check.
   */
  _checkAllTargets(): void {
    const generations = new Map<Document | null, number | undefined>();
    for (const target of [...this.#observed.keys()]) {
      const document = target.ownerDocument as Document | null;
      let generation = generations.get(document);
      if (!generations.has(document)) {
        generation = layoutGenerationOf(document?.documentElement ?? target);
        generations.set(document, generation);
      }
      const devicePixelRatio = document?.defaultView?.devicePixelRatio ?? 1;
      const checked = this.#observed.get(target)?.checked;
      if (
        generation !== undefined &&
        checked?.document === document &&
        checked.generation === generation &&
        checked.devicePixelRatio === devicePixelRatio
      ) {
        continue;
      }
      this._notifyTargetMayHaveResized(target);
      // Only sizes native layout gave (the read above is cached) follow the generation.
      const observed = this.#observed.get(target);
      if (observed && generation !== undefined && layoutBoxOf(target) !== undefined) {
        observed.checked = { document, generation, devicePixelRatio };
      }
    }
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
    layoutResizeObservers.delete(this);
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

// Observers whose targets have native layout. Boxes move and resize after any
// mutation or scroll, so they are re-checked after those, once per microtask
// checkpoint; a run of checks with no macrotask in between is capped so observer
// callbacks that keep resizing their targets cannot starve the event loop.
const layoutIntersectionObservers = new Set<IntersectionObserver>();
const layoutResizeObservers = new Set<ResizeObserver>();
let layoutCheckScheduled = false;
let layoutChecksInARow = 0;
const maxLayoutChecksInARow = 16;
// Captured before tests can install fake timers, which would never reset the cap.
const realSetTimeout = globalThis.setTimeout;

/** Schedules a re-check of the layout-backed observers. */
export function notifyIntersectionObservers(): void {
  if (
    (layoutIntersectionObservers.size === 0 && layoutResizeObservers.size === 0) ||
    layoutCheckScheduled ||
    layoutChecksInARow >= maxLayoutChecksInARow
  ) {
    return;
  }
  layoutCheckScheduled = true;
  if (layoutChecksInARow++ === 0) {
    realSetTimeout(() => {
      layoutChecksInARow = 0;
    }, 0);
  }
  queueMicrotask(() => {
    layoutCheckScheduled = false;
    for (const observer of [...layoutResizeObservers]) {
      observer._checkAllTargets();
    }
    for (const observer of [...layoutIntersectionObservers]) {
      observer._checkIntersections();
    }
  });
}

export class IntersectionObserver {
  readonly #callback: IntersectionObserverCallback;
  readonly #observed = new Set<Element>();
  // The threshold index and intersecting state last reported, by target (layout only).
  readonly #state = new Map<Element, number>();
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
    this.#state.delete(target);
    if (this.#observed.size === 0) {
      layoutIntersectionObservers.delete(this);
    }
    for (let index = this.#records.length - 1; index >= 0; index--) {
      if (this.#records[index].target === target) {
        this.#records.splice(index, 1);
      }
    }
  }

  disconnect(): void {
    this.#observed.clear();
    this.#state.clear();
    this.#records.length = 0;
    layoutIntersectionObservers.delete(this);
  }

  /** Queues entries for targets whose intersection crossed a threshold. */
  _checkIntersections(): void {
    for (const target of this.#observed) {
      const entry = layoutIntersectionEntry(target, this.root, this.rootMargin);
      if (!entry) {
        continue;
      }
      const index = thresholdIndex(entry, this.thresholds);
      if (this.#state.get(target) !== index) {
        this.#state.set(target, index);
        this.#queue(entry);
      }
    }
  }

  takeRecords(): IntersectionObserverEntry[] {
    return this.#records.splice(0);
  }

  #queueRecord(target: Element): void {
    const entry = layoutIntersectionEntry(target, this.root, this.rootMargin);
    if (entry) {
      layoutIntersectionObservers.add(this);
      this.#state.set(target, thresholdIndex(entry, this.thresholds));
      this.#queue(entry);
      return;
    }
    this.#queue(createIntersectionObserverEntry(target, this.root));
  }

  #queue(entry: IntersectionObserverEntry): void {
    this.#records.push(entry);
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

/** -1 when not intersecting, else the number of thresholds the ratio reaches. */
function thresholdIndex(entry: IntersectionObserverEntry, thresholds: number[]): number {
  if (!entry.isIntersecting) {
    return -1;
  }
  return thresholds.filter((t) => entry.intersectionRatio >= t).length;
}

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function intersect(a: Box, b: Box): Box {
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom)
  };
}

function marginPixels(part: string, basis: number): number {
  const value = Number.parseFloat(part);
  return part.endsWith("%") ? (value * basis) / 100 : value;
}

/**
 * An entry computed from native layout (IntersectionObserver §3.2.8: the target's
 * client rect clipped by its overflow-clipping ancestors up to the root, intersected
 * with the root's bounds grown by rootMargin), or null without native layout.
 */
/** An element's padding box in client coordinates, from layout (not page-replaceable APIs). */
function paddingBox(element: Element): Box {
  const rect = layoutClientRect(element) ?? { left: 0, top: 0, right: 0, bottom: 0 };
  const box = layoutBoxOf(element);
  const left = rect.left + (box?.borderLeft ?? 0);
  const top = rect.top + (box?.borderTop ?? 0);
  return {
    left,
    top,
    right: left + layoutClientSize(element, box ?? null, "width"),
    bottom: top + layoutClientSize(element, box ?? null, "height")
  };
}

function layoutIntersectionEntry(
  target: Element,
  root: Element | Document | null,
  rootMargin: string
): IntersectionObserverEntry | null {
  const box = layoutBoxOf(target);
  if (box === undefined) {
    return null;
  }
  const document = target.ownerDocument;
  const view = document?.defaultView as { innerWidth?: number; innerHeight?: number } | null;
  const rootElement =
    root && (root as { nodeType?: unknown }).nodeType === 1 ? (root as Element) : null;
  let bounds: Box;
  if (rootElement) {
    bounds = paddingBox(rootElement);
  } else {
    bounds = { left: 0, top: 0, right: view?.innerWidth ?? 1024, bottom: view?.innerHeight ?? 768 };
  }
  const [mt, mr, mb, ml] = rootMargin.split(" ");
  const width = bounds.right - bounds.left;
  const height = bounds.bottom - bounds.top;
  bounds = {
    left: bounds.left - marginPixels(ml, width),
    top: bounds.top - marginPixels(mt, height),
    right: bounds.right + marginPixels(mr, width),
    bottom: bounds.bottom + marginPixels(mb, height)
  };
  const own = layoutClientRect(target) ?? { left: 0, top: 0, right: 0, bottom: 0 };
  const rect = new DOMRectReadOnly(own.left, own.top, own.right - own.left, own.bottom - own.top);
  const rootBounds = new DOMRectReadOnly(
    bounds.left,
    bounds.top,
    bounds.right - bounds.left,
    bounds.bottom - bounds.top
  );
  const connected =
    box !== null && target.isConnected && (!rootElement || rootElement.contains(target));
  let area: Box = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  if (connected) {
    const clips = (element: Element) => {
      const style = computedStyleForElement(element);
      const overflowX = style?.getPropertyValue("overflow-x") ?? "visible";
      const overflowY = style?.getPropertyValue("overflow-y") ?? "visible";
      return overflowX !== "visible" || overflowY !== "visible";
    };
    // The root element's overflow, or the body's when the root's is visible, applies to
    // the viewport (CSS Overflow 3 §3.3), which `bounds` already is for an implicit root.
    const html = document?.documentElement ?? null;
    const viewportOverflow = html && clips(html) ? html : (document?.body ?? null);
    for (let a = target.parentElement; a && a !== rootElement; a = a.parentElement) {
      if (a === html || (a === viewportOverflow && a.parentElement === html)) {
        continue;
      }
      if (clips(a)) {
        area = intersect(area, paddingBox(a));
      }
    }
    area = intersect(area, bounds);
  }
  const isIntersecting = connected && area.left <= area.right && area.top <= area.bottom;
  const targetArea = rect.width * rect.height;
  const intersectionArea = isIntersecting ? (area.right - area.left) * (area.bottom - area.top) : 0;
  const intersectionRatio = !isIntersecting
    ? 0
    : targetArea > 0
      ? Math.min(1, intersectionArea / targetArea)
      : 1;
  return new IntersectionObserverEntry({
    boundingClientRect: rect,
    intersectionRect: isIntersecting
      ? new DOMRectReadOnly(area.left, area.top, area.right - area.left, area.bottom - area.top)
      : new DOMRectReadOnly(),
    intersectionRatio,
    isIntersecting,
    rootBounds,
    target
  });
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
