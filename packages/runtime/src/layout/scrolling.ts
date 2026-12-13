// Scrolling with native layout: scroll and scrollend events at animation frames, smooth
// scrolling, scroll snapping and wheel input. Without native layout, scroll offsets are plain
// stored numbers, as before (see applyElementScroll).
//
// Chromium's behavior is the reference:
// - Scroll events fire at the next frame, before animation frame callbacks: once per frame at
//   each scrolled element (not bubbling) or at the document for the viewport (bubbling to the
//   window). scrollend fires once a scroll completes, instant programmatic ones included.
// - Programmatic scrolls snap to the snap position nearest the intended end position
//   (`scrollBy` and wheel input to the nearest one in the scroll's direction).
// - Smooth scrolls (`behavior: 'smooth'`, or `auto` under `scroll-behavior: smooth`) ease in and
//   out over a duration that grows with the square root of the distance, as Chromium's
//   programmatic smooth scroll curve does.
import { computedStyleFor } from "./rendering.js";
import {
  clampScroll,
  composedParent,
  hasNativeLayout,
  layoutBoxOf,
  layoutClientRect,
  layoutScrollportSize
} from "./layout.js";
import { Event, trustedEvent } from "../events/event.js";
import { cssMutationVersion } from "../css/css-namespace.js";
import type { Element, Node } from "../index.js";

// Geometry and offsets come from the runtime's own state and layout, never from methods or
// accessors a page (or a test's mock) can replace, as a browser's internals do.
interface Scrollable {
  _scrollPosition(): [number, number];
  _setScrollOffset(left: number, top: number): boolean;
  _resetScrollOffset(): void;
}

const positionOf = (element: Element) => (element as unknown as Scrollable)._scrollPosition();

/** A finite scroll target, else `fallback` (NaN and infinities do not scroll). */
const finite = (value: number, fallback: number) => (Number.isFinite(value) ? value : fallback);

interface FrameHost {
  _scheduleRenderingFrame(delay?: number): void;
}

/** The frame interval of a 60 Hz display, for smooth scroll steps. */
const FRAME_INTERVAL = 16;

interface Animation {
  element: Element;
  from: [number, number];
  to: [number, number];
  start: number;
  duration: number;
}

interface ScrollState {
  scrolled: Set<Element>;
  ended: Set<Element>;
  animations: Map<Element, Animation>;
}

const states = new WeakMap<object, ScrollState>();

function stateFor(window: object): ScrollState {
  let state = states.get(window);
  if (!state) {
    state = { scrolled: new Set(), ended: new Set(), animations: new Map() };
    states.set(window, state);
  }
  return state;
}

/** The runtime's Window of an element (`defaultView` can be a test environment's global). */
function windowOf(element: Element): (FrameHost & { performance: Performance }) | null {
  const document = element.ownerDocument as unknown as {
    _associatedWindow?: FrameHost & { performance: Performance };
  } | null;
  const window = document?._associatedWindow;
  return window && typeof window._scheduleRenderingFrame === "function" ? window : null;
}

/** Whether scrolling runs through this module (it needs native layout). */
export function nativeScrolling(element: Element): boolean {
  return hasNativeLayout(element) && windowOf(element) !== null;
}

export type ScrollIntent = "end" | "direction";

/**
 * Scrolls `element` (the root element for the viewport) towards `left`/`top` (undefined keeps
 * an axis), snapping and animating as Chromium does.
 */
export function scrollElement(
  element: Element,
  left: number | undefined,
  top: number | undefined,
  behavior: ScrollBehavior | undefined,
  intent: ScrollIntent = "end",
  snap = true
): void {
  const window = windowOf(element)!;
  const state = stateFor(window);
  const scrollable = element as unknown as Scrollable;
  const running = state.animations.get(element);
  // Relative scrolls during a smooth scroll start from where it is headed.
  const current = positionOf(element);
  let target: [number, number] = [
    clampScroll(element, finite(left ?? running?.to[0] ?? current[0], current[0]), "width"),
    clampScroll(element, finite(top ?? running?.to[1] ?? current[1], current[1]), "height")
  ];
  if (snap) {
    target = snapTarget(element, current, target, intent);
  }
  if (isSmooth(element, behavior)) {
    const distance = Math.max(Math.abs(target[0] - current[0]), Math.abs(target[1] - current[1]));
    if (distance === 0) {
      if (running) {
        state.animations.delete(element);
        state.ended.add(element);
        window._scheduleRenderingFrame();
      }
      return;
    }
    state.animations.set(element, {
      element,
      from: current,
      to: target,
      start: window.performance.now(),
      duration: smoothScrollDuration(distance)
    });
    window._scheduleRenderingFrame();
    return;
  }
  if (running) {
    state.animations.delete(element);
  }
  if (scrollable._setScrollOffset(target[0], target[1])) {
    state.scrolled.add(element);
    state.ended.add(element);
    window._scheduleRenderingFrame();
  } else if (running) {
    state.ended.add(element);
    window._scheduleRenderingFrame();
  }
}

/** Chromium's programmatic smooth scroll duration: sqrt(distance) frames at 60 Hz. */
function smoothScrollDuration(distance: number): number {
  return (Math.sqrt(distance) / 60) * 1000;
}

/** Chromium's ease-in-out curve, cubic-bezier(0.42, 0, 0.58, 1). */
function easeInOut(progress: number): number {
  // Solve x(t) = progress for t by bisection, then return y(t).
  const bezier = (t: number, p1: number, p2: number) =>
    3 * (1 - t) * (1 - t) * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (low + high) / 2;
    if (bezier(mid, 0.42, 0.58) < progress) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return bezier((low + high) / 2, 0, 1);
}

function isSmooth(element: Element, behavior: ScrollBehavior | undefined): boolean {
  if (behavior === "smooth") {
    return true;
  }
  if (behavior === "instant") {
    return false;
  }
  return computedStyleFor(element).getPropertyValue("scroll-behavior") === "smooth";
}

/**
 * The factor between an element's scroll offsets as scrollLeft/scrollTop report them (its
 * CSS px) and as layout keeps them (zoomed px): its effective zoom, as Chromium's
 * `AdjustForAbsoluteZoom::AdjustScroll`; 1 for the root element (the viewport's offsets
 * divide by the page zoom only) and without layout.
 */
export function scrollZoom(element: Element): number {
  const box = layoutBoxOf(element);
  return box && box.zoom !== 1 && element !== element.ownerDocument?.documentElement ? box.zoom : 1;
}

/** A scroll offset in layout's zoomed px over `zoom` (`scrollZoom`), as Chromium's float. */
export function unzoomScroll(value: number, zoom: number): number {
  return zoom === 1 ? value : Math.fround(value / zoom);
}

/** Where `element` is scrolling to: a running smooth scroll's end, or where it is. */
function scrollDestination(element: Element): [number, number] {
  const window = windowOf(element);
  const running = window ? states.get(window)?.animations.get(element) : undefined;
  return running ? [...running.to] : positionOf(element);
}

/** Whether a smooth scroll of `element` is running. */
export function isScrollAnimating(element: Element): boolean {
  const window = windowOf(element);
  return window ? (states.get(window)?.animations.has(element) ?? false) : false;
}

/** Notes a scroll made outside this module (an instant offset change) for the next frame. */
export function noteScrolled(element: Element): void {
  const window = windowOf(element);
  if (!window) {
    return;
  }
  const state = stateFor(window);
  state.animations.delete(element);
  state.scrolled.add(element);
  state.ended.add(element);
  window._scheduleRenderingFrame();
}

// Elements with a nonzero scroll offset under native layout, by window, so a frame after a
// layout change clamps their offsets (Chromium clamps after layout, firing scroll when an
// offset moves) and removing one resets its offset. Windows are held weakly: a closed one
// that a page never unscrolled is still collected.
const scrolledElements = new WeakMap<object, Set<Element>>();
const scrolledWindows = new Set<WeakRef<FrameHost>>();
const scrolledWindowRefs = new WeakMap<object, WeakRef<FrameHost>>();
let clampScheduled = false;

/** Records whether `element`'s scroll offset is nonzero; Element calls it as it changes. */
export function noteScrollOffset(element: Element, nonzero: boolean): void {
  const window = windowOf(element);
  if (!window) {
    return;
  }
  let set = scrolledElements.get(window);
  if (nonzero) {
    if (!set) {
      set = new Set();
      scrolledElements.set(window, set);
      const ref = new WeakRef<FrameHost>(window);
      scrolledWindowRefs.set(window, ref);
      scrolledWindows.add(ref);
    }
    set.add(element);
  } else if (set?.delete(element) && set.size === 0) {
    scrolledElements.delete(window);
    scrolledWindows.delete(scrolledWindowRefs.get(window)!);
    scrolledWindowRefs.delete(window);
  }
}

/**
 * Asks for a frame in each window with scrolled elements after a change that can move or
 * resize boxes, so the frame clamps their offsets to what the new layout allows.
 */
export function scheduleScrollClamps(): void {
  if (scrolledWindows.size === 0 || clampScheduled) {
    return;
  }
  clampScheduled = true;
  queueMicrotask(() => {
    clampScheduled = false;
    for (const ref of scrolledWindows) {
      const window = ref.deref();
      if (window === undefined) {
        scrolledWindows.delete(ref);
      } else {
        window._scheduleRenderingFrame();
      }
    }
  });
}

/**
 * Resets the scroll offsets of scrolled elements that a removal takes out of the tree: `node`
 * and its shadow-including descendants, or with `childrenOnly` those of its children (its
 * own shadow tree stays). Chromium drops a box's scroll offset with the box, so a removed
 * element reads 0 and is reinserted unscrolled; a box hidden by `display: none` keeps it.
 */
export function resetRemovedScrollOffsets(node: Node, childrenOnly: boolean): void {
  if (scrolledWindows.size === 0) {
    return;
  }
  const window = windowOf(node as unknown as Element);
  const set = window ? scrolledElements.get(window) : undefined;
  if (!set) {
    return;
  }
  for (const element of [...set]) {
    if (isRemovedWith(element, node, childrenOnly)) {
      (element as unknown as Scrollable)._resetScrollOffset();
    }
  }
}

function isRemovedWith(element: Element, node: Node, childrenOnly: boolean): boolean {
  if ((element as unknown as Node) === node) {
    return !childrenOnly;
  }
  for (let current = element as unknown as Node; ;) {
    const parent = current.parentNode as (Node & { host?: Element }) | null;
    if (parent === null) {
      return false;
    }
    if (parent === node) {
      return true;
    }
    if (parent.nodeType === 11 && parent.host) {
      if ((parent.host as unknown as Node) === node) {
        return !childrenOnly;
      }
      current = parent.host as unknown as Node;
    } else {
      current = parent;
    }
  }
}

/** Whether a frame still has scroll work to do (pending events or running animations). */
export function hasPendingScrollWork(window: object): boolean {
  const state = states.get(window);
  return !!state && (state.scrolled.size > 0 || state.ended.size > 0 || state.animations.size > 0);
}

/**
 * The scroll steps of a rendering update: advances smooth scrolls, then fires scroll and
 * scrollend events. Runs at the start of each animation frame, before its callbacks.
 */
export function runScrollSteps(window: FrameHost & { performance: Performance }): void {
  // Offsets the layout no longer allows are clamped first, which notes their scroll.
  const tracked = scrolledElements.get(window);
  if (tracked !== undefined) {
    for (const element of [...tracked]) {
      if (!isScrollAnimating(element)) {
        positionOf(element);
      }
    }
  }
  const state = states.get(window);
  if (!state) {
    return;
  }
  if (state.animations.size > 0) {
    const now = window.performance.now();
    for (const animation of state.animations.values()) {
      const progress = Math.min((now - animation.start) / animation.duration, 1);
      const eased = easeInOut(progress);
      const position = [0, 1].map(
        (axis) => animation.from[axis] + (animation.to[axis] - animation.from[axis]) * eased
      );
      const scrollable = animation.element as unknown as Scrollable;
      if (scrollable._setScrollOffset(position[0], position[1])) {
        state.scrolled.add(animation.element);
      }
      if (progress >= 1) {
        state.animations.delete(animation.element);
        state.ended.add(animation.element);
      }
    }
    if (state.animations.size > 0) {
      window._scheduleRenderingFrame(FRAME_INTERVAL);
    }
  }
  // Each target's scroll and then its scrollend, target by target in the order they
  // scrolled, as Chromium queues them (scrollend once its smooth scroll has ended).
  const scrolled = [...state.scrolled];
  state.scrolled.clear();
  const ended = new Set([...state.ended].filter((element) => !state.animations.has(element)));
  for (const element of ended) {
    state.ended.delete(element);
  }
  for (const element of scrolled) {
    fireScrollEvent(element, "scroll");
    if (ended.delete(element)) {
      fireScrollEvent(element, "scrollend");
    }
  }
  for (const element of ended) {
    fireScrollEvent(element, "scrollend");
  }
}

function fireScrollEvent(element: Element, type: "scroll" | "scrollend"): void {
  const document = element.ownerDocument;
  if (!document) {
    return;
  }
  if (element === document.documentElement) {
    // The viewport's events fire at the document and bubble to the window.
    document.dispatchEvent(trustedEvent(new Event(type, { bubbles: true })));
  } else {
    // Also at an element removed since it scrolled, as Chromium fires them.
    element.dispatchEvent(trustedEvent(new Event(type)));
  }
}

// Scroll snapping (CSS Scroll Snap 1), for the snap types and alignments Chromium supports.

interface SnapType {
  x: boolean;
  y: boolean;
  mandatory: boolean;
}

const snapStyles = new WeakMap<
  Element,
  { styleVersion: number; cssVersion: number; value: string }
>();

function snapTypeOf(element: Element, changedOnly = false): SnapType | null {
  const previous = snapStyles.get(element);
  const styleVersion = element.ownerDocument!._styleVersion();
  const cssVersion = cssMutationVersion();
  if (
    changedOnly &&
    previous?.styleVersion === styleVersion &&
    previous.cssVersion === cssVersion
  ) {
    return null;
  }
  const value = computedStyleFor(element).getPropertyValue("scroll-snap-type").trim();
  const changed = previous?.value !== value;
  if (previous) {
    previous.styleVersion = styleVersion;
    previous.cssVersion = cssVersion;
    previous.value = value;
  } else {
    snapStyles.set(element, { styleVersion, cssVersion, value });
  }
  if (!value || value === "none" || (changedOnly && !changed)) {
    return null;
  }
  const [axis, strictness] = value.split(/\s+/);
  const x = axis === "x" || axis === "both" || axis === "inline";
  const y = axis === "y" || axis === "both" || axis === "block";
  return x || y ? { x, y, mandatory: strictness === "mandatory" } : null;
}

export function px(value: string): number {
  const number = parseFloat(value);
  return Number.isFinite(number) ? number : 0;
}

const percentCalc = /^calc\((-?[\d.e+-]+)% ([+-]) (-?[\d.e+-]+)px\)$/;

/**
 * A `scroll-padding` longhand's computed value in px: its percentages resolve against the
 * scrollport's size on that axis (`basis`). `auto` is 0, as Chromium uses it.
 */
function scrollPadding(value: string, basis: number): number {
  if (value.endsWith("%")) {
    return (parseFloat(value) * basis) / 100;
  }
  const calc = percentCalc.exec(value);
  if (calc) {
    const length = parseFloat(calc[3]);
    return (parseFloat(calc[1]) * basis) / 100 + (calc[2] === "+" ? length : -length);
  }
  return px(value);
}

/** A scroll container's scroll-padding, `[left, top, right, bottom]`, for its `port`. */
function scrollPaddingOf(
  container: Element,
  port: { width: number; height: number }
): [number, number, number, number] {
  const style = computedStyleFor(container);
  const side = (name: string, basis: number) =>
    scrollPadding(style.getPropertyValue(`scroll-padding-${name}`), basis);
  return [
    side("left", port.width),
    side("top", port.height),
    side("right", port.width),
    side("bottom", port.height)
  ];
}

/** The scrollport of `element` in client coordinates: its padding box, or the viewport. */
function scrollport(element: Element): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  const size = layoutScrollportSize(element);
  if (element === element.ownerDocument?.documentElement) {
    return { left: 0, top: 0, ...size };
  }
  const rect = layoutClientRect(element);
  const box = layoutBoxOf(element);
  return {
    left: (rect?.left ?? 0) + (box?.borderLeft ?? 0),
    top: (rect?.top ?? 0) + (box?.borderTop ?? 0),
    ...size
  };
}

function isScrollContainer(element: Element): boolean {
  const style = computedStyleFor(element);
  const scrolls = (value: string) => value === "auto" || value === "scroll" || value === "hidden";
  return (
    scrolls(style.getPropertyValue("overflow-x")) || scrolls(style.getPropertyValue("overflow-y"))
  );
}

/** The element's parent in the flat tree (through slots and shadow hosts). */
export function flatParent(element: Element): Element | null {
  return (
    (element as unknown as { assignedSlot: Element | null }).assignedSlot || composedParent(element)
  );
}

/** The nearest ancestor scroll container of `element`, or the root element (the viewport). */
function nearestScrollContainer(element: Element): Element | null {
  const root = element.ownerDocument?.documentElement ?? null;
  for (let ancestor = flatParent(element); ancestor; ancestor = flatParent(ancestor)) {
    if (ancestor === root || ancestor === element.ownerDocument?.body) {
      return root;
    }
    if (isScrollContainer(ancestor)) {
      return ancestor;
    }
  }
  return root;
}

function descendantsOf(container: Element): Element[] {
  const out: Element[] = [];
  const visit = (node: { children: ArrayLike<Element>; shadowRoot?: unknown }) => {
    const shadow = (node as { shadowRoot?: { children: ArrayLike<Element> } | null }).shadowRoot;
    for (const child of Array.from((shadow ?? node).children)) {
      out.push(child);
      visit(child as unknown as { children: ArrayLike<Element> });
    }
  };
  visit(container as unknown as { children: ArrayLike<Element> });
  return out;
}

/** The snap positions of `container` on one axis, in its scroll offset coordinates. */
function snapPositions(container: Element, axis: "x" | "y", current: number): number[] {
  const document = container.ownerDocument!;
  const port = scrollport(container);
  const style = computedStyleFor(container);
  const rtl = style.getPropertyValue("direction") === "rtl";
  const padding = scrollPaddingOf(container, port);
  const padStart = axis === "x" ? padding[0] : padding[1];
  const padEnd = axis === "x" ? padding[2] : padding[3];
  const portStart = axis === "x" ? port.left : port.top;
  const portSize = axis === "x" ? port.width : port.height;
  const positions: number[] = [];
  const areas =
    container === document.documentElement
      ? descendantsOf(document.body ?? container)
      : descendantsOf(container);
  for (const area of areas) {
    const align = computedStyleFor(area).getPropertyValue("scroll-snap-align").trim();
    if (!align || align === "none") {
      continue;
    }
    if (nearestScrollContainer(area) !== container) {
      continue;
    }
    if (layoutBoxOf(area) === null) {
      continue;
    }
    // The first value aligns the block axis (y), the second the inline axis (x).
    const [blockAlign, inlineAlign = blockAlign] = align.split(/\s+/);
    let value = axis === "x" ? inlineAlign : blockAlign;
    if (value === "none") {
      continue;
    }
    // The inline axis starts at the right in right-to-left content.
    if (axis === "x" && rtl && value !== "center") {
      value = value === "start" ? "end" : "start";
    }
    const areaStyle = computedStyleFor(area);
    const rect = layoutClientRect(area);
    if (!rect) {
      continue;
    }
    const marginStart = px(
      areaStyle.getPropertyValue(axis === "x" ? "scroll-margin-left" : "scroll-margin-top")
    );
    const marginEnd = px(
      areaStyle.getPropertyValue(axis === "x" ? "scroll-margin-right" : "scroll-margin-bottom")
    );
    const start = (axis === "x" ? rect.left : rect.top) - marginStart - portStart + current;
    const end = (axis === "x" ? rect.right : rect.bottom) + marginEnd - portStart + current;
    if (value === "start") {
      positions.push(start - padStart);
    } else if (value === "end") {
      positions.push(end - (portSize - padEnd));
    } else {
      positions.push((start + end) / 2 - (padStart + portSize - padEnd) / 2);
    }
  }
  return positions;
}

/** Chromium's proximity range: a third of the snapport. */
const PROXIMITY_RATIO = 1 / 3;

function snapAxis(
  container: Element,
  axis: "x" | "y",
  type: SnapType,
  current: number,
  target: number,
  intent: ScrollIntent
): number {
  const dimension = axis === "x" ? "width" : "height";
  const candidates = snapPositions(container, axis, current).map((p) =>
    clampScroll(container, p, dimension)
  );
  if (candidates.length === 0) {
    return target;
  }
  let pool = candidates;
  if (intent === "direction" && target !== current) {
    const forward = target > current;
    const ahead = candidates.filter((p) => (forward ? p > current + 0.5 : p < current - 0.5));
    if (ahead.length === 0) {
      return type.mandatory ? nearest(candidates, current) : target;
    }
    pool = ahead;
  }
  const best = nearest(pool, target);
  if (!type.mandatory) {
    const port = layoutScrollportSize(container);
    const size = axis === "x" ? port.width : port.height;
    if (Math.abs(best - target) > size * PROXIMITY_RATIO) {
      return target;
    }
  }
  return best;
}

function nearest(positions: number[], to: number): number {
  return positions.reduce((best, p) => (Math.abs(p - to) < Math.abs(best - to) ? p : best));
}

export function resnapAfterStyleChange(
  element: Element,
  left: number,
  top: number
): [number, number] | null {
  const type = snapTypeOf(element, true);
  if (!type) {
    return null;
  }
  const current: [number, number] = [left, top];
  return snapTarget(element, current, current, "end", type);
}

function snapTarget(
  element: Element,
  current: [number, number],
  target: [number, number],
  intent: ScrollIntent,
  type = snapTypeOf(element)
): [number, number] {
  if (!type) {
    return target;
  }
  return [
    type.x ? snapAxis(element, "x", type, current[0], target[0], intent) : target[0],
    type.y ? snapAxis(element, "y", type, current[1], target[1], intent) : target[1]
  ];
}

// scrollIntoView (CSSOM View), for horizontal writing modes.

type Alignment = "start" | "center" | "end" | "nearest" | "center-if-needed";

/** Where to scroll one axis of a scrollport so that the box [start, end] aligns as asked. */
function alignedOffset(
  current: number,
  start: number,
  end: number,
  portSize: number,
  align: Alignment
): number {
  switch (align) {
    case "start":
      return current + start;
    case "end":
      return current + end - portSize;
    case "center":
      return current + (start + end) / 2 - portSize / 2;
    case "center-if-needed": {
      // Chromium's CenterIfNeeded: stay when visible, bring the nearer edge in when partly
      // visible, center when hidden.
      if (start >= 0 && end <= portSize) {
        return current;
      }
      if (end <= 0 || start >= portSize) {
        return current + (start + end) / 2 - portSize / 2;
      }
      return alignedOffset(current, start, end, portSize, "nearest");
    }
    default: {
      // Already fully visible, or larger than the scrollport and covering it: stay.
      if ((start >= 0 && end <= portSize) || (start <= 0 && end >= portSize)) {
        return current;
      }
      // Bring the nearer edge in, preferring the start for boxes larger than the scrollport.
      const size = end - start;
      if (start < 0 !== size > portSize) {
        return current + start;
      }
      return current + end - portSize;
    }
  }
}

/** An alignment option's value, or null for an invalid one (which cancels the scroll). */
function parseAlignment(value: unknown, fallback: Alignment): Alignment | null {
  if (value === undefined) {
    return fallback;
  }
  const alignment = String(value);
  return alignment === "start" ||
    alignment === "center" ||
    alignment === "end" ||
    alignment === "nearest"
    ? alignment
    : null;
}

/** Scrolls every scroll container around `element`, innermost first, to bring it into view. */
export function scrollIntoView(
  element: Element,
  arg: boolean | ScrollIntoViewOptions | undefined
): void {
  let block: Alignment | null = "start";
  let inline: Alignment | null = "nearest";
  let behavior = "auto";
  if (typeof arg === "object" && arg !== null) {
    block = parseAlignment(arg.block, "start");
    inline = parseAlignment(arg.inline, "nearest");
    behavior = arg.behavior === undefined ? "auto" : String(arg.behavior);
  } else if (arg !== undefined && arg !== null && !arg) {
    // `(boolean or ScrollIntoViewOptions)`: any other value converts to a boolean.
    block = "end";
  }
  // As in Chromium 158, an invalid enum value scrolls nowhere, without throwing.
  if (block === null || inline === null || !scrollBehaviors.has(behavior)) {
    return;
  }
  scrollIntoViewAligned(element, block, inline, behavior as ScrollBehavior);
}

/**
 * Chromium's scrolling for focus() without preventScroll and for its non-standard
 * scrollIntoViewIfNeeded(): center if needed (or the nearest edge with `center` false).
 */
export function scrollIntoViewIfNeeded(element: Element, center = true): void {
  const align: Alignment = center ? "center-if-needed" : "nearest";
  scrollIntoViewAligned(element, align, align, "auto");
}

function scrollIntoViewAligned(
  element: Element,
  block: Alignment,
  inline: Alignment,
  behavior: ScrollBehavior
): void {
  if (layoutBoxOf(element) == null) {
    return;
  }
  const document = element.ownerDocument!;
  const root = document.documentElement;
  const rect = layoutClientRect(element);
  if (!rect) {
    return;
  }
  // The target is the element's border box grown by its scroll-margin, and each scroll
  // container aligns it within its scrollport shrunk by its scroll-padding (CSS Scroll
  // Snap 1 §4, which Chromium applies to scrollIntoView with or without snapping).
  const ownStyle = computedStyleFor(element);
  const margin = (name: string) => px(ownStyle.getPropertyValue(`scroll-margin-${name}`));
  const box = {
    left: rect.left - margin("left"),
    top: rect.top - margin("top"),
    right: rect.right + margin("right"),
    bottom: rect.bottom + margin("bottom")
  };
  const fixed = (() => {
    for (let n: Element | null = element; n; n = flatParent(n)) {
      if (computedStyleFor(n).getPropertyValue("position") === "fixed") {
        return true;
      }
    }
    return false;
  })();
  for (let container = nearestScrollContainer(element); container;) {
    const isRoot = container === root;
    if (isRoot && fixed) {
      break;
    }
    const outer = scrollport(container);
    const [padLeft, padTop, padRight, padBottom] = scrollPaddingOf(container, outer);
    const port = {
      left: outer.left + padLeft,
      top: outer.top + padTop,
      width: Math.max(outer.width - padLeft - padRight, 0),
      height: Math.max(outer.height - padTop - padBottom, 0)
    };
    const before = positionOf(container);
    const rtl = computedStyleFor(container).getPropertyValue("direction") === "rtl";
    // In right-to-left content, inline start and end are the right and left edges.
    const inlineAlign: Alignment =
      rtl && (inline === "start" || inline === "end")
        ? inline === "start"
          ? "end"
          : "start"
        : inline;
    const x = alignedOffset(
      before[0],
      box.left - port.left,
      box.right - port.left,
      port.width,
      inlineAlign
    );
    const y = alignedOffset(
      before[1],
      box.top - port.top,
      box.bottom - port.top,
      port.height,
      block
    );
    scrollElement(
      container,
      clampScroll(container, x, "width"),
      clampScroll(container, y, "height"),
      behavior,
      "end",
      true
    );
    // Outer scrollports see the box where this scroll moves it: the snapped end of a smooth
    // scroll, as for an instant one.
    const [finalX, finalY] = scrollDestination(container);
    const dx = finalX - before[0];
    const dy = finalY - before[1];
    box.left -= dx;
    box.right -= dx;
    box.top -= dy;
    box.bottom -= dy;
    if (isRoot) {
      break;
    }
    container = nearestScrollContainer(container);
  }
}

// Wheel input.

/** Whether `element` can scroll further by `delta` on an axis. */
function canScroll(element: Element, axis: "x" | "y", delta: number): boolean {
  if (delta === 0) {
    return false;
  }
  const document = element.ownerDocument!;
  if (element !== document.documentElement) {
    const overflow = computedStyleFor(element).getPropertyValue(
      axis === "x" ? "overflow-x" : "overflow-y"
    );
    if (overflow !== "auto" && overflow !== "scroll") {
      return false;
    }
  }
  const current = scrollDestination(element)[axis === "x" ? 0 : 1];
  return clampScroll(element, current + delta, axis === "x" ? "width" : "height") !== current;
}

/** Chromium's pixels per wheel line and page. */
const LINE_HEIGHT = 40;

/**
 * Scrolls for a wheel event the page did not cancel: the innermost scroll container under the
 * target that can move in the wheel's direction, or the viewport (Chromium scroll chaining,
 * ignoring overscroll-behavior). Wheel scrolls animate and then snap in their direction.
 */
export function scrollForWheel(
  target: Element,
  deltaX: number,
  deltaY: number,
  deltaMode: number
): void {
  const document = target.ownerDocument!;
  const scale = deltaMode === 1 ? LINE_HEIGHT : deltaMode === 2 ? 0 : 1;
  let dx = deltaX * scale;
  let dy = deltaY * scale;
  if (deltaMode === 2) {
    const page = layoutScrollportSize(document.documentElement);
    dx = deltaX * page.width;
    dy = deltaY * page.height;
  }
  for (let element: Element | null = target; element; element = flatParent(element)) {
    const isRoot = element === document.documentElement;
    if (!isRoot && element === document.body) {
      continue;
    }
    if (canScroll(element, "x", dx) || canScroll(element, "y", dy)) {
      const [left, top] = scrollDestination(element);
      scrollElement(
        element,
        dx ? left + dx : undefined,
        dy ? top + dy : undefined,
        "smooth",
        "direction"
      );
      return;
    }
    if (isRoot) {
      return;
    }
  }
  const root = document.documentElement;
  if (canScroll(root, "x", dx) || canScroll(root, "y", dy)) {
    const [left, top] = scrollDestination(root);
    scrollElement(root, left + dx, top + dy, "smooth", "direction");
  }
}

export function normalizeScrollValue(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function applyElementScroll(
  element: Element,
  first: number | ScrollToOptions | undefined,
  second: number | undefined,
  relative: boolean
): void {
  const options = parseScrollArguments(first, second);
  if (options === null) {
    return;
  }
  if (nativeScrolling(element)) {
    // Layout keeps offsets in zoomed px (see Element#scrollLeft).
    const base = scrollDestination(element);
    const zoom = scrollZoom(element);
    const left =
      options.left === undefined
        ? undefined
        : normalizeScrollValue(options.left) * zoom + (relative ? base[0] : 0);
    const top =
      options.top === undefined
        ? undefined
        : normalizeScrollValue(options.top) * zoom + (relative ? base[1] : 0);
    scrollElement(element, left, top, options.behavior, relative ? "direction" : "end");
    return;
  }
  const commit = () => {
    if (options.left !== undefined) {
      element.scrollLeft = relative
        ? element.scrollLeft + normalizeScrollValue(options.left)
        : normalizeScrollValue(options.left);
    }
    if (options.top !== undefined) {
      element.scrollTop = relative
        ? element.scrollTop + normalizeScrollValue(options.top)
        : normalizeScrollValue(options.top);
    }
  };
  if (options.behavior === "smooth") {
    globalThis.setTimeout(commit, 0);
    return;
  }
  commit();
}

const scrollBehaviors = new Set(["auto", "instant", "smooth"]);

/**
 * The scroll a scroll(), scrollTo() or scrollBy() call asks for, or null for none. As in
 * Chromium 158, a single argument that isn't a dictionary scrolls nowhere instead of
 * throwing, and neither does a dictionary with an invalid `behavior`.
 */
function parseScrollArguments(
  first: number | ScrollToOptions | null | undefined,
  second: number | undefined
): { behavior?: ScrollBehavior; left?: number; top?: number } | null {
  if (first === undefined || first === null) {
    return {};
  }
  if (typeof first === "object" || typeof first === "function") {
    const behavior = first.behavior === undefined ? undefined : String(first.behavior);
    if (behavior !== undefined && !scrollBehaviors.has(behavior)) {
      return null;
    }
    return {
      behavior: behavior as ScrollBehavior | undefined,
      left: first.left,
      top: first.top
    };
  }
  if (second === undefined) {
    return {};
  }
  return {
    left: first,
    top: second
  };
}
