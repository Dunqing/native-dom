import { isObjectPrototypeMethod } from "../collections.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL, assertIllegalConstructor } from "../internal-symbols.js";
import {
  numberValue,
  formatNumber,
  angleValueInDegrees,
  angleSuffix,
  angleFromDegrees
} from "./values.js";
import type { AttributeAccess } from "./values.js";

export class SVGPoint {
  #x = 0;
  #y = 0;
  #readOnly: boolean;
  #onChange: (() => void) | null;
  #getAttribute: (() => string | null) | null;
  #setAttribute: ((value: string) => void) | null;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess & { readOnly?: boolean; onChange?: () => void }
  ) {
    assertIllegalConstructor(symbol);
    this.#readOnly = options?.readOnly ?? false;
    this.#onChange = options?.onChange ?? null;
    this.#getAttribute = options?.getAttribute ?? null;
    this.#setAttribute = options?.setAttribute ?? null;
  }

  get x(): number {
    this.#syncFromAttribute();
    return this.#x;
  }

  set x(value: number) {
    this.#assertWritable("x");
    this.#syncFromAttribute();
    this.#x = numberValue(value);
    this.#changed();
  }

  get y(): number {
    this.#syncFromAttribute();
    return this.#y;
  }

  set y(value: number) {
    this.#assertWritable("y");
    this.#syncFromAttribute();
    this.#y = numberValue(value);
    this.#changed();
  }

  _set(x: number, y: number): void {
    this.#x = x;
    this.#y = y;
  }

  _attach(onChange: () => void, readOnly = false): void {
    this.#getAttribute = null;
    this.#setAttribute = null;
    this.#onChange = onChange;
    this.#readOnly = readOnly;
  }

  _detach(): void {
    this.#getAttribute = null;
    this.#setAttribute = null;
    this.#onChange = null;
    this.#readOnly = false;
  }

  #syncFromAttribute(): void {
    const raw = this.#getAttribute?.();
    if (raw == null || raw === "") {
      return;
    }
    const values = raw
      .trim()
      .split(/[\s,]+/)
      .map(numberValue);
    this.#x = values[0] ?? 0;
    this.#y = values[1] ?? 0;
  }

  #changed(): void {
    const serialized = `${formatNumber(this.#x)} ${formatNumber(this.#y)}`;
    (this as unknown as Record<symbol, string>)[Symbol.for("attributeValue")] = serialized;
    this.#setAttribute?.(serialized);
    this.#onChange?.();
  }

  #assertWritable(property: string): void {
    if (this.#readOnly) {
      throw new TypeError(
        `Failed to set the '${property}' property on 'SVGPoint': The object is read-only.`
      );
    }
  }
}

export class SVGPointList extends Array<SVGPoint> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  readonly #access: AttributeAccess;
  readonly #readOnly: boolean;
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

  getItem(index: number): SVGPoint | null {
    this.#syncFromAttribute();
    return this[Number(index)] ?? null;
  }

  appendItem(point: SVGPoint): SVGPoint {
    this.#assertWritable("appendItem");
    this.#syncFromAttribute();
    this.push(point);
    this.#attachItem(point);
    this.#write();
    return point;
  }

  initialize(point: SVGPoint): SVGPoint {
    this.#assertWritable("initialize");
    this.#syncFromAttribute();
    for (const item of this) {
      item._detach();
    }
    this.splice(0, this.length, point);
    this.#attachItem(point);
    this.#write();
    return point;
  }

  insertItemBefore(point: SVGPoint, index: number): SVGPoint {
    this.#assertWritable("insertItemBefore");
    this.#syncFromAttribute();
    const normalizedIndex = Math.max(0, Math.min(Number(index), this.length));
    this.splice(normalizedIndex, 0, point);
    this.#attachItem(point);
    this.#write();
    return point;
  }

  replaceItem(point: SVGPoint, index: number): SVGPoint | null {
    this.#assertWritable("replaceItem");
    this.#syncFromAttribute();
    const old = this[Number(index)] ?? null;
    old?._detach();
    this.splice(Number(index), 1, point);
    this.#attachItem(point);
    this.#write();
    return old;
  }

  removeItem(index: number): SVGPoint | null {
    this.#assertWritable("removeItem");
    this.#syncFromAttribute();
    const [point] = this.splice(Number(index), 1);
    point?._detach();
    this.#write();
    return point ?? null;
  }

  clear(): void {
    this.#assertWritable("clear");
    for (const item of this) {
      item._detach();
    }
    this.splice(0, this.length);
    this.#write();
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
    const values = raw
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    for (let index = 0; index < values.length; index += 2) {
      this.push(this.#trackedPoint(values[index] ?? 0, values[index + 1] ?? 0));
    }
    this.#lastValue = raw;
  }

  #trackedPoint(x: number, y: number): SVGPoint {
    const point = new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
    point._set(x, y);
    this.#attachItem(point);
    return point;
  }

  #attachItem(point: SVGPoint): void {
    point._attach(() => this.#write(), this.#readOnly);
  }

  #write(): void {
    const value = this.map((point) => `${formatNumber(point.x)} ${formatNumber(point.y)}`).join(
      " "
    );
    this.#lastValue = value;
    this.#access.setAttribute?.(value);
  }

  #assertWritable(method: string): void {
    if (this.#readOnly) {
      throw new TypeError(
        `Failed to execute '${method}' on 'SVGPointList': The object is read-only.`
      );
    }
  }
}

export class SVGRect {
  #access: AttributeAccess | null;
  #readOnly: boolean;
  #values = [0, 0, 0, 0];

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess & { readOnly?: boolean }
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? null;
    this.#readOnly = options?.readOnly ?? false;
  }

  get x(): number {
    return this.#read()[0];
  }

  set x(value: number) {
    this.#set(0, value, "x");
  }

  get y(): number {
    return this.#read()[1];
  }

  set y(value: number) {
    this.#set(1, value, "y");
  }

  get width(): number {
    return this.#read()[2];
  }

  set width(value: number) {
    this.#set(2, value, "width");
  }

  get height(): number {
    return this.#read()[3];
  }

  set height(value: number) {
    this.#set(3, value, "height");
  }

  #read(): number[] {
    const raw = this.#access?.getAttribute() ?? "";
    const values = raw
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((value) => numberValue(value));
    if (values.length >= 4) {
      this.#values = values.slice(0, 4);
    }
    return this.#values;
  }

  #set(index: number, value: number, name: string): void {
    if (this.#readOnly) {
      throw new TypeError(
        `Failed to set the '${name}' property on 'SVGRect': The object is read-only.`
      );
    }
    const values = [...this.#read()];
    values[index] = numberValue(value);
    this.#values = values;
    const serialized = values.map(formatNumber).join(" ");
    (this as unknown as Record<symbol, string>)[Symbol.for("attributeValue")] = serialized;
    this.#access?.setAttribute?.(serialized);
  }
}

export class SVGAnimatedRect {
  #access: AttributeAccess;
  #baseVal: SVGRect | null = null;
  #animVal: SVGRect | null = null;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): SVGRect {
    this.#baseVal ??= new SVGRect(ILLEGAL_CONSTRUCTOR_SYMBOL, null, this.#access);
    return this.#baseVal;
  }

  set baseVal(_value: SVGRect) {}

  get animVal(): SVGRect {
    this.#animVal ??= new SVGRect(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      ...this.#access,
      readOnly: true,
      setAttribute: undefined
    });
    return this.#animVal;
  }

  set animVal(_value: SVGRect) {}
}

/** Holds the unit type constants; it has no instances. */
export class SVGUnitTypes {
  static readonly SVG_UNIT_TYPE_UNKNOWN = 0;
  static readonly SVG_UNIT_TYPE_USERSPACEONUSE = 1;
  static readonly SVG_UNIT_TYPE_OBJECTBOUNDINGBOX = 2;

  constructor() {
    throw new TypeError("Failed to construct 'SVGUnitTypes': Illegal constructor");
  }
}

export class SVGAngle {
  static SVG_ANGLETYPE_UNKNOWN = 0;
  static SVG_ANGLETYPE_UNSPECIFIED = 1;
  static SVG_ANGLETYPE_DEG = 2;
  static SVG_ANGLETYPE_RAD = 3;
  static SVG_ANGLETYPE_GRAD = 4;

  #access: AttributeAccess | null;
  #readOnly: boolean;
  #value = "";

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess & { readOnly?: boolean }
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? null;
    this.#readOnly = options?.readOnly ?? false;
  }

  get value(): number {
    return angleValueInDegrees(this.valueAsString);
  }

  set value(value: number) {
    this.#assertWritable("set the 'value' property on");
    const unit = angleSuffix(this.valueAsString);
    this.#set(`${formatNumber(angleFromDegrees(numberValue(value), unit))}${unit}`);
  }

  get unitType(): number {
    if (!this.#rawValue()) {
      return SVGAngle.SVG_ANGLETYPE_UNKNOWN;
    }
    const suffix = angleSuffix(this.valueAsString);
    if (suffix === "deg") return SVGAngle.SVG_ANGLETYPE_DEG;
    if (suffix === "rad") return SVGAngle.SVG_ANGLETYPE_RAD;
    if (suffix === "grad") return SVGAngle.SVG_ANGLETYPE_GRAD;
    if (this.valueAsString && suffix === "") return SVGAngle.SVG_ANGLETYPE_UNSPECIFIED;
    return SVGAngle.SVG_ANGLETYPE_UNKNOWN;
  }

  get valueAsString(): string {
    return this.#rawValue() || "0";
  }

  get valueInSpecifiedUnits(): number {
    return numberValue(this.valueAsString);
  }

  newValueSpecifiedUnits(unitType: number, value: number): void {
    this.#assertWritable("execute 'newValueSpecifiedUnits' on");
    const suffix =
      unitType === SVGAngle.SVG_ANGLETYPE_DEG
        ? "deg"
        : unitType === SVGAngle.SVG_ANGLETYPE_RAD
          ? "rad"
          : unitType === SVGAngle.SVG_ANGLETYPE_GRAD
            ? "grad"
            : "turn";
    this.#set(`${formatNumber(numberValue(value))}${suffix}`);
  }

  convertToSpecifiedUnits(unitType: number): void {
    this.#assertWritable("execute 'convertToSpecifiedUnits' on");
    const suffix =
      unitType === SVGAngle.SVG_ANGLETYPE_DEG
        ? "deg"
        : unitType === SVGAngle.SVG_ANGLETYPE_RAD
          ? "rad"
          : unitType === SVGAngle.SVG_ANGLETYPE_GRAD
            ? "grad"
            : "turn";
    this.#set(`${formatNumber(angleFromDegrees(this.value, suffix))}${suffix}`);
  }

  #set(value: string): void {
    this.#value = value;
    this.#access?.setAttribute?.(value);
  }

  #rawValue(): string {
    return this.#access?.getAttribute() ?? this.#value;
  }

  #assertWritable(operation: string): void {
    if (this.#readOnly) {
      throw new TypeError(`Failed to ${operation} 'SVGAngle': The object is read-only.`);
    }
  }
}

export class SVGAnimatedAngle {
  #access: AttributeAccess;
  #baseVal: SVGAngle | null = null;
  #animVal: SVGAngle | null = null;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): SVGAngle {
    this.#baseVal ??= new SVGAngle(ILLEGAL_CONSTRUCTOR_SYMBOL, null, this.#access);
    return this.#baseVal;
  }

  set baseVal(_value: SVGAngle) {}

  get animVal(): SVGAngle {
    this.#animVal ??= new SVGAngle(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      ...this.#access,
      readOnly: true,
      setAttribute: undefined
    });
    return this.#animVal;
  }

  set animVal(_value: SVGAngle) {}
}
