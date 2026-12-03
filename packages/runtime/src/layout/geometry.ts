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

export class DOMPointReadOnly {
  x: number;
  y: number;
  z: number;
  w: number;

  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = Number(x);
    this.y = Number(y);
    this.z = Number(z);
    this.w = Number(w);
  }

  static fromPoint(point: DOMPointInit = {}): DOMPointReadOnly {
    return new DOMPointReadOnly(point.x ?? 0, point.y ?? 0, point.z ?? 0, point.w ?? 1);
  }

  /** The point transformed by `matrix` (a DOMMatrix or a 2D or 3D matrix init), as a DOMPoint. */
  matrixTransform(matrix: object = {}): DOMPoint {
    const values = matrix as Record<string, unknown>;
    const get = (name: string, alias: string | null, fallback: number) => {
      const value = values[name] ?? (alias ? values[alias] : undefined);
      return value === undefined ? fallback : Number(value);
    };
    const [m11, m12, m13, m14] = [
      get("m11", "a", 1),
      get("m12", "b", 0),
      get("m13", null, 0),
      get("m14", null, 0)
    ];
    const [m21, m22, m23, m24] = [
      get("m21", "c", 0),
      get("m22", "d", 1),
      get("m23", null, 0),
      get("m24", null, 0)
    ];
    const [m31, m32, m33, m34] = [
      get("m31", null, 0),
      get("m32", null, 0),
      get("m33", null, 1),
      get("m34", null, 0)
    ];
    const [m41, m42, m43, m44] = [
      get("m41", "e", 0),
      get("m42", "f", 0),
      get("m43", null, 0),
      get("m44", null, 1)
    ];
    const { x, y, z, w } = this;
    return new DOMPoint(
      m11 * x + m21 * y + m31 * z + m41 * w,
      m12 * x + m22 * y + m32 * z + m42 * w,
      m13 * x + m23 * y + m33 * z + m43 * w,
      m14 * x + m24 * y + m34 * z + m44 * w
    );
  }

  toJSON(): Record<string, number> {
    return {
      x: this.x,
      y: this.y,
      z: this.z,
      w: this.w
    };
  }
}

export class DOMPoint extends DOMPointReadOnly {
  static fromPoint(point: DOMPointInit = {}): DOMPoint {
    return new DOMPoint(point.x ?? 0, point.y ?? 0, point.z ?? 0, point.w ?? 1);
  }
}

export class DOMRectReadOnly {
  x: number;
  y: number;
  width: number;
  height: number;

  constructor(x = 0, y = 0, width = 0, height = 0) {
    this.x = Number(x);
    this.y = Number(y);
    this.width = Number(width);
    this.height = Number(height);
  }

  get top(): number {
    return this.y;
  }

  get right(): number {
    return this.x + this.width;
  }

  get bottom(): number {
    return this.y + this.height;
  }

  get left(): number {
    return this.x;
  }

  static fromRect(rect: DOMRectInit = {}): DOMRectReadOnly {
    return new DOMRectReadOnly(rect.x ?? 0, rect.y ?? 0, rect.width ?? 0, rect.height ?? 0);
  }

  toJSON(): Record<string, number> {
    return {
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      top: this.top,
      right: this.right,
      bottom: this.bottom,
      left: this.left
    };
  }
}

export class DOMRect extends DOMRectReadOnly {
  static fromRect(rect: DOMRectInit = {}): DOMRect {
    return new DOMRect(rect.x ?? 0, rect.y ?? 0, rect.width ?? 0, rect.height ?? 0);
  }
}

export class DOMRectList extends Array<DOMRect> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  constructor(symbol?: symbol, items: DOMRect[] = []) {
    if (symbol !== ILLEGAL_CONSTRUCTOR_SYMBOL) {
      throw new TypeError("Illegal constructor");
    }
    super(...items);
  }

  item(index: number): DOMRect | null {
    return this[index] ?? null;
  }
}
