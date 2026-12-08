// DOMMatrixReadOnly and DOMMatrix (Geometry Interfaces 1), with Chromium 158's values: a
// stored is2D flag, validated DOMMatrixInit dictionaries, CSS transform lists parsed as
// Chromium's CSS parser does (lengths and scale factors as floats), and rotations by
// multiples of 90 degrees exact.
import { DOMException } from "../errors.js";
import {
  type DOMMatrixInit,
  type DOMPoint,
  type DOMPointInit,
  dictionary,
  matrixFromInit,
  transformPoint
} from "./geometry.js";

export type { DOMMatrixInit };

/** The 16 values m11, m12, m13, m14, m21, ... m44, in that order. */
type Values = Float64Array;

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

let valuesOf: (matrix: DOMMatrixReadOnly) => Values;
let is2DOf: (matrix: DOMMatrixReadOnly) => boolean;
let setIs2D: (matrix: DOMMatrixReadOnly, is2D: boolean) => void;
let cloneMatrixValue: (value: object) => DOMMatrixReadOnly | undefined;

export class DOMMatrixReadOnly {
  #m: Values = new Float64Array(IDENTITY);
  #is2D = true;

  static {
    valuesOf = (matrix) => matrix.#m;
    is2DOf = (matrix) => matrix.#is2D;
    setIs2D = (matrix, is2D) => {
      matrix.#is2D = is2D;
    };
    cloneMatrixValue = (value) => {
      if (!(#m in value)) {
        return undefined;
      }
      const matrix = value instanceof DOMMatrix ? new DOMMatrix() : new DOMMatrixReadOnly();
      matrix.#m.set(value.#m);
      matrix.#is2D = value.#is2D;
      return matrix;
    };
  }

  /**
   * `init` is a CSS transform list, or a sequence of 6 (2D) or 16 (3D) numbers. Anything else
   * converts to a string, as for the union `(DOMString or sequence<unrestricted double>)`.
   */
  constructor(init?: string | ArrayLike<number> | Iterable<number>) {
    if (init === undefined) {
      return;
    }
    const name = new.target === DOMMatrixReadOnly ? "DOMMatrixReadOnly" : "DOMMatrix";
    if (
      init !== null &&
      (typeof init === "object" || typeof init === "function") &&
      typeof (init as Iterable<number>)[Symbol.iterator] === "function"
    ) {
      const numbers = Array.from(init as Iterable<unknown>, Number);
      if (numbers.length === 6) {
        this.#m.set(values2D(numbers));
      } else if (numbers.length === 16) {
        this.#m.set(numbers);
        this.#is2D = false;
      } else {
        throw new TypeError(
          `Failed to construct '${name}': The sequence must contain 6 elements for a 2D matrix or 16 elements for a 3D matrix.`
        );
      }
      return;
    }
    const parsed = parseTransformList(String(init), `Failed to construct '${name}'`);
    this.#m.set(parsed.values);
    this.#is2D = parsed.is2D;
  }

  static fromMatrix(other?: DOMMatrixInit): DOMMatrixReadOnly {
    return fromInit(new DOMMatrixReadOnly(), other, "DOMMatrixReadOnly");
  }

  static fromFloat32Array(array32: Float32Array): DOMMatrixReadOnly {
    return fromTypedArray(new DOMMatrixReadOnly(), array32, Float32Array, "DOMMatrixReadOnly");
  }

  static fromFloat64Array(array64: Float64Array): DOMMatrixReadOnly {
    return fromTypedArray(new DOMMatrixReadOnly(), array64, Float64Array, "DOMMatrixReadOnly");
  }

  get a(): number {
    return this.#m[0];
  }

  get b(): number {
    return this.#m[1];
  }

  get c(): number {
    return this.#m[4];
  }

  get d(): number {
    return this.#m[5];
  }

  get e(): number {
    return this.#m[12];
  }

  get f(): number {
    return this.#m[13];
  }

  get m11(): number {
    return this.#m[0];
  }

  get m12(): number {
    return this.#m[1];
  }

  get m13(): number {
    return this.#m[2];
  }

  get m14(): number {
    return this.#m[3];
  }

  get m21(): number {
    return this.#m[4];
  }

  get m22(): number {
    return this.#m[5];
  }

  get m23(): number {
    return this.#m[6];
  }

  get m24(): number {
    return this.#m[7];
  }

  get m31(): number {
    return this.#m[8];
  }

  get m32(): number {
    return this.#m[9];
  }

  get m33(): number {
    return this.#m[10];
  }

  get m34(): number {
    return this.#m[11];
  }

  get m41(): number {
    return this.#m[12];
  }

  get m42(): number {
    return this.#m[13];
  }

  get m43(): number {
    return this.#m[14];
  }

  get m44(): number {
    return this.#m[15];
  }

  get is2D(): boolean {
    return this.#is2D;
  }

  get isIdentity(): boolean {
    const m = this.#m;
    for (let index = 0; index < 16; index++) {
      if (m[index] !== IDENTITY[index]) {
        return false;
      }
    }
    return true;
  }

  // The immutable transformation methods return a new DOMMatrix.

  translate(tx?: number, ty?: number, tz?: number): DOMMatrix {
    return translateSelf(copy(this), tx, ty, tz);
  }

  scale(
    scaleX?: number,
    scaleY?: number,
    scaleZ?: number,
    originX?: number,
    originY?: number,
    originZ?: number
  ): DOMMatrix {
    return scaleSelf(copy(this), scaleX, scaleY, scaleZ, originX, originY, originZ);
  }

  scaleNonUniform(scaleX?: number, scaleY?: number): DOMMatrix {
    return scaleSelf(copy(this), arg(scaleX, 1), arg(scaleY, 1), 1, 0, 0, 0);
  }

  scale3d(scale?: number, originX?: number, originY?: number, originZ?: number): DOMMatrix {
    return scale3dSelf(copy(this), scale, originX, originY, originZ);
  }

  rotate(rotX?: number, rotY?: number, rotZ?: number): DOMMatrix {
    return rotateSelf(copy(this), rotX, rotY, rotZ);
  }

  rotateFromVector(x?: number, y?: number): DOMMatrix {
    return rotateFromVectorSelf(copy(this), x, y);
  }

  rotateAxisAngle(x?: number, y?: number, z?: number, angle?: number): DOMMatrix {
    return rotateAxisAngleSelf(copy(this), x, y, z, angle);
  }

  skewX(sx?: number): DOMMatrix {
    return skewSelf(copy(this), arg(sx, 0), 0);
  }

  skewY(sy?: number): DOMMatrix {
    return skewSelf(copy(this), 0, arg(sy, 0));
  }

  multiply(other?: DOMMatrixInit): DOMMatrix {
    return multiplySelf(copy(this), other, "multiply", false);
  }

  flipX(): DOMMatrix {
    return postMultiply(copy(this), [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  flipY(): DOMMatrix {
    return postMultiply(copy(this), [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }

  inverse(): DOMMatrix {
    return invertSelf(copy(this));
  }

  transformPoint(point?: DOMPointInit): DOMPoint {
    const init = dictionary<DOMPointInit>(
      point,
      "Failed to execute 'transformPoint' on 'DOMMatrixReadOnly'"
    );
    const x = init.x === undefined ? 0 : Number(init.x);
    const y = init.y === undefined ? 0 : Number(init.y);
    const z = init.z === undefined ? 0 : Number(init.z);
    const w = init.w === undefined ? 1 : Number(init.w);
    return transformPoint(this.#m, x, y, z, w);
  }

  toFloat32Array(): Float32Array {
    return Float32Array.from(this.#m);
  }

  toFloat64Array(): Float64Array {
    return Float64Array.from(this.#m);
  }

  toJSON(): Record<string, number | boolean> {
    const m = this.#m;
    return {
      a: m[0],
      b: m[1],
      c: m[4],
      d: m[5],
      e: m[12],
      f: m[13],
      m11: m[0],
      m12: m[1],
      m13: m[2],
      m14: m[3],
      m21: m[4],
      m22: m[5],
      m23: m[6],
      m24: m[7],
      m31: m[8],
      m32: m[9],
      m33: m[10],
      m34: m[11],
      m41: m[12],
      m42: m[13],
      m43: m[14],
      m44: m[15],
      is2D: this.#is2D,
      isIdentity: this.isIdentity
    };
  }

  toString(): string {
    const m = this.#m;
    if (!m.every(Number.isFinite)) {
      throw new DOMException(
        "Failed to execute 'toString' on 'DOMMatrixReadOnly': Cannot be serialized with NaN or Infinity values.",
        "InvalidStateError"
      );
    }
    return this.#is2D
      ? `matrix(${[m[0], m[1], m[4], m[5], m[12], m[13]].join(", ")})`
      : `matrix3d(${Array.from(m).join(", ")})`;
  }
}

/**
 * A copy of `value` if it is a DOMMatrix or DOMMatrixReadOnly, as the structured clone
 * algorithm makes one (both are [Serializable]); otherwise undefined.
 */
export function cloneMatrix(value: object): DOMMatrixReadOnly | undefined {
  return cloneMatrixValue(value);
}

export class DOMMatrix extends DOMMatrixReadOnly {
  static override fromMatrix(other?: DOMMatrixInit): DOMMatrix {
    return fromInit(new DOMMatrix(), other, "DOMMatrix");
  }

  static override fromFloat32Array(array32: Float32Array): DOMMatrix {
    return fromTypedArray(new DOMMatrix(), array32, Float32Array, "DOMMatrix");
  }

  static override fromFloat64Array(array64: Float64Array): DOMMatrix {
    return fromTypedArray(new DOMMatrix(), array64, Float64Array, "DOMMatrix");
  }

  override get a(): number {
    return super.a;
  }

  override set a(value: number) {
    set(this, 0, value);
  }

  override get b(): number {
    return super.b;
  }

  override set b(value: number) {
    set(this, 1, value);
  }

  override get c(): number {
    return super.c;
  }

  override set c(value: number) {
    set(this, 4, value);
  }

  override get d(): number {
    return super.d;
  }

  override set d(value: number) {
    set(this, 5, value);
  }

  override get e(): number {
    return super.e;
  }

  override set e(value: number) {
    set(this, 12, value);
  }

  override get f(): number {
    return super.f;
  }

  override set f(value: number) {
    set(this, 13, value);
  }

  override get m11(): number {
    return super.m11;
  }

  override set m11(value: number) {
    set(this, 0, value);
  }

  override get m12(): number {
    return super.m12;
  }

  override set m12(value: number) {
    set(this, 1, value);
  }

  override get m13(): number {
    return super.m13;
  }

  override set m13(value: number) {
    set(this, 2, value);
  }

  override get m14(): number {
    return super.m14;
  }

  override set m14(value: number) {
    set(this, 3, value);
  }

  override get m21(): number {
    return super.m21;
  }

  override set m21(value: number) {
    set(this, 4, value);
  }

  override get m22(): number {
    return super.m22;
  }

  override set m22(value: number) {
    set(this, 5, value);
  }

  override get m23(): number {
    return super.m23;
  }

  override set m23(value: number) {
    set(this, 6, value);
  }

  override get m24(): number {
    return super.m24;
  }

  override set m24(value: number) {
    set(this, 7, value);
  }

  override get m31(): number {
    return super.m31;
  }

  override set m31(value: number) {
    set(this, 8, value);
  }

  override get m32(): number {
    return super.m32;
  }

  override set m32(value: number) {
    set(this, 9, value);
  }

  override get m33(): number {
    return super.m33;
  }

  override set m33(value: number) {
    set(this, 10, value);
  }

  override get m34(): number {
    return super.m34;
  }

  override set m34(value: number) {
    set(this, 11, value);
  }

  override get m41(): number {
    return super.m41;
  }

  override set m41(value: number) {
    set(this, 12, value);
  }

  override get m42(): number {
    return super.m42;
  }

  override set m42(value: number) {
    set(this, 13, value);
  }

  override get m43(): number {
    return super.m43;
  }

  override set m43(value: number) {
    set(this, 14, value);
  }

  override get m44(): number {
    return super.m44;
  }

  override set m44(value: number) {
    set(this, 15, value);
  }

  multiplySelf(other?: DOMMatrixInit): DOMMatrix {
    return multiplySelf(this, other, "multiplySelf", false);
  }

  preMultiplySelf(other?: DOMMatrixInit): DOMMatrix {
    return multiplySelf(this, other, "preMultiplySelf", true);
  }

  translateSelf(tx?: number, ty?: number, tz?: number): DOMMatrix {
    return translateSelf(this, tx, ty, tz);
  }

  scaleSelf(
    scaleX?: number,
    scaleY?: number,
    scaleZ?: number,
    originX?: number,
    originY?: number,
    originZ?: number
  ): DOMMatrix {
    return scaleSelf(this, scaleX, scaleY, scaleZ, originX, originY, originZ);
  }

  scale3dSelf(scale?: number, originX?: number, originY?: number, originZ?: number): DOMMatrix {
    return scale3dSelf(this, scale, originX, originY, originZ);
  }

  rotateSelf(rotX?: number, rotY?: number, rotZ?: number): DOMMatrix {
    return rotateSelf(this, rotX, rotY, rotZ);
  }

  rotateFromVectorSelf(x?: number, y?: number): DOMMatrix {
    return rotateFromVectorSelf(this, x, y);
  }

  rotateAxisAngleSelf(x?: number, y?: number, z?: number, angle?: number): DOMMatrix {
    return rotateAxisAngleSelf(this, x, y, z, angle);
  }

  skewXSelf(sx?: number): DOMMatrix {
    return skewSelf(this, arg(sx, 0), 0);
  }

  skewYSelf(sy?: number): DOMMatrix {
    return skewSelf(this, 0, arg(sy, 0));
  }

  invertSelf(): DOMMatrix {
    return invertSelf(this);
  }

  setMatrixValue(transformList: string): DOMMatrix {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'setMatrixValue' on 'DOMMatrix': 1 argument required, but only 0 present."
      );
    }
    const parsed = parseTransformList(
      String(transformList),
      "Failed to execute 'setMatrixValue' on 'DOMMatrix'"
    );
    valuesOf(this).set(parsed.values);
    setIs2D(this, parsed.is2D);
    return this;
  }
}

/** An optional `unrestricted double` argument: undefined takes the default. */
function arg(value: number | undefined, fallback: number): number {
  return value === undefined ? fallback : Number(value);
}

/** The 16 values of a 2D matrix from its 6 values a, b, c, d, e, f. */
function values2D(numbers: ArrayLike<number>): number[] {
  const [a, b, c, d, e, f] = Array.from(numbers);
  return [a, b, 0, 0, c, d, 0, 0, 0, 0, 1, 0, e, f, 0, 1];
}

function copy(matrix: DOMMatrixReadOnly): DOMMatrix {
  const result = new DOMMatrix();
  valuesOf(result).set(valuesOf(matrix));
  setIs2D(result, is2DOf(matrix));
  return result;
}

/** A setter: a 3D value other than its identity value makes the matrix 3D for good. */
function set(matrix: DOMMatrix, index: number, value: unknown): void {
  const number = Number(value);
  valuesOf(matrix)[index] = number;
  if (index === 0 || index === 1 || index === 4 || index === 5 || index === 12 || index === 13) {
    return;
  }
  if (number !== IDENTITY[index]) {
    setIs2D(matrix, false);
  }
}

function fromInit<T extends DOMMatrixReadOnly>(matrix: T, other: unknown, name: string): T {
  const { values, is2D } = matrixFromInit(other, `Failed to execute 'fromMatrix' on '${name}'`);
  valuesOf(matrix).set(values);
  setIs2D(matrix, is2D);
  return matrix;
}

function fromTypedArray<T extends DOMMatrixReadOnly>(
  matrix: T,
  array: unknown,
  type: typeof Float32Array | typeof Float64Array,
  name: string
): T {
  const method = type === Float32Array ? "fromFloat32Array" : "fromFloat64Array";
  if (!(array instanceof type)) {
    throw new TypeError(
      `Failed to execute '${method}' on '${name}': parameter 1 is not of type '${type.name}'.`
    );
  }
  if (array.length === 6) {
    valuesOf(matrix).set(values2D(array));
  } else if (array.length === 16) {
    valuesOf(matrix).set(array);
    setIs2D(matrix, false);
  } else {
    throw new TypeError(
      `Failed to execute '${method}' on '${name}': The sequence must contain 6 elements for a 2D matrix or 16 elements for a 3D matrix.`
    );
  }
  return matrix;
}

/** `first` x `second`, both as 16 values m11 ... m44 (column-major). */
function product(first: ArrayLike<number>, second: ArrayLike<number>): number[] {
  const result = new Array<number>(16);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      result[column * 4 + row] =
        first[row] * second[column * 4] +
        first[4 + row] * second[column * 4 + 1] +
        first[8 + row] * second[column * 4 + 2] +
        first[12 + row] * second[column * 4 + 3];
    }
  }
  return result;
}

function postMultiply<T extends DOMMatrixReadOnly>(matrix: T, other: ArrayLike<number>): T {
  const values = valuesOf(matrix);
  values.set(product(values, other));
  return matrix;
}

function multiplySelf<T extends DOMMatrixReadOnly>(
  matrix: T,
  other: unknown,
  method: string,
  pre: boolean
): T {
  const init = matrixFromInit(other, `Failed to execute '${method}' on 'DOMMatrix'`);
  const values = valuesOf(matrix);
  values.set(pre ? product(init.values, values) : product(values, init.values));
  if (!init.is2D) {
    setIs2D(matrix, false);
  }
  return matrix;
}

function translateSelf<T extends DOMMatrixReadOnly>(
  matrix: T,
  tx: number | undefined,
  ty: number | undefined,
  tz: number | undefined
): T {
  const x = arg(tx, 0);
  const y = arg(ty, 0);
  const z = arg(tz, 0);
  postMultiply(matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
  if (z !== 0) {
    setIs2D(matrix, false);
  }
  return matrix;
}

function scaleSelf<T extends DOMMatrixReadOnly>(
  matrix: T,
  scaleX: number | undefined,
  scaleY: number | undefined,
  scaleZ: number | undefined,
  originX: number | undefined,
  originY: number | undefined,
  originZ: number | undefined
): T {
  const sx = arg(scaleX, 1);
  const sy = arg(scaleY, sx);
  const sz = arg(scaleZ, 1);
  const ox = arg(originX, 0);
  const oy = arg(originY, 0);
  const oz = arg(originZ, 0);
  translateSelf(matrix, ox, oy, oz);
  postMultiply(matrix, [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, 0, 1]);
  translateSelf(matrix, -ox, -oy, -oz);
  setIs2D(matrix, is2DOf(matrix) && sz === 1 && oz === 0);
  return matrix;
}

function scale3dSelf<T extends DOMMatrixReadOnly>(
  matrix: T,
  scale: number | undefined,
  originX: number | undefined,
  originY: number | undefined,
  originZ: number | undefined
): T {
  const s = arg(scale, 1);
  const ox = arg(originX, 0);
  const oy = arg(originY, 0);
  const oz = arg(originZ, 0);
  translateSelf(matrix, ox, oy, oz);
  postMultiply(matrix, [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1]);
  translateSelf(matrix, -ox, -oy, -oz);
  setIs2D(matrix, is2DOf(matrix) && s === 1 && oz === 0);
  return matrix;
}

/** [sin, cos] of an angle in degrees, exact for multiples of 90 degrees (Chromium). */
function sinCosDegrees(degrees: number): [number, number] {
  if (degrees % 90 === 0) {
    const quarter = ((Math.round(degrees / 90) % 4) + 4) % 4;
    return [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0]
    ][quarter] as [number, number];
  }
  const radians = (degrees * Math.PI) / 180;
  return [Math.sin(radians), Math.cos(radians)];
}

/** The rotation by `degrees` about the axis (x, y, z), as 16 values. */
function rotation(x: number, y: number, z: number, degrees: number): number[] {
  const length = Math.hypot(x, y, z);
  if (length === 0 || !Number.isFinite(length)) {
    return IDENTITY;
  }
  x /= length;
  y /= length;
  z /= length;
  // About a coordinate axis, from the angle's sine and cosine themselves.
  if (x === 0 && y === 0) {
    const [sin, cos] = sinCosDegrees(z > 0 ? degrees : -degrees);
    return [cos, sin, 0, 0, -sin, cos, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  }
  if (y === 0 && z === 0) {
    const [sin, cos] = sinCosDegrees(x > 0 ? degrees : -degrees);
    return [1, 0, 0, 0, 0, cos, sin, 0, 0, -sin, cos, 0, 0, 0, 0, 1];
  }
  if (x === 0 && z === 0) {
    const [sin, cos] = sinCosDegrees(y > 0 ? degrees : -degrees);
    return [cos, 0, -sin, 0, 0, 1, 0, 0, sin, 0, cos, 0, 0, 0, 0, 1];
  }
  // CSS Transforms 2's rotate3d() matrix.
  const half = (degrees * Math.PI) / 360;
  const sc = Math.sin(half) * Math.cos(half);
  const sq = Math.sin(half) * Math.sin(half);
  return [
    1 - 2 * (y * y + z * z) * sq,
    2 * (x * y * sq + z * sc),
    2 * (x * z * sq - y * sc),
    0,
    2 * (x * y * sq - z * sc),
    1 - 2 * (x * x + z * z) * sq,
    2 * (y * z * sq + x * sc),
    0,
    2 * (x * z * sq + y * sc),
    2 * (y * z * sq - x * sc),
    1 - 2 * (x * x + y * y) * sq,
    0,
    0,
    0,
    0,
    1
  ];
}

function rotateSelf<T extends DOMMatrixReadOnly>(
  matrix: T,
  rotX: number | undefined,
  rotY: number | undefined,
  rotZ: number | undefined
): T {
  let x = arg(rotX, 0);
  let y = arg(rotY, 0);
  let z = arg(rotZ, 0);
  // rotate(angle) rotates about the z axis.
  if (rotY === undefined && rotZ === undefined) {
    z = x;
    x = 0;
    y = 0;
  }
  if (x !== 0 || y !== 0) {
    setIs2D(matrix, false);
  }
  postMultiply(matrix, rotation(0, 0, 1, z));
  postMultiply(matrix, rotation(0, 1, 0, y));
  postMultiply(matrix, rotation(1, 0, 0, x));
  return matrix;
}

function rotateFromVectorSelf<T extends DOMMatrixReadOnly>(
  matrix: T,
  vectorX: number | undefined,
  vectorY: number | undefined
): T {
  const x = arg(vectorX, 0);
  const y = arg(vectorY, 0);
  const degrees = x === 0 && y === 0 ? 0 : (Math.atan2(y, x) * 180) / Math.PI;
  return postMultiply(matrix, rotation(0, 0, 1, degrees));
}

function rotateAxisAngleSelf<T extends DOMMatrixReadOnly>(
  matrix: T,
  axisX: number | undefined,
  axisY: number | undefined,
  axisZ: number | undefined,
  angle: number | undefined
): T {
  const x = arg(axisX, 0);
  const y = arg(axisY, 0);
  postMultiply(matrix, rotation(x, y, arg(axisZ, 0), arg(angle, 0)));
  if (x !== 0 || y !== 0) {
    setIs2D(matrix, false);
  }
  return matrix;
}

function skewSelf<T extends DOMMatrixReadOnly>(matrix: T, sx: number, sy: number): T {
  const tanX = Math.tan((sx * Math.PI) / 180);
  const tanY = Math.tan((sy * Math.PI) / 180);
  return postMultiply(matrix, [1, tanY, 0, 0, tanX, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
}

/** Inverts the matrix, or sets every value to NaN (and the matrix 3D) if it has no inverse. */
function invertSelf<T extends DOMMatrixReadOnly>(matrix: T): T {
  const values = valuesOf(matrix);
  const inverse = invert(values);
  if (inverse === null) {
    values.fill(Number.NaN);
    setIs2D(matrix, false);
  } else {
    values.set(inverse);
  }
  return matrix;
}

/** The inverse of the 16 values m11 ... m44 by cofactor expansion, or null when singular. */
function invert(m: ArrayLike<number>): number[] | null {
  const [m11, m12, m13, m14, m21, m22, m23, m24, m31, m32, m33, m34, m41, m42, m43, m44] =
    Array.from(m);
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
  if (det === 0 || !Number.isFinite(det)) {
    return null;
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
  return [
    inv11,
    inv12,
    inv13,
    inv14,
    inv21,
    inv22,
    inv23,
    inv24,
    inv31,
    inv32,
    inv33,
    inv34,
    inv41,
    inv42,
    inv43,
    inv44
  ].map((value) => {
    const result = value / det;
    // As in Chromium, a zero is +0.
    return result === 0 ? 0 : result;
  });
}

// CSS transform lists, as DOMMatrix's constructor and setMatrixValue() parse them.

type Kind = "length" | "angle" | "number";

interface Token {
  type: "ident" | "function" | "number" | "comma" | "open" | "close" | "op" | "space" | "end";
  value: string;
  number?: number;
  unit?: string;
}

function tokenize(source: string, context: string): Token[] {
  const tokens: Token[] = [];
  const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i;
  const identifier = /^-?[a-z_][\w-]*/i;
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index);
    const space = /^\s+/.exec(rest);
    if (space) {
      tokens.push({ type: "space", value: " " });
      index += space[0].length;
      continue;
    }
    const char = rest[0];
    if (char === "," || char === "(" || char === ")") {
      tokens.push({ type: char === "," ? "comma" : char === "(" ? "open" : "close", value: char });
      index++;
      continue;
    }
    const numeric = number.exec(rest);
    // A sign directly after a value or before a space is an operator (calc()).
    if (numeric && !(/^[+-]/.test(char) && /^[+-]\s/.test(rest))) {
      index += numeric[0].length;
      const unit = /^(?:%|[a-z]+)/i.exec(source.slice(index))?.[0] ?? "";
      index += unit.length;
      tokens.push({
        type: "number",
        value: numeric[0] + unit,
        number: Number(numeric[0]),
        unit: unit.toLowerCase()
      });
      continue;
    }
    const name = identifier.exec(rest);
    if (name) {
      index += name[0].length;
      if (source[index] === "(") {
        index++;
        tokens.push({ type: "function", value: name[0].toLowerCase() });
      } else {
        tokens.push({ type: "ident", value: name[0].toLowerCase() });
      }
      continue;
    }
    if (char === "+" || char === "-" || char === "*" || char === "/") {
      tokens.push({ type: "op", value: char });
      index++;
      continue;
    }
    throw invalid(context);
  }
  tokens.push({ type: "end", value: "" });
  return tokens;
}

function invalid(context: string, reason = "Failed to parse the transform list."): DOMException {
  return new DOMException(`${context}: ${reason}`, "SyntaxError");
}

// Lengths relative to a font or the viewport, which a DOMMatrix has neither of.
const relativeUnits = new Set([
  "em",
  "rem",
  "ex",
  "rex",
  "ch",
  "rch",
  "cap",
  "rcap",
  "ic",
  "ric",
  "lh",
  "rlh",
  "vw",
  "vh",
  "vi",
  "vb",
  "vmin",
  "vmax",
  "svw",
  "svh",
  "lvw",
  "lvh",
  "dvw",
  "dvh",
  "cqw",
  "cqh",
  "cqi",
  "cqb",
  "cqmin",
  "cqmax"
]);

// Absolute lengths in px; relative ones (em, vw, %) need a context DOMMatrix doesn't have.
const lengthUnits: Record<string, number> = {
  px: 1,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  in: 96,
  pt: 4 / 3,
  pc: 16
};
const angleUnits: Record<string, number> = {
  deg: 1,
  rad: 180 / Math.PI,
  grad: 0.9,
  turn: 360
};

interface Value {
  kind: Kind;
  value: number;
  // A unitless 0, which may stand for a length or an angle.
  zero?: boolean;
  // A percentage, which only scale functions take (as a number over 100).
  percent?: boolean;
}

/** Parses one argument: a dimension, a number, a percentage, or a calc() of them. */
class ArgumentParser {
  #tokens: Token[];
  #index = 0;
  readonly #context: string;

  constructor(tokens: Token[], context: string) {
    this.#tokens = tokens;
    this.#context = context;
  }

  get index(): number {
    return this.#index;
  }

  set index(value: number) {
    this.#index = value;
  }

  peek(): Token {
    return this.#tokens[this.#index];
  }

  next(): Token {
    return this.#tokens[this.#index++];
  }

  skipSpace(): void {
    while (this.peek().type === "space") {
      this.#index++;
    }
  }

  value(): Value {
    this.skipSpace();
    const token = this.next();
    if (token.type === "function" && token.value === "calc") {
      const value = this.#sum();
      this.skipSpace();
      const close = this.next();
      if (close.type !== "close" && close.type !== "end") {
        throw invalid(this.#context);
      }
      return value;
    }
    if (token.type !== "number") {
      throw invalid(this.#context);
    }
    return dimension(token, this.#context);
  }

  #sum(): Value {
    let left = this.#product();
    for (;;) {
      this.skipSpace();
      const token = this.peek();
      if (token.type !== "op" || (token.value !== "+" && token.value !== "-")) {
        return left;
      }
      this.next();
      const right = this.#product();
      if (kindOf(left) !== kindOf(right)) {
        throw invalid(this.#context);
      }
      left = {
        kind: kindOf(left),
        value: token.value === "+" ? left.value + right.value : left.value - right.value
      };
    }
  }

  #product(): Value {
    let left = this.#term();
    for (;;) {
      this.skipSpace();
      const token = this.peek();
      if (token.type !== "op" || (token.value !== "*" && token.value !== "/")) {
        return left;
      }
      this.next();
      const right = this.#term();
      if (token.value === "*") {
        if (left.kind !== "number" && right.kind !== "number") {
          throw invalid(this.#context);
        }
        left = {
          kind: left.kind === "number" ? right.kind : left.kind,
          value: left.value * right.value
        };
      } else {
        if (right.kind !== "number") {
          throw invalid(this.#context);
        }
        left = { kind: left.kind, value: left.value / right.value };
      }
    }
  }

  #term(): Value {
    this.skipSpace();
    const token = this.peek();
    if (token.type === "open" || (token.type === "function" && token.value === "calc")) {
      this.next();
      const value = this.#sum();
      this.skipSpace();
      if (this.next().type !== "close") {
        throw invalid(this.#context);
      }
      return value;
    }
    const value = this.value();
    // Inside calc(), a unitless 0 is a number.
    return value.zero ? { kind: "number", value: 0 } : value;
  }
}

function kindOf(value: Value): Kind {
  return value.kind;
}

function dimension(token: Token, context: string): Value {
  const unit = token.unit ?? "";
  const number = token.number ?? Number.NaN;
  if (unit === "") {
    return number === 0
      ? { kind: "number", value: 0, zero: true }
      : { kind: "number", value: number };
  }
  if (unit === "%") {
    return { kind: "number", value: number / 100, percent: true };
  }
  if (unit in lengthUnits) {
    return { kind: "length", value: number * lengthUnits[unit] };
  }
  if (unit in angleUnits) {
    return { kind: "angle", value: number * angleUnits[unit] };
  }
  throw relativeUnits.has(unit)
    ? invalid(context, "Values must be resolvable at parse time")
    : invalid(context);
}

/** A float, as Chromium's CSS values keep lengths and scale factors. */
const float = Math.fround;

interface Signature {
  kinds: Kind[];
  /** The number of arguments that may be left out from the end. */
  optional: number;
  /** Whether percentages are allowed (scale functions); other numbers are plain. */
  percent?: boolean;
  is3D: boolean;
  build: (args: number[]) => number[];
}

const translation = (x: number, y: number, z: number) => [
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  x,
  y,
  z,
  1
];
const scaling = (x: number, y: number, z: number) => [
  x,
  0,
  0,
  0,
  0,
  y,
  0,
  0,
  0,
  0,
  z,
  0,
  0,
  0,
  0,
  1
];
const skewing = (x: number, y: number) => [
  1,
  Math.tan((y * Math.PI) / 180),
  0,
  0,
  Math.tan((x * Math.PI) / 180),
  1,
  0,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  0,
  1
];

const signatures: Record<string, Signature> = {
  matrix: { kinds: Array(6).fill("number"), optional: 0, is3D: false, build: values2D },
  matrix3d: { kinds: Array(16).fill("number"), optional: 0, is3D: true, build: (a) => a },
  translate: {
    kinds: ["length", "length"],
    optional: 1,
    is3D: false,
    build: ([x, y = 0]) => translation(float(x), float(y), 0)
  },
  translatex: {
    kinds: ["length"],
    optional: 0,
    is3D: false,
    build: ([x]) => translation(float(x), 0, 0)
  },
  translatey: {
    kinds: ["length"],
    optional: 0,
    is3D: false,
    build: ([y]) => translation(0, float(y), 0)
  },
  translatez: {
    kinds: ["length"],
    optional: 0,
    is3D: true,
    build: ([z]) => translation(0, 0, float(z))
  },
  translate3d: {
    kinds: ["length", "length", "length"],
    optional: 0,
    is3D: true,
    build: ([x, y, z]) => translation(float(x), float(y), float(z))
  },
  scale: {
    kinds: ["number", "number"],
    optional: 1,
    percent: true,
    is3D: false,
    build: ([x, y = x]) => scaling(float(x), float(y), 1)
  },
  scalex: {
    kinds: ["number"],
    optional: 0,
    percent: true,
    is3D: false,
    build: ([x]) => scaling(float(x), 1, 1)
  },
  scaley: {
    kinds: ["number"],
    optional: 0,
    percent: true,
    is3D: false,
    build: ([y]) => scaling(1, float(y), 1)
  },
  scalez: {
    kinds: ["number"],
    optional: 0,
    percent: true,
    is3D: true,
    build: ([z]) => scaling(1, 1, float(z))
  },
  scale3d: {
    kinds: ["number", "number", "number"],
    optional: 0,
    percent: true,
    is3D: true,
    build: ([x, y, z]) => scaling(float(x), float(y), float(z))
  },
  rotate: { kinds: ["angle"], optional: 0, is3D: false, build: ([a]) => rotation(0, 0, 1, a) },
  rotatez: { kinds: ["angle"], optional: 0, is3D: false, build: ([a]) => rotation(0, 0, 1, a) },
  rotatex: { kinds: ["angle"], optional: 0, is3D: true, build: ([a]) => rotation(1, 0, 0, a) },
  rotatey: { kinds: ["angle"], optional: 0, is3D: true, build: ([a]) => rotation(0, 1, 0, a) },
  rotate3d: {
    kinds: ["number", "number", "number", "angle"],
    optional: 0,
    is3D: true,
    build: ([x, y, z, a]) => rotation(x, y, z, a)
  },
  skew: {
    kinds: ["angle", "angle"],
    optional: 1,
    is3D: false,
    build: ([x, y = 0]) => skewing(x, y)
  },
  skewx: { kinds: ["angle"], optional: 0, is3D: false, build: ([x]) => skewing(x, 0) },
  skewy: { kinds: ["angle"], optional: 0, is3D: false, build: ([y]) => skewing(0, y) },
  // perspective(d): lengths under 1px act as 1px (CSS Transforms 2).
  perspective: {
    kinds: ["length"],
    optional: 0,
    is3D: true,
    build: ([d]) => {
      const values = [...IDENTITY];
      // Unlike translations, Chromium keeps perspective lengths as doubles.
      values[11] = -1 / Math.max(d, 1);
      return values;
    }
  }
};

/**
 * The matrix of a CSS transform list and whether all its functions are 2D, or a SyntaxError.
 * An empty list and `none` are the identity; CSS-wide keywords and relative lengths throw.
 */
function parseTransformList(source: string, context: string): { values: number[]; is2D: boolean } {
  const tokens = tokenize(source, context);
  const parser = new ArgumentParser(tokens, context);
  parser.skipSpace();
  if (parser.peek().type === "end") {
    return { values: IDENTITY, is2D: true };
  }
  if (parser.peek().type === "ident" && parser.peek().value === "none") {
    parser.next();
    parser.skipSpace();
    if (parser.peek().type !== "end") {
      throw invalid(context);
    }
    return { values: IDENTITY, is2D: true };
  }
  let values = IDENTITY;
  let is2D = true;
  while (parser.peek().type !== "end") {
    const token = parser.next();
    const signature = token.type === "function" ? signatures[token.value] : undefined;
    if (!signature) {
      throw invalid(context);
    }
    const args: number[] = [];
    for (;;) {
      const value = parser.value();
      const kind = signature.kinds[args.length];
      if (kind === undefined) {
        throw invalid(context);
      }
      if (value.kind !== kind && !(value.zero && kind !== "number")) {
        throw invalid(context);
      }
      if (value.percent && !signature.percent) {
        throw invalid(context);
      }
      args.push(value.value);
      parser.skipSpace();
      const separator = parser.next();
      if (separator.type === "close" || separator.type === "end") {
        if (separator.type === "end") {
          parser.index = parser.index - 1;
        }
        break;
      }
      if (separator.type !== "comma") {
        throw invalid(context);
      }
    }
    if (
      args.length > signature.kinds.length ||
      args.length < signature.kinds.length - signature.optional
    ) {
      throw invalid(context);
    }
    values = product(values, signature.build(args));
    is2D &&= !signature.is3D;
    parser.skipSpace();
  }
  return { values, is2D };
}
