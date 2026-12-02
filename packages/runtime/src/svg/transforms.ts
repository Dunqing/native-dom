import { isObjectPrototypeMethod } from "../collections.js";
import { DOMMatrix } from "../layout/dom-matrix.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL, assertIllegalConstructor } from "../internal-symbols.js";
import { numberValue, formatNumber, access } from "./values.js";
import type { AttributeAccess, AttributeHost } from "./values.js";

type MatrixValues = [number, number, number, number, number, number];
type TransformKind = "matrix" | "translate" | "scale" | "rotate" | "skewX" | "skewY" | null;
type MatrixOptions = Partial<AttributeAccess> & {
  readOnly?: boolean;
  onChange?: () => void;
  values?: MatrixValues;
};
type TransformOptions = Partial<AttributeAccess> & { readOnly?: boolean };

function normalizeMatrixNumber(value: number): number {
  if (Math.abs(value) < 1e-12) {
    return 0;
  }
  const rounded = Math.round(value);
  return Math.abs(value - rounded) < 1e-12 ? rounded : value;
}

function parseNumbers(value: string): number[] {
  return value
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .map(numberValue);
}

function matrixToString(values: MatrixValues): string {
  return `matrix(${values.map(formatNumber).join(" ")})`;
}

function multiplyMatrix(left: MatrixValues, right: MatrixValues, normalize = true): MatrixValues {
  const values: MatrixValues = [
    left[0] * right[0] + left[2] * right[1],
    left[1] * right[0] + left[3] * right[1],
    left[0] * right[2] + left[2] * right[3],
    left[1] * right[2] + left[3] * right[3],
    left[0] * right[4] + left[2] * right[5] + left[4],
    left[1] * right[4] + left[3] * right[5] + left[5]
  ];
  return normalize ? (values.map(normalizeMatrixNumber) as MatrixValues) : values;
}

function rotationMatrix(angle: number, cx?: number, cy?: number): MatrixValues {
  const radians = (angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  if (cx == null || cy == null) {
    return [cos, sin, -sin, cos, 0, 0];
  }
  return multiplyMatrix(
    multiplyMatrix([1, 0, 0, 1, cx, cy], [cos, sin, -sin, cos, 0, 0], false),
    [1, 0, 0, 1, -cx, -cy],
    false
  );
}

function transformType(kind: TransformKind): number {
  switch (kind) {
    case "matrix":
      return 1;
    case "translate":
      return 2;
    case "scale":
      return 3;
    case "rotate":
      return 4;
    case "skewX":
      return 5;
    case "skewY":
      return 6;
    default:
      return 0;
  }
}

function parseTransform(raw: string): {
  kind: TransformKind;
  values: MatrixValues;
  angle: number;
  params: number[];
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: null, values: [1, 0, 0, 1, 0, 0], angle: 0, params: [] };
  }
  const match = trimmed.match(/^([A-Za-z]+)\(([^)]*)\)$/);
  if (!match) {
    throw new TypeError(
      `Failed to parse transform attribute: Unknown transformation "${trimmed}".`
    );
  }

  const [, name, body] = match;
  const params = parseNumbers(body);
  const assertCount = (expected: number | number[], label = "parameter"): void => {
    const allowed = Array.isArray(expected) ? expected : [expected];
    if (!allowed.includes(params.length)) {
      const expectation =
        allowed.length === 1 ? `${allowed[0]} ${label}` : `${allowed.join(" or ")} parameters`;
      throw new TypeError(
        `Failed to parse transform attribute: Expected ${expectation} in "${trimmed}".`
      );
    }
  };

  switch (name) {
    case "matrix":
      assertCount(6, "parameters");
      return {
        kind: "matrix",
        values: params.slice(0, 6) as MatrixValues,
        angle: 0,
        params
      };
    case "translate":
      assertCount([1, 2]);
      return {
        kind: "translate",
        values: [1, 0, 0, 1, params[0] ?? 0, params[1] ?? 0],
        angle: 0,
        params
      };
    case "scale": {
      assertCount([1, 2]);
      const x = params[0] ?? 1;
      const y = params[1] ?? x;
      return {
        kind: "scale",
        values: x === 1 ? [1, 0, 0, 1, 0, 0] : [x, 0, 0, y, 0, 0],
        angle: 0,
        params: [x, y]
      };
    }
    case "rotate":
      assertCount([1, 3]);
      return {
        kind: "rotate",
        values: rotationMatrix(params[0] ?? 0, params[1], params[2]),
        angle: params[0] ?? 0,
        params
      };
    case "skewX":
      assertCount(1);
      return {
        kind: "skewX",
        values: [1, 0, Math.tan(((params[0] ?? 0) * Math.PI) / 180), 1, 0, 0],
        angle: params[0] ?? 0,
        params
      };
    case "skewY":
      assertCount(1);
      return {
        kind: "skewY",
        values: [1, Math.tan(((params[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0],
        angle: params[0] ?? 0,
        params
      };
    default:
      throw new TypeError(
        `Failed to parse transform attribute: Unknown transformation "${trimmed}".`
      );
  }
}

export class SVGMatrix {
  #values: MatrixValues = [1, 0, 0, 1, 0, 0];
  #access: AttributeAccess | null;
  #readOnly: boolean;
  #onChange: (() => void) | null;
  #lastValue: string | null = null;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: MatrixOptions
  ) {
    assertIllegalConstructor(symbol);
    this.#access =
      options?.getAttribute || options?.setAttribute
        ? {
            getAttribute: options.getAttribute ?? (() => null),
            setAttribute: options.setAttribute
          }
        : null;
    this.#readOnly = options?.readOnly ?? false;
    this.#onChange = options?.onChange ?? null;
    if (options?.values) {
      this.#values = [...options.values] as MatrixValues;
    }
  }

  get a(): number {
    return this.#get(0);
  }

  set a(value: number) {
    this.#set(0, value);
  }

  get b(): number {
    return this.#get(1);
  }

  set b(value: number) {
    this.#set(1, value);
  }

  get c(): number {
    return this.#get(2);
  }

  set c(value: number) {
    this.#set(2, value);
  }

  get d(): number {
    return this.#get(3);
  }

  set d(value: number) {
    this.#set(3, value);
  }

  get e(): number {
    return this.#get(4);
  }

  set e(value: number) {
    this.#set(4, value);
  }

  get f(): number {
    return this.#get(5);
  }

  set f(value: number) {
    this.#set(5, value);
  }

  multiply(matrix: SVGMatrix): SVGMatrix {
    return new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      values: multiplyMatrix(this._values(), matrix._values())
    });
  }

  translate(x: number, y = 0): SVGMatrix {
    return this.multiply(
      new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, { values: [1, 0, 0, 1, x, y] })
    );
  }

  scale(scaleFactor: number): SVGMatrix {
    return this.scaleNonUniform(scaleFactor, scaleFactor);
  }

  scaleNonUniform(x: number, y: number): SVGMatrix {
    return this.multiply(
      new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, { values: [x, 0, 0, y, 0, 0] })
    );
  }

  rotate(angle: number): SVGMatrix {
    return this.multiply(
      new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, { values: rotationMatrix(angle) })
    );
  }

  rotateFromVector(x: number, y: number): SVGMatrix {
    const matrix = new DOMMatrix(this._values());
    matrix.rotateFromVectorSelf(x, y);
    return new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      values: [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f]
    });
  }

  skewX(angle: number): SVGMatrix {
    return this.multiply(
      new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
        values: [1, 0, Math.tan((angle * Math.PI) / 180), 1, 0, 0]
      })
    );
  }

  skewY(angle: number): SVGMatrix {
    return this.multiply(
      new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
        values: [1, Math.tan((angle * Math.PI) / 180), 0, 1, 0, 0]
      })
    );
  }

  flipX(): SVGMatrix {
    return this.multiply(
      new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, { values: [-1, 0, 0, 1, 0, 0] })
    );
  }

  flipY(): SVGMatrix {
    return this.multiply(
      new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, { values: [1, 0, 0, -1, 0, 0] })
    );
  }

  inverse(): SVGMatrix {
    const [a, b, c, d, e, f] = this._values();
    const determinant = a * d - b * c;
    return new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      values: [
        d / determinant,
        -b / determinant,
        -c / determinant,
        a / determinant,
        (c * f - d * e) / determinant,
        (b * e - a * f) / determinant
      ].map(normalizeMatrixNumber) as MatrixValues
    });
  }

  _attach(onChange: () => void, readOnly = false): void {
    this.#access = null;
    this.#onChange = onChange;
    this.#readOnly = readOnly;
  }

  _detach(): void {
    this.#access = null;
    this.#onChange = null;
    this.#readOnly = false;
  }

  _setValues(values: MatrixValues, notify = true): void {
    this.#values = [...values] as MatrixValues;
    this.#lastValue = null;
    if (notify) {
      this.#changed();
    }
  }

  _values(): MatrixValues {
    this.#syncFromAttribute();
    return [...this.#values] as MatrixValues;
  }

  #get(index: number): number {
    this.#syncFromAttribute();
    return this.#values[index];
  }

  #set(index: number, value: number): void {
    if (this.#readOnly) {
      return;
    }
    this.#syncFromAttribute();
    this.#values[index] = numberValue(value);
    this.#changed();
  }

  #syncFromAttribute(): void {
    const raw = this.#access?.getAttribute();
    if (!raw || raw === this.#lastValue) {
      return;
    }
    const parsed = parseTransform(raw);
    this.#values = [...parsed.values] as MatrixValues;
    this.#lastValue = raw;
  }

  #changed(): void {
    const serialized = matrixToString(this.#values);
    this.#lastValue = serialized;
    (this as unknown as Record<symbol, string>)[Symbol.for("attributeValue")] = serialized;
    this.#access?.setAttribute?.(serialized);
    this.#onChange?.();
  }
}

export class SVGTransform {
  #access: AttributeAccess | null;
  #readOnly: boolean;
  #matrix: SVGMatrix;
  #kind: TransformKind = null;
  #angle = 0;
  #params: number[] = [];
  #lastValue: string | null = null;
  #onChange: (() => void) | null = null;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: TransformOptions | SVGMatrix
  ) {
    assertIllegalConstructor(symbol);
    this.#access =
      options instanceof SVGMatrix || (!options?.getAttribute && !options?.setAttribute)
        ? null
        : {
            getAttribute: options.getAttribute ?? (() => null),
            setAttribute: options.setAttribute
          };
    this.#readOnly = options instanceof SVGMatrix ? false : (options?.readOnly ?? false);
    this.#matrix =
      options instanceof SVGMatrix
        ? options
        : new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
            onChange: () => this.#matrixChanged(),
            readOnly: this.#readOnly
          });
    this.#matrix._attach(() => this.#matrixChanged(), this.#readOnly);
  }

  get type(): number {
    this.#syncFromAttribute();
    return transformType(this.#kind);
  }

  get angle(): number {
    this.#syncFromAttribute();
    return this.#angle;
  }

  get matrix(): SVGMatrix {
    this.#syncFromAttribute();
    return this.#matrix;
  }

  setMatrix(matrix: SVGMatrix): void {
    if (!(matrix instanceof SVGMatrix)) {
      throw new TypeError(
        'Failed to set the "matrix" property on "SVGTransform": The provided value is not of type "SVGMatrix".'
      );
    }
    if (this.#readOnly) {
      return;
    }
    this.#replaceMatrix(matrix._values(), true);
    this.#matrix = matrix;
    this.#matrix._attach(() => this.#matrixChanged(), this.#readOnly);
    this.#kind = "matrix";
    this.#angle = 0;
    this.#params = [];
    this.#markCurrentAttributeSeen();
    this.#write();
  }

  setTranslate(x: number, y: number): void {
    if (this.#readOnly) return;
    const values: MatrixValues = [1, 0, 0, 1, numberValue(x), numberValue(y)];
    this.#replaceMatrix(values, false);
    this.#kind = "translate";
    this.#angle = 0;
    this.#params = [numberValue(x), numberValue(y)];
    this.#markCurrentAttributeSeen();
    this.#write();
  }

  setScale(x: number, y: number): void {
    if (this.#readOnly) return;
    const values: MatrixValues = [numberValue(x), 0, 0, numberValue(y), 0, 0];
    this.#replaceMatrix(values, false);
    this.#kind = "scale";
    this.#angle = 0;
    this.#params = [numberValue(x), numberValue(y)];
    this.#markCurrentAttributeSeen();
    this.#write();
  }

  setRotate(angle: number, cx: number, cy: number): void {
    if (this.#readOnly) return;
    const parsedAngle = numberValue(angle);
    const values = rotationMatrix(parsedAngle, numberValue(cx), numberValue(cy));
    this.#replaceMatrix(values, false);
    this.#kind = "rotate";
    this.#angle = parsedAngle;
    this.#params = [parsedAngle, numberValue(cx), numberValue(cy)];
    this.#markCurrentAttributeSeen();
    this.#write();
  }

  setSkewX(angle: number): void {
    if (this.#readOnly) return;
    const parsedAngle = numberValue(angle);
    this.#replaceMatrix([1, 0, Math.tan((parsedAngle * Math.PI) / 180), 1, 0, 0], false);
    this.#kind = "skewX";
    this.#angle = parsedAngle;
    this.#params = [parsedAngle];
    this.#markCurrentAttributeSeen();
    this.#write();
  }

  setSkewY(angle: number): void {
    if (this.#readOnly) return;
    const parsedAngle = numberValue(angle);
    this.#replaceMatrix([1, Math.tan((parsedAngle * Math.PI) / 180), 0, 1, 0, 0], false);
    this.#kind = "skewY";
    this.#angle = parsedAngle;
    this.#params = [parsedAngle];
    this.#markCurrentAttributeSeen();
    this.#write();
  }

  _attach(onChange: () => void, readOnly = false): void {
    this.#access = null;
    this.#onChange = onChange;
    this.#readOnly = readOnly;
    this.#matrix._attach(() => this.#matrixChanged(), readOnly);
  }

  _detach(): void {
    this.#access = null;
    this.#onChange = null;
    this.#readOnly = false;
    this.#matrix._detach();
  }

  _setFromString(value: string): void {
    const parsed = parseTransform(value);
    this.#kind = parsed.kind;
    this.#angle = parsed.angle;
    this.#params = [...parsed.params];
    this.#replaceMatrix(parsed.values, false);
    this.#lastValue = value;
  }

  _serialize(): string {
    this.#syncFromAttribute();
    if (this.#kind === "translate") {
      return `translate(${this.#params.map(formatNumber).join(" ")})`;
    }
    if (this.#kind === "scale") {
      return `scale(${this.#params.map(formatNumber).join(" ")})`;
    }
    if (this.#kind === "rotate") {
      return `rotate(${this.#params.map(formatNumber).join(" ")})`;
    }
    if (this.#kind === "skewX") {
      return `skewX(${formatNumber(this.#angle)})`;
    }
    if (this.#kind === "skewY") {
      return `skewY(${formatNumber(this.#angle)})`;
    }
    return matrixToString(this.#matrix._values());
  }

  #syncFromAttribute(): void {
    const raw = this.#access?.getAttribute();
    if (!raw || raw === this.#lastValue) {
      return;
    }
    this._setFromString(raw);
  }

  #replaceMatrix(values: MatrixValues, notify: boolean): void {
    this.#matrix._setValues(values, notify);
    this.#matrix._attach(() => this.#matrixChanged(), this.#readOnly);
  }

  #matrixChanged(): void {
    this.#kind = "matrix";
    this.#angle = 0;
    this.#params = [];
    this.#markCurrentAttributeSeen();
    this.#write();
  }

  #markCurrentAttributeSeen(): void {
    const raw = this.#access?.getAttribute();
    if (raw) {
      this.#lastValue = raw;
    }
  }

  #write(): void {
    const serialized = this._serialize();
    this.#lastValue = serialized;
    this.#access?.setAttribute?.(serialized);
    this.#onChange?.();
  }
}

export class SVGTransformList extends Array<SVGTransform> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  #access: AttributeAccess;
  #readOnly: boolean;
  #lastValue: string | null = null;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess & { readOnly?: boolean }
  ) {
    assertIllegalConstructor(symbol);
    super();
    this.#access = options ?? { getAttribute: () => null };
    this.#readOnly = options?.readOnly ?? false;
    return new Proxy(this, {
      get(target, property, _receiver) {
        if (
          property === "length" ||
          property === Symbol.iterator ||
          (typeof property === "string" && /^\d+$/.test(property))
        ) {
          target.#syncFromAttribute();
        }
        const value = Reflect.get(target, property, target);
        // Object.prototype's methods, such as hasOwnProperty(), see the proxy, so
        // index and named properties count as own; the class's own methods get
        // the target, for its private fields.
        return typeof value === "function" && !isObjectPrototypeMethod(property, value)
          ? value.bind(target)
          : value;
      }
    });
  }

  get numberOfItems(): number {
    this.#syncFromAttribute();
    return this.length;
  }

  getItem(index: number): SVGTransform | null {
    this.#syncFromAttribute();
    return this[Number(index)] ?? null;
  }

  appendItem(transform: SVGTransform): SVGTransform {
    this.#assertWritable("appendItem");
    this.#syncFromAttribute();
    this.push(transform);
    this.#attachItem(transform);
    this.#write();
    return transform;
  }

  clear(): void {
    this.#assertWritable("clear");
    for (const item of this) {
      item._detach();
    }
    this.splice(0, this.length);
    this.#write();
  }

  initialize(transform: SVGTransform): SVGTransform {
    this.#assertWritable("initialize");
    this.#syncFromAttribute();
    for (const item of this) {
      item._detach();
    }
    this.splice(0, this.length, transform);
    this.#attachItem(transform);
    this.#write();
    return transform;
  }

  insertItemBefore(transform: SVGTransform, index: number): SVGTransform {
    this.#assertWritable("insertItemBefore");
    this.#syncFromAttribute();
    const normalizedIndex = Math.max(0, Math.min(Number(index), this.length));
    this.splice(normalizedIndex, 0, transform);
    this.#attachItem(transform);
    this.#write();
    return transform;
  }

  replaceItem(transform: SVGTransform, index: number): SVGTransform | null {
    this.#assertWritable("replaceItem");
    this.#syncFromAttribute();
    const old = this[Number(index)] ?? null;
    old?._detach();
    this.splice(Number(index), 1, transform);
    this.#attachItem(transform);
    this.#write();
    return old;
  }

  removeItem(index: number): SVGTransform | null {
    this.#assertWritable("removeItem");
    this.#syncFromAttribute();
    const [transform] = this.splice(Number(index), 1);
    transform?._detach();
    this.#write();
    return transform ?? null;
  }

  #syncFromAttribute(): void {
    const raw = this.#access.getAttribute() ?? "";
    if (raw === this.#lastValue) {
      return;
    }
    for (const item of this) {
      item._detach();
    }
    this.splice(0, this.length);
    for (const match of raw.match(/[A-Za-z]+\([^)]*\)/g) ?? []) {
      const transform = new SVGTransform(ILLEGAL_CONSTRUCTOR_SYMBOL);
      transform._setFromString(match);
      this.push(transform);
      this.#attachItem(transform);
    }
    this.#lastValue = raw;
  }

  #attachItem(transform: SVGTransform): void {
    transform._attach(() => this.#write(), this.#readOnly);
  }

  #write(): void {
    const value = Array.from(this, (transform) => transform._serialize()).join(" ");
    this.#lastValue = value;
    this.#access.setAttribute?.(value);
  }

  #assertWritable(method: string): void {
    if (this.#readOnly) {
      throw new TypeError(
        `Failed to execute '${method}' on 'SVGTransformList': The object is read-only.`
      );
    }
  }
}

export class SVGAnimatedTransformList {
  #baseVal: SVGTransformList;
  #animVal: SVGTransformList;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    const accessOptions = options ?? { getAttribute: () => null };
    this.#baseVal = new SVGTransformList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, accessOptions);
    this.#animVal = new SVGTransformList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      ...accessOptions,
      readOnly: true
    });
  }

  get baseVal(): SVGTransformList {
    return this.#baseVal;
  }

  set baseVal(_value: SVGTransformList) {}

  get animVal(): SVGTransformList {
    return this.#animVal;
  }

  set animVal(_value: SVGTransformList) {}
}

export class SVGPreserveAspectRatio {
  static SVG_PRESERVEASPECTRATIO_UNKNOWN = 0;
  static SVG_PRESERVEASPECTRATIO_NONE = 1;
  static SVG_PRESERVEASPECTRATIO_XMINYMIN = 2;
  static SVG_PRESERVEASPECTRATIO_XMIDYMIN = 3;
  static SVG_PRESERVEASPECTRATIO_XMAXYMIN = 4;
  static SVG_PRESERVEASPECTRATIO_XMINYMID = 5;
  static SVG_PRESERVEASPECTRATIO_XMIDYMID = 6;
  static SVG_PRESERVEASPECTRATIO_XMAXYMID = 7;
  static SVG_PRESERVEASPECTRATIO_XMINYMAX = 8;
  static SVG_PRESERVEASPECTRATIO_XMIDYMAX = 9;
  static SVG_PRESERVEASPECTRATIO_XMAXYMAX = 10;
  static SVG_MEETORSLICE_UNKNOWN = 0;
  static SVG_MEETORSLICE_MEET = 1;
  static SVG_MEETORSLICE_SLICE = 2;

  #access: AttributeAccess;
  #readOnly: boolean;
  #value = "";

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess & { readOnly?: boolean }
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
    this.#readOnly = options?.readOnly ?? false;
  }

  get align(): number {
    return preserveAspectRatioAlign(this.#parts()[0]);
  }

  set align(value: number) {
    this.#assertWritable("align");
    this.#write(value, this.meetOrSlice);
  }

  get meetOrSlice(): number {
    return this.#parts()[1] === "slice" ? 2 : 1;
  }

  set meetOrSlice(value: number) {
    this.#assertWritable("meetOrSlice");
    this.#write(this.align, value);
  }

  #parts(): string[] {
    const raw = this.#access.getAttribute() || this.#value || "xMidYMid meet";
    return raw.trim().split(/\s+/);
  }

  #write(align: number, meetOrSlice: number): void {
    const serialized = `${alignName(align)} ${meetOrSlice === 2 ? "slice" : "meet"}`;
    this.#value = serialized;
    (this as unknown as Record<symbol, string>)[Symbol.for("attributeValue")] = serialized;
    this.#access.setAttribute?.(serialized);
  }

  #assertWritable(property: string): void {
    if (this.#readOnly) {
      throw new TypeError(
        `Failed to set the '${property}' property on 'SVGPreserveAspectRatio': The object is read-only.`
      );
    }
  }
}

export class SVGAnimatedPreserveAspectRatio {
  #access: AttributeAccess;
  #baseVal: SVGPreserveAspectRatio | null = null;
  #animVal: SVGPreserveAspectRatio | null = null;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): SVGPreserveAspectRatio {
    this.#baseVal ??= new SVGPreserveAspectRatio(ILLEGAL_CONSTRUCTOR_SYMBOL, null, this.#access);
    return this.#baseVal;
  }

  set baseVal(_value: SVGPreserveAspectRatio) {}

  get animVal(): SVGPreserveAspectRatio {
    this.#animVal ??= new SVGPreserveAspectRatio(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      ...this.#access,
      readOnly: true,
      setAttribute: undefined
    });
    return this.#animVal;
  }

  set animVal(_value: SVGPreserveAspectRatio) {}
}

export const SVGPreserveAspectRatioAlignEnum = {
  unknown: 0,
  none: 1,
  xMinYMin: 2,
  xMidYMin: 3,
  xMaxYMin: 4,
  xMinYMid: 5,
  xMidYMid: 6,
  xMaxYMid: 7,
  xMinYMax: 8,
  xMidYMax: 9,
  xMaxYMax: 10
};

export const SVGPreserveAspectRatioMeetOrSliceEnum = {
  unknown: 0,
  meet: 1,
  slice: 2
};

const enumValues: Record<string, { values: Array<string | null>; defaultValue: string }> = {
  clipPathUnits: {
    values: ["userSpaceOnUse", "objectBoundingBox"],
    defaultValue: "userSpaceOnUse"
  },
  edgeMode: { values: ["duplicate", "wrap", "none"], defaultValue: "duplicate" },
  filterUnits: { values: ["userSpaceOnUse", "objectBoundingBox"], defaultValue: "userSpaceOnUse" },
  gradientUnits: {
    values: ["userSpaceOnUse", "objectBoundingBox"],
    defaultValue: "objectBoundingBox"
  },
  lengthAdjust: { values: ["spacing", "spacingAndGlyphs"], defaultValue: "spacing" },
  method: { values: ["align", "stretch"], defaultValue: "align" },
  side: { values: ["left", "right"], defaultValue: "left" },
  spacing: { values: ["auto", "exact"], defaultValue: "exact" },
  markerUnits: { values: ["userSpaceOnUse", "strokeWidth"], defaultValue: "strokeWidth" },
  maskContentUnits: {
    values: ["userSpaceOnUse", "objectBoundingBox"],
    defaultValue: "userSpaceOnUse"
  },
  maskUnits: { values: ["userSpaceOnUse", "objectBoundingBox"], defaultValue: "userSpaceOnUse" },
  mode: {
    values: [
      "normal",
      "multiply",
      "screen",
      "darken",
      "lighten",
      "overlay",
      "color-dodge",
      "color-burn",
      "hard-light",
      "soft-light",
      "difference",
      "exclusion",
      "hue",
      "saturation",
      "color",
      "luminosity"
    ],
    defaultValue: "normal"
  },
  operator: { values: ["over", "in", "out", "atop", "xor", "arithmetic"], defaultValue: "over" },
  orientType: { values: ["auto", null], defaultValue: "auto" },
  patternContentUnits: {
    values: ["userSpaceOnUse", "objectBoundingBox"],
    defaultValue: "userSpaceOnUse"
  },
  patternUnits: {
    values: ["userSpaceOnUse", "objectBoundingBox"],
    defaultValue: "objectBoundingBox"
  },
  primitiveUnits: {
    values: ["userSpaceOnUse", "objectBoundingBox"],
    defaultValue: "userSpaceOnUse"
  },
  spreadMethod: { values: ["pad", "reflect", "repeat"], defaultValue: "pad" },
  stitchTiles: { values: ["stitch", "noStitch"], defaultValue: "stitch" },
  xChannelSelector: { values: ["r", "g", "b", "a"], defaultValue: "r" },
  yChannelSelector: { values: ["r", "g", "b", "a"], defaultValue: "r" }
};

export function enumOptions(
  host: AttributeHost,
  property: string
): AttributeAccess & {
  values: Array<string | null>;
  defaultValue: string;
} {
  if (property === "type") {
    const localName = host.localName?.toLowerCase();
    if (localName === "fecolormatrix") {
      return {
        ...access(host, "type"),
        values: ["matrix", "saturate", "huerotate", "luminancetoalpha"],
        defaultValue: "matrix"
      };
    }
    if (localName === "feturbulence") {
      return {
        ...access(host, "type"),
        values: ["fractalNoise", "turbulence"],
        defaultValue: "turbulence"
      };
    }
    if (localName === "fecomposite") {
      return {
        ...access(host, "type"),
        values: ["over", "in", "out", "atop", "xor", "arithmetic"],
        defaultValue: "over"
      };
    }
    return {
      ...access(host, "type"),
      values: ["identity", "table", "discrete", "linear", "gamma"],
      defaultValue: "identity"
    };
  }
  if (property === "operator" && host.localName?.toLowerCase() === "femorphology") {
    return { ...access(host, property), values: ["erode", "dilate"], defaultValue: "erode" };
  }
  if (property === "orientType") {
    return { ...access(host, "orient"), values: ["auto", null], defaultValue: "auto" };
  }
  return {
    ...access(host, property),
    ...(enumValues[property] ?? { values: [], defaultValue: "" })
  };
}

function preserveAspectRatioAlign(value: string | undefined): number {
  switch (value) {
    case "none":
      return 1;
    case "xMinYMin":
      return 2;
    case "xMidYMin":
      return 3;
    case "xMaxYMin":
      return 4;
    case "xMinYMid":
      return 5;
    case "xMidYMid":
      return 6;
    case "xMaxYMid":
      return 7;
    case "xMinYMax":
      return 8;
    case "xMidYMax":
      return 9;
    case "xMaxYMax":
      return 10;
    default:
      return 6;
  }
}

function alignName(value: number): string {
  return (
    [
      "",
      "none",
      "xMinYMin",
      "xMidYMin",
      "xMaxYMin",
      "xMinYMid",
      "xMidYMid",
      "xMaxYMid",
      "xMinYMax",
      "xMidYMax",
      "xMaxYMax"
    ][value] ?? "xMidYMid"
  );
}
