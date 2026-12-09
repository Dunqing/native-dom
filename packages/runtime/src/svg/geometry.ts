// SVG geometry with native layout: shape outlines from their attributes and path data,
// user-space transforms (transform attributes, nested viewports, viewBox and
// preserveAspectRatio), and the outer <svg>'s content box from layout. It backs getBBox,
// getCTM/getScreenCTM, isPointInFill/isPointInStroke, getTotalLength/getPointAtLength,
// getComputedTextLength, client rects of SVG elements, and hit testing inside an <svg>.
// Values follow Chromium: client rects use the fill bounding box (no stroke), and getCTM runs
// to the nearest viewport element, including that viewport's own x/y and viewBox mapping.
import { getAttributeOf } from "../attribute-access.js";
import { computedStyleFor, resolveStyleLength } from "../layout/rendering.js";
import {
  layoutBoxOf,
  layoutClientRect,
  layoutTextMetrics,
  setSvgClientRect
} from "../layout/layout.js";
import type { Element } from "../index.js";
import { multiplyMatrices as multiply, parseTransformList } from "./transforms.js";
import { LENGTH_UNIT_PX, parseLength } from "./values.js";

/** A 2D affine matrix [a, b, c, d, e, f], mapping (x, y) to (ax + cy + e, bx + dy + f). */
export type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

export function invert(m: Matrix): Matrix | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (!det) {
    return null;
  }
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det
  ];
}

export function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

const SVG_NS = "http://www.w3.org/2000/svg";

function isSvg(element: Element | null): boolean {
  return !!element && (element as unknown as { namespaceURI: string }).namespaceURI === SVG_NS;
}

function localName(element: Element): string {
  return (element as unknown as { localName: string }).localName;
}

function attr(element: Element, name: string): string | null {
  return getAttributeOf(element, name);
}

function numbers(text: string): number[] {
  return (text.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);
}

/** The matrix of a transform attribute; the identity when it is missing or invalid. */
export function parseTransform(text: string | null): Matrix {
  let result = IDENTITY;
  for (const transform of (text && parseTransformList(text)) || []) {
    result = multiply(result, transform.values);
  }
  return result;
}

// Lengths.

interface Viewport {
  width: number;
  height: number;
}

/** The viewport dimension a percentage length takes: width, height or normalized diagonal. */
export type LengthAxis = "x" | "y" | "d";

function percentBasis(viewport: Viewport, axis: LengthAxis): number {
  return axis === "x"
    ? viewport.width
    : axis === "y"
      ? viewport.height
      : Math.hypot(viewport.width, viewport.height) / Math.SQRT2;
}

/**
 * A length attribute's value in user units, as Chromium's SVGLengthContext resolves it:
 * absolute units here, percentages against `viewport` (by default `element`'s), and other
 * relative units and math functions by Stylo, against the element's computed style. Null
 * when `text` isn't a length, or the element has no computed style for a unit that needs
 * one.
 */
export function resolveLength(
  element: Element,
  text: string,
  axis: LengthAxis,
  viewport?: Viewport
): number | null {
  const parsed = parseLength(text);
  if (parsed && Object.hasOwn(LENGTH_UNIT_PX, parsed.unit)) {
    return parsed.number * LENGTH_UNIT_PX[parsed.unit];
  }
  if (parsed?.unit === "%") {
    return (parsed.number / 100) * percentBasis(viewport ?? viewportOf(element), axis);
  }
  if (!parsed && !text.includes("(")) {
    return null;
  }
  const basis =
    !parsed && text.includes("%") ? percentBasis(viewport ?? viewportOf(element), axis) : 0;
  return resolveStyleLength(element, text, basis);
}

/** A length attribute in user units (see `resolveLength`), or `fallback`. */
function length(
  element: Element,
  name: string,
  viewport: Viewport,
  axis: LengthAxis,
  fallback = 0
): number {
  const text = attr(element, name);
  return (text === null ? null : resolveLength(element, text, axis, viewport)) ?? fallback;
}

// Viewports.

function viewBoxOf(element: Element): [number, number, number, number] | null {
  const v = numbers(attr(element, "viewBox") ?? "");
  return v.length === 4 && v[2] > 0 && v[3] > 0 ? (v as [number, number, number, number]) : null;
}

/** The viewBox-to-viewport mapping of an <svg> (or <symbol>) for a viewport of `size`. */
function viewBoxTransform(element: Element, size: Viewport): Matrix {
  const box = viewBoxOf(element);
  if (!box) {
    return IDENTITY;
  }
  const [vx, vy, vw, vh] = box;
  const [align = "xMidYMid", meetOrSlice = "meet"] = (
    attr(element, "preserveAspectRatio") ?? "xMidYMid meet"
  )
    .trim()
    .split(/\s+/);
  let sx = size.width / vw;
  let sy = size.height / vh;
  if (align === "none") {
    return [sx, 0, 0, sy, -vx * sx, -vy * sy];
  }
  const scale = meetOrSlice === "slice" ? Math.max(sx, sy) : Math.min(sx, sy);
  sx = sy = scale;
  const xAlign = align.slice(1, 4).toLowerCase();
  const yAlign = align.slice(5, 8).toLowerCase();
  const fraction = (a: string) => (a === "min" ? 0 : a === "max" ? 1 : 0.5);
  const tx = (size.width - vw * scale) * fraction(xAlign) - vx * scale;
  const ty = (size.height - vh * scale) * fraction(yAlign) - vy * scale;
  return [scale, 0, 0, scale, tx, ty];
}

function parentElement(element: Element): Element | null {
  return element.parentElement as Element | null;
}

/** The <svg> element establishing the viewport `element`'s user space is in. */
function nearestViewport(element: Element): Element | null {
  for (let n = parentElement(element); n && isSvg(n); n = parentElement(n)) {
    if (localName(n) === "svg") {
      return n;
    }
  }
  return null;
}

function isOutermost(svg: Element): boolean {
  return localName(svg) === "svg" && !isSvg(parentElement(svg));
}

/** The outermost <svg> that `element` belongs to (itself if it is one). */
export function outermostSvg(element: Element): Element | null {
  let found: Element | null = null;
  for (let n: Element | null = element; n && isSvg(n); n = parentElement(n)) {
    if (localName(n) === "svg") {
      found = n;
    }
  }
  return found;
}

/** The size of an <svg>'s viewport: its content box when outermost, else its width/height. */
function viewportSize(svg: Element): Viewport {
  if (isOutermost(svg)) {
    const box = layoutBoxOf(svg);
    if (!box) {
      return { width: 0, height: 0 };
    }
    return {
      width: box.width - box.borderLeft - box.borderRight - box.paddingLeft - box.paddingRight,
      height: box.height - box.borderTop - box.borderBottom - box.paddingTop - box.paddingBottom
    };
  }
  const parent = viewportOf(svg);
  return {
    width: length(svg, "width", parent, "x", parent.width),
    height: length(svg, "height", parent, "y", parent.height)
  };
}

/** The viewport size for resolving `element`'s percentage lengths. */
function viewportOf(element: Element): Viewport {
  const svg = nearestViewport(element);
  return svg ? userViewport(svg) : { width: 0, height: 0 };
}

/** The viewport an <svg> establishes, in its own user units (its viewBox, if any). */
function userViewport(svg: Element): Viewport {
  const box = viewBoxOf(svg);
  return box ? { width: box[2], height: box[3] } : viewportSize(svg);
}

/**
 * The transform an element applies itself, within its parent's user space: an <svg>'s
 * viewport mapping, else its transform attribute.
 */
function ownTransform(element: Element): Matrix {
  const name = localName(element);
  if (name === "svg") {
    const size = viewportSize(element);
    const view = viewBoxTransform(element, size);
    if (isOutermost(element)) {
      return view;
    }
    const parent = viewportOf(element);
    const x = length(element, "x", parent, "x");
    const y = length(element, "y", parent, "y");
    return multiply([1, 0, 0, 1, x, y], view);
  }
  return parseTransform(attr(element, "transform"));
}

/**
 * getCTM: from the element's user space to the coordinates of its nearest viewport, including
 * that viewport's own placement (x, y and viewBox), as Chromium computes it.
 */
export function ctm(element: Element): Matrix {
  let m = ownTransform(element);
  for (let n = parentElement(element); n && isSvg(n); n = parentElement(n)) {
    m = multiply(ownTransform(n), m);
    if (localName(n) === "svg") {
      break;
    }
  }
  return m;
}

/** getScreenCTM: from the element's user space to client coordinates. */
export function screenCtm(element: Element): Matrix | null {
  const outer = outermostSvg(element);
  if (!outer) {
    return null;
  }
  const rect = layoutClientRect(outer);
  const box = layoutBoxOf(outer);
  if (!rect || !box) {
    return null;
  }
  let m = ownTransform(element);
  for (let n = parentElement(element); n && isSvg(n); n = parentElement(n)) {
    m = multiply(ownTransform(n), m);
  }
  // The outer <svg>'s content box, scaled when CSS transforms resize its box.
  const scaleX = box.width ? (rect.right - rect.left) / box.width : 1;
  const scaleY = box.height ? (rect.bottom - rect.top) / box.height : 1;
  const origin: Matrix = [
    scaleX,
    0,
    0,
    scaleY,
    rect.left + (box.borderLeft + box.paddingLeft) * scaleX,
    rect.top + (box.borderTop + box.paddingTop) * scaleY
  ];
  return multiply(origin, m);
}

// Outlines.

type Point = [number, number];

interface Outline {
  /** Flattened subpaths in user units. */
  subpaths: { points: Point[]; closed: boolean }[];
  /** The exact bounding box, or null when empty. */
  bounds: Bounds | null;
  /**
   * A basic shape with a zero (or negative) size, which isn't rendered: Chromium still
   * reports its own box, but a container's box leaves it out.
   */
  disabled?: boolean;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function grow(bounds: Bounds | null, x: number, y: number): Bounds {
  if (!bounds) {
    return { minX: x, minY: y, maxX: x, maxY: y };
  }
  return {
    minX: Math.min(bounds.minX, x),
    minY: Math.min(bounds.minY, y),
    maxX: Math.max(bounds.maxX, x),
    maxY: Math.max(bounds.maxY, y)
  };
}

const CURVE_STEPS = 32;

/** Flattens SVG path data into subpaths. Curves are sampled finely enough for sub-pixel boxes. */
export function parsePath(d: string): Outline {
  const tokens = d.match(/[a-df-zA-DF-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const subpaths: Outline["subpaths"] = [];
  let bounds: Bounds | null = null;
  let points: Point[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let lastControl: Point | null = null;
  let lastCommand = "";
  let i = 0;
  const add = (px: number, py: number) => {
    points.push([px, py]);
    bounds = grow(bounds, px, py);
  };
  const flush = (closed: boolean) => {
    if (points.length > 0) {
      subpaths.push({ points, closed });
    }
    points = [];
  };
  const isNumber = (t: string | undefined) => t !== undefined && !/^[a-zA-Z]$/.test(t);
  const next = () => Number(tokens[i++]);
  let command = "";
  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      command = tokens[i++];
    } else if (!command) {
      break;
    }
    const relative = command === command.toLowerCase();
    const upper = command.toUpperCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    if (upper === "Z") {
      x = startX;
      y = startY;
      if (points.length > 0) {
        add(x, y);
      }
      flush(true);
      lastControl = null;
      lastCommand = upper;
      command = "";
      continue;
    }
    if (!isNumber(tokens[i])) {
      break;
    }
    switch (upper) {
      case "M": {
        flush(false);
        x = ox + next();
        y = oy + next();
        startX = x;
        startY = y;
        add(x, y);
        // Further pairs are implicit line-tos.
        command = relative ? "l" : "L";
        lastControl = null;
        break;
      }
      case "L":
        x = ox + next();
        y = oy + next();
        add(x, y);
        lastControl = null;
        break;
      case "H":
        x = ox + next();
        add(x, y);
        lastControl = null;
        break;
      case "V":
        y = oy + next();
        add(x, y);
        lastControl = null;
        break;
      case "C":
      case "S": {
        let c1: Point;
        if (upper === "C") {
          c1 = [ox + next(), oy + next()];
        } else {
          c1 =
            lastControl && (lastCommand === "C" || lastCommand === "S")
              ? [2 * x - lastControl[0], 2 * y - lastControl[1]]
              : [x, y];
        }
        const c2: Point = [ox + next(), oy + next()];
        const end: Point = [ox + next(), oy + next()];
        const [x0, y0] = [x, y];
        for (let s = 1; s <= CURVE_STEPS; s++) {
          const t = s / CURVE_STEPS;
          const u = 1 - t;
          add(
            u * u * u * x0 + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * end[0],
            u * u * u * y0 + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * end[1]
          );
        }
        bounds = cubicBounds(bounds, [x0, y0], c1, c2, end);
        [x, y] = end;
        lastControl = c2;
        break;
      }
      case "Q":
      case "T": {
        let c: Point;
        if (upper === "Q") {
          c = [ox + next(), oy + next()];
        } else {
          c =
            lastControl && (lastCommand === "Q" || lastCommand === "T")
              ? [2 * x - lastControl[0], 2 * y - lastControl[1]]
              : [x, y];
        }
        const end: Point = [ox + next(), oy + next()];
        const [x0, y0] = [x, y];
        for (let s = 1; s <= CURVE_STEPS; s++) {
          const t = s / CURVE_STEPS;
          const u = 1 - t;
          add(
            u * u * x0 + 2 * u * t * c[0] + t * t * end[0],
            u * u * y0 + 2 * u * t * c[1] + t * t * end[1]
          );
        }
        // A quadratic is a cubic with controls two thirds of the way to its control point.
        bounds = cubicBounds(
          bounds,
          [x0, y0],
          [x0 + (2 / 3) * (c[0] - x0), y0 + (2 / 3) * (c[1] - y0)],
          [end[0] + (2 / 3) * (c[0] - end[0]), end[1] + (2 / 3) * (c[1] - end[1])],
          end
        );
        [x, y] = end;
        lastControl = c;
        break;
      }
      case "A": {
        const rx = Math.abs(next());
        const ry = Math.abs(next());
        const rotation = next();
        const large = next() !== 0;
        const sweep = next() !== 0;
        const end: Point = [ox + next(), oy + next()];
        for (const [px, py] of arcPoints([x, y], end, rx, ry, rotation, large, sweep)) {
          add(px, py);
        }
        [x, y] = end;
        lastControl = null;
        break;
      }
      default:
        i = tokens.length;
    }
    lastCommand = upper;
  }
  flush(false);
  return { subpaths, bounds };
}

/** Grows `bounds` by a cubic Bezier's exact extent (its endpoints and axis extrema). */
function cubicBounds(bounds: Bounds | null, p0: Point, p1: Point, p2: Point, p3: Point): Bounds {
  let b = grow(grow(bounds, p0[0], p0[1]), p3[0], p3[1]);
  for (const axis of [0, 1]) {
    const a = -p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis];
    const bq = 2 * (p0[axis] - 2 * p1[axis] + p2[axis]);
    const c = p1[axis] - p0[axis];
    const roots: number[] = [];
    if (Math.abs(a) < 1e-12) {
      if (Math.abs(bq) > 1e-12) {
        roots.push(-c / bq);
      }
    } else {
      const disc = bq * bq - 4 * a * c;
      if (disc >= 0) {
        const s = Math.sqrt(disc);
        roots.push((-bq + s) / (2 * a), (-bq - s) / (2 * a));
      }
    }
    for (const t of roots) {
      if (t > 0 && t < 1) {
        const u = 1 - t;
        const x =
          u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0];
        const y =
          u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
        b = grow(b, x, y);
      }
    }
  }
  return b;
}

/** Samples an elliptical arc (SVG endpoint parameterization, per SVG 2 appendix B.2.4). */
function arcPoints(
  from: Point,
  to: Point,
  rx: number,
  ry: number,
  rotation: number,
  large: boolean,
  sweep: boolean
): Point[] {
  if (rx === 0 || ry === 0 || (from[0] === to[0] && from[1] === to[1])) {
    return [to];
  }
  const phi = (rotation * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from[0] - to[0]) / 2;
  const dy = (from[1] - to[1]) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let k = Math.sqrt(Math.max(0, num / den));
  if (large === sweep) {
    k = -k;
  }
  const cx1 = (k * rx * y1) / ry;
  const cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2;
  const cy = sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const theta = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let delta = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && delta > 0) {
    delta -= 2 * Math.PI;
  } else if (sweep && delta < 0) {
    delta += 2 * Math.PI;
  }
  const steps = Math.max(8, Math.ceil((Math.abs(delta) / (Math.PI / 2)) * CURVE_STEPS));
  const out: Point[] = [];
  for (let s = 1; s <= steps; s++) {
    const t = theta + (delta * s) / steps;
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    out.push([cos * ex - sin * ey + cx, sin * ex + cos * ey + cy]);
  }
  out[out.length - 1] = to;
  return out;
}

/** The outline of a basic shape that a zero size disables: no path, only its box. */
function disabledShape(minX: number, minY: number, maxX: number, maxY: number): Outline {
  return { subpaths: [], bounds: { minX, minY, maxX, maxY }, disabled: true };
}

function ellipse(cx: number, cy: number, rx: number, ry: number): Outline {
  if (rx <= 0 || ry <= 0) {
    // A negative radius is an error; Chromium's box clamps it to 0.
    const x = Math.max(0, rx);
    const y = Math.max(0, ry);
    return disabledShape(cx - x, cy - y, cx + x, cy + y);
  }
  const steps = 4 * CURVE_STEPS;
  const points: Point[] = [];
  for (let s = 0; s <= steps; s++) {
    const t = (2 * Math.PI * s) / steps;
    points.push([cx + rx * Math.cos(t), cy + ry * Math.sin(t)]);
  }
  return {
    subpaths: [{ points, closed: true }],
    bounds: { minX: cx - rx, minY: cy - ry, maxX: cx + rx, maxY: cy + ry }
  };
}

function polygon(points: Point[], closed: boolean): Outline {
  let bounds: Bounds | null = null;
  for (const [x, y] of points) {
    bounds = grow(bounds, x, y);
  }
  return { subpaths: points.length > 0 ? [{ points, closed }] : [], bounds };
}

const shapeCache = new WeakMap<Element, { key: string; outline: Outline }>();

/** The outline of a basic shape or path in its own user space, or null for other elements. */
export function outlineOf(element: Element): Outline | null {
  const name = localName(element);
  // The key holds what the outline is built from: lengths resolved, so a change to what
  // they're relative to (a font size, the viewport) rebuilds it.
  let key: string;
  let build: () => Outline;
  switch (name) {
    case "path": {
      const d = attr(element, "d") ?? "";
      key = d;
      build = () => parsePath(d);
      break;
    }
    case "rect": {
      const viewport = viewportOf(element);
      const x = length(element, "x", viewport, "x");
      const y = length(element, "y", viewport, "y");
      // A negative size is an error; Chromium's box clamps it to 0.
      const w = Math.max(0, length(element, "width", viewport, "x"));
      const h = Math.max(0, length(element, "height", viewport, "y"));
      key = `${x} ${y} ${w} ${h}`;
      build = () =>
        w > 0 && h > 0
          ? polygon(
              [
                [x, y],
                [x + w, y],
                [x + w, y + h],
                [x, y + h]
              ],
              true
            )
          : disabledShape(x, y, x + w, y + h);
      break;
    }
    case "circle":
    case "ellipse": {
      const viewport = viewportOf(element);
      const cx = length(element, "cx", viewport, "x");
      const cy = length(element, "cy", viewport, "y");
      const r = name === "circle" ? length(element, "r", viewport, "d") : 0;
      const rx = name === "circle" ? r : length(element, "rx", viewport, "x");
      const ry = name === "circle" ? r : length(element, "ry", viewport, "y");
      key = `${cx} ${cy} ${rx} ${ry}`;
      build = () => ellipse(cx, cy, rx, ry);
      break;
    }
    case "line": {
      const viewport = viewportOf(element);
      const from: Point = [
        length(element, "x1", viewport, "x"),
        length(element, "y1", viewport, "y")
      ];
      const to: Point = [
        length(element, "x2", viewport, "x"),
        length(element, "y2", viewport, "y")
      ];
      key = `${from} ${to}`;
      build = () => polygon([from, to], false);
      break;
    }
    case "polyline":
    case "polygon": {
      const points = attr(element, "points") ?? "";
      key = points;
      build = () => {
        const v = numbers(points);
        const vertices: Point[] = [];
        for (let i = 0; i + 1 < v.length; i += 2) {
          vertices.push([v[i], v[i + 1]]);
        }
        return polygon(vertices, name === "polygon");
      };
      break;
    }
    default:
      return null;
  }
  key = `${name}|${key}`;
  const cached = shapeCache.get(element);
  if (cached?.key === key) {
    return cached.outline;
  }
  const outline = build();
  shapeCache.set(element, { key, outline });
  return outline;
}

const CONTAINERS = new Set(["svg", "g", "a", "switch", "symbol", "foreignObject"]);

function rendered(element: Element): boolean {
  return computedStyleFor(element).getPropertyValue("display") !== "none";
}

function textContentOf(element: Element): string {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** The text's box: its advance from the x position, ascent above the baseline at y. */
function textBox(element: Element): Bounds | null {
  const text = textContentOf(element);
  if (!text) {
    return null;
  }
  const style = computedStyleFor(element);
  const viewport = viewportOf(element);
  const x = length(element, "x", viewport, "x");
  const y = length(element, "y", viewport, "y");
  const metrics = layoutTextMetrics(element, text);
  const fontSize = parseFloat(style.getPropertyValue("font-size")) || 16;
  const [width, ascent, height] = metrics ?? [
    text.length * fontSize * 0.5,
    Math.round(fontSize * 0.9),
    Math.round(fontSize * 1.15)
  ];
  const anchor = style.getPropertyValue("text-anchor");
  const left = anchor === "middle" ? x - width / 2 : anchor === "end" ? x - width : x;
  return { minX: left, minY: y - ascent, maxX: left + width, maxY: y - ascent + height };
}

/** getComputedTextLength: the text's advance in its font (no shaping or kerning). */
export function textLength(element: Element): number {
  const text = textContentOf(element);
  const metrics = text ? layoutTextMetrics(element, text) : null;
  return metrics ? metrics[0] : 0;
}

/** getBBox: the element's geometry bounding box in its own user space. */
export function bbox(element: Element): Bounds | null {
  const name = localName(element);
  const outline = outlineOf(element);
  if (outline) {
    return outline.bounds;
  }
  if (name === "text") {
    return textBox(element);
  }
  if (name === "use") {
    const href =
      attr(element, "href") ?? element.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    const target = href?.startsWith("#")
      ? element.ownerDocument?.getElementById(href.slice(1))
      : null;
    // A shape a zero size disables gives the <use> no box, as an empty container has none.
    if (!target || !isSvg(target as Element) || outlineOf(target as Element)?.disabled) {
      return null;
    }
    const inner = bbox(target as Element);
    if (!inner) {
      return null;
    }
    const viewport = viewportOf(element);
    const dx = length(element, "x", viewport, "x");
    const dy = length(element, "y", viewport, "y");
    return transformBounds(
      multiply([1, 0, 0, 1, dx, dy], parseTransform(attr(target as Element, "transform"))),
      inner
    );
  }
  if (!CONTAINERS.has(name)) {
    return null;
  }
  let bounds: Bounds | null = null;
  for (const child of Array.from(element.children) as Element[]) {
    if (!isSvg(child) || !rendered(child)) {
      continue;
    }
    const outline = outlineOf(child);
    if (outline?.disabled) {
      continue;
    }
    const inner = outline ? outline.bounds : bbox(child);
    if (!inner) {
      continue;
    }
    const mapped = transformBounds(ownTransform(child), inner);
    bounds = bounds
      ? {
          minX: Math.min(bounds.minX, mapped.minX),
          minY: Math.min(bounds.minY, mapped.minY),
          maxX: Math.max(bounds.maxX, mapped.maxX),
          maxY: Math.max(bounds.maxY, mapped.maxY)
        }
      : mapped;
  }
  return bounds;
}

export function transformBounds(m: Matrix, b: Bounds): Bounds {
  let out: Bounds | null = null;
  for (const [x, y] of [
    [b.minX, b.minY],
    [b.maxX, b.minY],
    [b.minX, b.maxY],
    [b.maxX, b.maxY]
  ]) {
    const [px, py] = apply(m, x, y);
    out = grow(out, px, py);
  }
  return out!;
}

/** The client rect of an SVG element inside an <svg>: its fill box mapped to client space. */
export function svgClientRect(element: Element): Bounds | null {
  if (localName(element) === "svg" && isOutermost(element)) {
    return null;
  }
  const own = bbox(element);
  const m = screenCtm(element);
  if (!own || !m) {
    return null;
  }
  // The box is in the element's own user space, which its screen CTM maps to client space.
  return transformBounds(m, own);
}

setSvgClientRect(svgClientRect);

// Point tests.

function windingAt(outline: Outline, x: number, y: number): { nonzero: number; crossings: number } {
  let winding = 0;
  let crossings = 0;
  for (const { points } of outline.subpaths) {
    // Fill treats every subpath as closed.
    for (let i = 0; i < points.length; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % points.length];
      if (y0 <= y ? y1 > y : y1 <= y) {
        const t = (y - y0) / (y1 - y0);
        if (x < x0 + t * (x1 - x0)) {
          winding += y1 > y0 ? 1 : -1;
          crossings++;
        }
      }
    }
  }
  return { nonzero: winding, crossings };
}

export function pointInFill(element: Element, x: number, y: number): boolean {
  const outline = outlineOf(element);
  if (!outline) {
    const b = bbox(element);
    return !!b && x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
  }
  const rule = computedStyleFor(element).getPropertyValue("fill-rule");
  const { nonzero, crossings } = windingAt(outline, x, y);
  return rule === "evenodd" ? crossings % 2 === 1 : nonzero !== 0;
}

export function pointInStroke(element: Element, x: number, y: number): boolean {
  const outline = outlineOf(element);
  if (!outline) {
    return false;
  }
  const width = parseFloat(computedStyleFor(element).getPropertyValue("stroke-width")) || 1;
  const half = width / 2;
  for (const { points, closed } of outline.subpaths) {
    const count = closed ? points.length : points.length - 1;
    for (let i = 0; i < count; i++) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % points.length];
      const dx = x1 - x0;
      const dy = y1 - y0;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2)) : 0;
      if (Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) <= half) {
        return true;
      }
    }
  }
  return false;
}

/** getTotalLength and getPointAtLength, along the flattened outline. */
export function totalLength(element: Element): number {
  const outline = outlineOf(element);
  let total = 0;
  for (const { points } of outline?.subpaths ?? []) {
    for (let i = 1; i < points.length; i++) {
      total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
  }
  return total;
}

export function pointAtLength(element: Element, distance: number): Point {
  const outline = outlineOf(element);
  let remaining = Math.max(0, distance);
  let last: Point = [0, 0];
  for (const { points } of outline?.subpaths ?? []) {
    for (let i = 1; i < points.length; i++) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      const segment = Math.hypot(x1 - x0, y1 - y0);
      if (remaining <= segment && segment > 0) {
        const t = remaining / segment;
        return [x0 + t * (x1 - x0), y0 + t * (y1 - y0)];
      }
      remaining -= segment;
      last = points[i];
    }
    if (points.length === 1) {
      last = points[0];
    }
  }
  return last;
}

// Hit testing.

/** pointer-events values: [needs visibility, tests the fill, tests the stroke]; "painted" tests
 *  only painted parts (fill or stroke not none). */
const POINTER_EVENTS: Record<
  string,
  [boolean, "always" | "painted" | "never", "always" | "painted" | "never"]
> = {
  auto: [true, "painted", "painted"],
  visiblepainted: [true, "painted", "painted"],
  visiblefill: [true, "always", "never"],
  visiblestroke: [true, "never", "always"],
  visible: [true, "always", "always"],
  painted: [false, "painted", "painted"],
  fill: [false, "always", "never"],
  stroke: [false, "never", "always"],
  all: [false, "always", "always"]
};

/** Whether the element takes pointer events at a user-space point. */
function hits(element: Element, x: number, y: number): boolean {
  const style = computedStyleFor(element);
  const rule = POINTER_EVENTS[style.getPropertyValue("pointer-events").toLowerCase()];
  if (!rule) {
    return false;
  }
  const [needsVisible, fill, stroke] = rule;
  if (needsVisible && style.getPropertyValue("visibility") !== "visible") {
    return false;
  }
  const name = localName(element);
  if (name === "text" || name === "image" || name === "foreignObject") {
    return pointInFill(element, x, y);
  }
  const tests = (mode: "always" | "painted" | "never", paint: string) =>
    mode === "always" || (mode === "painted" && paint !== "none");
  return (
    (tests(fill, style.getPropertyValue("fill")) && pointInFill(element, x, y)) ||
    (tests(stroke, style.getPropertyValue("stroke")) && pointInStroke(element, x, y))
  );
}

const SHAPES = new Set([
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "image",
  "use"
]);

/** SVG elements hit testing skips with their subtrees: they never render in place. */
const NEVER_HIT = new Set([
  "defs",
  "symbol",
  "clipPath",
  "mask",
  "marker",
  "pattern",
  "linearGradient",
  "radialGradient",
  "filter",
  "title",
  "desc",
  "metadata",
  "style",
  "script"
]);

/**
 * The topmost SVG element painted at a client point inside the outermost <svg> `root`, in paint
 * order (later siblings on top), or null when only the <svg> itself is there.
 */
export function svgHitTest(root: Element, clientX: number, clientY: number): Element | null {
  const visit = (element: Element): Element | null => {
    const children = Array.from(element.children) as Element[];
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (!isSvg(child) || !rendered(child)) {
        continue;
      }
      const name = localName(child);
      if (NEVER_HIT.has(name)) {
        continue;
      }
      if (CONTAINERS.has(name) && name !== "foreignObject") {
        const inner = visit(child);
        if (inner) {
          return inner;
        }
        continue;
      }
      if (!SHAPES.has(name)) {
        continue;
      }
      const m = screenCtm(child);
      const inverse = m && invert(m);
      if (!inverse) {
        continue;
      }
      const [x, y] = apply(inverse, clientX, clientY);
      if (name === "use") {
        const b = bbox(child);
        if (b && x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) {
          return child;
        }
        continue;
      }
      if (hits(child, x, y)) {
        return child;
      }
    }
    return null;
  };
  return visit(root);
}
