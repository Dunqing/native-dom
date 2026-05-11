export class ValidityState {
  readonly badInput: boolean;
  readonly patternMismatch = false;
  readonly rangeOverflow: boolean;
  readonly rangeUnderflow: boolean;
  readonly stepMismatch = false;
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
      rangeOverflow?: boolean;
      rangeUnderflow?: boolean;
      tooLong?: boolean;
      tooShort?: boolean;
      typeMismatch?: boolean;
      valueMissing?: boolean;
    } = {}
  ) {
    this.badInput = init.badInput ?? false;
    this.customError = init.customError ?? false;
    this.rangeOverflow = init.rangeOverflow ?? false;
    this.rangeUnderflow = init.rangeUnderflow ?? false;
    this.tooLong = init.tooLong ?? false;
    this.tooShort = init.tooShort ?? false;
    this.typeMismatch = init.typeMismatch ?? false;
    this.valueMissing = init.valueMissing ?? false;
    this.valid =
      !this.badInput &&
      !this.customError &&
      !this.rangeOverflow &&
      !this.rangeUnderflow &&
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

export class DOMRectReadOnly {
  x: number;
  y: number;
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;

  constructor(x = 0, y = 0, width = 0, height = 0) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
    this.top = y;
    this.right = x + width;
    this.bottom = y + height;
    this.left = x;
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

