// The canvas element, OffscreenCanvas and the 2D context's objects.
import { skia } from "./canvas-backend.js";
import { captureCanvasReset, getAttributeOf, setAttributeOf } from "../attribute-access.js";
import { HTMLElement } from "./html-element.js";
import { DOMMatrix, type DOMMatrixInit } from "../layout/dom-matrix.js";
import { DOMException } from "../errors.js";
import { defineEventHandlerAttributes, type Event } from "../events/event.js";
import { Blob } from "../platform/file.js";
import { assertIllegalConstructor, ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";
import { CanvasCaptureMediaStreamTrack, MediaStream } from "./media.js";

type CanvasOwner = HTMLCanvasElement | OffscreenCanvas;

export class TextMetrics {
  readonly width: number;
  readonly actualBoundingBoxAscent: number;
  readonly actualBoundingBoxDescent: number;
  readonly actualBoundingBoxLeft: number;
  readonly actualBoundingBoxRight: number;
  readonly fontBoundingBoxAscent: number;
  readonly fontBoundingBoxDescent: number;

  constructor(width = 0, metrics?: TextMetrics) {
    this.width = width;
    this.actualBoundingBoxAscent = metrics?.actualBoundingBoxAscent ?? 0;
    this.actualBoundingBoxDescent = metrics?.actualBoundingBoxDescent ?? 0;
    this.actualBoundingBoxLeft = metrics?.actualBoundingBoxLeft ?? 0;
    this.actualBoundingBoxRight = metrics?.actualBoundingBoxRight ?? width;
    this.fontBoundingBoxAscent = metrics?.fontBoundingBoxAscent ?? 0;
    this.fontBoundingBoxDescent = metrics?.fontBoundingBoxDescent ?? 0;
  }
}

export class ImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;

  constructor(width: number, height: number);
  constructor(data: Uint8ClampedArray, width: number, height?: number);
  constructor(dataOrWidth: Uint8ClampedArray | number, widthOrHeight: number, height?: number) {
    if (dataOrWidth instanceof Uint8ClampedArray) {
      const width = normalizeCanvasDimension(widthOrHeight, 0);
      const resolvedHeight =
        height === undefined ? dataOrWidth.length / 4 / width : normalizeCanvasDimension(height, 0);
      if (
        width <= 0 ||
        !Number.isInteger(resolvedHeight) ||
        resolvedHeight <= 0 ||
        width * resolvedHeight * 4 !== dataOrWidth.length
      ) {
        throw new DOMException(
          "The input data length does not match the dimensions.",
          "IndexSizeError"
        );
      }
      this.data = dataOrWidth;
      this.width = width;
      this.height = resolvedHeight;
      return;
    }
    const width = normalizeCanvasDimension(dataOrWidth, 0);
    const resolvedHeight = normalizeCanvasDimension(widthOrHeight, 0);
    if (width <= 0 || resolvedHeight <= 0) {
      throw new DOMException("The width and height must be greater than zero.", "IndexSizeError");
    }
    this.width = width;
    this.height = resolvedHeight;
    this.data = new Uint8ClampedArray(width * resolvedHeight * 4);
  }
}

type Drawing = import("@napi-rs/canvas").SKRSContext2D;
type NativePath = import("@napi-rs/canvas").Path2D;

// Bound allocations before passing dimensions to a native integer API.
function fitsBitmap(width: number, height: number): boolean {
  return width <= 65535 && height <= 65535 && width * height <= 64 * 1024 * 1024;
}

let pathOf: (path: Path2D) => NativePath | undefined;

// A realm owns its prototypes. Never install the shared addon's constructors on Window.
export class Path2D {
  // undefined: an empty path whose native path isn't created yet; null: no drawing backend.
  // @rc-component/qrcode runs `new Path2D().addPath(new Path2D())` at import to detect support,
  // and loading skia for it cost 0.63 s per antd run (t859, be9a13d): about 4.8 ms and 11 MB of
  // RSS per process. So an empty path creates its native path when a method, a draw or a clip
  // first needs it. Every native call still throws where it did, but an @napi-rs/canvas that fails
  // to load (other than by being absent) now throws at that first use, not at construction.
  #path?: NativePath | null;
  static {
    pathOf = (path) => path.#native();
  }

  constructor(path?: string | Path2D) {
    if (path === undefined || (path instanceof Path2D && path.#path === undefined)) return;
    const api = skia();
    this.#path = api
      ? new api.Path2D(path instanceof Path2D ? (path.#path ?? undefined) : path)
      : null;
  }

  #native(): NativePath | undefined {
    if (this.#path === undefined) {
      const api = skia();
      this.#path = api ? new api.Path2D() : null;
    }
    return this.#path ?? undefined;
  }

  addPath(path: Path2D, transform?: DOMMatrixInit): void {
    // Read before the early return, so that a receiver that isn't a Path2D still throws.
    const target = this.#path;
    // Adding an empty path without a transform appends nothing (SkPath::addPath returns early).
    if (path.#path === undefined && transform === undefined) return;
    const source = path.#native();
    if (source) (target ?? this.#native())?.addPath(source, transform);
  }
  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void {
    this.#native()?.arc(x, y, radius, startAngle, endAngle, counterclockwise);
  }
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void {
    this.#native()?.arcTo(x1, y1, x2, y2, radius);
  }
  bezierCurveTo(
    cp1x: number,
    cp1y: number,
    cp2x: number,
    cp2y: number,
    x: number,
    y: number
  ): void {
    this.#native()?.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
  }
  closePath(): void {
    this.#native()?.closePath();
  }
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void {
    this.#native()?.ellipse(
      x,
      y,
      radiusX,
      radiusY,
      rotation,
      startAngle,
      endAngle,
      counterclockwise
    );
  }
  lineTo(x: number, y: number): void {
    this.#native()?.lineTo(x, y);
  }
  moveTo(x: number, y: number): void {
    this.#native()?.moveTo(x, y);
  }
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this.#native()?.quadraticCurveTo(cpx, cpy, x, y);
  }
  rect(x: number, y: number, width: number, height: number): void {
    this.#native()?.rect(x, y, width, height);
  }
  roundRect(
    x: number,
    y: number,
    width: number,
    height: number,
    radii: number | DOMPointInit | (number | DOMPointInit)[] = 0
  ): void {
    checkRadii(radii);
    this.#native()?.roundRect(x, y, width, height, radii);
  }
}

type Paint = CanvasGradient | CanvasPattern;
type NativePaint = Exclude<Drawing["fillStyle"], string>;
const paints = new WeakMap<Paint, NativePaint>();
const wrappers = new WeakMap<NativePaint, Paint>();

function wrapPaint<T extends Paint>(wrapper: T, paint?: NativePaint | null): T {
  if (paint) {
    paints.set(wrapper, paint);
    wrappers.set(paint, wrapper);
  }
  return wrapper;
}

export class CanvasGradient {
  addColorStop(offset: number, color: string): void {
    const gradient = paints.get(this);
    if (arguments.length < 2) throw new TypeError("addColorStop requires two arguments.");
    if (gradient && "addColorStop" in gradient) gradient.addColorStop(offset, String(color));
  }
}

export class CanvasPattern {
  setTransform(transform?: DOMMatrixInit): void {
    const pattern = paints.get(this);
    if (pattern && "setTransform" in pattern) pattern.setTransform(transform);
  }
}

let bitmapOf: (context: CanvasRenderingContext2D) => Drawing["canvas"] | undefined;
let discardBitmap: (context: CanvasRenderingContext2D) => void;

export class CanvasRenderingContext2D {
  readonly canvas: CanvasOwner;
  #drawing: Drawing | null | undefined;
  #lineDash: number[] = [];
  #fallback?: ReturnType<typeof fallbackStyles>;
  #alpha: boolean;

  static {
    bitmapOf = (context) => context.#context?.canvas;
    discardBitmap = (context) => {
      context.#drawing = undefined;
      context.#lineDash = [];
      context.#fallback = undefined;
    };
  }

  constructor(illegalConstructorSymbol: symbol, canvas: CanvasOwner, alpha = true) {
    this.#alpha = alpha;
    assertIllegalConstructor(illegalConstructorSymbol);
    this.canvas = canvas;
  }

  get #context(): Drawing | null {
    if (this.#drawing === undefined) {
      const { width, height } = this.canvas;
      this.#drawing = fitsBitmap(width, height)
        ? (skia()?.createCanvas(width, height).getContext("2d", { alpha: this.#alpha }) ?? null)
        : null;
    }
    return this.#drawing;
  }

  get #styles() {
    return this.#context ?? (this.#fallback ??= fallbackStyles());
  }

  #getPaint(key: "fillStyle" | "strokeStyle"): string | Paint {
    const context = this.#context;
    if (!context) return (this.#fallback ??= fallbackStyles())[key];
    const value = context[key];
    return typeof value === "string" ? value : (wrappers.get(value) ?? "#000000");
  }

  #setPaint(key: "fillStyle" | "strokeStyle", value: string | Paint): void {
    const context = this.#context;
    if (!context) {
      (this.#fallback ??= fallbackStyles())[key] = value;
      return;
    }
    const paint = typeof value === "string" ? value : paints.get(value);
    if (paint !== undefined) context[key] = paint;
  }

  get fillStyle(): string | Paint {
    return this.#getPaint("fillStyle");
  }
  set fillStyle(value: string | Paint) {
    this.#setPaint("fillStyle", value);
  }
  get strokeStyle(): string | Paint {
    return this.#getPaint("strokeStyle");
  }
  set strokeStyle(value: string | Paint) {
    this.#setPaint("strokeStyle", value);
  }
  get font(): string {
    return this.#styles.font;
  }
  set font(value: string) {
    skia("public");
    this.#styles.font = value;
  }
  get globalAlpha(): number {
    return this.#styles.globalAlpha;
  }
  set globalAlpha(value: number) {
    this.#styles.globalAlpha = value;
  }
  get lineDashOffset(): number {
    return this.#styles.lineDashOffset;
  }
  set lineDashOffset(value: number) {
    this.#styles.lineDashOffset = value;
  }
  get lineWidth(): number {
    return this.#styles.lineWidth;
  }
  set lineWidth(value: number) {
    this.#styles.lineWidth = value;
  }
  get textAlign(): CanvasTextAlign {
    return this.#styles.textAlign;
  }
  set textAlign(value: CanvasTextAlign) {
    this.#styles.textAlign = value;
  }
  get textBaseline(): CanvasTextBaseline {
    return this.#styles.textBaseline;
  }
  set textBaseline(value: CanvasTextBaseline) {
    this.#styles.textBaseline = value;
  }

  reset(): void {
    discardBitmap(this);
  }

  getLineDash(): number[] {
    return [...(this.#context?.getLineDash() ?? this.#lineDash)];
  }

  setLineDash(segments: Iterable<number>): void {
    const values = Array.from(segments, Number);
    if (values.some((value) => !Number.isFinite(value) || value < 0)) return;
    const dash = values.length % 2 === 1 ? [...values, ...values] : values;
    if (this.#context) this.#context.setLineDash(dash);
    else this.#lineDash = dash;
  }

  arc(
    x: number,
    y: number,
    radius: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void {
    this.#context?.arc(x, y, radius, startAngle, endAngle, counterclockwise);
  }
  arcTo(x1: number, y1: number, x2: number, y2: number, radius: number): void {
    this.#context?.arcTo(x1, y1, x2, y2, radius);
  }
  bezierCurveTo(
    cp1x: number,
    cp1y: number,
    cp2x: number,
    cp2y: number,
    x: number,
    y: number
  ): void {
    this.#context?.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
  }
  closePath(): void {
    this.#context?.closePath();
  }
  ellipse(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void {
    this.#context?.ellipse(
      x,
      y,
      radiusX,
      radiusY,
      rotation,
      startAngle,
      endAngle,
      counterclockwise
    );
  }
  lineTo(x: number, y: number): void {
    this.#context?.lineTo(x, y);
  }
  moveTo(x: number, y: number): void {
    this.#context?.moveTo(x, y);
  }
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void {
    this.#context?.quadraticCurveTo(cpx, cpy, x, y);
  }
  rect(x: number, y: number, width: number, height: number): void {
    this.#context?.rect(x, y, width, height);
  }
  roundRect(
    x: number,
    y: number,
    width: number,
    height: number,
    radii: number | DOMPointInit | (number | DOMPointInit)[] = 0
  ): void {
    checkRadii(radii);
    this.#context?.roundRect(x, y, width, height, radii);
  }
  beginPath(): void {
    this.#context?.beginPath();
  }
  clearRect(x: number, y: number, width: number, height: number): void {
    this.#context?.clearRect(x, y, width, height);
  }
  fillRect(x: number, y: number, width: number, height: number): void {
    this.#context?.fillRect(x, y, width, height);
  }
  fillText(text: string, x: number, y: number, maxWidth?: number): void {
    skia("public");
    this.#context?.fillText(text, x, y, maxWidth);
  }
  resetTransform(): void {
    this.#context?.resetTransform();
  }
  restore(): void {
    this.#context?.restore();
  }
  rotate(angle: number): void {
    this.#context?.rotate(angle);
  }
  save(): void {
    this.#context?.save();
  }
  scale(x: number, y: number): void {
    this.#context?.scale(x, y);
  }
  strokeRect(x: number, y: number, width: number, height: number): void {
    this.#context?.strokeRect(x, y, width, height);
  }
  strokeText(text: string, x: number, y: number, maxWidth?: number): void {
    skia("public");
    this.#context?.strokeText(text, x, y, maxWidth);
  }
  transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.#context?.transform(a, b, c, d, e, f);
  }
  translate(x: number, y: number): void {
    this.#context?.translate(x, y);
  }

  clip(path?: Path2D | CanvasFillRule, rule?: CanvasFillRule): void {
    checkFillRule(path instanceof Path2D ? rule : path);
    if (path instanceof Path2D) {
      const native = pathOf(path);
      if (native) this.#context?.clip(native, rule);
    } else this.#context?.clip(path);
  }

  fill(path?: Path2D | CanvasFillRule, rule?: CanvasFillRule): void {
    checkFillRule(path instanceof Path2D ? rule : path);
    if (path instanceof Path2D) {
      const native = pathOf(path);
      if (native) this.#context?.fill(native, rule);
    } else this.#context?.fill(path);
  }

  stroke(path?: Path2D): void {
    if (path === undefined) this.#context?.stroke();
    else {
      const native = pathOf(path);
      if (native) this.#context?.stroke(native);
    }
  }

  createImageData(width: number, height: number): ImageData;
  createImageData(imageData: ImageData): ImageData;
  createImageData(widthOrImageData: ImageData | number, height?: number): ImageData {
    if (widthOrImageData instanceof ImageData) {
      return new ImageData(widthOrImageData.width, widthOrImageData.height);
    }
    return new ImageData(Math.abs(Number(widthOrImageData)), Math.abs(Number(height)));
  }

  createLinearGradient(x0: number, y0: number, x1: number, y1: number): CanvasGradient {
    return wrapPaint(new CanvasGradient(), this.#context?.createLinearGradient(x0, y0, x1, y1));
  }

  createPattern(image: unknown, repetition: string | null): CanvasPattern {
    if (arguments.length < 2) throw new TypeError("createPattern requires two arguments.");
    const source = sourceBitmap(image);
    const repeat = repetition === null ? null : String(repetition);
    return wrapPaint(
      new CanvasPattern(),
      source &&
        this.#context?.createPattern(source, repeat as Parameters<Drawing["createPattern"]>[1])
    );
  }

  createRadialGradient(
    x0: number,
    y0: number,
    r0: number,
    x1: number,
    y1: number,
    r1: number
  ): CanvasGradient {
    return wrapPaint(
      new CanvasGradient(),
      this.#context?.createRadialGradient(x0, y0, r0, x1, y1, r1)
    );
  }

  drawImage(image: unknown, ...args: number[]): void {
    if (args.length !== 2 && args.length !== 4 && args.length < 8) {
      throw new TypeError("drawImage requires 3, 5 or 9 arguments.");
    }
    if (args.length > 8) args.length = 8;
    // Web IDL converts an explicit undefined coordinate to NaN, which skips drawing.
    if (args.some((value) => value === undefined)) return;
    const source = sourceBitmap(image);
    if (!source) return;
    const [x, y, w, h, dx, dy, dw, dh] = args;
    if (args.length === 2) this.#context?.drawImage(source, x, y);
    else if (args.length === 4) this.#context?.drawImage(source, x, y, w, h);
    else if (args.length === 8) this.#context?.drawImage(source, x, y, w, h, dx, dy, dw, dh);
  }

  getImageData(sx: number, sy: number, sw: number, sh: number): ImageData {
    let x = Number(sx) | 0;
    let y = Number(sy) | 0;
    const w = Number(sw) | 0;
    const h = Number(sh) | 0;
    if (w < 0) x += w;
    if (h < 0) y += h;
    const width = Math.abs(w);
    const height = Math.abs(h);
    if (!width || !height) throw new DOMException("Empty image data.", "IndexSizeError");
    if (!fitsBitmap(width, height)) throw new RangeError("Image data is too large.");
    const image = this.#context?.getImageData(x, y, width, height);
    if (!image) return new ImageData(width, height);
    // A managed realm has different typed array constructors from the addon's host.
    const pixels = image.data;
    return new ImageData(
      pixels instanceof Uint8ClampedArray ? pixels : new Uint8ClampedArray(pixels),
      width,
      height
    );
  }

  putImageData(image: ImageData, dx: number, dy: number, ...dirty: number[]): void {
    if (arguments.length < 3 || (dirty.length > 0 && dirty.length < 4)) {
      throw new TypeError("putImageData requires 3 or 7 arguments.");
    }
    const api = skia();
    if (!api || !this.#context) return;
    const native = new api.ImageData(image.data, image.width, image.height);
    if (dirty.length >= 4)
      this.#context.putImageData(native, dx, dy, dirty[0], dirty[1], dirty[2], dirty[3]);
    else this.#context.putImageData(native, dx, dy);
  }

  getTransform(): DOMMatrix {
    const matrix = this.#context?.getTransform();
    return matrix
      ? new DOMMatrix([matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f])
      : new DOMMatrix();
  }

  setTransform(
    a: number | DOMMatrixInit = {},
    b?: number,
    c?: number,
    d?: number,
    e?: number,
    f?: number
  ): void {
    if (typeof a === "object") this.#context?.setTransform(a);
    else this.#context?.setTransform(a, Number(b), Number(c), Number(d), Number(e), Number(f));
  }

  measureText(text: string): TextMetrics {
    skia("public");
    const metrics = this.#context?.measureText(String(text));
    if (!metrics) return new TextMetrics(String(text).length * 10);
    return new TextMetrics(metrics.width, metrics);
  }
}

function fallbackStyles() {
  return {
    fillStyle: "#000000" as string | Paint,
    strokeStyle: "#000000" as string | Paint,
    font: "10px sans-serif",
    globalAlpha: 1,
    lineDashOffset: 0,
    lineWidth: 1,
    textAlign: "start" as CanvasTextAlign,
    textBaseline: "alphabetic" as CanvasTextBaseline
  };
}

let htmlContext: (canvas: HTMLCanvasElement) => CanvasRenderingContext2D | null;
let offscreenContext: (canvas: OffscreenCanvas) => CanvasRenderingContext2D | null;

function createContext(canvas: CanvasOwner, options: unknown) {
  const alpha = (options as { alpha?: unknown } | null)?.alpha;
  return new CanvasRenderingContext2D(
    ILLEGAL_CONSTRUCTOR_SYMBOL,
    canvas,
    alpha === undefined || Boolean(alpha)
  );
}

function sourceBitmap(image: unknown) {
  if (!(image instanceof HTMLCanvasElement || image instanceof OffscreenCanvas)) return undefined;
  const context = image instanceof HTMLCanvasElement ? htmlContext(image) : offscreenContext(image);
  // Reading a blank source must leave the first getContext call free to choose alpha.
  if (context) return bitmapOf(context);
  const { width, height } = image;
  return width && height && fitsBitmap(width, height)
    ? skia()?.createCanvas(width, height)
    : undefined;
}

function checkFillRule(rule: CanvasFillRule | undefined) {
  if (rule !== undefined && rule !== "nonzero" && rule !== "evenodd") {
    throw new TypeError("Invalid CanvasFillRule.");
  }
}

function checkRadii(radii: number | DOMPointInit | (number | DOMPointInit)[]) {
  const list = Array.isArray(radii) ? radii : [radii];
  if (list.length === 0 || list.length > 4) {
    throw new RangeError(
      `Failed to execute 'roundRect' on 'CanvasRenderingContext2D': ${list.length} radii provided. Between one and four radii are necessary.`
    );
  }
  for (const radius of list) {
    const values =
      typeof radius === "object" && radius !== null
        ? [Number(radius.x ?? 0), Number(radius.y ?? 0)]
        : [Number(radius)];
    if (values.some((value) => value < 0)) {
      throw new RangeError(
        `Failed to execute 'roundRect' on 'CanvasRenderingContext2D': Radius value ${values.find((value) => value < 0)} is negative.`
      );
    }
  }
}

export class HTMLCanvasElement extends HTMLElement {
  declare oncontextlost: ((event: Event) => unknown) | null;
  declare oncontextrestored: ((event: Event) => unknown) | null;
  declare onwebglcontextcreationerror: ((event: Event) => unknown) | null;
  declare onwebglcontextlost: ((event: Event) => unknown) | null;
  declare onwebglcontextrestored: ((event: Event) => unknown) | null;

  #context2d: CanvasRenderingContext2D | null = null;

  static {
    htmlContext = (canvas) => canvas.#context2d;
    // The HTML bitmap resets even when the attribute value is unchanged.
    captureCanvasReset((element) => {
      if (#context2d in element && element.#context2d) discardBitmap(element.#context2d);
    });
  }

  get width(): number {
    return normalizeCanvasDimension(getAttributeOf(this, "width"), 300);
  }

  set width(value: number) {
    setAttributeOf(this, "width", String(normalizeCanvasDimension(value, 0)));
  }

  get height(): number {
    return normalizeCanvasDimension(getAttributeOf(this, "height"), 150);
  }

  set height(value: number) {
    setAttributeOf(this, "height", String(normalizeCanvasDimension(value, 0)));
  }

  getContext(contextId: string, options?: unknown): CanvasRenderingContext2D | null {
    return String(contextId).toLowerCase() === "2d"
      ? (this.#context2d ??= createContext(this, options))
      : null;
  }

  toDataURL(type?: string, quality?: unknown): string {
    if (!this.width || !this.height || !fitsBitmap(this.width, this.height)) return "data:,";
    const source = sourceBitmap(this);
    if (source) return source.toDataURL(type, quality);
    return `data:${normalizeCanvasImageType(type)};base64,`;
  }

  toBlob(callback: (blob: Blob | null) => void, type?: string, quality?: unknown): void {
    if (typeof callback !== "function") throw new TypeError("toBlob requires a callback.");
    if (!this.width || !this.height) {
      queueMicrotask(() => callback(null));
      return;
    }
    skia("public");
    const source = sourceBitmap(this);
    if (source)
      source.toBlob(
        (blob) => callback(blob && new Blob([blob], { type: blob.type })),
        type,
        quality
      );
    else callback(new Blob([], { type: normalizeCanvasImageType(type) }));
  }

  captureStream(frameRate = 60): MediaStream {
    return new MediaStream([
      new CanvasCaptureMediaStreamTrack(ILLEGAL_CONSTRUCTOR_SYMBOL, this, frameRate)
    ]);
  }

  transferControlToOffscreen(): OffscreenCanvas {
    return new OffscreenCanvas(this.width, this.height);
  }
}

defineEventHandlerAttributes(HTMLCanvasElement.prototype, [
  "contextlost",
  "contextrestored",
  "webglcontextcreationerror",
  "webglcontextlost",
  "webglcontextrestored"
]);

export class OffscreenCanvas {
  #width: number;
  #height: number;
  #context2d: CanvasRenderingContext2D | null = null;

  static {
    offscreenContext = (canvas) => canvas.#context2d;
  }

  constructor(width: number, height: number) {
    this.#width = normalizeCanvasDimension(width, 0);
    this.#height = normalizeCanvasDimension(height, 0);
  }

  get width(): number {
    return this.#width;
  }

  set width(value: number) {
    this.#width = normalizeCanvasDimension(value, 0);
    if (this.#context2d) discardBitmap(this.#context2d);
  }

  get height(): number {
    return this.#height;
  }

  set height(value: number) {
    this.#height = normalizeCanvasDimension(value, 0);
    if (this.#context2d) discardBitmap(this.#context2d);
  }

  getContext(contextId: string, options?: unknown): CanvasRenderingContext2D | null {
    return String(contextId).toLowerCase() === "2d"
      ? (this.#context2d ??= createContext(this, options))
      : null;
  }

  async convertToBlob(options: { type?: string; quality?: number } = {}): Promise<Blob> {
    if (!this.width || !this.height) throw new DOMException("Empty canvas.", "IndexSizeError");
    if (!this.#context2d) throw new DOMException("No rendering context.", "InvalidStateError");
    skia("public");
    const source = bitmapOf(this.#context2d);
    if (!source) return new Blob([], { type: normalizeCanvasImageType(options.type) });
    const blob = await source.convertToBlob(options);
    return new Blob([blob], { type: blob.type });
  }

  transferToImageBitmap(): ImageBitmap {
    return new ImageBitmap(this.width, this.height);
  }
}

export class ImageBitmap {
  constructor(width: number, height: number) {
    this.width = normalizeCanvasDimension(width, 0);
    this.height = normalizeCanvasDimension(height, 0);
  }

  readonly width: number;
  readonly height: number;

  close(): void {}
}

function normalizeCanvasDimension(value: unknown, fallback: number): number {
  if (value == null) {
    return fallback;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    return fallback;
  }
  return Math.trunc(number);
}

function normalizeCanvasImageType(type: unknown): string {
  const normalized = String(type ?? "image/png")
    .trim()
    .toLowerCase();
  return normalized.startsWith("image/") ? normalized : "image/png";
}
