// Geometry from the native layout engine, when the binding is built with the `layout`
// cargo feature. Elements Stylo does not style (shadow trees) keep the inline-style
// stubs in rendering.ts. Layout is opt-in per window (the `layout` Window option, which
// the test environments set from `environmentOptions.nativeDom.layout`);
// NATIVE_DOM_LAYOUT=1 or 0 turns it on or off for every window.
import { getAttributeOf } from "../attribute-access.js";
import {
  bumpRenderInputs,
  computedStyleFor,
  flushStyloControls,
  nodeIdOf,
  renderInputsVersion,
  sheetlessComputedValue,
  styloBindingFor,
  syncAnimationClockForFlush,
  type StyloBinding
} from "./rendering.js";
import { styloDirtyControls } from "../html-state.js";
import type { Element, Node } from "../index.js";

interface LayoutBinding extends StyloBinding {
  layoutBox(id: number, version: number): number[] | null;
  /** 1: the box is in the geometry buffer; 0: no box; -1: styles were never pushed. */
  layoutBoxInto?(id: number, version: number): number;
  layoutGeometryBuffer?(): Float64Array | null;
  layoutHitTest(
    x: number,
    y: number,
    scrollX: number,
    scrollY: number,
    all: boolean,
    version: number
  ): number[] | null;
  layoutSetScroll(id: number, x: number, y: number): void;
  layoutSetViewportScroll?(x: number, y: number): void;
  layoutFragments(id: number, version: number): number[] | null;
  layoutDocumentSize(version: number): number[];
  layoutTextMetrics(id: number, text: string, version: number): number[] | null;
  layoutGeneration?(version: number): number | null;
  layoutHitGeometry?(version: number): number | null;
  layoutInsets?(id: number, version: number): number[] | null;
  layoutCaretLine?(
    id: number,
    offset: number,
    downstream: boolean,
    version: number
  ): number[] | null;
  layoutLineMove?(
    id: number,
    offset: number,
    forward: boolean,
    x: number,
    downstream: boolean,
    version: number
  ): number[] | null;
  layoutTextRects?(id: number, start: number, end: number, version: number): number[] | null;
  layoutCaretFromPoint?(
    x: number,
    y: number,
    scrollX: number,
    scrollY: number,
    designMode: boolean,
    version: number
  ): number[] | null;
  layoutControlCaret?(
    id: number,
    text: string,
    offset: number,
    multiline: boolean,
    version: number
  ): number[] | null;
  layoutControlOffset?(
    id: number,
    text: string,
    x: number,
    y: number,
    scrollX: number,
    scrollY: number,
    multiline: boolean,
    version: number
  ): number | null;
  styloTransform?(id: number, version: number, width: number, height: number): string | null;
}

const layoutOverride =
  process.env.NATIVE_DOM_LAYOUT === "1"
    ? true
    : process.env.NATIVE_DOM_LAYOUT === "0"
      ? false
      : null;

/** Whether native layout is on for the element's window. */
function layoutEnabled(element: Element): boolean {
  if (layoutOverride !== null) {
    return layoutOverride;
  }
  const document = element.ownerDocument as unknown as {
    _associatedWindow?: { _nativeLayout?: boolean };
    _withoutBrowsingContext?: boolean;
  } | null;
  // A document without a browsing context (DOMParser's) shares a window but isn't rendered.
  return (
    document?._associatedWindow?._nativeLayout === true && document._withoutBrowsingContext !== true
  );
}

/** An element's principal box: the border box relative to the initial containing block. */
export interface LayoutBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly borderLeft: number;
  readonly borderTop: number;
  readonly borderRight: number;
  readonly borderBottom: number;
  readonly paddingLeft: number;
  readonly paddingTop: number;
  readonly paddingRight: number;
  readonly paddingBottom: number;
  readonly scrollWidth: number;
  readonly scrollHeight: number;
  /** Whether the scroll origin is at the right or bottom edge (`direction: rtl`, `*-reverse`). */
  readonly scrollReversedX: boolean;
  readonly scrollReversedY: boolean;
  readonly fixed: boolean;
  /** The bounding box of the transformed border box: left, top, right, bottom. */
  readonly transformed: [number, number, number, number];
  readonly marginLeft: number;
  readonly marginTop: number;
  readonly marginRight: number;
  readonly marginBottom: number;
  /** An inline box: a span of line fragments, with no used width, height or margins. */
  readonly inline: boolean;
  /**
   * The effective `zoom` (the product of the element's and its ancestors' `zoom`). The
   * geometry above is in zoomed px; the CSSOM getters divide by it (`cssomPx`).
   */
  readonly zoom: number;
}

interface Native {
  binding: LayoutBinding;
  id: number;
  version: number;
}

/**
 * The layout binding of `element`'s document, after the flushes a layout read needs, or
 * null when native layout does not cover the element.
 */
function layoutBindingFor(element: Element): LayoutBinding | null {
  if (!layoutEnabled(element)) {
    return null;
  }
  // Text controls lay their current value out.
  if (styloDirtyControls.size > 0) {
    flushStyloControls();
  }
  // Styles for :focus and :focus-within, as computed-style reads do.
  element.ownerDocument?._syncSelectorFocusForStyle();
  const binding = styloBindingFor(element) as Partial<LayoutBinding> | null;
  if (!binding || typeof binding.layoutBox !== "function") {
    return null;
  }
  // Transitions and animations the read's style flush starts, start now.
  const document = element.ownerDocument;
  if (document !== null) {
    syncAnimationClockForFlush(document);
  }
  return binding as LayoutBinding;
}

function nativeFor(element: Element): Native | null {
  const binding = layoutBindingFor(element);
  if (!binding) {
    return null;
  }
  const document = element.ownerDocument as unknown as { _styleVersion(): number };
  return {
    binding,
    id: nodeIdOf(element),
    version: document._styleVersion()
  };
}

/**
 * The layout generation of `element`'s document: it stays the same while no box's geometry
 * can have changed, so geometry read at one generation still holds. `undefined` when native
 * layout does not cover the element.
 */
export function layoutGenerationOf(element: Element): number | undefined {
  const native = nativeFor(element);
  if (!native || typeof native.binding.layoutGeneration !== "function") {
    return undefined;
  }
  return native.binding.layoutGeneration(native.version) ?? undefined;
}

/**
 * A fingerprint of the geometry hit testing reads in `element`'s document (boxes' places,
 * sizes, transforms and clips, not `visibility` or `pointer-events`): it changes when a
 * change can move what is under a point. `undefined` when native layout does not cover
 * the element.
 */
export function hitGeometryOf(element: Element): number | undefined {
  const native = nativeFor(element);
  if (!native || typeof native.binding.layoutHitGeometry !== "function") {
    return undefined;
  }
  return native.binding.layoutHitGeometry(native.version) ?? undefined;
}

/** Whether the binding lays the document out (false: geometry stays stubbed). */
export function hasNativeLayout(element: Element): boolean {
  if (!layoutEnabled(element)) {
    return false;
  }
  const native = element.ownerDocument?._native as unknown as Partial<LayoutBinding> | undefined;
  return typeof native?.layoutBox === "function";
}

/**
 * The layout box of `element`: `undefined` when native layout does not cover it (the
 * caller falls back to the stubs), `null` when it generates no box.
 */
export function layoutBoxOf(element: Element): LayoutBox | null | undefined {
  const binding = layoutBindingFor(element);
  if (!binding) {
    // Detached elements have no box once layout is native.
    return hasNativeLayout(element) && !element.isConnected ? null : undefined;
  }
  // Boxes stay the same until the document mutates or the engine gets other inputs (see
  // renderInputs in rendering.ts), and scrolling and visibility checks read the same ones
  // many times in between. layoutBindingFor has pushed any changed sheets by now.
  const document = element.ownerDocument as unknown as LayoutDocument;
  const mutationVersion = document._mutationVersion();
  const inputs = renderInputsVersion();
  let cached = layoutBoxCache.get(element);
  if (
    cached !== undefined &&
    cached.document === document &&
    cached.binding === binding &&
    cached.mutationVersion === mutationVersion &&
    cached.inputs === inputs
  ) {
    return cached.box;
  }
  if (cached === undefined) {
    cached = { document, binding, mutationVersion, inputs, box: undefined, storage: null };
    layoutBoxCache.set(element, cached);
  } else {
    cached.document = document;
    cached.binding = binding;
    cached.mutationVersion = mutationVersion;
    cached.inputs = inputs;
  }
  cached.box = readLayoutBox(binding, document, nodeIdOf(element), cached);
  return cached.box;
}

interface LayoutDocument {
  _mutationVersion(): number;
  _styleVersion(): number;
}

interface LayoutBoxCacheEntry {
  document: object;
  binding: object;
  mutationVersion: number;
  inputs: number;
  box: LayoutBox | null | undefined;
  /** The element's box object, refilled in place when its geometry is read again. */
  storage: StoredLayoutBox | null;
}

const layoutBoxCache = new WeakMap<Element, LayoutBoxCacheEntry>();

/**
 * Each document's geometry buffer (`layoutGeometryBuffer`), which `layoutBoxInto` writes,
 * or null where the binding has none or external buffers are refused (Electron).
 */
const geometryBuffers = new WeakMap<object, Float64Array | null>();

function geometryBufferOf(binding: LayoutBinding): Float64Array | null {
  let buffer = geometryBuffers.get(binding);
  if (buffer === undefined) {
    buffer =
      typeof binding.layoutGeometryBuffer === "function" &&
      typeof binding.layoutBoxInto === "function"
        ? binding.layoutGeometryBuffer()
        : null;
    geometryBuffers.set(binding, buffer);
  }
  return buffer;
}

/**
 * Reads the element's box: one napi call that writes the values into the document's
 * geometry buffer and returns a number, so a read allocates nothing once the element has a
 * box object; without the buffer, from the array `layoutBox` returns.
 */
function readLayoutBox(
  binding: LayoutBinding,
  document: LayoutDocument,
  id: number,
  entry: LayoutBoxCacheEntry
): LayoutBox | null | undefined {
  const buffer = geometryBufferOf(binding);
  let values: ArrayLike<number>;
  if (buffer !== null) {
    const status = binding.layoutBoxInto!(id, document._styleVersion());
    if (status !== 1) {
      return status === 0 ? null : undefined;
    }
    values = buffer;
  } else {
    const array = binding.layoutBox(id, document._styleVersion());
    if (array === null) {
      return undefined;
    }
    if (array.length === 0) {
      return null;
    }
    values = array;
  }
  let box = entry.storage;
  if (box === null) {
    box = new StoredLayoutBox();
    entry.storage = box;
  }
  box._fill(values);
  return box;
}

// The values `layoutBox` and the geometry buffer give, in this order.
const LAYOUT_BOX_VALUES = 27;

/**
 * An element's box object, refilled in place: its values in one Float64Array, read through
 * accessors. An object with these fields boxes each fractional double (about 590 B on 64-bit
 * Node); the array costs about 400 B.
 */
class StoredLayoutBox implements LayoutBox {
  readonly #values = new Float64Array(LAYOUT_BOX_VALUES);

  _fill(values: ArrayLike<number>): void {
    const own = this.#values;
    for (let index = 0; index < LAYOUT_BOX_VALUES; index++) {
      own[index] = values[index];
    }
  }

  get x(): number {
    return this.#values[0];
  }
  get y(): number {
    return this.#values[1];
  }
  get width(): number {
    return this.#values[2];
  }
  get height(): number {
    return this.#values[3];
  }
  get borderLeft(): number {
    return this.#values[4];
  }
  get borderTop(): number {
    return this.#values[5];
  }
  get borderRight(): number {
    return this.#values[6];
  }
  get borderBottom(): number {
    return this.#values[7];
  }
  get paddingLeft(): number {
    return this.#values[8];
  }
  get paddingTop(): number {
    return this.#values[9];
  }
  get paddingRight(): number {
    return this.#values[10];
  }
  get paddingBottom(): number {
    return this.#values[11];
  }
  get scrollWidth(): number {
    return this.#values[12];
  }
  get scrollHeight(): number {
    return this.#values[13];
  }
  get fixed(): boolean {
    return this.#values[14] === 1;
  }
  get transformed(): [number, number, number, number] {
    const values = this.#values;
    return [values[15], values[16], values[17], values[18]];
  }
  get scrollReversedX(): boolean {
    return this.#values[19] === 1;
  }
  get scrollReversedY(): boolean {
    return this.#values[20] === 1;
  }
  get marginLeft(): number {
    return this.#values[21];
  }
  get marginTop(): number {
    return this.#values[22];
  }
  get marginRight(): number {
    return this.#values[23];
  }
  get marginBottom(): number {
    return this.#values[24];
  }
  get inline(): boolean {
    return this.#values[25] === 1;
  }
  get zoom(): number {
    return this.#values[26];
  }
}

const fixedLength = /^-?[\d.]+(?:e[+-]?\d+)?px$/;
// Chromium's `%.6g` writes an exponent below 1e-4 and from 1e6 up (`1.5e-05%`).
const fixedPercentage = /^-?[\d.]+(?:e[+-]?\d+)?%$/;

const usedValueProperties = new Set([
  "width",
  "height",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left"
]);

/**
 * getComputedStyle's resolved value of `property` when CSSOM makes it the used value: the
 * laid-out width, height, margins and padding of an element that generates a box other
 * than an inline box. Null to report the computed value instead.
 */
export function usedStyleValue(element: Element, property: string): string | null {
  const sheetless = sheetlessComputedValue(element, property);
  if (sheetless !== null) {
    return sheetless;
  }
  // Most reads (display, color, ...) never take a used value: one lookup answers them
  // instead of the checks below, one of which runs a regular expression.
  if (!usedValueCandidates.has(property)) {
    return null;
  }
  if (property === "transform") {
    return usedTransform(element);
  }
  if (insetProperties.has(property)) {
    return usedInset(element, property);
  }
  const shorthand = usedShorthands.get(property);
  if (shorthand) {
    return usedShorthand(element, shorthand);
  }
  if (property === "transform-origin" || property === "perspective-origin") {
    return usedOrigin(element, property);
  }
  const logical = logicalBoxProperty(property);
  if (logical) {
    return hasNativeLayout(element)
      ? usedStyleValue(element, physicalBoxProperty(element, logical))
      : null;
  }
  if (!usedValueProperties.has(property) || !hasNativeLayout(element)) {
    return null;
  }
  // Chromium reports a margin or padding that is a fixed length as its computed value,
  // not rounded to layout units: only percentages, calc() and auto margins resolve
  // against layout. Width and height always report the laid-out size.
  if (
    (property.startsWith("margin") || property.startsWith("padding")) &&
    fixedLength.test(computedStyleFor(element).getPropertyValue(property))
  ) {
    return null;
  }
  const box = layoutBoxOf(element);
  if (!box || box.inline) {
    return null;
  }
  let value: number;
  switch (property) {
    case "width":
      value =
        computedStyleFor(element).getPropertyValue("box-sizing") === "border-box"
          ? box.width
          : box.width - box.borderLeft - box.borderRight - box.paddingLeft - box.paddingRight;
      break;
    case "height":
      value =
        computedStyleFor(element).getPropertyValue("box-sizing") === "border-box"
          ? box.height
          : box.height - box.borderTop - box.borderBottom - box.paddingTop - box.paddingBottom;
      break;
    case "margin-top":
      value = box.marginTop;
      break;
    case "margin-right":
      value = box.marginRight;
      break;
    case "margin-bottom":
      value = box.marginBottom;
      break;
    case "margin-left":
      value = box.marginLeft;
      break;
    case "padding-top":
      value = box.paddingTop;
      break;
    case "padding-right":
      value = box.paddingRight;
      break;
    case "padding-bottom":
      value = box.paddingBottom;
      break;
    default:
      value = box.paddingLeft;
  }
  // Chromium's ZoomAdjustedPixelValue: the layout-unit value divided by the effective zoom.
  const units = layoutUnits(property.startsWith("margin") ? value : Math.max(value, 0));
  return `${cssNumber(box.zoom === 1 ? units : units / box.zoom)}px`;
}

// The shorthands whose resolved value CSSOM serializes from their longhands' resolved
// values, which layout gives for margins, padding and insets: the longhands in the
// shorthand's order.
const usedShorthands = new Map<string, readonly string[]>([
  ["margin", ["margin-top", "margin-right", "margin-bottom", "margin-left"]],
  ["padding", ["padding-top", "padding-right", "padding-bottom", "padding-left"]],
  ["inset", ["top", "right", "bottom", "left"]],
  ["margin-inline", ["margin-inline-start", "margin-inline-end"]],
  ["margin-block", ["margin-block-start", "margin-block-end"]],
  ["padding-inline", ["padding-inline-start", "padding-inline-end"]],
  ["padding-block", ["padding-block-start", "padding-block-end"]],
  ["inset-inline", ["inset-inline-start", "inset-inline-end"]],
  ["inset-block", ["inset-block-start", "inset-block-end"]]
]);

/**
 * A margin, padding or inset shorthand's resolved value from its longhands', in the
 * shortest form (`1px 2px` for four sides that pair up). Null when no longhand has a used
 * value, to report the computed value.
 */
function usedShorthand(element: Element, longhands: readonly string[]): string | null {
  if (!hasNativeLayout(element)) {
    return null;
  }
  let used = false;
  const values = longhands.map((longhand) => {
    const value = usedStyleValue(element, longhand);
    if (value === null) {
      return computedStyleFor(element).getPropertyValue(longhand);
    }
    used = true;
    return value;
  });
  if (!used) {
    return null;
  }
  if (values.length === 2) {
    return values[0] === values[1] ? values[0]! : values.join(" ");
  }
  const [top, right, bottom, left] = values;
  if (left !== right) {
    return values.join(" ");
  }
  if (bottom !== top) {
    return `${top} ${right} ${bottom}`;
  }
  return right === top ? top! : `${top} ${right}`;
}

const logicalBoxSide = /^(margin|padding)-(inline|block)-(start|end)$/;

/** The parts of a logical margin, padding or size property, or null for another. */
function logicalBoxProperty(
  property: string
): { prefix: string; axis: "inline" | "block"; end: boolean } | null {
  if (property === "inline-size" || property === "block-size") {
    return { prefix: "", axis: property === "inline-size" ? "inline" : "block", end: false };
  }
  const match = logicalBoxSide.exec(property);
  return match
    ? { prefix: match[1]!, axis: match[2] as "inline" | "block", end: match[3] === "end" }
    : null;
}

/** The physical property a logical one (`logicalBoxProperty`) maps to for `element`. */
function physicalBoxProperty(
  element: Element,
  logical: { prefix: string; axis: "inline" | "block"; end: boolean }
): string {
  const side = logicalSide(element, logical.axis, logical.end);
  if (logical.prefix === "") {
    // A size: the inline axis is horizontal unless the writing mode is vertical.
    return side < 2 ? "width" : "height";
  }
  return `${logical.prefix}-${physicalInsets[side]}`;
}

/**
 * The resolved `transform-origin` or `perspective-origin` of an element with a box:
 * Chromium resolves percentages against the border box and reports pixels, with the z
 * offset only when it isn't zero. Null without layout, for an inline box or an SVG
 * element, or for a value with calc(), to report the computed value.
 */
function usedOrigin(element: Element, property: string): string | null {
  if (!hasNativeLayout(element) || element.namespaceURI !== "http://www.w3.org/1999/xhtml") {
    return null;
  }
  const box = layoutBoxOf(element);
  if (!box || box.inline) {
    return null;
  }
  const parts = computedStyleFor(element).getPropertyValue(property).split(" ");
  const resolve = (part: string | undefined, size: number): string | null => {
    if (part === undefined) {
      return null;
    }
    if (fixedPercentage.test(part)) {
      const number = Number.parseFloat(part);
      return `${cssNumber(((number / 100) * size) / box.zoom)}px`;
    }
    return fixedLength.test(part) ? part : null;
  };
  // Chromium's reference box is in 1/64 px layout units.
  const x = resolve(parts[0], layoutUnits(box.width));
  const y = resolve(parts[1], layoutUnits(box.height));
  if (x === null || y === null || parts.length > 3) {
    return null;
  }
  const z = parts[2];
  return z === undefined || z === "0px" ? `${x} ${y}` : `${x} ${y} ${z}`;
}

const physicalInsets = ["left", "right", "top", "bottom"];
const insetProperties = new Set([
  ...physicalInsets,
  "inset-inline-start",
  "inset-inline-end",
  "inset-block-start",
  "inset-block-end"
]);

// Every property usedStyleValue may answer: the ones its checks name, and the logical
// margins and paddings logicalBoxProperty matches.
const usedValueCandidates = new Set([
  "transform",
  "transform-origin",
  "perspective-origin",
  "inline-size",
  "block-size",
  ...insetProperties,
  ...usedShorthands.keys(),
  ...usedValueProperties,
  ...["margin", "padding"].flatMap((prefix) =>
    ["inline", "block"].flatMap((axis) =>
      ["start", "end"].map((side) => `${prefix}-${axis}-${side}`)
    )
  )
]);

/**
 * The physical side (0 left, 1 right, 2 top, 3 bottom) an inset property (one of
 * `insetProperties`) maps to: logical insets map through the element's writing mode and
 * direction, as Chromium resolves them.
 */
function insetSide(element: Element, property: string): number {
  const physical = physicalInsets.indexOf(property);
  if (physical !== -1) {
    return physical;
  }
  switch (property) {
    case "inset-inline-start":
      return logicalSide(element, "inline", false);
    case "inset-inline-end":
      return logicalSide(element, "inline", true);
    case "inset-block-start":
      return logicalSide(element, "block", false);
    default:
      return logicalSide(element, "block", true);
  }
}

/**
 * The physical side (0 left, 1 right, 2 top, 3 bottom) of the start or end of the inline
 * or block axis, through the element's writing mode and direction, as Chromium maps
 * logical properties.
 */
function logicalSide(element: Element, axis: "inline" | "block", end: boolean): number {
  const style = computedStyleFor(element);
  const mode = style.getPropertyValue("writing-mode");
  const rtl = style.getPropertyValue("direction") === "rtl";
  const vertical = mode.startsWith("vertical") || mode.startsWith("sideways");
  // [inline-start, inline-end] and [block-start, block-end] as physical sides.
  const sides =
    axis === "inline"
      ? vertical
        ? rtl
          ? [3, 2]
          : [2, 3]
        : rtl
          ? [1, 0]
          : [0, 1]
      : !vertical
        ? [2, 3]
        : mode.endsWith("-lr")
          ? [0, 1]
          : [1, 0];
  return sides[end ? 1 : 0]!;
}

/**
 * The resolved value of an inset property (`insetProperties`) of a positioned element with
 * layout: percentages resolve against its containing block, and `auto` reports its
 * laid-out position (see the binding's `layoutInsets`). Null for a static element, one
 * without a box, or without layout, to report the computed value instead.
 */
function usedInset(element: Element, property: string): string | null {
  // A static element reports its computed insets: no need to lay out.
  if (
    !hasNativeLayout(element) ||
    computedStyleFor(element).getPropertyValue("position") === "static"
  ) {
    return null;
  }
  const native = nativeFor(element);
  const values = native?.binding.layoutInsets?.(native.id, native.version);
  if (!values || values.length === 0) {
    return null;
  }
  // The binding already truncated to layout units what Chromium truncates, and unzoomed.
  const value = values[insetSide(element, property)];
  return Number.isNaN(value) ? "auto" : `${cssNumber(value)}px`;
}

/**
 * The resolved `transform` with layout: Chromium resolves its percentages against the
 * border box, reports `none` for an element without a box, and zero for percentages on
 * an inline box (transforms don't apply to one). Inside SVG, see `svgTransform`. Null
 * without layout or for a detached element, to report the computed value instead.
 */
function usedTransform(element: Element): string | null {
  if (!element.isConnected) {
    return null;
  }
  if (element.namespaceURI === SVG_NAMESPACE) {
    return svgTransform(element);
  }
  if (!hasNativeLayout(element) || element.namespaceURI !== "http://www.w3.org/1999/xhtml") {
    return null;
  }
  const native = nativeFor(element);
  if (!native?.binding.styloTransform) {
    return null;
  }
  const box = layoutBoxOf(element);
  if (box === undefined) {
    return null;
  }
  if (box === null) {
    return "none";
  }
  if (box.inline) {
    return native.binding.styloTransform(native.id, native.version, 0, 0);
  }
  // Chromium's reference box is in 1/64 px layout units.
  const units = (value: number) => Math.trunc(value * 64 + 1e-3) / 64;
  return native.binding.styloTransform(
    native.id,
    native.version,
    units(box.width),
    units(box.height)
  );
}

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/**
 * The resolved `transform` of an element inside an `<svg>`: an SVG element has no CSS
 * box, so Chromium resolves percentages against the view box of its nearest viewport
 * (`transform-box: view-box`, the initial value; see `svgViewBox`), and reports `none`
 * when it isn't rendered (`display: none` on it or an ancestor). Null for the outermost
 * `<svg>` (it has a CSS box, but its reference box isn't modeled) and when the view box
 * is unknown, to report the computed value instead.
 */
function svgTransform(element: Element): string | null {
  const viewport = nearestViewport(element);
  if (!viewport) {
    return null;
  }
  // The view box needs no layout: use the Stylo binding when layout is off.
  const binding = styloBindingFor(element) as Partial<LayoutBinding> | null;
  if (!binding?.styloTransform) {
    return null;
  }
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (computedStyleFor(node).getPropertyValue("display") === "none") {
      return "none";
    }
  }
  const size = svgViewBox(viewport);
  if (!size) {
    return null;
  }
  const id = nodeIdOf(element);
  const version = (element.ownerDocument as unknown as { _styleVersion(): number })._styleVersion();
  return binding.styloTransform(id, version, size[0], size[1]);
}

/** The `<svg>` that establishes the viewport of an element inside SVG, or null. */
function nearestViewport(element: Element): Element | null {
  let viewport = element.parentElement;
  while (viewport && viewport.namespaceURI === SVG_NAMESPACE && viewport.localName !== "svg") {
    viewport = viewport.parentElement;
  }
  return viewport?.namespaceURI === SVG_NAMESPACE ? viewport : null;
}

/**
 * The view box size of an `<svg>` viewport, in its user units: its valid `viewBox`, else
 * its width and height. A nested `<svg>` resolves those attributes (100% when absent)
 * against its own viewport; the outermost one takes its laid-out size, or without
 * layout its width and height attributes when both are absolute. Null when unknown.
 */
function svgViewBox(svg: Element): [number, number] | null {
  const viewBox = getAttributeOf(svg, "viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (
    viewBox?.length === 4 &&
    viewBox.every(Number.isFinite) &&
    viewBox[2] >= 0 &&
    viewBox[3] >= 0
  ) {
    return [viewBox[2], viewBox[3]];
  }
  const outer = nearestViewport(svg);
  if (!outer && hasNativeLayout(svg)) {
    const box = layoutBoxOf(svg);
    return box ? [box.width, box.height] : null;
  }
  const reference = outer ? svgViewBox(outer) : null;
  const length = (name: string, axis: 0 | 1) => {
    const value = (getAttributeOf(svg, name) ?? "100%").trim();
    if (value.endsWith("%")) {
      return reference ? (reference[axis] * Number(value.slice(0, -1))) / 100 : NaN;
    }
    return Number(value.endsWith("px") ? value.slice(0, -2) : value);
  };
  const size: [number, number] = [length("width", 0), length("height", 1)];
  return size.every((value) => Number.isFinite(value) && value >= 0) ? size : null;
}

/** A float px value truncated to Chromium's 1/64 px layout units (allowing for float error). */
function layoutUnits(value: number): number {
  return Math.trunc(value * 64 + Math.sign(value) * 1e-3) / 64;
}

/** A number as Chromium serializes a CSS value: `%.6g`, six significant digits, ties to even. */
function cssNumber(value: number): string {
  if (value === 0) {
    return "0";
  }
  const scale = 10 ** (5 - Math.floor(Math.log10(Math.abs(value))));
  const scaled = value * scale;
  const rounded =
    (Math.abs(scaled % 1) === 0.5 ? 2 * Math.round(scaled / 2) : Math.round(scaled)) / scale;
  // `%.6g` writes an exponent below 1e-4 and from 1e6 up, with at least two digits
  // (`3e-05`); `String` only below 1e-6 and from 1e21 up.
  const magnitude = Math.abs(rounded);
  if (magnitude >= 1e-4 && magnitude < 1e6) {
    return String(rounded);
  }
  const [mantissa, power] = rounded.toExponential().split("e");
  return `${mantissa}e${power[0]}${power.slice(1).padStart(2, "0")}`;
}

/** The border boxes of `element`'s fragments, `[left, top, right, bottom, ...]`. */
export function layoutFragmentsOf(element: Element): number[] | undefined {
  const native = nativeFor(element);
  if (!native) {
    return hasNativeLayout(element) && !element.isConnected ? [] : undefined;
  }
  return native.binding.layoutFragments(native.id, native.version) ?? undefined;
}

// The layout binding of the document with `node`, for a caret query on it.
function caretNative(node: Node): { native: Native; id: number } | null {
  const root = node.ownerDocument?.documentElement;
  const native = root ? nativeFor(root) : null;
  if (!native || typeof native.binding.layoutLineMove !== "function") {
    return null;
  }
  return { native, id: nodeIdOf(node) };
}

/**
 * Where the caret at (`node`, `offset`) is on its laid-out line: its x and whether it is the
 * line's first caret position. Undefined without native layout or when it is on no line.
 * `downstream` puts a caret before a space hanging at a line's end on the next line.
 */
export function caretLineOf(
  node: Node,
  offset: number,
  downstream: boolean
): { x: number; lineStart: boolean } | undefined {
  const caret = caretNative(node);
  if (!caret) {
    return undefined;
  }
  const { native, id } = caret;
  const line = native.binding.layoutCaretLine!(id, offset, downstream, native.version);
  return line && line.length === 2 ? { x: line[0], lineStart: line[1] === 1 } : undefined;
}

/**
 * Where the caret at (`node`, `offset`) moves on the next (`forward`) or previous laid-out
 * line, nearest `x` (null: its own x): the native id of the node and the offset, or node 0
 * when it is on the last (first) line, with the x used, and the end (start) of the caret's
 * own line (edge node 0 when it has none). Undefined without native layout or when the
 * caret is on no line.
 */
export function lineMoveOf(
  node: Node,
  offset: number,
  forward: boolean,
  x: number | null,
  downstream: boolean
): { node: number; offset: number; x: number; edgeNode: number; edgeOffset: number } | undefined {
  const caret = caretNative(node);
  if (!caret) {
    return undefined;
  }
  const { native, id } = caret;
  const moved = native.binding.layoutLineMove!(
    id,
    offset,
    forward,
    x ?? Number.NaN,
    downstream,
    native.version
  );
  return moved && moved.length === 5
    ? {
        node: moved[0],
        offset: moved[1],
        x: moved[2],
        edgeNode: moved[3],
        edgeOffset: moved[4]
      }
    : undefined;
}

/** Whether `node`'s document has native layout, for range geometry. */
export function hasRangeLayout(node: Node): boolean {
  return typeof caretNative(node)?.native.binding.layoutTextRects === "function";
}

/**
 * The client rects of text node `node`'s characters from UTF-16 offset `start` to `end` (a
 * caret's zero-width rect when equal), as `[left, top, right, bottom, ...]`. Undefined
 * without native layout; empty when the text is on no laid-out line.
 */
export function textRectsOf(node: Node, start: number, end: number): number[] | undefined {
  const caret = caretNative(node);
  const binding = caret?.native.binding;
  if (!caret || typeof binding?.layoutTextRects !== "function") {
    return undefined;
  }
  const { native, id } = caret;
  const rects = binding.layoutTextRects(id, start, end, native.version);
  if (!rects || rects.length === 0) {
    return [];
  }
  // Text in a fixed subtree doesn't move with the document's scroll.
  const root = node.ownerDocument!.documentElement!;
  const [dx, dy] = rects[0] === 1 ? [0, 0] : [root.scrollLeft, root.scrollTop];
  const out: number[] = [];
  for (let i = 1; i + 3 < rects.length; i += 4) {
    out.push(rects[i] - dx, rects[i + 1] - dy, rects[i + 2] - dx, rects[i + 3] - dy);
  }
  return out;
}

/**
 * The caret position under client point (`x`, `y`) in `document`, as native ids: the node,
 * the offset and the element hit. Null for a point outside the viewport or over nothing;
 * undefined without native layout.
 */
export function caretFromPoint(
  document: { documentElement: Element | null },
  x: number,
  y: number,
  designMode: boolean
): { node: number; offset: number; hit: number } | null | undefined {
  const root = document.documentElement;
  const native = root ? nativeFor(root) : null;
  if (!root || !native || typeof native.binding.layoutCaretFromPoint !== "function") {
    return undefined;
  }
  const viewport = viewportSize(root);
  if (!(x >= 0 && y >= 0 && x < viewport.width && y < viewport.height)) {
    return null;
  }
  const found = native.binding.layoutCaretFromPoint(
    x,
    y,
    root.scrollLeft,
    root.scrollTop,
    designMode,
    native.version
  );
  return found && found.length === 3 ? { node: found[0], offset: found[1], hit: found[2] } : null;
}

/**
 * The offset in `text` (what text control `control` shows) nearest client point (`x`, `y`),
 * measured in the control's font; undefined without native layout or a box.
 */
export function controlOffsetAt(
  control: Element,
  text: string,
  x: number,
  y: number,
  multiline: boolean
): number | undefined {
  const native = nativeFor(control);
  const root = control.ownerDocument?.documentElement;
  if (!native || !root || typeof native.binding.layoutControlOffset !== "function") {
    return undefined;
  }
  // Points in the control's scrolled text.
  const offset = native.binding.layoutControlOffset(
    native.id,
    text,
    x + control.scrollLeft,
    y + control.scrollTop,
    root.scrollLeft,
    root.scrollTop,
    multiline,
    native.version
  );
  return offset === null || offset < 0 ? undefined : offset;
}

/**
 * The client rect of the caret at `offset` in `text` (what text control `control` shows), as
 * `[left, top, right, bottom]`; undefined without native layout or a box.
 */
export function controlCaretRect(
  control: Element,
  text: string,
  offset: number,
  multiline: boolean
): number[] | undefined {
  const native = nativeFor(control);
  const root = control.ownerDocument?.documentElement;
  const binding = native?.binding;
  if (!native || !root || typeof binding?.layoutControlCaret !== "function") {
    return undefined;
  }
  const rect = binding.layoutControlCaret(native.id, text, offset, multiline, native.version);
  if (!rect || rect.length !== 5) {
    return undefined;
  }
  const dx = control.scrollLeft + (rect[0] === 1 ? 0 : root.scrollLeft);
  const dy = control.scrollTop + (rect[0] === 1 ? 0 : root.scrollTop);
  return [rect[1] - dx, rect[2] - dy, rect[3] - dx, rect[4] - dy];
}

/** The document's scrollable overflow size, or undefined without native layout. */
function documentScrollSize(element: Element): [number, number] | undefined {
  const native = nativeFor(element);
  if (!native) {
    return undefined;
  }
  const size = native.binding.layoutDocumentSize(native.version);
  return size.length === 2 ? [size[0], size[1]] : undefined;
}

/**
 * A whole-pixel CSSOM value (clientWidth, offsetLeft, scrollWidth, ...) from a layout value
 * in zoomed px, as Chromium's `AdjustForAbsoluteZoom::AdjustLayoutUnit(...).Round()`:
 * divided by the element's effective zoom, truncated to 1/64 px layout units, then rounded.
 * Chromium 158 doesn't pixel-snap these sizes to the box's position.
 */
export function cssomPx(value: number, box: LayoutBox): number {
  return Math.round(box.zoom === 1 ? value : layoutUnits(value / box.zoom));
}

/** clientWidth or clientHeight: the viewport's for the root element (see `cssomPx`). */
export function cssomClientSize(
  element: Element,
  box: LayoutBox | null,
  axis: "width" | "height"
): number {
  if (!box) {
    return 0;
  }
  if (element === element.ownerDocument?.documentElement) {
    return viewportSize(element)[axis];
  }
  if (isInlineBox(element)) {
    return 0;
  }
  // Floored at 0, as Chromium's `LayoutBox::ClientWidth` (`ClampNegativeToZero`): a
  // fixed-layout table cell can be narrower than its borders.
  return cssomPx(
    Math.max(
      0,
      axis === "width"
        ? box.width - box.borderLeft - box.borderRight
        : box.height - box.borderTop - box.borderBottom
    ),
    box
  );
}

/**
 * scrollWidth or scrollHeight: the document's for the root element, which Chromium divides
 * by the page zoom only (1 here), not the root's own zoom (see `cssomPx`).
 */
export function cssomScrollSize(
  element: Element,
  box: LayoutBox | null,
  axis: "width" | "height"
): number {
  if (!box) {
    return 0;
  }
  if (element === element.ownerDocument?.documentElement) {
    const size = documentScrollSize(element);
    return size ? Math.round(axis === "width" ? size[0] : size[1]) : 0;
  }
  if (isInlineBox(element)) {
    return 0;
  }
  return cssomPx(axis === "width" ? box.scrollWidth : box.scrollHeight, box);
}

/** Chromium's pixel snapping of a size at an offset: round both edges. */
function snapSize(size: number, offset: number): number {
  return Math.round(offset + size) - Math.round(offset);
}

/**
 * The document scroll offset to subtract from a box's layout rect, which already
 * reflects the scroll offsets of the element scroll containers around it. Boxes in
 * fixed subtrees do not move when the document scrolls.
 */
export function ancestorScrollOffset(element: Element, box: LayoutBox): { x: number; y: number } {
  const root = element.ownerDocument?.documentElement ?? null;
  if (box.fixed || !root) {
    return { x: 0, y: 0 };
  }
  return { x: root.scrollLeft, y: root.scrollTop };
}

/** Tells native layout an element's scroll offset (the root's is the window's). */
export function pushScrollOffset(element: Element, x: number, y: number): void {
  if (!hasNativeLayout(element)) {
    return;
  }
  const native = element.ownerDocument?._native as unknown as LayoutBinding;
  // The document's scroll offset stays out of layout's transforms (client rects subtract
  // it here), but sticky boxes against the viewport follow it.
  bumpRenderInputs();
  if (element === element.ownerDocument?.documentElement) {
    native.layoutSetViewportScroll?.(x, y);
    return;
  }
  native.layoutSetScroll(nodeIdOf(element), x, y);
}

/** Node ids under a client point, topmost first; undefined without native layout. */
export function layoutHitTest(
  document: { documentElement: Element | null; defaultView: unknown },
  x: number,
  y: number,
  all: boolean
): number[] | undefined {
  const root = document.documentElement;
  if (!root) {
    return undefined;
  }
  const native = nativeFor(root);
  if (!native) {
    return undefined;
  }
  // The coordinates are WebIDL doubles: missing, NaN or infinite ones throw (Chromium).
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new TypeError(
      "Failed to execute 'elementFromPoint' on 'Document': The provided double value is non-finite."
    );
  }
  const viewport = viewportSize(root);
  if (!(x >= 0 && y >= 0 && x < viewport.width && y < viewport.height)) {
    return [];
  }
  const ids =
    native.binding.layoutHitTest(x, y, root.scrollLeft, root.scrollTop, all, native.version) ?? [];
  // The root element is under every point of the viewport.
  if (all ? !ids.includes(native.id) : ids.length === 0) {
    ids.push(native.id);
  }
  return ids;
}

type ComputedValues = {
  display: string;
  _propertyValue(property: string): string;
  _styloPrefetch?(list: string, properties: readonly string[]): void;
  _styloContainsAbsolutes?(): boolean | undefined;
};

// The properties that make a box a containing block for absolutely positioned boxes.
const containingBlockProperties = [
  "transform",
  "translate",
  "rotate",
  "scale",
  "perspective",
  "filter",
  "backdrop-filter",
  "transform-style",
  "container-type",
  "content-visibility",
  "contain",
  "will-change"
] as const;
const containingBlockPropertyList = containingBlockProperties.join(" ");

// containsAbsolutes by computed style: a style object is computed once and never changes
// (a restyle makes a new one), so offsetParent's walk reads each ancestor's properties once.
const containsAbsolutesCache = new WeakMap<object, boolean>();

/**
 * Whether a box with this computed style is a containing block for absolutely positioned
 * descendants without being positioned: a transform, perspective, filter or paint or layout
 * containment (or `will-change` naming one of them), as Chromium's
 * `CanContainAbsolutePositionObjects`. None of these apply to a non-replaced inline box.
 */
function containsAbsolutes(style: ComputedValues, element: Element): boolean {
  let contains = containsAbsolutesCache.get(style);
  if (contains === undefined) {
    contains = readContainsAbsolutes(style, element);
    containsAbsolutesCache.set(style, contains);
  }
  return contains;
}

function readContainsAbsolutes(style: ComputedValues, element: Element): boolean {
  if (style.display === "inline" && !replacedNames.has(element.localName)) {
    return false;
  }
  // Stylo answers from the typed values, without serializing any.
  const native = style._styloContainsAbsolutes?.();
  if (native !== undefined) {
    return native;
  }
  // One native call for all of them, instead of one each.
  style._styloPrefetch?.(containingBlockPropertyList, containingBlockProperties);
  const value = (name: string) => style._propertyValue(name);
  const set = (name: string, unset: string) => {
    const current = value(name);
    return current !== "" && current !== unset;
  };
  if (
    set("transform", "none") ||
    set("translate", "none") ||
    set("rotate", "none") ||
    set("scale", "none") ||
    set("perspective", "none") ||
    set("filter", "none") ||
    set("backdrop-filter", "none") ||
    value("transform-style") === "preserve-3d" ||
    set("container-type", "normal") ||
    set("content-visibility", "visible")
  ) {
    return true;
  }
  const contain = value("contain");
  if (contain !== "" && contain !== "none" && /paint|layout|strict|content/.test(contain)) {
    return true;
  }
  const willChange = value("will-change");
  return (
    willChange !== "" &&
    willChange !== "auto" &&
    /\b(?:transform|translate|rotate|scale|perspective|filter|backdrop-filter|contain)\b/.test(
      willChange
    )
  );
}

const replacedNames = new Set([
  "img",
  "svg",
  "canvas",
  "video",
  "iframe",
  "embed",
  "object",
  "input",
  "select",
  "textarea",
  "button"
]);

// Input types that don't edit text; any other value (or none) is a text field: text,
// search, url, tel, email, password, number, or an unknown type (the text state).
const nonTextInputTypes = new Set([
  "hidden",
  "checkbox",
  "radio",
  "file",
  "submit",
  "image",
  "reset",
  "button",
  "range",
  "color",
  "date",
  "month",
  "week",
  "time",
  "datetime-local"
]);

/** Whether `element` is an `<input>` that edits a single line of text. */
function isTextField(element: Element): boolean {
  return (
    element.localName === "input" &&
    element.namespaceURI === "http://www.w3.org/1999/xhtml" &&
    !nonTextInputTypes.has((getAttributeOf(element, "type") ?? "text").toLowerCase())
  );
}

/** Whether `element` is a non-replaced inline box, whose client and scroll sizes are 0. */
export function isInlineBox(element: Element): boolean {
  return !replacedNames.has(element.localName) && computedStyleFor(element).display === "inline";
}

function viewportSize(element: Element): { width: number; height: number } {
  const view = element.ownerDocument?.defaultView as
    | { _viewportWidth?: number; _viewportHeight?: number }
    | null
    | undefined;
  return { width: view?._viewportWidth ?? 1024, height: view?._viewportHeight ?? 768 };
}

export function layoutClientSize(
  element: Element,
  box: LayoutBox | null,
  axis: "width" | "height"
): number {
  if (!box) {
    return 0;
  }
  if (element === element.ownerDocument?.documentElement) {
    return viewportSize(element)[axis];
  }
  if (isInlineBox(element)) {
    return 0;
  }
  return axis === "width"
    ? snapSize(box.width - box.borderLeft - box.borderRight, box.x + box.borderLeft)
    : snapSize(box.height - box.borderTop - box.borderBottom, box.y + box.borderTop);
}

function layoutScrollSize(
  element: Element,
  box: LayoutBox | null,
  axis: "width" | "height"
): number {
  if (!box) {
    return 0;
  }
  if (element === element.ownerDocument?.documentElement) {
    const size = documentScrollSize(element);
    return size ? Math.round(axis === "width" ? size[0] : size[1]) : 0;
  }
  if (isInlineBox(element)) {
    return 0;
  }
  return axis === "width"
    ? snapSize(box.scrollWidth, box.x + box.borderLeft)
    : snapSize(box.scrollHeight, box.y + box.borderTop);
}

/**
 * Clamps a scroll offset as Chromium does: to 0 for boxes that do not scroll, and to whole
 * CSS pixels at any devicePixelRatio, rounding halves away from zero.
 */
export function clampScroll(element: Element, value: number, axis: "width" | "height"): number {
  if (!hasNativeLayout(element)) {
    return value;
  }
  const clamped = clampScrollRange(element, value, axis);
  return Math.sign(clamped) * Math.round(Math.abs(clamped)) || 0;
}

function clampScrollRange(element: Element, value: number, axis: "width" | "height"): number {
  const box = layoutBoxOf(element);
  if (box === undefined) {
    return value;
  }
  if (box === null) {
    return 0;
  }
  const document = element.ownerDocument;
  if (element === document?.documentElement) {
    const size = documentScrollSize(element);
    const viewport = viewportSize(element);
    const max = size
      ? axis === "width"
        ? size[0] - viewport.width
        : size[1] - viewport.height
      : 0;
    return Math.min(Math.max(value, 0), Math.max(max, 0));
  }
  const overflow = computedStyleFor(element).getPropertyValue(
    axis === "width" ? "overflow-x" : "overflow-y"
  );
  // A single-line text field scrolls its value horizontally: Chromium's scrollLeft on the
  // input is its inner editor's, which clips and scrolls whatever the input's overflow.
  const textField = axis === "width" && isTextField(element);
  if (!textField && (!overflow || overflow === "visible" || overflow === "clip")) {
    return 0;
  }
  const max = Math.max(
    layoutScrollSize(element, box, axis) - layoutClientSize(element, box, axis),
    0
  );
  // With the scroll origin at the end edge, offsets run from minus the overflow to 0.
  if (axis === "width" ? box.scrollReversedX : box.scrollReversedY) {
    return Math.min(Math.max(value, -max), 0);
  }
  return Math.min(Math.max(value, 0), max);
}

/** The element's parent, or its host when the parent is a shadow root. */
export function composedParent(element: Element): Element | null {
  const parent = element.parentNode as (Node & { host?: Element }) | null;
  if (!parent) {
    return null;
  }
  if (parent.nodeType === 11) {
    return parent.host ?? null;
  }
  return parent.nodeType === 1 ? (parent as unknown as Element) : null;
}

/**
 * offsetParent (CSSOM View): the nearest flat tree ancestor that is positioned or otherwise
 * contains absolutely positioned boxes, the body, or for a static element a table or cell.
 * Ancestors without a box (`display: contents`) are passed over, and so are ancestors in
 * shadow trees the element isn't in, open or closed, as Chromium 158 does. So the walk goes
 * from a slotted element straight to its host, and from a shadow tree out to the host.
 * (Chromium also returns null when a passed-over shadow tree has a fixed ancestor, which this
 * walk doesn't visit.)
 */
export function layoutOffsetParent(element: Element): Element | null {
  const box = layoutBoxOf(element);
  if (!box) {
    return null;
  }
  const document = element.ownerDocument;
  if (element === document?.documentElement || element === document?.body) {
    return null;
  }
  const own = computedStyleFor(element).position || "static";
  if (own === "fixed") {
    return null;
  }
  for (let ancestor = composedParent(element); ancestor; ancestor = composedParent(ancestor)) {
    const style = computedStyleFor(ancestor);
    const position = style.position || "static";
    if (style.display === "contents") {
      continue;
    }
    if (position !== "static" || containsAbsolutes(style as unknown as ComputedValues, ancestor)) {
      return ancestor;
    }
    const name = ancestor.localName;
    if (name === "body") {
      return ancestor;
    }
    if (own === "static" && (name === "td" || name === "th" || name === "table")) {
      return ancestor;
    }
  }
  return null;
}

/**
 * offsetLeft or offsetTop, in the element's own CSS px (see `cssomPx`): 0 for the body;
 * from the offsetParent's padding edge, or from its border edge when it is the body (which
 * Chromium measures from wherever it is positioned); from the document origin when the
 * offsetParent is null or a static body.
 */
export function layoutOffset(element: Element, axis: "x" | "y"): number {
  const box = layoutBoxOf(element);
  if (!box || element === element.ownerDocument?.body) {
    return 0;
  }
  const parent = layoutOffsetParent(element);
  if (!parent) {
    return cssomPx(box[axis], box);
  }
  const body = parent === element.ownerDocument?.body;
  if (body && (computedStyleFor(parent).position || "static") === "static") {
    return cssomPx(box[axis], box);
  }
  const parentBox = layoutBoxOf(parent);
  if (!parentBox) {
    return cssomPx(box[axis], box);
  }
  const origin = body
    ? parentBox[axis]
    : axis === "x"
      ? parentBox.x + parentBox.borderLeft
      : parentBox.y + parentBox.borderTop;
  return cssomPx(box[axis] - origin, box);
}

// Client rects of elements inside an <svg> come from svg/geometry.ts, which imports this
// module, so it installs its function here when it loads instead of being imported.
let svgClientRect: (
  element: Element
) => { minX: number; minY: number; maxX: number; maxY: number } | null = () => null;

/** Installs SVG geometry's client rect function (see svg/geometry.ts). */
export function setSvgClientRect(clientRect: typeof svgClientRect): void {
  svgClientRect = clientRect;
}

/**
 * An element's border box in client coordinates, from layout itself: what
 * getBoundingClientRect returns, without going through methods a page can replace. Null when
 * native layout does not cover the element or it has no box.
 */
export function layoutClientRect(
  element: Element
): { left: number; top: number; right: number; bottom: number } | null {
  const box = layoutBoxOf(element);
  if (!box) {
    // Elements inside an <svg> take their rects from SVG geometry.
    const svg = box === null ? svgClientRect(element) : null;
    return svg ? { left: svg.minX, top: svg.minY, right: svg.maxX, bottom: svg.maxY } : null;
  }
  const scroll = ancestorScrollOffset(element, box);
  const [left, top, right, bottom] = box.transformed;
  return {
    left: left - scroll.x,
    top: top - scroll.y,
    right: right - scroll.x,
    bottom: bottom - scroll.y
  };
}

/** An element's client width and height (its scrollport size) from layout, or the viewport's. */
export function layoutScrollportSize(element: Element): { width: number; height: number } {
  if (element === element.ownerDocument?.documentElement) {
    return viewportSize(element);
  }
  const box = layoutBoxOf(element) ?? null;
  return {
    width: layoutClientSize(element, box, "width"),
    height: layoutClientSize(element, box, "height")
  };
}

/** `[advance width, ascent, normal line height]` of `text` in the element's font. */
export function layoutTextMetrics(element: Element, text: string): number[] | null {
  const native = nativeFor(element);
  if (!native || typeof native.binding.layoutTextMetrics !== "function") {
    return null;
  }
  return native.binding.layoutTextMetrics(native.id, text, native.version);
}
