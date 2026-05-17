import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "./internal-symbols.js";

export class ValidityState {
  readonly badInput: boolean;
  readonly patternMismatch: boolean;
  readonly rangeOverflow: boolean;
  readonly rangeUnderflow: boolean;
  readonly stepMismatch: boolean;
  readonly tooLong: boolean;
  readonly tooShort: boolean;
  readonly typeMismatch: boolean;
  readonly customError: boolean;
  readonly valueMissing: boolean;
  readonly valid: boolean;

  constructor(
    init: {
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
    } = {}
  ) {
    this.badInput = init.badInput ?? false;
    this.customError = init.customError ?? false;
    this.patternMismatch = init.patternMismatch ?? false;
    this.rangeOverflow = init.rangeOverflow ?? false;
    this.rangeUnderflow = init.rangeUnderflow ?? false;
    this.stepMismatch = init.stepMismatch ?? false;
    this.tooLong = init.tooLong ?? false;
    this.tooShort = init.tooShort ?? false;
    this.typeMismatch = init.typeMismatch ?? false;
    this.valueMissing = init.valueMissing ?? false;
    this.valid =
      !this.badInput &&
      !this.customError &&
      !this.patternMismatch &&
      !this.rangeOverflow &&
      !this.rangeUnderflow &&
      !this.stepMismatch &&
      !this.tooLong &&
      !this.tooShort &&
      !this.typeMismatch &&
      !this.valueMissing;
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
