import { DOMRectReadOnly } from "./geometry.js";
import { computedStyleFor } from "./rendering.js";
import { scheduleScrollClamps } from "./scrolling.js";
import {
  isInlineBox,
  layoutBoxOf,
  layoutClientRect,
  layoutClientSize,
  layoutGenerationOf
} from "./layout.js";
import { ErrorEvent } from "../events/event.js";
import type { Document, Element } from "../index.js";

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
  /** The sizes last reported, or null before the first report (which always happens). */
  snapshot: ResizeBoxSnapshot | null;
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
  /** The content box's offset in the border box (contentRect's x and y). */
  paddingLeft: number;
  paddingTop: number;
  /** A vertical writing mode, where the inline size is the height. */
  vertical: boolean;
};

const resizeObserversByTarget = new WeakMap<Element, Set<ResizeObserver>>();
let resizeObserversCreated = 0;
const validResizeObserverBoxes = new Set(["border-box", "content-box", "device-pixel-content-box"]);

export class ResizeObserver {
  readonly #callback: ResizeObserverCallback;
  readonly #observed = new Map<Element, ObservedBox>();
  // Targets whose size may have changed since the last rendering step.
  readonly #dirty = new Set<Element>();
  readonly #records: ResizeObserverEntry[] = [];
  // The targets the last gather found active, deeper than its depth.
  readonly #active: Element[] = [];
  /** @internal Creation order, the order a rendering step broadcasts in. */
  readonly _order = ++resizeObserversCreated;

  constructor(callback: ResizeObserverCallback) {
    if (typeof callback !== "function") {
      throw new TypeError("ResizeObserver callback must be a function.");
    }
    this.#callback = callback;
  }

  observe(target: Element, options: ResizeObserverOptions = {}): void {
    assertElementTarget(target, "observe", "ResizeObserver");
    const box = normalizeResizeObserverBox(options);
    const previous = this.#observed.get(target);
    if (previous?.box === box) {
      return;
    }
    // Sizes are read at the next rendering step, as in browsers, not here.
    this.#observed.set(target, { box, snapshot: null });
    let observers = resizeObserversByTarget.get(target);
    if (!observers) {
      observers = new Set();
      resizeObserversByTarget.set(target, observers);
    }
    observers.add(this);
    if (layoutBoxOf(target) !== undefined) {
      addLayoutObserver(this, target);
    }
    this._notifyTargetMayHaveResized(target);
  }

  /** @internal The targets, for re-registering this observer by document. */
  _layoutTargets(): Iterable<Element> {
    return this.#observed.keys();
  }

  /**
   * Re-checks every target's size (native layout: any mutation can resize a box), skipping
   * targets whose document laid no box out differently since their last check.
   */
  _checkAllTargets(): void {
    let lastDocument: Document | null | undefined;
    let generation: number | undefined;
    for (const [target, observed] of this.#observed) {
      const document = target.ownerDocument as Document | null;
      if (document !== lastDocument) {
        lastDocument = document;
        generation = layoutGenerationOf(document?.documentElement ?? target);
      }
      const devicePixelRatio = document?.defaultView?.devicePixelRatio ?? 1;
      const checked = observed.checked;
      if (
        generation !== undefined &&
        checked?.document === document &&
        checked.generation === generation &&
        checked.devicePixelRatio === devicePixelRatio
      ) {
        continue;
      }
      this._notifyTargetMayHaveResized(target);
      if (generation !== undefined && layoutBoxOf(target) !== undefined) {
        observed.checked = { document, generation, devicePixelRatio };
      }
    }
  }

  unobserve(target: Element): void {
    assertElementTarget(target, "unobserve", "ResizeObserver");
    this.#observed.delete(target);
    this.#dirty.delete(target);
    const observers = resizeObserversByTarget.get(target);
    observers?.delete(this);
    if (this.#observed.size === 0) {
      removeLayoutObserver(this);
    }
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
    this.#dirty.clear();
    this.#records.length = 0;
    removeLayoutObserver(this);
  }

  takeRecords(): ResizeObserverEntry[] {
    return this.#records.splice(0);
  }

  /** Marks `target` for a size check at the next rendering step. */
  _notifyTargetMayHaveResized(target: Element): void {
    if (!this.#observed.has(target)) {
      return;
    }
    this.#dirty.add(target);
    scheduleObservationStep(this, target);
  }

  /**
   * Gathers active observations at `depth` (Resize Observer, section 3.4.4): the targets whose
   * size changed since the last report. Those deeper than `depth` become active; the others
   * stay marked, skipped until a later rendering step. Returns ACTIVE and SKIPPED bits.
   */
  _gather(depth: number): number {
    this.#active.length = 0;
    let found = 0;
    for (const target of this.#dirty) {
      const observed = this.#observed.get(target);
      if (
        !observed ||
        (observed.snapshot !== null &&
          !resizeBoxChanged(observed.snapshot, resizeBoxFor(target), observed.box))
      ) {
        this.#dirty.delete(target);
        continue;
      }
      if (shadowIncludingDepth(target) > depth) {
        this.#dirty.delete(target);
        this.#active.push(target);
        found |= ACTIVE;
      } else {
        found |= SKIPPED;
      }
    }
    return found;
  }

  /** @internal Whether the last gather found active targets. */
  _hasActive(): boolean {
    return this.#active.length > 0;
  }

  /**
   * Broadcasts the active observations (Resize Observer, section 3.4.5): reports each active
   * target's size and calls back once. Returns the shallowest reported target's depth.
   */
  _broadcast(invoke: (callback: () => void) => void): number {
    let shallowest = Infinity;
    for (const target of this.#active) {
      const observed = this.#observed.get(target);
      // Unobserved by an earlier callback of this rendering step.
      if (!observed) {
        continue;
      }
      const current = resizeBoxFor(target);
      observed.snapshot = current;
      for (let index = this.#records.length - 1; index >= 0; index--) {
        if (this.#records[index].target === target) {
          this.#records.splice(index, 1);
        }
      }
      this.#records.push(new ResizeObserverEntry(target, current));
      shallowest = Math.min(shallowest, shadowIncludingDepth(target));
    }
    this.#active.length = 0;
    if (this.#records.length > 0) {
      const records = this.#records.splice(0);
      invoke(() => this.#callback(records, this));
    }
    return shallowest;
  }

  /** @internal Asks for another rendering step for the targets a loop skipped. */
  _scheduleSkipped(): void {
    for (const target of this.#dirty) {
      scheduleObservationStep(this, target);
      return;
    }
  }
}

const ACTIVE = 1;
const SKIPPED = 2;

/**
 * The number of shadow-including inclusive ancestors of `node`. Counting the node itself, as
 * Chromium does, puts a disconnected target at depth 1, so its observations aren't skipped.
 */
function shadowIncludingDepth(node: Element): number {
  let depth = 1;
  let current: { parentNode: unknown; nodeType: number; host?: unknown } = node;
  for (;;) {
    const parent = (current.parentNode ??
      (current.nodeType === 11 && current.host ? current.host : null)) as typeof current | null;
    if (parent === null) {
      return depth;
    }
    depth++;
    current = parent;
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
    this.contentRect = new DOMRectReadOnly(
      snapshot.paddingLeft,
      snapshot.paddingTop,
      snapshot.contentWidth,
      snapshot.contentHeight
    );
    // Sizes are logical: in a vertical writing mode the inline size is the height.
    const size = (width: number, height: number) =>
      Object.freeze([
        snapshot.vertical
          ? new ResizeObserverSize(height, width)
          : new ResizeObserverSize(width, height)
      ]);
    this.borderBoxSize = size(snapshot.borderWidth, snapshot.borderHeight);
    this.contentBoxSize = size(snapshot.contentWidth, snapshot.contentHeight);
    this.devicePixelContentBoxSize = size(
      snapshot.devicePixelContentWidth,
      snapshot.devicePixelContentHeight
    );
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
  for (const observer of observers) {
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
    const paddingLeft = box && !inline ? box.paddingLeft : 0;
    const paddingTop = box && !inline ? box.paddingTop : 0;
    // The content box snapped to device pixels, as Chromium snaps it from its position.
    const snapped = (start: number, size: number) =>
      Math.round((start + size) * devicePixelRatio) - Math.round(start * devicePixelRatio);
    const left = box ? box.x + box.borderLeft + paddingLeft : 0;
    const top = box ? box.y + box.borderTop + paddingTop : 0;
    const writingMode = box
      ? (computedStyleForElement(target)?.getPropertyValue("writing-mode") ?? "")
      : "";
    return {
      borderHeight,
      borderWidth,
      contentHeight,
      contentWidth,
      devicePixelContentHeight: snapped(top, contentHeight),
      devicePixelContentWidth: snapped(left, contentWidth),
      paddingLeft,
      paddingTop,
      vertical: writingMode.startsWith("vertical") || writingMode.startsWith("sideways")
    };
  }
  const rect =
    typeof target.getBoundingClientRect === "function"
      ? target.getBoundingClientRect()
      : new DOMRectReadOnly();
  const style = computedStyleForElement(target);
  // Computed longhands always resolve, so the shorthands add nothing.
  const horizontalPadding =
    longhandPixels(style, "padding-left") + longhandPixels(style, "padding-right");
  const verticalPadding =
    longhandPixels(style, "padding-top") + longhandPixels(style, "padding-bottom");
  const horizontalBorder =
    longhandPixels(style, "border-left-width") + longhandPixels(style, "border-right-width");
  const verticalBorder =
    longhandPixels(style, "border-top-width") + longhandPixels(style, "border-bottom-width");
  // getBoundingClientRect() gives the border box, as in Chromium. With layout off it is
  // zero (docs/design/defaults.md), unless the page replaced it.
  const contentWidth = Math.max(0, rect.width - horizontalPadding - horizontalBorder);
  const contentHeight = Math.max(0, rect.height - verticalPadding - verticalBorder);
  const borderWidth = rect.width;
  const borderHeight = rect.height;
  return {
    borderHeight,
    borderWidth,
    contentHeight,
    contentWidth,
    devicePixelContentHeight: contentHeight * devicePixelRatio,
    devicePixelContentWidth: contentWidth * devicePixelRatio,
    paddingLeft: longhandPixels(style, "padding-left"),
    paddingTop: longhandPixels(style, "padding-top"),
    vertical: false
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
  if (box === "border-box") {
    return (
      previous.borderWidth !== current.borderWidth || previous.borderHeight !== current.borderHeight
    );
  }
  if (box === "device-pixel-content-box") {
    return (
      previous.devicePixelContentWidth !== current.devicePixelContentWidth ||
      previous.devicePixelContentHeight !== current.devicePixelContentHeight
    );
  }
  return (
    previous.contentWidth !== current.contentWidth ||
    previous.contentHeight !== current.contentHeight
  );
}

function computedStyleForElement(
  target: Element
): { getPropertyValue(name: string): string } | null {
  // Read the cascade directly: pages and tests replace window.getComputedStyle
  // with mocks that browsers' own box sizing never consults.
  return target.ownerDocument ? computedStyleFor(target) : null;
}

function longhandPixels(
  style: { getPropertyValue(name: string): string } | null,
  property: string
): number {
  return style ? pixelValue(style.getPropertyValue(property)) : 0;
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

type LazyEntryRects = { root: Element | Document | null };

export class IntersectionObserverEntry {
  readonly time: number;
  readonly isIntersecting: boolean;
  readonly intersectionRatio: number;
  readonly target: Element;
  #rootBounds: DOMRectReadOnly | null;
  #boundingClientRect: DOMRectReadOnly | null;
  #intersectionRect: DOMRectReadOnly | null;
  // Set for an entry without native layout, whose rects are read when first asked for.
  #lazy: LazyEntryRects | null;

  constructor(
    init: {
      target: Element;
      time?: number;
      rootBounds?: DOMRectReadOnly | null;
      boundingClientRect?: DOMRectReadOnly;
      intersectionRect?: DOMRectReadOnly;
      isIntersecting?: boolean;
      intersectionRatio?: number;
    },
    lazy: LazyEntryRects | null = null
  ) {
    this.time = init.time ?? Date.now();
    this.#rootBounds = init.rootBounds ?? null;
    this.#boundingClientRect = init.boundingClientRect ?? null;
    this.#intersectionRect = init.intersectionRect ?? null;
    this.isIntersecting = init.isIntersecting ?? false;
    this.intersectionRatio = init.intersectionRatio ?? 0;
    this.target = init.target;
    this.#lazy = lazy;
  }

  get rootBounds(): DOMRectReadOnly | null {
    this.#readLazyRects();
    return this.#rootBounds;
  }

  get boundingClientRect(): DOMRectReadOnly {
    this.#readLazyRects();
    return (this.#boundingClientRect ??= new DOMRectReadOnly());
  }

  get intersectionRect(): DOMRectReadOnly {
    return (this.#intersectionRect ??= new DOMRectReadOnly());
  }

  /**
   * Without native layout a target never intersects, and its rects come from styles, which
   * cost a restyle after a mutation; most callbacks read only the ratio, so they are read
   * when first asked for.
   */
  #readLazyRects(): void {
    const lazy = this.#lazy;
    if (lazy === null) {
      return;
    }
    this.#lazy = null;
    const target = this.target;
    this.#boundingClientRect =
      typeof target.getBoundingClientRect === "function"
        ? target.getBoundingClientRect()
        : new DOMRectReadOnly();
    this.#rootBounds = intersectionRootBounds(lazy.root);
  }
}

// Observers whose targets have native layout, by the document of those targets. Boxes move
// and resize after any mutation or scroll, so their targets are marked for a check after
// those, once per microtask checkpoint; the check itself runs at the rendering step. An
// observer leaves when its last target goes and its document's entry goes when the window
// closes, so an observer nobody disconnected doesn't keep a closed window alive.
type LayoutObserver = ResizeObserver | IntersectionObserver;
const layoutObservers = new Map<object, Set<LayoutObserver>>();
let layoutCheckScheduled = false;
// Captured before tests can install fake timers, which would hold back the fallback step.
const realSetTimeout = globalThis.setTimeout;

/** Schedules a re-check of the layout-backed observers. */
export function notifyIntersectionObservers(): void {
  // Scrolled boxes clamp their offsets after the same changes.
  scheduleScrollClamps();
  if (layoutObservers.size === 0 || layoutCheckScheduled) {
    return;
  }
  layoutCheckScheduled = true;
  queueMicrotask(() => {
    layoutCheckScheduled = false;
    // An observer with targets in two documents is marked twice, which changes nothing.
    for (const observers of layoutObservers.values()) {
      for (const observer of observers) {
        if (observer instanceof ResizeObserver) {
          observer._checkAllTargets();
        }
      }
    }
    for (const observers of layoutObservers.values()) {
      for (const observer of observers) {
        if (observer instanceof IntersectionObserver) {
          observer._checkIntersections();
        }
      }
    }
  });
}

function addLayoutObserver(observer: LayoutObserver, target: Element): void {
  const document = target.ownerDocument;
  if (!document) {
    return;
  }
  let set = layoutObservers.get(document);
  if (set === undefined) {
    set = new Set();
    layoutObservers.set(document, set);
  }
  set.add(observer);
}

function removeLayoutObserver(observer: LayoutObserver): void {
  for (const [document, set] of layoutObservers) {
    if (set.delete(observer) && set.size === 0) {
      layoutObservers.delete(document);
    }
  }
}

/**
 * Forgets the layout-backed observers of `document`'s targets as its window closes. One
 * that still observes a laid-out target in another document stays registered there.
 */
export function releaseLayoutObservers(document: object): void {
  const set = layoutObservers.get(document);
  if (set === undefined) {
    return;
  }
  layoutObservers.delete(document);
  for (const observer of set) {
    for (const target of observer._layoutTargets()) {
      if (target.ownerDocument !== document && layoutBoxOf(target) !== undefined) {
        addLayoutObserver(observer, target);
      }
    }
  }
}

type ObservationStepObserver = ResizeObserver | IntersectionObserver;
type RenderingWindow = { _scheduleRenderingFrame?: (delay?: number) => void };

// Observers with work for the next rendering step, by the window whose frame runs it.
// Targets without a window (in a document that has no browsing context) use a host task.
const pendingObservationSteps = new WeakMap<object, Set<ObservationStepObserver>>();
const windowlessObservationStep = new Set<ObservationStepObserver>();
let windowlessStepScheduled = false;

/**
 * Asks for a rendering step that runs `observer`'s observation steps, as browsers gather
 * resize and intersection observations while they update the rendering.
 */
function scheduleObservationStep(observer: ObservationStepObserver, target: Element): void {
  // The runtime's own window: under test environments, defaultView is the global they
  // populate, which has no rendering frame of its own.
  const document = target.ownerDocument as
    | (Document & { _associatedWindow?: RenderingWindow })
    | null;
  const view = document?.defaultView ? (document._associatedWindow ?? null) : null;
  if (view !== null && typeof view._scheduleRenderingFrame === "function") {
    let pending = pendingObservationSteps.get(view);
    if (pending === undefined) {
      pending = new Set();
      pendingObservationSteps.set(view, pending);
    }
    if (!pending.has(observer)) {
      pending.add(observer);
      view._scheduleRenderingFrame();
    }
    return;
  }
  windowlessObservationStep.add(observer);
  if (!windowlessStepScheduled) {
    windowlessStepScheduled = true;
    realSetTimeout(() => {
      windowlessStepScheduled = false;
      runObservationSteps(null, windowlessObservationStep, invokeObserverCallback);
    }, 0);
  }
}

function invokeObserverCallback(callback: () => void): void {
  try {
    callback();
  } catch (error) {
    // Reported without stopping the other observers, as a frame reports its callbacks' errors.
    queueMicrotask(() => {
      throw error;
    });
  }
}

/** Whether `window`'s next rendering step has observations to run. */
export function hasPendingObservationSteps(window: object): boolean {
  return (pendingObservationSteps.get(window)?.size ?? 0) > 0;
}

/**
 * The observer part of `window`'s rendering step, after its animation frame callbacks:
 * resize observations, then intersection observations (HTML "update the rendering").
 * `invoke` runs each callback and reports what it throws.
 */
export function runWindowObservationSteps(
  window: object,
  invoke: (callback: () => void) => void
): void {
  const pending = pendingObservationSteps.get(window);
  if (pending !== undefined && pending.size > 0) {
    runObservationSteps(window, pending, invoke);
  }
}

// Captured at load, so a test's fake timers can't hold a rendering step back.
const hostNextTick =
  typeof process === "object" && typeof process?.nextTick === "function"
    ? process.nextTick.bind(process)
    : null;

/**
 * Runs `next` after a microtask checkpoint: once the microtasks queued so far, and those they
 * queue, have run, as browsers run one after each observer callback. Node runs its tick queue
 * only once the microtask queue is empty, so a tick queued from a microtask waits for all of
 * it, and still runs before any other task.
 */
export function afterMicrotaskCheckpoint(next: () => void): void {
  queueMicrotask(hostNextTick === null ? next : () => hostNextTick(next));
}

function runObservationSteps(
  window: object | null,
  pending: Set<ObservationStepObserver>,
  invoke: (callback: () => void) => void
): void {
  const resizeObservers: ResizeObserver[] = [];
  const intersectionObservers: IntersectionObserver[] = [];
  for (const observer of pending) {
    if (observer instanceof ResizeObserver) {
      resizeObservers.push(observer);
    } else {
      intersectionObservers.push(observer);
    }
  }
  pending.clear();
  runResizeObservations(window, resizeObservers, invoke, () => {
    for (const observer of intersectionObservers) {
      observer._runObservationStep(invoke);
    }
  });
}

/**
 * The rendering step's resize observations (HTML "update the rendering", Resize Observer
 * section 3.4): gather at depth 0, then broadcast and gather deeper until nothing is active,
 * calling observers back in creation order with a microtask checkpoint after each callback
 * (Chromium 158, which the spec leaves to the callback invocation). Changes a loop skipped
 * are reported in a later step, after a "loop completed with undelivered notifications"
 * error event. Callbacks after the first run in ticks, so `done` runs once the loop ends.
 */
function runResizeObservations(
  window: object | null,
  observers: ResizeObserver[],
  invoke: (callback: () => void) => void,
  done: () => void
): void {
  observers.sort((a, b) => a._order - b._order);
  let depth = 0;
  let skipped = false;
  let shallowest = Infinity;
  const gather = (): boolean => {
    // Observers a callback gave work to join this step, in creation order.
    const joined =
      window === null ? windowlessObservationStep : pendingObservationSteps.get(window);
    for (const observer of joined ?? []) {
      if (observer instanceof ResizeObserver) {
        joined!.delete(observer);
        if (!observers.includes(observer)) {
          let index = observers.length;
          while (index > 0 && observers[index - 1]._order > observer._order) {
            index--;
          }
          observers.splice(index, 0, observer);
        }
      }
    }
    let active = false;
    skipped = false;
    for (const observer of observers) {
      const found = observer._gather(depth);
      active ||= (found & ACTIVE) !== 0;
      skipped ||= (found & SKIPPED) !== 0;
    }
    return active;
  };
  const finish = (): void => {
    if (skipped) {
      for (const observer of observers) {
        observer._scheduleSkipped();
      }
      reportResizeLoopError(window, observers);
    }
    done();
  };
  const broadcastFrom = (start: number): void => {
    for (let index = start; index < observers.length; index++) {
      const observer = observers[index];
      if (!observer._hasActive()) {
        continue;
      }
      shallowest = Math.min(shallowest, observer._broadcast(invoke));
      afterMicrotaskCheckpoint(() => broadcastFrom(index + 1));
      return;
    }
    depth = shallowest;
    shallowest = Infinity;
    if (gather()) {
      broadcastFrom(0);
    } else {
      finish();
    }
  };
  if (observers.length > 0 && gather()) {
    broadcastFrom(0);
  } else {
    finish();
  }
}

/**
 * Fires the error event Chromium fires at the window when a rendering step skipped resize
 * observations; nothing reports it beyond the event.
 */
function reportResizeLoopError(window: object | null, observers: ResizeObserver[]): void {
  type ErrorTarget = { dispatchEvent?: (event: Event) => boolean };
  let target: ErrorTarget | null | undefined =
    window === null
      ? null
      : ((window as { document?: { defaultView?: ErrorTarget | null } }).document?.defaultView ??
        (window as ErrorTarget));
  if (target == null) {
    for (const observer of observers) {
      for (const element of observer._layoutTargets()) {
        target = (element.ownerDocument?.defaultView as ErrorTarget | null | undefined) ?? null;
        break;
      }
      if (target != null) {
        break;
      }
    }
  }
  target?.dispatchEvent?.(
    new ErrorEvent("error", {
      cancelable: true,
      message: "ResizeObserver loop completed with undelivered notifications."
    })
  );
}

export class IntersectionObserver {
  readonly #callback: IntersectionObserverCallback;
  readonly #observed = new Set<Element>();
  // The threshold index and intersecting state last reported, by target; none before the
  // first report, which always happens.
  readonly #state = new Map<Element, number>();
  // Targets to check at the next rendering step.
  readonly #pending = new Set<Element>();
  readonly #records: IntersectionObserverEntry[] = [];
  readonly root: Element | Document | null;
  readonly rootMargin: string;
  readonly thresholds: number[];

  constructor(
    callback: IntersectionObserverCallback,
    options: IntersectionObserverInit | null = {}
  ) {
    if (typeof callback !== "function") {
      throw new TypeError("IntersectionObserver callback must be a function.");
    }
    // A dictionary argument: null and undefined are empty, any other non-object throws.
    options ??= {};
    if (typeof options !== "object" && typeof options !== "function") {
      throw new TypeError(
        "Failed to construct 'IntersectionObserver': The provided value is not of type 'IntersectionObserverInit'."
      );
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
    // The first entry is computed at the next rendering step, as in browsers, not here.
    this.#pending.add(target);
    scheduleObservationStep(this, target);
  }

  unobserve(target: Element): void {
    assertElementTarget(target, "unobserve", "IntersectionObserver");
    this.#observed.delete(target);
    this.#state.delete(target);
    this.#pending.delete(target);
    if (this.#observed.size === 0) {
      removeLayoutObserver(this);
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
    this.#pending.clear();
    this.#records.length = 0;
    removeLayoutObserver(this);
  }

  /** @internal The targets, for re-registering this observer by document. */
  _layoutTargets(): Iterable<Element> {
    return this.#observed;
  }

  /** Marks every target for a check at the next rendering step (native layout). */
  _checkIntersections(): void {
    let first: Element | undefined;
    for (const target of this.#observed) {
      first ??= target;
      this.#pending.add(target);
    }
    if (first !== undefined) {
      scheduleObservationStep(this, first);
    }
  }

  takeRecords(): IntersectionObserverEntry[] {
    return this.#records.splice(0);
  }

  /**
   * The rendering step's intersection observations (Intersection Observer, section 3.2.8): queues
   * an entry for each pending target that crossed a threshold, or was never reported, then
   * calls back with them.
   */
  _runObservationStep(invoke: (callback: () => void) => void): void {
    if (this.#pending.size > 0) {
      for (const target of this.#pending) {
        if (!this.#observed.has(target)) {
          continue;
        }
        let entry = layoutIntersectionEntry(target, this.root, this.rootMargin, this.thresholds);
        if (entry) {
          addLayoutObserver(this, target);
        } else if (!this.#state.has(target)) {
          // Without native layout only the first entry is reported.
          entry = createIntersectionObserverEntry(target, this.root);
        } else {
          continue;
        }
        const index = entry.isIntersecting ? thresholdIndex(entry, this.thresholds) : 0;
        if (this.#state.get(target) !== index) {
          this.#state.set(target, index);
          this.#records.push(entry);
        }
      }
      this.#pending.clear();
    }
    if (this.#records.length === 0) {
      return;
    }
    const records = this.#records.splice(0);
    invoke(() => this.#callback(records, this));
  }
}

/** The number of thresholds `ratio` reaches (Intersection Observer's threshold index). */
function thresholdIndex(entry: { intersectionRatio: number }, thresholds: number[]): number {
  let count = 0;
  for (const threshold of thresholds) {
    if (entry.intersectionRatio >= threshold) {
      count++;
    }
  }
  return count;
}

/** The element's parent, or its host when the parent is a shadow root. */
function composedParent(element: Element): Element | null {
  const parent = element.parentNode as (Node & { host?: Element }) | null;
  if (!parent) {
    return null;
  }
  if (parent.nodeType === 11) {
    return parent.host ?? null;
  }
  return parent.nodeType === 1 ? (parent as unknown as Element) : null;
}

/** Whether `ancestor` is a shadow-including ancestor of `element`. */
function composedContains(ancestor: Element, element: Element): boolean {
  for (let node = composedParent(element); node; node = composedParent(node)) {
    if (node === ancestor) {
      return true;
    }
  }
  return false;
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
 * An entry computed from native layout (IntersectionObserver, section 3.2.8: the target's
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
  rootMargin: string,
  thresholds: number[]
): IntersectionObserverEntry | null {
  const box = layoutBoxOf(target);
  if (box === undefined) {
    return null;
  }
  const document = target.ownerDocument;
  const view = document?.defaultView as {
    _viewportWidth?: number;
    _viewportHeight?: number;
    performance?: { now(): number };
  } | null;
  const rootElement =
    root && (root as { nodeType?: unknown }).nodeType === 1 ? (root as Element) : null;
  let bounds: Box;
  if (rootElement) {
    bounds = paddingBox(rootElement);
  } else {
    bounds = {
      left: 0,
      top: 0,
      right: view?._viewportWidth ?? 1024,
      bottom: view?._viewportHeight ?? 768
    };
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
  const connected =
    box !== null && target.isConnected && (!rootElement || composedContains(rootElement, target));
  // Chromium reports a zero rect for the root of a target it doesn't compute (no box, or
  // not under the root).
  const rootBounds = connected
    ? new DOMRectReadOnly(
        bounds.left,
        bounds.top,
        bounds.right - bounds.left,
        bounds.bottom - bounds.top
      )
    : new DOMRectReadOnly();
  let area: Box = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
  if (connected) {
    const clips = (element: Element) => {
      const style = computedStyleForElement(element);
      const overflowX = style?.getPropertyValue("overflow-x") ?? "visible";
      const overflowY = style?.getPropertyValue("overflow-y") ?? "visible";
      return overflowX !== "visible" || overflowY !== "visible";
    };
    // The root element's overflow, or the body's when the root's is visible, applies to
    // the viewport (CSS Overflow 3, section 3.3), which `bounds` already is for an implicit root.
    const html = document?.documentElement ?? null;
    const viewportOverflow = html && clips(html) ? html : (document?.body ?? null);
    for (let a = composedParent(target); a && a !== rootElement; a = composedParent(a)) {
      if (a === html || (a === viewportOverflow && a.parentElement === html)) {
        continue;
      }
      if (clips(a)) {
        area = intersect(area, paddingBox(a));
      }
    }
    area = intersect(area, bounds);
  }
  const intersects = connected && area.left <= area.right && area.top <= area.bottom;
  const targetArea = rect.width * rect.height;
  const intersectionArea = intersects ? (area.right - area.left) * (area.bottom - area.top) : 0;
  const intersectionRatio = !intersects
    ? 0
    : targetArea > 0
      ? Math.min(1, intersectionArea / targetArea)
      : 1;
  return new IntersectionObserverEntry({
    time: view?.performance?.now(),
    boundingClientRect: rect,
    intersectionRect: intersects
      ? new DOMRectReadOnly(area.left, area.top, area.right - area.left, area.bottom - area.top)
      : new DOMRectReadOnly(),
    intersectionRatio,
    // A target below the first threshold isn't intersecting, as in Chromium: with
    // `threshold: 0.5`, a target half in view or less reports false.
    isIntersecting: intersects && thresholdIndex({ intersectionRatio }, thresholds) > 0,
    rootBounds,
    target
  });
}

function createIntersectionObserverEntry(
  target: Element,
  root: Element | Document | null
): IntersectionObserverEntry {
  return new IntersectionObserverEntry({ target }, { root });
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

const marginLength = /^([-+]?(?:\d+|\d*\.\d+)(?:e[-+]?\d+)?)(px|%)$/i;

/**
 * rootMargin serialized as Chromium does: one to four px or % lengths, or none for 0px,
 * expanded to four, with px lengths truncated to whole pixels and units in lower case.
 */
function normalizeIntersectionRootMargin(rootMargin: string | undefined): string {
  const parts = String(rootMargin ?? "0px")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length > 4) {
    throw new SyntaxError("IntersectionObserver rootMargin must use px or % lengths.");
  }
  const lengths = parts.map((part) => {
    const match = marginLength.exec(part);
    if (!match) {
      throw new SyntaxError("IntersectionObserver rootMargin must use px or % lengths.");
    }
    const unit = match[2].toLowerCase();
    const value = Number(match[1]);
    return `${unit === "px" ? Math.trunc(value) || 0 : value}${unit}`;
  });
  const [top = "0px", right = top, bottom = top, left = right] = lengths;
  return [top, right, bottom, left].join(" ");
}

/**
 * The thresholds as WebIDL converts `(double or sequence<double>)`: each value through
 * ToNumber, a non-finite one throwing a TypeError, then checked against 0 to 1.
 */
function normalizeIntersectionThresholds(threshold: unknown): number[] {
  const values =
    threshold !== null &&
    typeof threshold === "object" &&
    typeof (threshold as Iterable<unknown>)[Symbol.iterator] === "function"
      ? Array.from(threshold as Iterable<unknown>)
      : [threshold ?? 0];
  const thresholds = values.map((value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      throw new TypeError(
        "Failed to construct 'IntersectionObserver': The provided double value is non-finite."
      );
    }
    if (number < 0 || number > 1) {
      throw new RangeError("IntersectionObserver threshold must be a number between 0 and 1.");
    }
    return number;
  });
  return thresholds.length === 0 ? [0] : thresholds.sort((a, b) => a - b);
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
