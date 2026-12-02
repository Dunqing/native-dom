import { DOMPoint, type DOMPointInit } from "./geometry.js";

export type DOMMatrixInit =
  | string
  | number[]
  | Float32Array
  | Float64Array
  | Partial<DOMMatrixJSON>;

export interface DOMMatrixJSON {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  m11: number;
  m12: number;
  m13: number;
  m14: number;
  m21: number;
  m22: number;
  m23: number;
  m24: number;
  m31: number;
  m32: number;
  m33: number;
  m34: number;
  m41: number;
  m42: number;
  m43: number;
  m44: number;
  is2D: boolean;
  isIdentity: boolean;
}

const m11Symbol = Symbol.for("m11");
const m12Symbol = Symbol.for("m12");
const m13Symbol = Symbol.for("m13");
const m14Symbol = Symbol.for("m14");
const m21Symbol = Symbol.for("m21");
const m22Symbol = Symbol.for("m22");
const m23Symbol = Symbol.for("m23");
const m24Symbol = Symbol.for("m24");
const m31Symbol = Symbol.for("m31");
const m32Symbol = Symbol.for("m32");
const m33Symbol = Symbol.for("m33");
const m34Symbol = Symbol.for("m34");
const m41Symbol = Symbol.for("m41");
const m42Symbol = Symbol.for("m42");
const m43Symbol = Symbol.for("m43");
const m44Symbol = Symbol.for("m44");

const matrixKeys = [
  "m11",
  "m12",
  "m13",
  "m14",
  "m21",
  "m22",
  "m23",
  "m24",
  "m31",
  "m32",
  "m33",
  "m34",
  "m41",
  "m42",
  "m43",
  "m44"
] as const;

const matrixSymbols = {
  m11: m11Symbol,
  m12: m12Symbol,
  m13: m13Symbol,
  m14: m14Symbol,
  m21: m21Symbol,
  m22: m22Symbol,
  m23: m23Symbol,
  m24: m24Symbol,
  m31: m31Symbol,
  m32: m32Symbol,
  m33: m33Symbol,
  m34: m34Symbol,
  m41: m41Symbol,
  m42: m42Symbol,
  m43: m43Symbol,
  m44: m44Symbol
} as const;

const identityValues = {
  m11: 1,
  m12: 0,
  m13: 0,
  m14: 0,
  m21: 0,
  m22: 1,
  m23: 0,
  m24: 0,
  m31: 0,
  m32: 0,
  m33: 1,
  m34: 0,
  m41: 0,
  m42: 0,
  m43: 0,
  m44: 1
};

type MatrixKey = (typeof matrixKeys)[number];
type MatrixValues = Record<MatrixKey, number>;

export class DOMMatrixReadOnly {
  [m11Symbol] = 1;
  [m12Symbol] = 0;
  [m13Symbol] = 0;
  [m14Symbol] = 0;
  [m21Symbol] = 0;
  [m22Symbol] = 1;
  [m23Symbol] = 0;
  [m24Symbol] = 0;
  [m31Symbol] = 0;
  [m32Symbol] = 0;
  [m33Symbol] = 1;
  [m34Symbol] = 0;
  [m41Symbol] = 0;
  [m42Symbol] = 0;
  [m43Symbol] = 0;
  [m44Symbol] = 1;

  constructor(init?: DOMMatrixInit) {
    if (init !== undefined && init !== "none") {
      this._setMatrixValue(init);
    }
  }

  get a(): number {
    return this.m11;
  }

  get b(): number {
    return this.m12;
  }

  get c(): number {
    return this.m21;
  }

  get d(): number {
    return this.m22;
  }

  get e(): number {
    return this.m41;
  }

  get f(): number {
    return this.m42;
  }

  get m11(): number {
    return this[m11Symbol];
  }

  get m12(): number {
    return this[m12Symbol];
  }

  get m13(): number {
    return this[m13Symbol];
  }

  get m14(): number {
    return this[m14Symbol];
  }

  get m21(): number {
    return this[m21Symbol];
  }

  get m22(): number {
    return this[m22Symbol];
  }

  get m23(): number {
    return this[m23Symbol];
  }

  get m24(): number {
    return this[m24Symbol];
  }

  get m31(): number {
    return this[m31Symbol];
  }

  get m32(): number {
    return this[m32Symbol];
  }

  get m33(): number {
    return this[m33Symbol];
  }

  get m34(): number {
    return this[m34Symbol];
  }

  get m41(): number {
    return this[m41Symbol];
  }

  get m42(): number {
    return this[m42Symbol];
  }

  get m43(): number {
    return this[m43Symbol];
  }

  get m44(): number {
    return this[m44Symbol];
  }

  get isIdentity(): boolean {
    return matrixKeys.every((key) => this._get(key) === identityValues[key]);
  }

  get is2D(): boolean {
    return (
      this.m31 === 0 &&
      this.m32 === 0 &&
      this.m33 === 1 &&
      this.m34 === 0 &&
      this.m43 === 0 &&
      this.m44 === 1
    );
  }

  static fromMatrix(matrix: Partial<DOMMatrixJSON>): DOMMatrixReadOnly {
    const instance = new this();
    instance._setValues(normalizeMatrixLike(matrix));
    return instance;
  }

  static fromFloat32Array(array: Float32Array): DOMMatrixReadOnly {
    return this._fromArray(array);
  }

  static fromFloat64Array(array: Float64Array): DOMMatrixReadOnly {
    return this._fromArray(array);
  }

  toFloat32Array(is2D = false): Float32Array {
    return Float32Array.from(this._toArray(is2D));
  }

  toFloat64Array(is2D = false): Float64Array {
    return Float64Array.from(this._toArray(is2D));
  }

  toString(): string {
    const is2D = this.is2D;
    return `${is2D ? "matrix" : "matrix3d"}(${this._toArray(is2D).join(", ")})`;
  }

  toJSON(): DOMMatrixJSON {
    return {
      m11: this.m11,
      m12: this.m12,
      m13: this.m13,
      m14: this.m14,
      m21: this.m21,
      m22: this.m22,
      m23: this.m23,
      m24: this.m24,
      m31: this.m31,
      m32: this.m32,
      m33: this.m33,
      m34: this.m34,
      m41: this.m41,
      m42: this.m42,
      m43: this.m43,
      m44: this.m44,
      a: this.a,
      b: this.b,
      c: this.c,
      d: this.d,
      e: this.e,
      f: this.f,
      is2D: this.is2D,
      isIdentity: this.isIdentity
    };
  }

  multiply(secondMatrix: Partial<DOMMatrixJSON>): DOMMatrixReadOnly {
    return this._clone()._multiplySelf(secondMatrix);
  }

  translate(x = 0, y = 0, z = 0): DOMMatrixReadOnly {
    return this._clone()._translateSelf(x, y, z);
  }

  scale(
    scaleX?: number,
    scaleY?: number,
    scaleZ = 1,
    originX = 0,
    originY = 0,
    originZ = 0
  ): DOMMatrixReadOnly {
    return this._clone()._scaleSelf(scaleX, scaleY, scaleZ, originX, originY, originZ);
  }

  scale3d(scale = 1, originX = 0, originY = 0, originZ = 0): DOMMatrixReadOnly {
    return this._clone()._scale3dSelf(scale, originX, originY, originZ);
  }

  scaleNonUniform(scaleX = 1, scaleY = 1): DOMMatrixReadOnly {
    return this._clone()._scaleNonUniformSelf(scaleX, scaleY);
  }

  rotateAxisAngle(x = 0, y = 0, z = 0, angle = 0): DOMMatrixReadOnly {
    return this._clone()._rotateAxisAngleSelf(x, y, z, angle);
  }

  rotate(x = 0, y?: number, z?: number): DOMMatrixReadOnly {
    return this._clone()._rotateSelf(x, y, z);
  }

  rotateFromVector(x = 0, y = 0): DOMMatrixReadOnly {
    return this._clone()._rotateFromVectorSelf(x, y);
  }

  skewX(angle: number): DOMMatrixReadOnly {
    return this._clone()._skewXSelf(angle);
  }

  skewY(angle: number): DOMMatrixReadOnly {
    return this._clone()._skewYSelf(angle);
  }

  flipX(): DOMMatrixReadOnly {
    return this._clone()._flipXSelf();
  }

  flipY(): DOMMatrixReadOnly {
    return this._clone()._flipYSelf();
  }

  inverse(): DOMMatrixReadOnly {
    return this._clone()._invertSelf();
  }

  transformPoint(point: DOMPointInit): DOMPoint {
    const xPoint = point.x ?? 0;
    const yPoint = point.y ?? 0;
    const zPoint = point.z ?? 0;
    const wPoint = point.w ?? 1;
    return new DOMPoint(
      this.m11 * xPoint + this.m21 * yPoint + this.m31 * zPoint + this.m41 * wPoint,
      this.m12 * xPoint + this.m22 * yPoint + this.m32 * zPoint + this.m42 * wPoint,
      this.m13 * xPoint + this.m23 * yPoint + this.m33 * zPoint + this.m43 * wPoint,
      this.m14 * xPoint + this.m24 * yPoint + this.m34 * zPoint + this.m44 * wPoint
    );
  }

  protected _setMatrixValue(source: DOMMatrixInit): void {
    const matrix =
      typeof source === "string"
        ? (this.constructor as typeof DOMMatrixReadOnly)._fromString(source)
        : Array.isArray(source) || source instanceof Float32Array || source instanceof Float64Array
          ? (this.constructor as typeof DOMMatrixReadOnly)._fromArray(source)
          : (this.constructor as typeof DOMMatrixReadOnly).fromMatrix(source);
    for (const key of matrixKeys) {
      this._set(key, matrix._get(key));
    }
  }

  protected _multiplySelf(matrixLike: Partial<DOMMatrixJSON>): this {
    const matrix = normalizeMatrixLike(matrixLike);
    const m11 =
      this.m11 * matrix.m11 + this.m21 * matrix.m12 + this.m31 * matrix.m13 + this.m41 * matrix.m14;
    const m21 =
      this.m11 * matrix.m21 + this.m21 * matrix.m22 + this.m31 * matrix.m23 + this.m41 * matrix.m24;
    const m31 =
      this.m11 * matrix.m31 + this.m21 * matrix.m32 + this.m31 * matrix.m33 + this.m41 * matrix.m34;
    const m41 =
      this.m11 * matrix.m41 + this.m21 * matrix.m42 + this.m31 * matrix.m43 + this.m41 * matrix.m44;
    const m12 =
      this.m12 * matrix.m11 + this.m22 * matrix.m12 + this.m32 * matrix.m13 + this.m42 * matrix.m14;
    const m22 =
      this.m12 * matrix.m21 + this.m22 * matrix.m22 + this.m32 * matrix.m23 + this.m42 * matrix.m24;
    const m32 =
      this.m12 * matrix.m31 + this.m22 * matrix.m32 + this.m32 * matrix.m33 + this.m42 * matrix.m34;
    const m42 =
      this.m12 * matrix.m41 + this.m22 * matrix.m42 + this.m32 * matrix.m43 + this.m42 * matrix.m44;
    const m13 =
      this.m13 * matrix.m11 + this.m23 * matrix.m12 + this.m33 * matrix.m13 + this.m43 * matrix.m14;
    const m23 =
      this.m13 * matrix.m21 + this.m23 * matrix.m22 + this.m33 * matrix.m23 + this.m43 * matrix.m24;
    const m33 =
      this.m13 * matrix.m31 + this.m23 * matrix.m32 + this.m33 * matrix.m33 + this.m43 * matrix.m34;
    const m43 =
      this.m13 * matrix.m41 + this.m23 * matrix.m42 + this.m33 * matrix.m43 + this.m43 * matrix.m44;
    const m14 =
      this.m14 * matrix.m11 + this.m24 * matrix.m12 + this.m34 * matrix.m13 + this.m44 * matrix.m14;
    const m24 =
      this.m14 * matrix.m21 + this.m24 * matrix.m22 + this.m34 * matrix.m23 + this.m44 * matrix.m24;
    const m34 =
      this.m14 * matrix.m31 + this.m24 * matrix.m32 + this.m34 * matrix.m33 + this.m44 * matrix.m34;
    const m44 =
      this.m14 * matrix.m41 + this.m24 * matrix.m42 + this.m34 * matrix.m43 + this.m44 * matrix.m44;
    this._setValues({
      m11,
      m12,
      m13,
      m14,
      m21,
      m22,
      m23,
      m24,
      m31,
      m32,
      m33,
      m34,
      m41,
      m42,
      m43,
      m44
    });
    return this;
  }

  protected _translateSelf(x = 0, y = 0, z = 0): this {
    return this._multiplySelf(matrixFromArray([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]));
  }

  protected _scaleSelf(
    scaleX?: number,
    scaleY?: number,
    scaleZ = 1,
    originX = 0,
    originY = 0,
    originZ = 0
  ): this {
    scaleX = scaleX === undefined ? 1 : Number(scaleX);
    scaleY = scaleY === undefined ? scaleX : Number(scaleY);
    if (originX !== 0 || originY !== 0 || originZ !== 0) {
      this._translateSelf(originX, originY, originZ);
    }
    if (scaleX !== 1 || scaleY !== 1 || scaleZ !== 1) {
      this._multiplySelf(
        matrixFromArray([scaleX, 0, 0, 0, 0, scaleY, 0, 0, 0, 0, scaleZ, 0, 0, 0, 0, 1])
      );
    }
    if (originX !== 0 || originY !== 0 || originZ !== 0) {
      this._translateSelf(-originX, -originY, -originZ);
    }
    return this;
  }

  protected _scale3dSelf(scale = 1, originX = 0, originY = 0, originZ = 0): this {
    return this._scaleSelf(scale, scale, scale, originX, originY, originZ);
  }

  protected _scaleNonUniformSelf(scaleX = 1, scaleY = 1): this {
    return this._scaleSelf(scaleX, scaleY, 1);
  }

  protected _rotateAxisAngleSelf(x = 0, y = 0, z = 0, angle = 0): this {
    x = Number(x);
    y = Number(y);
    z = Number(z);
    angle = Number(angle);
    const length = Math.hypot(x, y, z);
    if (length === 0) {
      return this;
    }
    if (length !== 1) {
      x /= length;
      y /= length;
      z /= length;
    }
    const alpha = -((angle * Math.PI) / 360);
    const sc = Math.sin(alpha) * Math.cos(alpha);
    const sq = Math.sin(alpha) * Math.sin(alpha);
    const m11 = round(1 - 2 * (y * y + z * z) * sq);
    const m12 = round(2 * (x * y * sq + z * sc));
    const m13 = round(2 * (x * z * sq - y * sc));
    const m21 = round(2 * (x * y * sq - z * sc));
    const m22 = round(1 - 2 * (x * x + z * z) * sq);
    const m23 = round(2 * (y * z * sq + x * sc));
    const m31 = round(2 * (x * z * sq + y * sc));
    const m32 = round(2 * (y * z * sq - x * sc));
    const m33 = round(1 - 2 * (x * x + y * y) * sq);
    return this._multiplySelf(
      matrixFromArray([m11, m21, m31, 0, m12, m22, m32, 0, m13, m23, m33, 0, 0, 0, 0, 1])
    );
  }

  protected _rotateSelf(x = 0, y?: number, z?: number): this {
    if (y === undefined && z === undefined) {
      z = x;
      x = 0;
      y = 0;
    }
    y ??= 0;
    z ??= 0;
    if (z !== 0) this._rotateAxisAngleSelf(0, 0, 1, z);
    if (y !== 0) this._rotateAxisAngleSelf(0, 1, 0, y);
    if (x !== 0) this._rotateAxisAngleSelf(1, 0, 0, x);
    return this;
  }

  protected _rotateFromVectorSelf(x = 0, y = 0): this {
    if (x !== 0 || y !== 0) {
      this._rotateSelf((Math.atan2(y, x) * 180) / Math.PI);
    }
    return this;
  }

  protected _skewXSelf(angle: number): this {
    return this._multiplySelf({ ...identityValues, m21: Math.tan((angle * Math.PI) / 180) });
  }

  protected _skewYSelf(angle: number): this {
    return this._multiplySelf({ ...identityValues, m12: Math.tan((angle * Math.PI) / 180) });
  }

  protected _flipXSelf(): this {
    return this._multiplySelf(matrixFromArray([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
  }

  protected _flipYSelf(): this {
    return this._multiplySelf(matrixFromArray([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
  }

  protected _invertSelf(): this {
    const inv = invertMatrix(this._values());
    this._setValues(inv);
    return this;
  }

  protected _clone(): DOMMatrixReadOnly {
    return new (this.constructor as typeof DOMMatrixReadOnly)(this.toJSON());
  }

  protected static _fromArray(array: number[] | Float32Array | Float64Array): DOMMatrixReadOnly {
    const instance = new this();
    instance._setValues(matrixFromArray(array));
    return instance;
  }

  protected static _fromString(source: string): DOMMatrixReadOnly {
    const matrix = new this();
    const regexp = /([a-zA-Z0-9]+)\(([^)]+)\)/g;
    let match: RegExpExecArray | null;
    while ((match = regexp.exec(source))) {
      const name = match[1];
      const parameters = match[2].split(/[\s,]+/).map((value) => this._getLength(value));
      const [x, y, z, a] = parameters;
      switch (name) {
        case "perspective":
          if (isUsableNumber(x) && x !== 0 && y === undefined && z === undefined)
            matrix._set("m34", -1 / x);
          break;
        case "translate":
          if (isUsableNumber(x) && z === undefined) matrix._translateSelf(x, y || 0, 0);
          break;
        case "translate3d":
          if (isUsableNumber(x) && isUsableNumber(y) && isUsableNumber(z))
            matrix._translateSelf(x, y, z);
          break;
        case "translateX":
          if (isUsableNumber(x) && y === undefined && z === undefined) matrix._translateSelf(x);
          break;
        case "translateY":
          if (isUsableNumber(x) && y === undefined && z === undefined) matrix._translateSelf(0, x);
          break;
        case "translateZ":
          if (isUsableNumber(x) && y === undefined && z === undefined)
            matrix._translateSelf(0, 0, x);
          break;
        case "matrix":
        case "matrix3d":
          if (parameters.length === 6 || parameters.length === 16)
            matrix._setMatrixValue(matrixFromArray(parameters));
          break;
        case "rotate":
        case "rotateZ":
          if (isUsableNumber(x) && y === undefined && z === undefined) matrix._rotateSelf(0, 0, x);
          break;
        case "rotateX":
          if (isUsableNumber(x) && y === undefined && z === undefined) matrix._rotateSelf(x, 0, 0);
          break;
        case "rotateY":
          if (isUsableNumber(x) && y === undefined && z === undefined) matrix._rotateSelf(0, x, 0);
          break;
        case "rotate3d":
          if (isUsableNumber(x) && isUsableNumber(y) && isUsableNumber(z) && isUsableNumber(a))
            matrix._rotateAxisAngleSelf(x, y, z, a);
          break;
        case "scale":
          if (isUsableNumber(x) && x !== 1 && z === undefined)
            matrix._scaleSelf(x, isUsableNumber(y) ? y : x);
          break;
        case "scale3d":
          if (isUsableNumber(x) && isUsableNumber(y) && isUsableNumber(z))
            matrix._scaleSelf(x, y, z);
          break;
        case "scaleX":
          if (isUsableNumber(x) && y === undefined && z === undefined) matrix._scaleSelf(x, 1, 1);
          break;
        case "scaleY":
          if (isUsableNumber(x) && y === undefined && z === undefined) matrix._scaleSelf(1, x, 1);
          break;
        case "scaleZ":
          if (isUsableNumber(x) && y === undefined && z === undefined) matrix._scaleSelf(1, 1, x);
          break;
        case "skew":
          if (isUsableNumber(x)) matrix._skewXSelf(x);
          if (isUsableNumber(y)) matrix._skewYSelf(y);
          break;
        case "skewX":
          if (isUsableNumber(x) && y === undefined) matrix._skewXSelf(x);
          break;
        case "skewY":
          if (isUsableNumber(x) && y === undefined) matrix._skewYSelf(x);
          break;
        default:
          throw new TypeError(
            `Failed to execute 'setMatrixValue' on '${this.name}': Unknown transform function '${name}'.`
          );
      }
    }
    return matrix;
  }

  protected static _getLength(length: string): number {
    const value = Number.parseFloat(length);
    const unit = length.replace(value.toString(), "");
    switch (unit) {
      case "rem":
      case "em":
      case "vw":
      case "vh":
      case "%":
      case "vmin":
      case "vmax":
        throw new SyntaxError(
          `Failed to construct '${this.name}': Lengths must be absolute, not relative`
        );
      case "rad":
        return value * (180 / Math.PI);
      case "turn":
        return value * 360;
      case "px":
        return value;
      case "cm":
        return value * 37.7812;
      case "mm":
        return value * 3.7781;
      case "in":
        return value * 96;
      case "pt":
        return value * 1.3281;
      case "pc":
        return value * 16;
      case "Q":
        return value * 0.945;
      default:
        return value;
    }
  }

  protected _toArray(is2D = false): number[] {
    return is2D
      ? [this.m11, this.m12, this.m21, this.m22, this.m41, this.m42]
      : matrixKeys.map((key) => this._get(key));
  }

  _values(): MatrixValues {
    return Object.fromEntries(matrixKeys.map((key) => [key, this._get(key)])) as MatrixValues;
  }

  protected _get(key: MatrixKey): number {
    return this[matrixSymbols[key]];
  }

  protected _set(key: MatrixKey, value: number): void {
    this[matrixSymbols[key]] = value;
  }

  protected _setValues(values: MatrixValues): void {
    for (const key of matrixKeys) {
      this._set(key, values[key]);
    }
  }
}

export class DOMMatrix extends DOMMatrixReadOnly {
  set a(value: number) {
    this[m11Symbol] = value;
  }
  override get a(): number {
    return this.m11;
  }
  set b(value: number) {
    this[m12Symbol] = value;
  }
  override get b(): number {
    return this.m12;
  }
  set c(value: number) {
    this[m21Symbol] = value;
  }
  override get c(): number {
    return this.m21;
  }
  set d(value: number) {
    this[m22Symbol] = value;
  }
  override get d(): number {
    return this.m22;
  }
  set e(value: number) {
    this[m41Symbol] = value;
  }
  override get e(): number {
    return this.m41;
  }
  set f(value: number) {
    this[m42Symbol] = value;
  }
  override get f(): number {
    return this.m42;
  }

  set m11(value: number) {
    this[m11Symbol] = value;
  }
  override get m11(): number {
    return this[m11Symbol];
  }
  set m12(value: number) {
    this[m12Symbol] = value;
  }
  override get m12(): number {
    return this[m12Symbol];
  }
  set m13(value: number) {
    this[m13Symbol] = value;
  }
  override get m13(): number {
    return this[m13Symbol];
  }
  set m14(value: number) {
    this[m14Symbol] = value;
  }
  override get m14(): number {
    return this[m14Symbol];
  }
  set m21(value: number) {
    this[m21Symbol] = value;
  }
  override get m21(): number {
    return this[m21Symbol];
  }
  set m22(value: number) {
    this[m22Symbol] = value;
  }
  override get m22(): number {
    return this[m22Symbol];
  }
  set m23(value: number) {
    this[m23Symbol] = value;
  }
  override get m23(): number {
    return this[m23Symbol];
  }
  set m24(value: number) {
    this[m24Symbol] = value;
  }
  override get m24(): number {
    return this[m24Symbol];
  }
  set m31(value: number) {
    this[m31Symbol] = value;
  }
  override get m31(): number {
    return this[m31Symbol];
  }
  set m32(value: number) {
    this[m32Symbol] = value;
  }
  override get m32(): number {
    return this[m32Symbol];
  }
  set m33(value: number) {
    this[m33Symbol] = value;
  }
  override get m33(): number {
    return this[m33Symbol];
  }
  set m34(value: number) {
    this[m34Symbol] = value;
  }
  override get m34(): number {
    return this[m34Symbol];
  }
  set m41(value: number) {
    this[m41Symbol] = value;
  }
  override get m41(): number {
    return this[m41Symbol];
  }
  set m42(value: number) {
    this[m42Symbol] = value;
  }
  override get m42(): number {
    return this[m42Symbol];
  }
  set m43(value: number) {
    this[m43Symbol] = value;
  }
  override get m43(): number {
    return this[m43Symbol];
  }
  set m44(value: number) {
    this[m44Symbol] = value;
  }
  override get m44(): number {
    return this[m44Symbol];
  }

  setMatrixValue(source?: DOMMatrixInit): DOMMatrix {
    if (source !== undefined) this._setMatrixValue(source);
    return this;
  }

  multiplySelf(secondMatrix: Partial<DOMMatrixJSON>): DOMMatrix {
    return this._multiplySelf(secondMatrix);
  }

  translateSelf(x = 0, y = 0, z = 0): DOMMatrix {
    return this._translateSelf(x, y, z);
  }

  scaleSelf(
    scaleX?: number,
    scaleY?: number,
    scaleZ = 1,
    originX = 0,
    originY = 0,
    originZ = 0
  ): DOMMatrix {
    return this._scaleSelf(scaleX, scaleY, scaleZ, originX, originY, originZ);
  }

  scale3dSelf(scale = 1, originX = 0, originY = 0, originZ = 0): DOMMatrix {
    return this._scale3dSelf(scale, originX, originY, originZ);
  }

  scaleNonUniformSelf(scaleX = 1, scaleY = 1): DOMMatrix {
    return this._scaleNonUniformSelf(scaleX, scaleY);
  }

  rotateAxisAngleSelf(x = 0, y = 0, z = 0, angle = 0): DOMMatrix {
    return this._rotateAxisAngleSelf(x, y, z, angle);
  }

  rotateSelf(x = 0, y?: number, z?: number): DOMMatrix {
    return this._rotateSelf(x, y, z);
  }

  rotateFromVectorSelf(x = 0, y = 0): DOMMatrix {
    return this._rotateFromVectorSelf(x, y);
  }

  skewXSelf(angle: number): DOMMatrix {
    return this._skewXSelf(angle);
  }

  skewYSelf(angle: number): DOMMatrix {
    return this._skewYSelf(angle);
  }

  flipXSelf(): DOMMatrix {
    return this._flipXSelf();
  }

  flipYSelf(): DOMMatrix {
    return this._flipYSelf();
  }

  invertSelf(): DOMMatrix {
    return this._invertSelf();
  }
}

function matrixFromArray(array: ArrayLike<number>): MatrixValues {
  if (array.length === 16) {
    return Object.fromEntries(
      matrixKeys.map((key, index) => [key, Number(array[index])])
    ) as MatrixValues;
  }
  if (array.length === 6) {
    const [m11, m12, m21, m22, m41, m42] = Array.from(array, Number);
    return { ...identityValues, m11, m12, m21, m22, m41, m42 };
  }
  throw new TypeError(
    `Failed to construct 'DOMMatrix': '${String(array)}' is not a compatible array.`
  );
}

function normalizeMatrixLike(matrixLike: Partial<DOMMatrixJSON>): MatrixValues {
  if (matrixLike instanceof DOMMatrixReadOnly) {
    return matrixLike._values();
  }
  const matrix = { ...identityValues, ...matrixLike } as Partial<DOMMatrixJSON> & MatrixValues;
  if (matrixLike.m11 === undefined && matrixLike.a !== undefined) {
    matrix.m11 = Number(matrixLike.a);
    matrix.m12 = Number(matrixLike.b ?? 0);
    matrix.m21 = Number(matrixLike.c ?? 0);
    matrix.m22 = Number(matrixLike.d ?? 1);
    matrix.m41 = Number(matrixLike.e ?? 0);
    matrix.m42 = Number(matrixLike.f ?? 0);
  }
  return matrix;
}

function round(value: number, decimals = 1e15): number {
  return Math.round(value * decimals) / decimals;
}

function isUsableNumber(value: number | undefined): value is number {
  return !Number.isNaN(Number(value));
}

function invertMatrix(values: MatrixValues): MatrixValues {
  const { m11, m12, m13, m14, m21, m22, m23, m24, m31, m32, m33, m34, m41, m42, m43, m44 } = values;
  const inv11 =
    m22 * m33 * m44 -
    m22 * m34 * m43 -
    m32 * m23 * m44 +
    m32 * m24 * m43 +
    m42 * m23 * m34 -
    m42 * m24 * m33;
  const inv12 =
    -m12 * m33 * m44 +
    m12 * m34 * m43 +
    m32 * m13 * m44 -
    m32 * m14 * m43 -
    m42 * m13 * m34 +
    m42 * m14 * m33;
  const inv13 =
    m12 * m23 * m44 -
    m12 * m24 * m43 -
    m22 * m13 * m44 +
    m22 * m14 * m43 +
    m42 * m13 * m24 -
    m42 * m14 * m23;
  const inv14 =
    -m12 * m23 * m34 +
    m12 * m24 * m33 +
    m22 * m13 * m34 -
    m22 * m14 * m33 -
    m32 * m13 * m24 +
    m32 * m14 * m23;
  const det = m11 * inv11 + m21 * inv12 + m31 * inv13 + m41 * inv14;
  if (det === 0) {
    return Object.fromEntries(matrixKeys.map((key) => [key, Number.NaN])) as MatrixValues;
  }
  const inv21 =
    -m21 * m33 * m44 +
    m21 * m34 * m43 +
    m31 * m23 * m44 -
    m31 * m24 * m43 -
    m41 * m23 * m34 +
    m41 * m24 * m33;
  const inv22 =
    m11 * m33 * m44 -
    m11 * m34 * m43 -
    m31 * m13 * m44 +
    m31 * m14 * m43 +
    m41 * m13 * m34 -
    m41 * m14 * m33;
  const inv23 =
    -m11 * m23 * m44 +
    m11 * m24 * m43 +
    m21 * m13 * m44 -
    m21 * m14 * m43 -
    m41 * m13 * m24 +
    m41 * m14 * m23;
  const inv24 =
    m11 * m23 * m34 -
    m11 * m24 * m33 -
    m21 * m13 * m34 +
    m21 * m14 * m33 +
    m31 * m13 * m24 -
    m31 * m14 * m23;
  const inv31 =
    m21 * m32 * m44 -
    m21 * m34 * m42 -
    m31 * m22 * m44 +
    m31 * m24 * m42 +
    m41 * m22 * m34 -
    m41 * m24 * m32;
  const inv32 =
    -m11 * m32 * m44 +
    m11 * m34 * m42 +
    m31 * m12 * m44 -
    m31 * m14 * m42 -
    m41 * m12 * m34 +
    m41 * m14 * m32;
  const inv33 =
    m11 * m22 * m44 -
    m11 * m24 * m42 -
    m21 * m12 * m44 +
    m21 * m14 * m42 +
    m41 * m12 * m24 -
    m41 * m14 * m22;
  const inv34 =
    -m11 * m22 * m34 +
    m11 * m24 * m32 +
    m21 * m12 * m34 -
    m21 * m14 * m32 -
    m31 * m12 * m24 +
    m31 * m14 * m22;
  const inv41 =
    -m21 * m32 * m43 +
    m21 * m33 * m42 +
    m31 * m22 * m43 -
    m31 * m23 * m42 -
    m41 * m22 * m33 +
    m41 * m23 * m32;
  const inv42 =
    m11 * m32 * m43 -
    m11 * m33 * m42 -
    m31 * m12 * m43 +
    m31 * m13 * m42 +
    m41 * m12 * m33 -
    m41 * m13 * m32;
  const inv43 =
    -m11 * m22 * m43 +
    m11 * m23 * m42 +
    m21 * m12 * m43 -
    m21 * m13 * m42 -
    m41 * m12 * m23 +
    m41 * m13 * m22;
  const inv44 =
    m11 * m22 * m33 -
    m11 * m23 * m32 -
    m21 * m12 * m33 +
    m21 * m13 * m32 +
    m31 * m12 * m23 -
    m31 * m13 * m22;
  return {
    m11: inv11 / det || 0,
    m12: inv12 / det || 0,
    m13: inv13 / det || 0,
    m14: inv14 / det || 0,
    m21: inv21 / det || 0,
    m22: inv22 / det || 0,
    m23: inv23 / det || 0,
    m24: inv24 / det || 0,
    m31: inv31 / det || 0,
    m32: inv32 / det || 0,
    m33: inv33 / det || 0,
    m34: inv34 / det || 0,
    m41: inv41 / det || 0,
    m42: inv42 / det || 0,
    m43: inv43 / det || 0,
    m44: inv44 / det || 0
  };
}
