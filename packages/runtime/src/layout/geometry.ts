import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";

export interface ValidityStateFlags {
  badInput?: boolean;
  customError?: boolean;
  patternMismatch?: boolean;
  rangeOverflow?: boolean;
  rangeUnderflow?: boolean;
  stepMismatch?: boolean;
  tooLong?: boolean;
  tooShort?: boolean;
  typeMismatch?: boolean;
  valueMissing?: boolean;
}

// The attributes are prototype getters, as WebIDL defines them. A ValidityState
// built from a function is live: each getter reads the current flags, as
// Chromium's ValidityState does for ElementInternals.validity.
export class ValidityState {
  readonly #read: () => ValidityStateFlags;

  constructor(init: ValidityStateFlags | (() => ValidityStateFlags) = {}) {
    this.#read = typeof init === "function" ? init : () => init;
  }

  get valueMissing(): boolean {
    return this.#read().valueMissing === true;
  }

  get typeMismatch(): boolean {
    return this.#read().typeMismatch === true;
  }

  get patternMismatch(): boolean {
    return this.#read().patternMismatch === true;
  }

  get tooLong(): boolean {
    return this.#read().tooLong === true;
  }

  get tooShort(): boolean {
    return this.#read().tooShort === true;
  }

  get rangeUnderflow(): boolean {
    return this.#read().rangeUnderflow === true;
  }

  get rangeOverflow(): boolean {
    return this.#read().rangeOverflow === true;
  }

  get stepMismatch(): boolean {
    return this.#read().stepMismatch === true;
  }

  get badInput(): boolean {
    return this.#read().badInput === true;
  }

  get customError(): boolean {
    return this.#read().customError === true;
  }

  get valid(): boolean {
    const flags = this.#read();
    return !(
      flags.badInput ||
      flags.customError ||
      flags.patternMismatch ||
      flags.rangeOverflow ||
      flags.rangeUnderflow ||
      flags.stepMismatch ||
      flags.tooLong ||
      flags.tooShort ||
      flags.typeMismatch ||
      flags.valueMissing
    );
  }
}

// WebIDL attributes are enumerable, in IDL order, so `for...in` over a
// ValidityState lists the flags (Umbraco.UI's FormControlMixin copies them so).
for (const name of [...Object.getOwnPropertyNames(ValidityState.prototype)]) {
  if (name !== "constructor") {
    Object.defineProperty(ValidityState.prototype, name, { enumerable: true });
  }
}

export interface DOMRectInit {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export interface DOMPointInit {
  x?: number;
  y?: number;
  z?: number;
  w?: number;
}

export interface DOMQuadInit {
  p1?: DOMPointInit;
  p2?: DOMPointInit;
  p3?: DOMPointInit;
  p4?: DOMPointInit;
}

/** The members of a DOMMatrixInit dictionary (Geometry Interfaces 1). */
export interface DOMMatrixInit {
  a?: number;
  b?: number;
  c?: number;
  d?: number;
  e?: number;
  f?: number;
  m11?: number;
  m12?: number;
  m13?: number;
  m14?: number;
  m21?: number;
  m22?: number;
  m23?: number;
  m24?: number;
  m31?: number;
  m32?: number;
  m33?: number;
  m34?: number;
  m41?: number;
  m42?: number;
  m43?: number;
  m44?: number;
  is2D?: boolean;
}

/**
 * A dictionary argument as WebIDL converts it: undefined and null are empty, and any other
 * value that isn't an object throws.
 */
export function dictionary<T extends object>(value: unknown, context: string): Partial<T> {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== "object" && typeof value !== "function") {
    throw new TypeError(
      `${context}: The provided value is not of type '${dictionaryName(context)}'.`
    );
  }
  return value as Partial<T>;
}

function dictionaryName(context: string): string {
  return context.includes("Quad")
    ? "DOMQuadInit"
    : context.includes("Rect")
      ? "DOMRectInit"
      : context.includes("Point")
        ? "DOMPointInit"
        : "DOMMatrixInit";
}

/**
 * An `unrestricted double` dictionary member or optional argument: absent (undefined) takes
 * the default.
 */
export function member(value: unknown, fallback: number): number {
  return value === undefined ? fallback : Number(value);
}

/**
 * A DOMMatrixInit validated and fixed up (Geometry Interfaces 1, section 6.1): the 16 values
 * m11, m12, ... m44 in that order, and whether the matrix is 2D. A 2D member and its alias
 * (a and m11, ...) must agree, and `is2D: true` with a 3D value throws.
 */
export function matrixFromInit(
  init: unknown,
  context = "Failed to execute 'fromMatrix' on 'DOMMatrixReadOnly'"
): { values: number[]; is2D: boolean } {
  const other = dictionary<DOMMatrixInit>(init, context);
  // Members in WebIDL's order: DOMMatrix2DInit's, then DOMMatrixInit's, each sorted.
  const a = other.a;
  const b = other.b;
  const c = other.c;
  const d = other.d;
  const e = other.e;
  const f = other.f;
  let m11 = other.m11;
  let m12 = other.m12;
  let m21 = other.m21;
  let m22 = other.m22;
  let m41 = other.m41;
  let m42 = other.m42;
  const is2DMember = other.is2D;
  const m13 = member(other.m13, 0);
  const m14 = member(other.m14, 0);
  const m23 = member(other.m23, 0);
  const m24 = member(other.m24, 0);
  const m31 = member(other.m31, 0);
  const m32 = member(other.m32, 0);
  const m33 = member(other.m33, 1);
  const m34 = member(other.m34, 0);
  const m43 = member(other.m43, 0);
  const m44 = member(other.m44, 1);
  const pairs: Array<[unknown, unknown, string, string]> = [
    [a, m11, "a", "m11"],
    [b, m12, "b", "m12"],
    [c, m21, "c", "m21"],
    [d, m22, "d", "m22"],
    [e, m41, "e", "m41"],
    [f, m42, "f", "m42"]
  ];
  for (const [alias, value, aliasName, name] of pairs) {
    if (alias !== undefined && value !== undefined) {
      const x = Number(alias);
      const y = Number(value);
      // SameValueZero: NaN matches NaN, and 0 matches -0.
      if (!(x === y || (Number.isNaN(x) && Number.isNaN(y)))) {
        throw new TypeError(
          `${context}: The '${aliasName}' property should equal the '${name}' property.`
        );
      }
    }
  }
  m11 = member(m11, member(a, 1));
  m12 = member(m12, member(b, 0));
  m21 = member(m21, member(c, 0));
  m22 = member(m22, member(d, 1));
  m41 = member(m41, member(e, 0));
  m42 = member(m42, member(f, 0));
  const flat =
    m13 === 0 &&
    m14 === 0 &&
    m23 === 0 &&
    m24 === 0 &&
    m31 === 0 &&
    m32 === 0 &&
    m34 === 0 &&
    m43 === 0 &&
    m33 === 1 &&
    m44 === 1;
  let is2D: boolean;
  if (is2DMember === undefined) {
    is2D = flat;
  } else {
    is2D = Boolean(is2DMember);
    if (is2D && !flat) {
      throw new TypeError(
        `${context}: The 'is2D' property is set to true but the input matrix is a 3D matrix.`
      );
    }
  }
  return {
    values: [m11, m12, m13, m14, m21, m22, m23, m24, m31, m32, m33, m34, m41, m42, m43, m44],
    is2D
  };
}

// The value attributes are prototype accessors over internal slots, as WebIDL defines them
// (Chromium: no own properties); the writable classes add setters.
let setPoint: (point: DOMPointReadOnly, index: number, value: number) => void;
let clonePoint: (value: object) => DOMPointReadOnly | undefined;

export class DOMPointReadOnly {
  #x: number;
  #y: number;
  #z: number;
  #w: number;

  static {
    setPoint = (point, index, value) => {
      if (index === 0) point.#x = value;
      else if (index === 1) point.#y = value;
      else if (index === 2) point.#z = value;
      else point.#w = value;
    };
    clonePoint = (value) => {
      if (!(#x in value)) {
        return undefined;
      }
      const Point = value instanceof DOMPoint ? DOMPoint : DOMPointReadOnly;
      return new Point(value.#x, value.#y, value.#z, value.#w);
    };
  }

  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.#x = Number(x);
    this.#y = Number(y);
    this.#z = Number(z);
    this.#w = Number(w);
  }

  get x(): number {
    return this.#x;
  }

  get y(): number {
    return this.#y;
  }

  get z(): number {
    return this.#z;
  }

  get w(): number {
    return this.#w;
  }

  static fromPoint(other?: DOMPointInit): DOMPointReadOnly {
    const point = dictionary<DOMPointInit>(
      other,
      "Failed to execute 'fromPoint' on 'DOMPointReadOnly'"
    );
    return new DOMPointReadOnly(
      member(point.x, 0),
      member(point.y, 0),
      member(point.z, 0),
      member(point.w, 1)
    );
  }

  /** The point transformed by `matrix` (a DOMMatrix or a DOMMatrixInit), as a DOMPoint. */
  matrixTransform(matrix?: DOMMatrixInit): DOMPoint {
    const { values: m } = matrixFromInit(
      matrix,
      "Failed to execute 'matrixTransform' on 'DOMPointReadOnly'"
    );
    return transformPoint(m, this.#x, this.#y, this.#z, this.#w);
  }

  toJSON(): Record<string, number> {
    return { x: this.#x, y: this.#y, z: this.#z, w: this.#w };
  }
}

/** The point (x, y, z, w) transformed by the 16 values m11 ... m44, as a DOMPoint. */
export function transformPoint(
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  w: number
): DOMPoint {
  return new DOMPoint(
    m[0] * x + m[4] * y + m[8] * z + m[12] * w,
    m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    m[2] * x + m[6] * y + m[10] * z + m[14] * w,
    m[3] * x + m[7] * y + m[11] * z + m[15] * w
  );
}

export class DOMPoint extends DOMPointReadOnly {
  static override fromPoint(other?: DOMPointInit): DOMPoint {
    const point = dictionary<DOMPointInit>(other, "Failed to execute 'fromPoint' on 'DOMPoint'");
    return new DOMPoint(
      member(point.x, 0),
      member(point.y, 0),
      member(point.z, 0),
      member(point.w, 1)
    );
  }

  override get x(): number {
    return super.x;
  }

  override set x(value: number) {
    setPoint(this, 0, Number(value));
  }

  override get y(): number {
    return super.y;
  }

  override set y(value: number) {
    setPoint(this, 1, Number(value));
  }

  override get z(): number {
    return super.z;
  }

  override set z(value: number) {
    setPoint(this, 2, Number(value));
  }

  override get w(): number {
    return super.w;
  }

  override set w(value: number) {
    setPoint(this, 3, Number(value));
  }
}

let setRect: (rect: DOMRectReadOnly, index: number, value: number) => void;
let cloneRect: (value: object) => DOMRectReadOnly | undefined;

export class DOMRectReadOnly {
  #x: number;
  #y: number;
  #width: number;
  #height: number;

  static {
    setRect = (rect, index, value) => {
      if (index === 0) rect.#x = value;
      else if (index === 1) rect.#y = value;
      else if (index === 2) rect.#width = value;
      else rect.#height = value;
    };
    cloneRect = (value) => {
      if (!(#x in value)) {
        return undefined;
      }
      const Rect = value instanceof DOMRect ? DOMRect : DOMRectReadOnly;
      return new Rect(value.#x, value.#y, value.#width, value.#height);
    };
  }

  constructor(x = 0, y = 0, width = 0, height = 0) {
    this.#x = Number(x);
    this.#y = Number(y);
    this.#width = Number(width);
    this.#height = Number(height);
  }

  get x(): number {
    return this.#x;
  }

  get y(): number {
    return this.#y;
  }

  get width(): number {
    return this.#width;
  }

  get height(): number {
    return this.#height;
  }

  // The edges allow for negative sizes: top is the smaller of y and y + height.
  get top(): number {
    return Math.min(this.#y, this.#y + this.#height);
  }

  get right(): number {
    return Math.max(this.#x, this.#x + this.#width);
  }

  get bottom(): number {
    return Math.max(this.#y, this.#y + this.#height);
  }

  get left(): number {
    return Math.min(this.#x, this.#x + this.#width);
  }

  static fromRect(other?: DOMRectInit): DOMRectReadOnly {
    const rect = dictionary<DOMRectInit>(
      other,
      "Failed to execute 'fromRect' on 'DOMRectReadOnly'"
    );
    return new DOMRectReadOnly(
      member(rect.x, 0),
      member(rect.y, 0),
      member(rect.width, 0),
      member(rect.height, 0)
    );
  }

  toJSON(): Record<string, number> {
    return {
      x: this.#x,
      y: this.#y,
      width: this.#width,
      height: this.#height,
      top: this.top,
      right: this.right,
      bottom: this.bottom,
      left: this.left
    };
  }
}

export class DOMRect extends DOMRectReadOnly {
  static override fromRect(other?: DOMRectInit): DOMRect {
    const rect = dictionary<DOMRectInit>(other, "Failed to execute 'fromRect' on 'DOMRect'");
    return new DOMRect(
      member(rect.x, 0),
      member(rect.y, 0),
      member(rect.width, 0),
      member(rect.height, 0)
    );
  }

  override get x(): number {
    return super.x;
  }

  override set x(value: number) {
    setRect(this, 0, Number(value));
  }

  override get y(): number {
    return super.y;
  }

  override set y(value: number) {
    setRect(this, 1, Number(value));
  }

  override get width(): number {
    return super.width;
  }

  override set width(value: number) {
    setRect(this, 2, Number(value));
  }

  override get height(): number {
    return super.height;
  }

  override set height(value: number) {
    setRect(this, 3, Number(value));
  }
}

let cloneQuad: (value: object) => DOMQuad | undefined;

export class DOMQuad {
  readonly #p1: DOMPoint;
  readonly #p2: DOMPoint;
  readonly #p3: DOMPoint;
  readonly #p4: DOMPoint;

  static {
    cloneQuad = (value) =>
      #p1 in value ? new DOMQuad(value.#p1, value.#p2, value.#p3, value.#p4) : undefined;
  }

  constructor(p1?: DOMPointInit, p2?: DOMPointInit, p3?: DOMPointInit, p4?: DOMPointInit) {
    this.#p1 = DOMPoint.fromPoint(p1);
    this.#p2 = DOMPoint.fromPoint(p2);
    this.#p3 = DOMPoint.fromPoint(p3);
    this.#p4 = DOMPoint.fromPoint(p4);
  }

  static fromRect(other?: DOMRectInit): DOMQuad {
    const rect = dictionary<DOMRectInit>(other, "Failed to execute 'fromRect' on 'DOMQuad'");
    const x = member(rect.x, 0);
    const y = member(rect.y, 0);
    const width = member(rect.width, 0);
    const height = member(rect.height, 0);
    return new DOMQuad(
      { x, y },
      { x: x + width, y },
      { x: x + width, y: y + height },
      { x, y: y + height }
    );
  }

  static fromQuad(other?: DOMQuadInit): DOMQuad {
    const quad = dictionary<DOMQuadInit>(other, "Failed to execute 'fromQuad' on 'DOMQuad'");
    return new DOMQuad(quad.p1, quad.p2, quad.p3, quad.p4);
  }

  get p1(): DOMPoint {
    return this.#p1;
  }

  get p2(): DOMPoint {
    return this.#p2;
  }

  get p3(): DOMPoint {
    return this.#p3;
  }

  get p4(): DOMPoint {
    return this.#p4;
  }

  getBounds(): DOMRect {
    const xs = [this.#p1.x, this.#p2.x, this.#p3.x, this.#p4.x];
    const ys = [this.#p1.y, this.#p2.y, this.#p3.y, this.#p4.y];
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return new DOMRect(left, top, Math.max(...xs) - left, Math.max(...ys) - top);
  }

  toJSON(): Record<string, DOMPoint> {
    return { p1: this.#p1, p2: this.#p2, p3: this.#p3, p4: this.#p4 };
  }
}

/**
 * A copy of `value` if it is a DOMRect(ReadOnly), DOMPoint(ReadOnly) or DOMQuad, as the
 * structured clone algorithm makes one (they are [Serializable]): the same interface and
 * values, without expandos. Otherwise undefined.
 */
export function cloneGeometry(value: object): object | undefined {
  return cloneRect(value) ?? clonePoint(value) ?? cloneQuad(value);
}

/**
 * A list of rects, as getClientRects() returns: array-like with indexed properties, `length`,
 * `item()` and iteration, but not an Array (Chromium).
 */
export class DOMRectList {
  readonly #items: DOMRect[];
  [index: number]: DOMRect;

  constructor(symbol?: symbol, items: DOMRect[] = []) {
    if (symbol !== ILLEGAL_CONSTRUCTOR_SYMBOL) {
      throw new TypeError("Illegal constructor");
    }
    this.#items = items;
    for (let index = 0; index < items.length; index++) {
      Object.defineProperty(this, index, {
        value: items[index],
        enumerable: true,
        configurable: true
      });
    }
  }

  get length(): number {
    return this.#items.length;
  }

  item(index: number): DOMRect | null {
    return this.#items[index >>> 0] ?? null;
  }

  declare [Symbol.iterator]: () => IterableIterator<DOMRect>;
}

Object.defineProperty(DOMRectList.prototype, Symbol.iterator, {
  value: Array.prototype.values,
  writable: true,
  configurable: true
});
