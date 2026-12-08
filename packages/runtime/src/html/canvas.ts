// The canvas element, OffscreenCanvas and the 2D context's objects.
import { getAttributeOf, setAttributeOf } from "../attribute-access.js";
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
  readonly actualBoundingBoxAscent = 0;
  readonly actualBoundingBoxDescent = 0;
  readonly actualBoundingBoxLeft = 0;
  readonly actualBoundingBoxRight: number;
  readonly fontBoundingBoxAscent = 0;
  readonly fontBoundingBoxDescent = 0;

  constructor(width = 0) {
    this.width = width;
    this.actualBoundingBoxRight = width;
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
      if (width <= 0 || resolvedHeight <= 0 || width * resolvedHeight * 4 !== dataOrWidth.length) {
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

export class CanvasGradient {
  addColorStop(_offset: number, _color: string): void {}
}

export class CanvasPattern {
  setTransform(_transform?: DOMMatrixInit): void {}
}

export class CanvasRenderingContext2D {
  fillStyle: string | CanvasGradient | CanvasPattern = "#000000";
  strokeStyle: string | CanvasGradient | CanvasPattern = "#000000";
  font = "10px sans-serif";
  globalAlpha = 1;
  lineDashOffset = 0;
  lineWidth = 1;
  textAlign = "start";
  textBaseline = "alphabetic";
  #lineDash: number[] = [];

  readonly canvas: CanvasOwner;

  // Only a canvas's getContext("2d") makes one, as in Chromium.
  constructor(illegalConstructorSymbol: symbol, canvas: CanvasOwner) {
    assertIllegalConstructor(illegalConstructorSymbol);
    this.canvas = canvas;
  }

  getLineDash(): number[] {
    return [...this.#lineDash];
  }

  setLineDash(segments: Iterable<number>): void {
    const values = Array.from(segments, Number);
    // The spec ignores lists with a negative or non-finite entry, and
    // repeats an odd-length list so it has an even number of entries.
    if (values.some((value) => !Number.isFinite(value) || value < 0)) {
      return;
    }
    this.#lineDash = values.length % 2 === 1 ? [...values, ...values] : values;
  }

  arc(_x: number, _y: number, _radius: number, _startAngle: number, _endAngle: number): void {}
  beginPath(): void {}
  bezierCurveTo(
    _cp1x: number,
    _cp1y: number,
    _cp2x: number,
    _cp2y: number,
    _x: number,
    _y: number
  ): void {}
  clearRect(_x: number, _y: number, _width: number, _height: number): void {}
  clip(): void {}
  closePath(): void {}
  createImageData(width: number, height: number): ImageData;
  createImageData(imageData: ImageData): ImageData;
  createImageData(widthOrImageData: ImageData | number, height?: number): ImageData {
    if (widthOrImageData instanceof ImageData) {
      return new ImageData(widthOrImageData.width, widthOrImageData.height);
    }
    return new ImageData(Number(widthOrImageData), Number(height));
  }
  createLinearGradient(_x0: number, _y0: number, _x1: number, _y1: number): CanvasGradient {
    return new CanvasGradient();
  }
  createPattern(_image: unknown, _repetition: string | null): CanvasPattern {
    return new CanvasPattern();
  }
  createRadialGradient(
    _x0: number,
    _y0: number,
    _r0: number,
    _x1: number,
    _y1: number,
    _r1: number
  ): CanvasGradient {
    return new CanvasGradient();
  }
  drawImage(..._arguments_: unknown[]): void {}
  ellipse(
    _x: number,
    _y: number,
    _radiusX: number,
    _radiusY: number,
    _rotation: number,
    _startAngle: number,
    _endAngle: number
  ): void {}
  fill(): void {}
  fillRect(_x: number, _y: number, _width: number, _height: number): void {}
  fillText(_text: string, _x: number, _y: number): void {}
  getImageData(_sx: number, _sy: number, sw: number, sh: number): ImageData {
    return new ImageData(Math.abs(Math.trunc(Number(sw))), Math.abs(Math.trunc(Number(sh))));
  }
  getTransform(): DOMMatrix {
    return new DOMMatrix();
  }
  lineTo(_x: number, _y: number): void {}
  measureText(text: string): TextMetrics {
    return new TextMetrics(String(text).length * 10);
  }
  moveTo(_x: number, _y: number): void {}
  putImageData(_imageData: ImageData, _dx: number, _dy: number): void {}
  quadraticCurveTo(_cpx: number, _cpy: number, _x: number, _y: number): void {}
  rect(_x: number, _y: number, _width: number, _height: number): void {}
  /** Draws nothing, as the other path methods; checks the radii as the HTML Standard does. */
  roundRect(
    _x: number,
    _y: number,
    _width: number,
    _height: number,
    radii: number | DOMPointInit | (number | DOMPointInit)[] = 0
  ): void {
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
  resetTransform(): void {}
  restore(): void {}
  rotate(_angle: number): void {}
  save(): void {}
  scale(_x: number, _y: number): void {}
  setTransform(..._arguments_: unknown[]): void {}
  stroke(): void {}
  strokeRect(_x: number, _y: number, _width: number, _height: number): void {}
  strokeText(_text: string, _x: number, _y: number): void {}
  transform(..._arguments_: unknown[]): void {}
  translate(_x: number, _y: number): void {}
}

export class HTMLCanvasElement extends HTMLElement {
  declare oncontextlost: ((event: Event) => unknown) | null;
  declare oncontextrestored: ((event: Event) => unknown) | null;
  declare onwebglcontextcreationerror: ((event: Event) => unknown) | null;
  declare onwebglcontextlost: ((event: Event) => unknown) | null;
  declare onwebglcontextrestored: ((event: Event) => unknown) | null;

  #context2d: CanvasRenderingContext2D | null = null;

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

  getContext(contextId: string, ..._arguments_: unknown[]): CanvasRenderingContext2D | null {
    if (String(contextId).toLowerCase() === "2d") {
      this.#context2d ??= new CanvasRenderingContext2D(ILLEGAL_CONSTRUCTOR_SYMBOL, this);
      return this.#context2d;
    }
    return null;
  }

  toDataURL(type?: string, ..._arguments_: unknown[]): string {
    return `data:${normalizeCanvasImageType(type)};base64,`;
  }

  toBlob(callback: (blob: Blob | null) => void, type?: string, _quality?: unknown): void {
    callback(new Blob([], { type: normalizeCanvasImageType(type) }));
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

  constructor(width: number, height: number) {
    this.#width = normalizeCanvasDimension(width, 0);
    this.#height = normalizeCanvasDimension(height, 0);
  }

  get width(): number {
    return this.#width;
  }

  set width(value: number) {
    this.#width = normalizeCanvasDimension(value, 0);
  }

  get height(): number {
    return this.#height;
  }

  set height(value: number) {
    this.#height = normalizeCanvasDimension(value, 0);
  }

  getContext(contextId: string, ..._arguments_: unknown[]): CanvasRenderingContext2D | null {
    if (String(contextId).toLowerCase() === "2d") {
      this.#context2d ??= new CanvasRenderingContext2D(ILLEGAL_CONSTRUCTOR_SYMBOL, this);
      return this.#context2d;
    }
    return null;
  }

  convertToBlob(options: { type?: string; quality?: number } = {}): Promise<Blob> {
    return Promise.resolve(new Blob([], { type: normalizeCanvasImageType(options.type) }));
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
