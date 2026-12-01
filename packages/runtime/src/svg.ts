import { isObjectPrototypeMethod } from "./collections.js";
import { DOMMatrix } from "./dom-matrix.js";
import { hasNativeLayout } from "./layout.js";
import * as svgGeometry from "./svg-geometry.js";
import type { Element as RuntimeElement } from "./index.js";
import { DOMRect } from "./geometry.js";
import { DOMException } from "./errors.js";

const ILLEGAL_CONSTRUCTOR_SYMBOL = Symbol.for("illegalConstructor");

type AttributeHost = {
  addEventListener?(type: string, listener: (event: unknown) => void): void;
  getAttribute(name: string): string | null;
  removeAttribute?(name: string): void;
  setAttribute(name: string, value: string): void;
  localName?: string;
  parentElement?: AttributeHost | null;
  ownerDocument?: {
    defaultView?: Record<string, unknown>;
    querySelectorAll(selector: string): unknown;
  };
  querySelector?(selector: string): unknown;
  querySelectorAll?(selector: string): unknown;
};

type AttributeAccess = {
  getAttribute: () => string | null;
  setAttribute?: (value: string) => void;
  readOnly?: boolean;
  defaultValue?: number | string;
};

const SVG_LENGTH_UNITS = new Map<string, number>([
  ["", 1],
  ["%", 2],
  ["em", 3],
  ["ex", 4],
  ["px", 5],
  ["cm", 6],
  ["mm", 7],
  ["in", 8],
  ["pt", 9],
  ["pc", 10]
]);

const SVG_LENGTH_UNIT_SUFFIX = new Map<number, string>(
  [...SVG_LENGTH_UNITS.entries()].map(([unit, type]) => [type, unit])
);

const cache = new WeakMap<object, Map<string, unknown>>();
const eventHandlerCache = new WeakMap<object, Map<string, (event: unknown) => void>>();

function assertIllegalConstructor(symbol: symbol): void {
  if (symbol !== ILLEGAL_CONSTRUCTOR_SYMBOL) {
    throw new TypeError("Illegal constructor");
  }
}

function cached<T>(host: object, key: string, create: () => T): T {
  let entries = cache.get(host);
  if (!entries) {
    entries = new Map();
    cache.set(host, entries);
  }
  if (!entries.has(key)) {
    entries.set(key, create());
  }
  return entries.get(key) as T;
}

function access(host: AttributeHost, attribute: string): AttributeAccess {
  return {
    getAttribute: () => host.getAttribute(attribute),
    setAttribute: (value) => host.setAttribute(attribute, value)
  };
}

function numberValue(value: unknown, fallback = 0): number {
  const number = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isNaN(number) ? fallback : number;
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(value);
}

function parseLength(value: string): { number: number; unit: string; unitType: number } {
  const match = String(value).match(/^(\d+|\d+\.\d+)(px|em|ex|cm|mm|in|pt|pc|%|)$/);
  if (!match) {
    return { number: 0, unit: "", unitType: SVGLength.SVG_LENGTHTYPE_UNKNOWN };
  }
  const unit = match[2] ?? "";
  return {
    number: Number.parseFloat(match[1]),
    unit,
    unitType: SVG_LENGTH_UNITS.get(unit) ?? SVGLength.SVG_LENGTHTYPE_UNKNOWN
  };
}

function assertAbsoluteLength(unit: string, operation: string): void {
  if (unit === "em" || unit === "ex" || unit === "%") {
    throw new TypeError(
      `Failed to execute '${operation}' on 'SVGLength': Could not resolve relative length.`
    );
  }
}

function lengthFromPx(value: number, unit: string): number {
  switch (unit) {
    case "cm":
      return (value / 96) * 2.54;
    case "mm":
      return (value / 96) * 25.4;
    case "in":
      return value / 96;
    case "pt":
      return value / 72;
    case "pc":
      return value / 6;
    default:
      return value;
  }
}

function angleSuffix(value: string): string {
  return String(value).match(/(deg|rad|grad|turn)$/)?.[1] ?? "";
}

function angleValueInDegrees(value: string): number {
  const number = numberValue(value);
  switch (angleSuffix(value)) {
    case "rad":
      return (number * 180) / Math.PI;
    case "grad":
      return number * 0.9;
    case "turn":
      return number * 360;
    default:
      return number;
  }
}

function angleFromDegrees(value: number, unit: string): number {
  switch (unit) {
    case "rad":
      return (value * Math.PI) / 180;
    case "grad":
      return value / 0.9;
    case "turn":
      return value / 360;
    default:
      return value;
  }
}

export class SVGLength {
  static SVG_LENGTHTYPE_UNKNOWN = 0;
  static SVG_LENGTHTYPE_NUMBER = 1;
  static SVG_LENGTHTYPE_PERCENTAGE = 2;
  static SVG_LENGTHTYPE_EMS = 3;
  static SVG_LENGTHTYPE_EXS = 4;
  static SVG_LENGTHTYPE_PX = 5;
  static SVG_LENGTHTYPE_CM = 6;
  static SVG_LENGTHTYPE_MM = 7;
  static SVG_LENGTHTYPE_IN = 8;
  static SVG_LENGTHTYPE_PT = 9;
  static SVG_LENGTHTYPE_PC = 10;

  #getAttribute: (() => string | null) | null = null;
  #setAttribute: ((value: string) => void) | null = null;
  #readOnly = false;
  #value = "";

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#getAttribute = options?.getAttribute ?? null;
    this.#setAttribute = options?.setAttribute ?? null;
    this.#readOnly = options?.readOnly ?? false;
  }

  get unitType(): number {
    const raw = this.#rawValue();
    if (!raw) {
      return SVGLength.SVG_LENGTHTYPE_UNKNOWN;
    }
    const parsed = parseLength(this.valueAsString);
    assertAbsoluteLength(parsed.unit, "value");
    return parsed.unitType;
  }

  get value(): number {
    const parsed = parseLength(this.valueAsString);
    assertAbsoluteLength(parsed.unit, "value");
    switch (parsed.unit) {
      case "cm":
        return (parsed.number / 2.54) * 96;
      case "mm":
        return (parsed.number / 25.4) * 96;
      case "in":
        return parsed.number * 96;
      case "pt":
        return parsed.number * 72;
      case "pc":
        return parsed.number * 6;
      default:
        return parsed.number;
    }
  }

  set value(value: number) {
    this.#assertWritable("set the 'value' property on");
    const parsed = parseLength(this.valueAsString);
    assertAbsoluteLength(parsed.unit, "value");
    const suffix = parsed.unit || "";
    this.#set(`${formatNumber(lengthFromPx(numberValue(value), suffix))}${suffix}`);
  }

  get valueAsString(): string {
    return this.#rawValue() || "0";
  }

  set valueAsString(value: string) {
    this.#assertWritable("set the 'valueAsString' property on");
    this.#set(String(value));
  }

  get valueInSpecifiedUnits(): number {
    return Number.parseFloat(this.valueAsString) || 0;
  }

  set valueInSpecifiedUnits(value: number) {
    this.#assertWritable("set the 'valueInSpecifiedUnits' property on");
    const parsed = parseLength(this.valueAsString);
    this.#set(`${formatNumber(numberValue(value))}${parsed.unit}`);
  }

  newValueSpecifiedUnits(unitType: number, value: number): void {
    this.#assertWritable("execute 'newValueSpecifiedUnits' on");
    if (typeof unitType !== "number") {
      throw new TypeError(
        "Failed to execute 'newValueSpecifiedUnits' on 'SVGLength': parameter 1 ('unitType') is not of type 'number'."
      );
    }
    const suffix = SVG_LENGTH_UNIT_SUFFIX.get(unitType) ?? "";
    assertAbsoluteLength(suffix, "newValueSpecifiedUnits");
    this.#set(`${formatNumber(numberValue(value))}${suffix}`);
  }

  convertToSpecifiedUnits(unitType: number): void {
    this.#assertWritable("execute 'convertToSpecifiedUnits' on");
    const suffix = SVG_LENGTH_UNIT_SUFFIX.get(unitType) ?? "";
    assertAbsoluteLength(suffix, "convertToSpecifiedUnits");
    this.#set(`${formatNumber(lengthFromPx(this.value, suffix))}${suffix}`);
  }

  _attach(onChange: () => void, readOnly = false): void {
    this.#getAttribute = null;
    this.#setAttribute = onChange;
    this.#readOnly = readOnly;
  }

  _detach(): void {
    this.#getAttribute = null;
    this.#setAttribute = null;
    this.#readOnly = false;
  }

  _setRawValue(value: string): void {
    this.#value = value;
    (this as unknown as Record<symbol, string>)[Symbol.for("attributeValue")] = value;
  }

  #set(value: string): void {
    this.#value = value;
    (this as unknown as Record<symbol, string>)[Symbol.for("attributeValue")] = value;
    this.#setAttribute?.(value);
  }

  #rawValue(): string {
    return this.#getAttribute?.() ?? this.#value;
  }

  #assertWritable(operation: string): void {
    if (this.#readOnly) {
      throw new TypeError(`Failed to ${operation} 'SVGLength': The object is read-only.`);
    }
  }
}

export class SVGAnimatedLength {
  #access: AttributeAccess;
  #baseVal: SVGLength | null = null;
  #animVal: SVGLength | null = null;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): SVGLength {
    this.#baseVal ??= new SVGLength(ILLEGAL_CONSTRUCTOR_SYMBOL, null, this.#access);
    return this.#baseVal;
  }

  set baseVal(_value: SVGLength) {}

  get animVal(): SVGLength {
    this.#animVal ??= new SVGLength(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      ...this.#access,
      readOnly: true,
      setAttribute: undefined
    });
    return this.#animVal;
  }

  set animVal(_value: SVGLength) {}
}

export class SVGLengthList extends Array<SVGLength> {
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

  item(index: number): SVGLength | null {
    return this.getItem(index);
  }

  getItem(index: number): SVGLength | null {
    this.#syncFromAttribute();
    return this[Number(index)] ?? null;
  }

  appendItem(length: SVGLength): SVGLength {
    this.#assertWritable("appendItem");
    this.#syncFromAttribute();
    this.push(length);
    this.#attachItem(length);
    this.#write();
    return length;
  }

  clear(): void {
    this.#assertWritable("clear");
    for (const item of this) {
      item._detach();
    }
    this.splice(0, this.length);
    this.#write();
  }

  initialize(length: SVGLength): SVGLength {
    this.#assertWritable("initialize");
    this.#syncFromAttribute();
    for (const item of this) {
      item._detach();
    }
    this.splice(0, this.length, length);
    this.#attachItem(length);
    this.#write();
    return length;
  }

  insertItemBefore(length: SVGLength, index: number): SVGLength {
    this.#assertWritable("insertItemBefore");
    this.#syncFromAttribute();
    const normalizedIndex = Math.max(0, Math.min(Number(index), this.length));
    this.splice(normalizedIndex, 0, length);
    this.#attachItem(length);
    this.#write();
    return length;
  }

  replaceItem(length: SVGLength, index: number): SVGLength | null {
    this.#assertWritable("replaceItem");
    this.#syncFromAttribute();
    const old = this[Number(index)] ?? null;
    old?._detach();
    this.splice(Number(index), 1, length);
    this.#attachItem(length);
    this.#write();
    return old;
  }

  removeItem(index: number): SVGLength | null {
    this.#assertWritable("removeItem");
    this.#syncFromAttribute();
    const [item] = this.splice(Number(index), 1);
    item?._detach();
    this.#write();
    return item ?? null;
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
    const parts = raw
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean);
    for (const part of parts) {
      const length = new SVGLength(ILLEGAL_CONSTRUCTOR_SYMBOL);
      length._setRawValue(part);
      this.push(length);
      this.#attachItem(length);
    }
    this.#lastValue = raw;
  }

  #attachItem(length: SVGLength): void {
    length._attach(() => this.#write(), this.#readOnly);
  }

  #write(): void {
    const value = Array.from(this, (length) => length.valueAsString).join(" ");
    this.#lastValue = value;
    this.#access.setAttribute?.(value);
  }

  #assertWritable(method: string): void {
    if (this.#readOnly) {
      throw new TypeError(
        `Failed to execute '${method}' on 'SVGLengthList': The object is read-only.`
      );
    }
  }
}

export class SVGAnimatedLengthList {
  #baseVal: SVGLengthList;
  #animVal: SVGLengthList;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    const accessOptions = options ?? { getAttribute: () => null };
    this.#baseVal = new SVGLengthList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, accessOptions);
    this.#animVal = new SVGLengthList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      ...accessOptions,
      readOnly: true
    });
  }

  get baseVal(): SVGLengthList {
    return this.#baseVal;
  }

  set baseVal(_value: SVGLengthList) {}

  get animVal(): SVGLengthList {
    return this.#animVal;
  }

  set animVal(_value: SVGLengthList) {}
}

export class SVGAnimatedString {
  #access: AttributeAccess;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): string {
    return this.#access.getAttribute() || "";
  }

  set baseVal(value: string) {
    this.#access.setAttribute?.(String(value));
  }

  get animVal(): string {
    return this.baseVal;
  }

  set animVal(_value: string) {}
}

export class SVGAnimatedNumber {
  #access: AttributeAccess;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): number {
    return numberValue(
      this.#access.getAttribute() ?? "",
      numberValue(this.#access.defaultValue ?? 0)
    );
  }

  set baseVal(value: number) {
    const parsed = numberValue(value, Number.NaN);
    if (Number.isNaN(parsed)) {
      throw new TypeError(
        "TypeError: Failed to set the 'baseVal' property on 'SVGAnimatedNumber': The provided float value is non-finite."
      );
    }
    this.#access.setAttribute?.(formatNumber(parsed));
  }

  get animVal(): number {
    return this.baseVal;
  }

  set animVal(_value: number) {}
}

export class SVGAnimatedInteger {
  #access: AttributeAccess;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): number {
    const value = Number.parseInt(this.#access.getAttribute() ?? "", 10);
    return Number.isNaN(value) ? 0 : value;
  }

  set baseVal(value: number) {
    const parsed = Number.parseInt(String(value), 10);
    if (Number.isNaN(parsed)) {
      throw new TypeError(
        "TypeError: Failed to set the 'baseVal' property on 'SVGAnimatedInteger': The provided float value is non-finite."
      );
    }
    this.#access.setAttribute?.(String(parsed));
  }

  get animVal(): number {
    return this.baseVal;
  }

  set animVal(_value: number) {}
}

export class SVGAnimatedBoolean {
  #access: AttributeAccess;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): boolean {
    return this.#access.getAttribute() === "true";
  }

  set baseVal(value: boolean) {
    this.#access.setAttribute?.(String(Boolean(value)));
  }

  get animVal(): boolean {
    return this.baseVal;
  }

  set animVal(_value: boolean) {}
}

export class SVGAnimatedEnumeration {
  #access: AttributeAccess;
  #values: Array<string | null>;
  #defaultValue: string;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess & { values?: Array<string | null>; defaultValue?: string }
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
    this.#values = options?.values ?? [];
    this.#defaultValue = options?.defaultValue ?? "";
  }

  get baseVal(): number {
    const value = this.#access.getAttribute() || this.#defaultValue;
    const index = this.#values.indexOf(value);
    if (index !== -1) {
      return index + 1;
    }
    const anyIndex = this.#values.indexOf(null);
    return anyIndex === -1 ? 0 : anyIndex + 1;
  }

  set baseVal(value: number) {
    const parsed = Number(value);
    if (Number.isNaN(parsed) || parsed < 1) {
      throw new TypeError(
        `Failed to set the 'baseVal' property on 'SVGAnimatedEnumeration': The enumeration value provided is ${parsed}, which is not settable.`
      );
    }
    if (parsed > this.#values.length) {
      throw new TypeError(
        `Failed to set the 'baseVal' property on 'SVGAnimatedEnumeration': The enumeration value provided (${parsed}) is larger than the largest allowed value (${this.#values.length}).`
      );
    }
    const nextValue = this.#values[parsed - 1];
    if (nextValue === null) {
      const current = this.#access.getAttribute() || this.#defaultValue;
      if (this.#values.includes(current)) {
        this.#access.setAttribute?.("0");
      }
      return;
    }
    this.#access.setAttribute?.(nextValue);
  }

  get animVal(): number {
    return this.baseVal;
  }

  set animVal(_value: number) {}
}

export class SVGNumber {
  #value = 0;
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

  get value(): number {
    return numberValue(this.#getAttribute?.() ?? this.#value);
  }

  set value(value: number) {
    if (this.#readOnly) {
      throw new TypeError(
        "Failed to set the 'value' property on 'SVGNumber': The object is read-only."
      );
    }
    const parsed = numberValue(value, Number.NaN);
    if (Number.isNaN(parsed)) {
      throw new TypeError(
        "Failed to set the 'value' property on 'SVGNumber': The provided value is not a number."
      );
    }
    this.#value = parsed;
    const serialized = formatNumber(parsed);
    (this as unknown as Record<symbol, string>)[Symbol.for("attributeValue")] = serialized;
    this.#setAttribute?.(serialized);
    this.#onChange?.();
  }

  _set(value: number): void {
    this.#value = value;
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
}

export class SVGNumberList extends Array<SVGNumber> {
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

  item(index: number): SVGNumber | null {
    return this.getItem(index);
  }

  getItem(index: number): SVGNumber | null {
    this.#syncFromAttribute();
    return this[Number(index)] ?? null;
  }

  appendItem(number: SVGNumber): SVGNumber {
    this.#assertWritable("appendItem");
    this.#syncFromAttribute();
    this.push(number);
    this.#attachItem(number);
    this.#write();
    return number;
  }

  clear(): void {
    this.#assertWritable("clear");
    for (const item of this) {
      item._detach();
    }
    this.splice(0, this.length);
    this.#write();
  }

  initialize(number: SVGNumber): SVGNumber {
    this.#assertWritable("initialize");
    this.#syncFromAttribute();
    for (const item of this) {
      item._detach();
    }
    this.splice(0, this.length, number);
    this.#attachItem(number);
    this.#write();
    return number;
  }

  insertItemBefore(number: SVGNumber, index: number): SVGNumber {
    this.#assertWritable("insertItemBefore");
    this.#syncFromAttribute();
    const normalizedIndex = Math.max(0, Math.min(Number(index), this.length));
    this.splice(normalizedIndex, 0, number);
    this.#attachItem(number);
    this.#write();
    return number;
  }

  replaceItem(number: SVGNumber, index: number): SVGNumber | null {
    this.#assertWritable("replaceItem");
    this.#syncFromAttribute();
    const old = this[Number(index)] ?? null;
    old?._detach();
    this.splice(Number(index), 1, number);
    this.#attachItem(number);
    this.#write();
    return old;
  }

  removeItem(index: number): SVGNumber | null {
    this.#assertWritable("removeItem");
    this.#syncFromAttribute();
    const [number] = this.splice(Number(index), 1);
    number?._detach();
    this.#write();
    return number ?? null;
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
    for (const part of raw
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)) {
      this.push(this.#trackedNumber(numberValue(part)));
    }
    this.#lastValue = raw;
  }

  #trackedNumber(value: number): SVGNumber {
    const number = new SVGNumber(ILLEGAL_CONSTRUCTOR_SYMBOL);
    number._set(value);
    this.#attachItem(number);
    return number;
  }

  #attachItem(number: SVGNumber): void {
    number._attach(() => this.#write(), this.#readOnly);
  }

  #write(): void {
    const value = this.map((number) => formatNumber(number.value)).join(" ");
    this.#lastValue = value;
    this.#access.setAttribute?.(value);
  }

  #assertWritable(method: string): void {
    if (this.#readOnly) {
      throw new TypeError(
        `Failed to execute '${method}' on 'SVGNumberList': The object is read-only.`
      );
    }
  }
}

export class SVGAnimatedNumberList {
  #access: AttributeAccess;
  #baseVal: SVGNumberList | null = null;
  #animVal: SVGNumberList | null = null;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): SVGNumberList {
    this.#baseVal ??= new SVGNumberList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, this.#access);
    return this.#baseVal;
  }

  set baseVal(_value: SVGNumberList) {}

  get animVal(): SVGNumberList {
    this.#animVal ??= new SVGNumberList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      ...this.#access,
      readOnly: true
    });
    return this.#animVal;
  }

  set animVal(_value: SVGNumberList) {}
}

export class SVGStringList extends Array<string> {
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

  getItem(index: number): string | null {
    this.#syncFromAttribute();
    return this[Number(index)] ?? null;
  }

  appendItem(value: string): string {
    this.#assertWritable("appendItem");
    this.#syncFromAttribute();
    this.push(String(value));
    this.#write();
    return String(value);
  }

  initialize(value: string): string {
    this.#assertWritable("initialize");
    this.#syncFromAttribute();
    this.splice(0, this.length, String(value));
    this.#write();
    return String(value);
  }

  insertItemBefore(value: string, index: number): string {
    this.#assertWritable("insertItemBefore");
    this.#syncFromAttribute();
    const normalizedIndex = Math.max(0, Math.min(Number(index), this.length));
    this.splice(normalizedIndex, 0, String(value));
    this.#write();
    return String(value);
  }

  replaceItem(value: string, index: number): string | null {
    this.#assertWritable("replaceItem");
    this.#syncFromAttribute();
    const old = this[Number(index)] ?? null;
    this.splice(Number(index), 1, String(value));
    this.#write();
    return old;
  }

  removeItem(index: number): string {
    this.#assertWritable("removeItem");
    this.#syncFromAttribute();
    const [value] = this.splice(Number(index), 1);
    this.#write();
    return value ?? "";
  }

  clear(): void {
    this.#assertWritable("clear");
    this.splice(0, this.length);
    this.#write();
  }

  #syncFromAttribute(): void {
    const raw = this.#access.getAttribute() ?? "";
    if (raw === this.#lastValue) {
      return;
    }
    this.splice(0, this.length, ...raw.trim().split(/\s+/).filter(Boolean));
    this.#lastValue = raw;
  }

  #write(): void {
    const value = this.join(" ");
    this.#lastValue = value;
    this.#access.setAttribute?.(value);
  }

  #assertWritable(method: string): void {
    if (this.#readOnly) {
      throw new TypeError(
        `Failed to execute '${method}' on 'SVGStringList': The object is read-only.`
      );
    }
  }
}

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

function enumOptions(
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

const lengthProperties = new Set([
  "cx",
  "cy",
  "fr",
  "fx",
  "fy",
  "height",
  "markerHeight",
  "markerWidth",
  "r",
  "refX",
  "refY",
  "rx",
  "ry",
  "startOffset",
  "textLength",
  "width",
  "x1",
  "x2",
  "y1",
  "y2"
]);

const numberProperties = new Set([
  "amplitude",
  "azimuth",
  "baseFrequencyX",
  "baseFrequencyY",
  "bias",
  "diffuseConstant",
  "divisor",
  "elevation",
  "exponent",
  "intercept",
  "k1",
  "k2",
  "k3",
  "k4",
  "kernelUnitLengthX",
  "kernelUnitLengthY",
  "limitingConeAngle",
  "offset",
  "pathLength",
  "pointsAtX",
  "pointsAtY",
  "pointsAtZ",
  "radiusX",
  "radiusY",
  "scale",
  "seed",
  "slope",
  "specularConstant",
  "specularExponent",
  "stdDeviationX",
  "stdDeviationY",
  "surfaceScale",
  "z"
]);

const integerProperties = new Set(["numOctaves", "orderX", "orderY", "targetX", "targetY"]);
const numberListProperties = new Set(["kernelMatrix", "rotate", "tableValues", "values"]);
const stringProperties = new Map([
  ["href", "href"],
  ["in1", "in"],
  ["in2", "in2"],
  ["result", "result"],
  ["target", "target"]
]);
const stringListProperties = new Set(["requiredExtensions", "systemLanguage"]);
const enumProperties = new Set([
  "clipPathUnits",
  "edgeMode",
  "filterUnits",
  "gradientUnits",
  "lengthAdjust",
  "markerUnits",
  "maskContentUnits",
  "maskUnits",
  "method",
  "mode",
  "operator",
  "orientType",
  "patternContentUnits",
  "patternUnits",
  "primitiveUnits",
  "side",
  "spacing",
  "spreadMethod",
  "stitchTiles",
  "type",
  "xChannelSelector",
  "yChannelSelector"
]);

// The members of each SVG element interface, as Chromium 158 places them
// (SVGAElement's DOMString members, type among them, are defined in index.ts). The
// accessors and methods below are defined once on a holder and copied to the
// interfaces that have them, so an element exposes only its own interface's
// members ("x" in a <g> is false) and SVGGElement.prototype has getBBox.
export const SVG_INTERFACE_MEMBERS: Record<string, readonly string[]> = {
  SVGAElement: [
    "target",
    "download",
    "ping",
    "rel",
    "relList",
    "referrerPolicy",
    "hreflang",
    "href"
  ],
  SVGAnimationElement: [
    "targetElement",
    "onbegin",
    "onend",
    "onrepeat",
    "requiredExtensions",
    "systemLanguage",
    "beginElement",
    "beginElementAt",
    "endElement",
    "endElementAt",
    "getCurrentTime",
    "getSimpleDuration",
    "getStartTime"
  ],
  SVGCircleElement: ["cx", "cy", "r"],
  SVGClipPathElement: ["clipPathUnits", "transform"],
  SVGComponentTransferFunctionElement: [
    "type",
    "tableValues",
    "slope",
    "intercept",
    "amplitude",
    "exponent",
    "offset"
  ],
  SVGEllipseElement: ["cx", "cy", "rx", "ry"],
  SVGFEBlendElement: ["in1", "in2", "mode", "x", "y", "width", "height", "result"],
  SVGFEColorMatrixElement: ["in1", "type", "values", "x", "y", "width", "height", "result"],
  SVGFEComponentTransferElement: ["in1", "x", "y", "width", "height", "result"],
  SVGFECompositeElement: [
    "in2",
    "in1",
    "operator",
    "k1",
    "k2",
    "k3",
    "k4",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFEConvolveMatrixElement: [
    "in1",
    "orderX",
    "orderY",
    "kernelMatrix",
    "divisor",
    "bias",
    "targetX",
    "targetY",
    "edgeMode",
    "kernelUnitLengthX",
    "kernelUnitLengthY",
    "preserveAlpha",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFEDiffuseLightingElement: [
    "in1",
    "surfaceScale",
    "diffuseConstant",
    "kernelUnitLengthX",
    "kernelUnitLengthY",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFEDisplacementMapElement: [
    "in1",
    "in2",
    "scale",
    "xChannelSelector",
    "yChannelSelector",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFEDistantLightElement: ["azimuth", "elevation"],
  SVGFEDropShadowElement: [
    "in1",
    "dx",
    "dy",
    "stdDeviationX",
    "stdDeviationY",
    "x",
    "y",
    "width",
    "height",
    "result",
    "setStdDeviation"
  ],
  SVGFEFloodElement: ["x", "y", "width", "height", "result"],
  SVGFEGaussianBlurElement: [
    "in1",
    "stdDeviationX",
    "stdDeviationY",
    "x",
    "y",
    "width",
    "height",
    "result",
    "setStdDeviation"
  ],
  SVGFEImageElement: ["preserveAspectRatio", "x", "y", "width", "height", "result", "href"],
  SVGFEMergeElement: ["x", "y", "width", "height", "result"],
  SVGFEMergeNodeElement: ["in1"],
  SVGFEMorphologyElement: [
    "in1",
    "operator",
    "radiusX",
    "radiusY",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFEOffsetElement: ["in1", "dx", "dy", "x", "y", "width", "height", "result"],
  SVGFEPointLightElement: ["x", "y", "z"],
  SVGFESpecularLightingElement: [
    "in1",
    "surfaceScale",
    "specularConstant",
    "specularExponent",
    "kernelUnitLengthX",
    "kernelUnitLengthY",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFESpotLightElement: [
    "x",
    "y",
    "z",
    "pointsAtX",
    "pointsAtY",
    "pointsAtZ",
    "specularExponent",
    "limitingConeAngle"
  ],
  SVGFETileElement: ["in1", "x", "y", "width", "height", "result"],
  SVGFETurbulenceElement: [
    "baseFrequencyX",
    "baseFrequencyY",
    "numOctaves",
    "seed",
    "stitchTiles",
    "type",
    "x",
    "y",
    "width",
    "height",
    "result"
  ],
  SVGFilterElement: ["filterUnits", "primitiveUnits", "x", "y", "width", "height", "href"],
  SVGForeignObjectElement: ["x", "y", "width", "height"],
  SVGGeometryElement: [
    "pathLength",
    "getPointAtLength",
    "getTotalLength",
    "isPointInFill",
    "isPointInStroke"
  ],
  SVGGradientElement: ["gradientUnits", "gradientTransform", "spreadMethod", "href"],
  SVGGraphicsElement: [
    "transform",
    "nearestViewportElement",
    "farthestViewportElement",
    "requiredExtensions",
    "systemLanguage",
    "getBBox",
    "getCTM",
    "getScreenCTM"
  ],
  SVGImageElement: [
    "x",
    "y",
    "width",
    "height",
    "preserveAspectRatio",
    "decoding",
    "crossOrigin",
    "href",
    "decode"
  ],
  SVGLineElement: ["x1", "y1", "x2", "y2"],
  SVGLinearGradientElement: ["x1", "y1", "x2", "y2"],
  SVGMPathElement: ["href"],
  SVGMarkerElement: [
    "refX",
    "refY",
    "markerUnits",
    "markerWidth",
    "markerHeight",
    "orientType",
    "orientAngle",
    "viewBox",
    "preserveAspectRatio",
    "setOrientToAngle",
    "setOrientToAuto"
  ],
  SVGMaskElement: [
    "maskUnits",
    "maskContentUnits",
    "x",
    "y",
    "width",
    "height",
    "requiredExtensions",
    "systemLanguage"
  ],
  SVGPatternElement: [
    "patternUnits",
    "patternContentUnits",
    "patternTransform",
    "x",
    "y",
    "width",
    "height",
    "viewBox",
    "preserveAspectRatio",
    "href",
    "requiredExtensions",
    "systemLanguage"
  ],
  SVGPolygonElement: ["points", "animatedPoints"],
  SVGPolylineElement: ["points", "animatedPoints"],
  SVGRadialGradientElement: ["cx", "cy", "r", "fx", "fy", "fr"],
  SVGRectElement: ["x", "y", "width", "height", "rx", "ry"],
  SVGSVGElement: [
    "x",
    "y",
    "width",
    "height",
    "currentScale",
    "currentTranslate",
    "viewBox",
    "preserveAspectRatio",
    "zoomAndPan",
    "animationsPaused",
    "checkEnclosure",
    "checkIntersection",
    "createSVGAngle",
    "createSVGLength",
    "createSVGMatrix",
    "createSVGNumber",
    "createSVGPoint",
    "createSVGRect",
    "createSVGTransform",
    "createSVGTransformFromMatrix",
    "deselectAll",
    "forceRedraw",
    "getCurrentTime",
    "getElementById",
    "getEnclosureList",
    "getIntersectionList",
    "pauseAnimations",
    "setCurrentTime",
    "suspendRedraw",
    "unpauseAnimations",
    "unsuspendRedraw",
    "unsuspendRedrawAll"
  ],
  SVGScriptElement: ["href"],
  SVGStopElement: ["offset"],
  SVGSymbolElement: ["viewBox", "preserveAspectRatio"],
  SVGTextContentElement: [
    "textLength",
    "lengthAdjust",
    "getCharNumAtPosition",
    "getComputedTextLength",
    "getEndPositionOfChar",
    "getExtentOfChar",
    "getNumberOfChars",
    "getRotationOfChar",
    "getStartPositionOfChar",
    "getSubStringLength",
    "selectSubString"
  ],
  SVGTextPathElement: ["startOffset", "method", "spacing", "href", "side"],
  SVGTextPositioningElement: ["x", "y", "dx", "dy", "rotate"],
  SVGUseElement: ["x", "y", "width", "height", "href"],
  SVGViewElement: ["viewBox", "preserveAspectRatio", "zoomAndPan"]
};

/** Web IDL constants of the SVG interfaces, as Chromium 158 defines them. */
export const SVG_CONSTANTS: Record<string, Record<string, number>> = {
  SVGAngle: {
    SVG_ANGLETYPE_UNKNOWN: 0,
    SVG_ANGLETYPE_UNSPECIFIED: 1,
    SVG_ANGLETYPE_DEG: 2,
    SVG_ANGLETYPE_RAD: 3,
    SVG_ANGLETYPE_GRAD: 4
  },
  SVGComponentTransferFunctionElement: {
    SVG_FECOMPONENTTRANSFER_TYPE_UNKNOWN: 0,
    SVG_FECOMPONENTTRANSFER_TYPE_IDENTITY: 1,
    SVG_FECOMPONENTTRANSFER_TYPE_TABLE: 2,
    SVG_FECOMPONENTTRANSFER_TYPE_DISCRETE: 3,
    SVG_FECOMPONENTTRANSFER_TYPE_LINEAR: 4,
    SVG_FECOMPONENTTRANSFER_TYPE_GAMMA: 5
  },
  SVGFEBlendElement: {
    SVG_FEBLEND_MODE_UNKNOWN: 0,
    SVG_FEBLEND_MODE_NORMAL: 1,
    SVG_FEBLEND_MODE_MULTIPLY: 2,
    SVG_FEBLEND_MODE_SCREEN: 3,
    SVG_FEBLEND_MODE_DARKEN: 4,
    SVG_FEBLEND_MODE_LIGHTEN: 5,
    SVG_FEBLEND_MODE_OVERLAY: 6,
    SVG_FEBLEND_MODE_COLOR_DODGE: 7,
    SVG_FEBLEND_MODE_COLOR_BURN: 8,
    SVG_FEBLEND_MODE_HARD_LIGHT: 9,
    SVG_FEBLEND_MODE_SOFT_LIGHT: 10,
    SVG_FEBLEND_MODE_DIFFERENCE: 11,
    SVG_FEBLEND_MODE_EXCLUSION: 12,
    SVG_FEBLEND_MODE_HUE: 13,
    SVG_FEBLEND_MODE_SATURATION: 14,
    SVG_FEBLEND_MODE_COLOR: 15,
    SVG_FEBLEND_MODE_LUMINOSITY: 16
  },
  SVGFEColorMatrixElement: {
    SVG_FECOLORMATRIX_TYPE_UNKNOWN: 0,
    SVG_FECOLORMATRIX_TYPE_MATRIX: 1,
    SVG_FECOLORMATRIX_TYPE_SATURATE: 2,
    SVG_FECOLORMATRIX_TYPE_HUEROTATE: 3,
    SVG_FECOLORMATRIX_TYPE_LUMINANCETOALPHA: 4
  },
  SVGFECompositeElement: {
    SVG_FECOMPOSITE_OPERATOR_UNKNOWN: 0,
    SVG_FECOMPOSITE_OPERATOR_OVER: 1,
    SVG_FECOMPOSITE_OPERATOR_IN: 2,
    SVG_FECOMPOSITE_OPERATOR_OUT: 3,
    SVG_FECOMPOSITE_OPERATOR_ATOP: 4,
    SVG_FECOMPOSITE_OPERATOR_XOR: 5,
    SVG_FECOMPOSITE_OPERATOR_ARITHMETIC: 6
  },
  SVGFEConvolveMatrixElement: {
    SVG_EDGEMODE_UNKNOWN: 0,
    SVG_EDGEMODE_DUPLICATE: 1,
    SVG_EDGEMODE_WRAP: 2,
    SVG_EDGEMODE_NONE: 3
  },
  SVGFEDisplacementMapElement: {
    SVG_CHANNEL_UNKNOWN: 0,
    SVG_CHANNEL_R: 1,
    SVG_CHANNEL_G: 2,
    SVG_CHANNEL_B: 3,
    SVG_CHANNEL_A: 4
  },
  SVGFEMorphologyElement: {
    SVG_MORPHOLOGY_OPERATOR_UNKNOWN: 0,
    SVG_MORPHOLOGY_OPERATOR_ERODE: 1,
    SVG_MORPHOLOGY_OPERATOR_DILATE: 2
  },
  SVGFETurbulenceElement: {
    SVG_TURBULENCE_TYPE_UNKNOWN: 0,
    SVG_TURBULENCE_TYPE_FRACTALNOISE: 1,
    SVG_TURBULENCE_TYPE_TURBULENCE: 2,
    SVG_STITCHTYPE_UNKNOWN: 0,
    SVG_STITCHTYPE_STITCH: 1,
    SVG_STITCHTYPE_NOSTITCH: 2
  },
  SVGGradientElement: {
    SVG_SPREADMETHOD_UNKNOWN: 0,
    SVG_SPREADMETHOD_PAD: 1,
    SVG_SPREADMETHOD_REFLECT: 2,
    SVG_SPREADMETHOD_REPEAT: 3
  },
  SVGLength: {
    SVG_LENGTHTYPE_UNKNOWN: 0,
    SVG_LENGTHTYPE_NUMBER: 1,
    SVG_LENGTHTYPE_PERCENTAGE: 2,
    SVG_LENGTHTYPE_EMS: 3,
    SVG_LENGTHTYPE_EXS: 4,
    SVG_LENGTHTYPE_PX: 5,
    SVG_LENGTHTYPE_CM: 6,
    SVG_LENGTHTYPE_MM: 7,
    SVG_LENGTHTYPE_IN: 8,
    SVG_LENGTHTYPE_PT: 9,
    SVG_LENGTHTYPE_PC: 10
  },
  SVGMarkerElement: {
    SVG_MARKERUNITS_UNKNOWN: 0,
    SVG_MARKERUNITS_USERSPACEONUSE: 1,
    SVG_MARKERUNITS_STROKEWIDTH: 2,
    SVG_MARKER_ORIENT_UNKNOWN: 0,
    SVG_MARKER_ORIENT_AUTO: 1,
    SVG_MARKER_ORIENT_ANGLE: 2
  },
  SVGPreserveAspectRatio: {
    SVG_PRESERVEASPECTRATIO_UNKNOWN: 0,
    SVG_PRESERVEASPECTRATIO_NONE: 1,
    SVG_PRESERVEASPECTRATIO_XMINYMIN: 2,
    SVG_PRESERVEASPECTRATIO_XMIDYMIN: 3,
    SVG_PRESERVEASPECTRATIO_XMAXYMIN: 4,
    SVG_PRESERVEASPECTRATIO_XMINYMID: 5,
    SVG_PRESERVEASPECTRATIO_XMIDYMID: 6,
    SVG_PRESERVEASPECTRATIO_XMAXYMID: 7,
    SVG_PRESERVEASPECTRATIO_XMINYMAX: 8,
    SVG_PRESERVEASPECTRATIO_XMIDYMAX: 9,
    SVG_PRESERVEASPECTRATIO_XMAXYMAX: 10,
    SVG_MEETORSLICE_UNKNOWN: 0,
    SVG_MEETORSLICE_MEET: 1,
    SVG_MEETORSLICE_SLICE: 2
  },
  SVGSVGElement: {
    SVG_ZOOMANDPAN_UNKNOWN: 0,
    SVG_ZOOMANDPAN_DISABLE: 1,
    SVG_ZOOMANDPAN_MAGNIFY: 2
  },
  SVGTextContentElement: {
    LENGTHADJUST_UNKNOWN: 0,
    LENGTHADJUST_SPACING: 1,
    LENGTHADJUST_SPACINGANDGLYPHS: 2
  },
  SVGTextPathElement: {
    TEXTPATH_METHODTYPE_UNKNOWN: 0,
    TEXTPATH_METHODTYPE_ALIGN: 1,
    TEXTPATH_METHODTYPE_STRETCH: 2,
    TEXTPATH_SPACINGTYPE_UNKNOWN: 0,
    TEXTPATH_SPACINGTYPE_AUTO: 1,
    TEXTPATH_SPACINGTYPE_EXACT: 2,
    TEXTPATH_SIDETYPE_UNKNOWN: 0,
    TEXTPATH_SIDETYPE_LEFT: 1,
    TEXTPATH_SIDETYPE_RIGHT: 2
  },
  SVGTransform: {
    SVG_TRANSFORM_UNKNOWN: 0,
    SVG_TRANSFORM_MATRIX: 1,
    SVG_TRANSFORM_TRANSLATE: 2,
    SVG_TRANSFORM_SCALE: 3,
    SVG_TRANSFORM_ROTATE: 4,
    SVG_TRANSFORM_SKEWX: 5,
    SVG_TRANSFORM_SKEWY: 6
  },
  SVGUnitTypes: {
    SVG_UNIT_TYPE_UNKNOWN: 0,
    SVG_UNIT_TYPE_USERSPACEONUSE: 1,
    SVG_UNIT_TYPE_OBJECTBOUNDINGBOX: 2
  },
  SVGViewElement: {
    SVG_ZOOMANDPAN_UNKNOWN: 0,
    SVG_ZOOMANDPAN_DISABLE: 1,
    SVG_ZOOMANDPAN_MAGNIFY: 2
  }
};

/** Defines `constants` on an interface object and its prototype, as Web IDL does. */
export function defineSVGConstants(
  constructor: { prototype: object },
  constants: Record<string, number>
): void {
  for (const target of [constructor, constructor.prototype]) {
    for (const [name, value] of Object.entries(constants)) {
      Object.defineProperty(target, name, {
        configurable: false,
        enumerable: true,
        writable: false,
        value
      });
    }
  }
}

/**
 * Installs the SVG element members: SVGElement's own on its prototype, the
 * others on the interfaces SVG_INTERFACE_MEMBERS names, and the constants.
 */
export function installSVGElementAccessors(
  svgElementPrototype: object,
  interfaces: Record<string, { prototype: object }>
): void {
  const holder = {};
  defineSVGMembers(holder);
  for (const name of ["ownerSVGElement", "viewportElement", "tabIndex"]) {
    Object.defineProperty(
      svgElementPrototype,
      name,
      Object.getOwnPropertyDescriptor(holder, name)!
    );
  }
  for (const [name, members] of Object.entries(SVG_INTERFACE_MEMBERS)) {
    const prototype = interfaces[name].prototype;
    for (const member of members) {
      const descriptor = Object.getOwnPropertyDescriptor(holder, member);
      if (descriptor && !Object.prototype.hasOwnProperty.call(prototype, member)) {
        Object.defineProperty(prototype, member, { ...descriptor, enumerable: true });
      }
    }
  }
  for (const [name, constants] of Object.entries(SVG_CONSTANTS)) {
    const constructor = interfaces[name];
    if (constructor) {
      defineSVGConstants(constructor, constants);
    }
  }
}

function defineSVGMembers(prototype: object): void {
  for (const property of lengthProperties) {
    defineGetter(prototype, property, (host) => animatedLength(host, property));
  }
  for (const property of numberProperties) {
    defineGetter(prototype, property, (host) => animatedNumber(host, property));
  }
  for (const property of integerProperties) {
    defineGetter(prototype, property, (host) => animatedInteger(host, property));
  }
  for (const property of numberListProperties) {
    defineGetter(prototype, property, (host) => animatedNumberList(host, property));
  }
  for (const [property, attribute] of stringProperties) {
    defineGetter(prototype, property, (host) => animatedString(host, property, attribute));
  }
  for (const property of stringListProperties) {
    defineGetter(prototype, property, (host) => svgStringList(host, property));
  }
  for (const property of enumProperties) {
    defineGetter(prototype, property, (host) => animatedEnumeration(host, property));
  }
  defineGetter(prototype, "dx", (host) =>
    isSVGTextPositioning(host) ? animatedLengthList(host, "dx") : animatedNumber(host, "dx")
  );
  defineGetter(prototype, "dy", (host) =>
    isSVGTextPositioning(host) ? animatedLengthList(host, "dy") : animatedNumber(host, "dy")
  );
  defineGetter(prototype, "x", (host) =>
    isSVGTextPositioning(host)
      ? animatedLengthList(host, "x")
      : isSVGPointLight(host)
        ? animatedNumber(host, "x")
        : animatedLength(host, "x")
  );
  defineGetter(prototype, "y", (host) =>
    isSVGTextPositioning(host)
      ? animatedLengthList(host, "y")
      : isSVGPointLight(host)
        ? animatedNumber(host, "y")
        : animatedLength(host, "y")
  );
  defineGetter(prototype, "crossOrigin", (host) => host.getAttribute("crossorigin"));
  defineGetter(prototype, "decoding", (host) => host.getAttribute("decoding") ?? "sync");
  defineGetter(prototype, "preserveAlpha", (host) => animatedBoolean(host, "preserveAlpha"));
  defineGetter(prototype, "orientAngle", (host) =>
    cached(
      host,
      "svg:orientAngle",
      () => new SVGAnimatedAngle(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, "orient"))
    )
  );
  defineGetter(prototype, "preserveAspectRatio", (host) =>
    cached(
      host,
      "svg:preserveAspectRatio",
      () =>
        new SVGAnimatedPreserveAspectRatio(
          ILLEGAL_CONSTRUCTOR_SYMBOL,
          null,
          access(host, "preserveAspectRatio")
        )
    )
  );
  defineGetter(prototype, "viewBox", (host) =>
    cached(
      host,
      "svg:viewBox",
      () => new SVGAnimatedRect(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, "viewBox"))
    )
  );
  defineGetter(prototype, "currentTranslate", (host) =>
    cached(host, "svg:currentTranslate", () => new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL))
  );
  defineGetter(prototype, "points", (host) =>
    cached(
      host,
      "svg:points",
      () => new SVGPointList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, "points"))
    )
  );
  defineGetter(prototype, "animatedPoints", (host) =>
    cached(
      host,
      "svg:animatedPoints",
      () =>
        new SVGPointList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
          ...access(host, "points"),
          readOnly: true
        })
    )
  );
  defineGetter(prototype, "transform", (host) =>
    cached(
      host,
      "svg:transform",
      () =>
        new SVGAnimatedTransformList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, "transform"))
    )
  );
  defineGetter(prototype, "gradientTransform", (host) =>
    cached(
      host,
      "svg:gradientTransform",
      () =>
        new SVGAnimatedTransformList(
          ILLEGAL_CONSTRUCTOR_SYMBOL,
          null,
          access(host, "gradientTransform")
        )
    )
  );
  defineGetter(prototype, "patternTransform", (host) =>
    cached(
      host,
      "svg:patternTransform",
      () =>
        new SVGAnimatedTransformList(
          ILLEGAL_CONSTRUCTOR_SYMBOL,
          null,
          access(host, "patternTransform")
        )
    )
  );
  defineCurrentScale(prototype);
  defineSVGElementProperties(prototype);
  defineSVGEventProperties(prototype);
  defineSVGMethods(prototype);
  defineSVGAdditions(prototype);
}

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

function isOuterOrInnerSVG(element: AttributeHost | null): boolean {
  return (
    element?.localName === "svg" &&
    (element as { namespaceURI?: string }).namespaceURI === SVG_NAMESPACE
  );
}

/** Members added for Chromium 158's interfaces: viewport elements, animation and redraw stubs, zoomAndPan, setOrientToAngle. */
function defineSVGAdditions(prototype: object): void {
  const getters: Record<string, (host: AttributeHost) => unknown> = {
    nearestViewportElement(host) {
      let parent = host.parentElement ?? null;
      while (parent && !isOuterOrInnerSVG(parent)) {
        parent = parent.parentElement ?? null;
      }
      return parent;
    },
    farthestViewportElement(host) {
      let farthest: AttributeHost | null = null;
      for (let parent = host.parentElement ?? null; parent; parent = parent.parentElement ?? null) {
        if (isOuterOrInnerSVG(parent)) {
          farthest = parent;
        }
      }
      return farthest;
    },
    targetElement(host) {
      const href = host.getAttribute("href") ?? host.getAttribute("xlink:href");
      if (href !== null) {
        return href.startsWith("#")
          ? ((
              host.ownerDocument as { getElementById?(id: string): AttributeHost | null } | null
            )?.getElementById?.(href.slice(1)) ?? null)
          : null;
      }
      return host.parentElement ?? null;
    }
  };
  for (const [name, get] of Object.entries(getters)) {
    defineGetter(prototype, name, get);
  }
  // Chromium keeps a set zoomAndPan apart from the attribute (an invalid value
  // reads back as 0) and reads the attribute until one is set.
  const zoomAndPan = new WeakMap<object, number>();
  Object.defineProperty(prototype, "zoomAndPan", {
    configurable: true,
    enumerable: true,
    get() {
      const set = zoomAndPan.get(this);
      if (set !== undefined) {
        return set;
      }
      const value = (this as unknown as AttributeHost).getAttribute("zoomAndPan");
      return value === null || value === "magnify" ? 2 : value === "disable" ? 1 : 0;
    },
    set(value: number) {
      const number = Number(value) & 0xffff;
      zoomAndPan.set(this, number === 1 || number === 2 ? number : 0);
    }
  });
  Object.assign(prototype, {
    // Animations don't run, so these do nothing; Chromium's start at 0.
    beginElement() {},
    beginElementAt(_offset: number) {},
    endElement() {},
    endElementAt(_offset: number) {},
    getStartTime() {
      return 0;
    },
    getSimpleDuration() {
      const duration = clockValueSeconds((this as unknown as AttributeHost).getAttribute("dur"));
      if (duration === null) {
        throw new DOMException(
          "Failed to execute 'getSimpleDuration' on 'SVGAnimationElement': No simple duration defined.",
          "NotSupportedError"
        );
      }
      return duration;
    },
    // Chromium's redraw methods are no-ops; suspendRedraw returns 1.
    suspendRedraw(_timeout: number) {
      return 1;
    },
    unsuspendRedraw(_id: number) {},
    unsuspendRedrawAll() {},
    forceRedraw() {},
    animationsPaused() {
      return false;
    },
    setOrientToAngle(angle: unknown) {
      if (!(angle instanceof SVGAngle)) {
        throw new TypeError(
          "Failed to execute 'setOrientToAngle' on 'SVGMarkerElement': parameter 1 is not of type 'SVGAngle'."
        );
      }
      (this as unknown as AttributeHost).setAttribute("orient", angle.valueAsString);
    }
  });
}

/** An SMIL clock value ("2s", "500ms", "0:01:30", "1.5"), in seconds, or null. */
function clockValueSeconds(value: string | null): number | null {
  const text = value?.trim() ?? "";
  const timecount = /^(\d+(?:\.\d+)?)(h|min|s|ms)?$/.exec(text);
  if (timecount) {
    const scale = { h: 3600, min: 60, s: 1, ms: 0.001 }[timecount[2] ?? "s"] ?? 1;
    return Number(timecount[1]) * scale;
  }
  const clock = /^(?:(\d+):)?(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(text);
  if (clock) {
    return Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  }
  return null;
}

function defineGetter(
  prototype: object,
  property: string,
  get: (host: AttributeHost) => unknown
): void {
  if (Object.prototype.hasOwnProperty.call(prototype, property)) {
    return;
  }
  Object.defineProperty(prototype, property, {
    configurable: true,
    enumerable: true,
    get() {
      return get(this as AttributeHost);
    }
  });
}

function animatedLength(host: AttributeHost, property: string): SVGAnimatedLength {
  return cached(
    host,
    `svg:length:${property}`,
    () => new SVGAnimatedLength(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function animatedString(
  host: AttributeHost,
  property: string,
  attribute: string
): SVGAnimatedString {
  return cached(
    host,
    `svg:string:${property}`,
    () =>
      new SVGAnimatedString(
        ILLEGAL_CONSTRUCTOR_SYMBOL,
        null,
        attribute === "href" ? hrefAccess(host) : access(host, attribute)
      )
  );
}

/**
 * SVG 2's `href` reflects the `href` attribute, or the deprecated `xlink:href` when only
 * that one is present.
 */
function hrefAccess(host: AttributeHost): AttributeAccess {
  return {
    getAttribute: () => host.getAttribute("href") ?? host.getAttribute("xlink:href"),
    setAttribute: (value) =>
      host.setAttribute(
        host.getAttribute("href") === null && host.getAttribute("xlink:href") !== null
          ? "xlink:href"
          : "href",
        value
      )
  };
}

function animatedNumber(host: AttributeHost, property: string): SVGAnimatedNumber {
  return cached(
    host,
    `svg:number:${property}`,
    () =>
      new SVGAnimatedNumber(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
        ...access(host, property),
        defaultValue:
          property === "amplitude" ||
          property === "exponent" ||
          property === "slope" ||
          property === "specularConstant" ||
          property === "specularExponent" ||
          property === "surfaceScale"
            ? 1
            : property === "stdDeviationX" || property === "stdDeviationY"
              ? 2
              : 0
      })
  );
}

function animatedLengthList(host: AttributeHost, property: string): SVGAnimatedLengthList {
  return cached(
    host,
    `svg:length-list:${property}`,
    () => new SVGAnimatedLengthList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function animatedBoolean(host: AttributeHost, property: string): SVGAnimatedBoolean {
  return cached(
    host,
    `svg:boolean:${property}`,
    () => new SVGAnimatedBoolean(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function animatedInteger(host: AttributeHost, property: string): SVGAnimatedInteger {
  return cached(
    host,
    `svg:integer:${property}`,
    () => new SVGAnimatedInteger(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function animatedNumberList(host: AttributeHost, property: string): SVGAnimatedNumberList {
  return cached(
    host,
    `svg:number-list:${property}`,
    () => new SVGAnimatedNumberList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function svgStringList(host: AttributeHost, property: string): SVGStringList {
  return cached(
    host,
    `svg:string-list:${property}`,
    () => new SVGStringList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function animatedEnumeration(host: AttributeHost, property: string): SVGAnimatedEnumeration {
  return cached(
    host,
    `svg:enum:${property}`,
    () => new SVGAnimatedEnumeration(ILLEGAL_CONSTRUCTOR_SYMBOL, null, enumOptions(host, property))
  );
}

function defineCurrentScale(prototype: object): void {
  const scale = new WeakMap<object, number>();
  Object.defineProperty(prototype, "currentScale", {
    configurable: true,
    enumerable: true,
    get() {
      return scale.get(this) ?? 1;
    },
    set(value: number) {
      const parsed = numberValue(value, Number.NaN);
      if (Number.isNaN(parsed)) {
        throw new TypeError(
          "Failed to set the 'currentScale' property on 'SVGSVGElement': The provided float value is non-finite."
        );
      }
      scale.set(this, parsed < 1 ? 1 : parsed);
    }
  });
}

function defineSVGElementProperties(prototype: object): void {
  Object.defineProperty(prototype, "ownerSVGElement", {
    configurable: true,
    enumerable: true,
    get() {
      return closestSVGAncestor(this as unknown as AttributeHost);
    }
  });
  Object.defineProperty(prototype, "viewportElement", {
    configurable: true,
    enumerable: true,
    get() {
      return closestSVGAncestor(this as unknown as AttributeHost);
    }
  });
  Object.defineProperty(prototype, "tabIndex", {
    configurable: true,
    enumerable: true,
    get() {
      // An SVG a is focusable by default, as in Chromium; a missing or
      // invalid tabindex gives that default.
      const host = this as unknown as AttributeHost & { localName: string };
      const parsed = /^[\t\n\f\r ]*([-+]?\d+)/.exec(host.getAttribute("tabindex") ?? "");
      return parsed ? Number(parsed[1]) : host.localName === "a" ? 0 : -1;
    },
    set(value: number) {
      if (Number(value) === -1) {
        (this as unknown as AttributeHost).removeAttribute?.("tabindex");
      } else {
        (this as unknown as AttributeHost).setAttribute("tabindex", String(Number(value)));
      }
    }
  });
}

function defineSVGEventProperties(prototype: object): void {
  for (const event of ["begin", "end", "repeat"]) {
    Object.defineProperty(prototype, `on${event}`, {
      configurable: true,
      enumerable: true,
      get() {
        return svgEventHandler(this as unknown as AttributeHost, event);
      },
      set(listener: ((event: unknown) => void) | null) {
        const handlers = eventHandlersFor(this as object);
        if (typeof listener === "function") {
          handlers.set(event, listener);
          (this as unknown as AttributeHost).addEventListener?.(event, listener);
        } else {
          handlers.delete(event);
        }
      }
    });
  }
}

function svgEventHandler(host: AttributeHost, event: string): ((event: unknown) => void) | null {
  const handlers = eventHandlersFor(host as object);
  const stored = handlers.get(event);
  if (stored) {
    return stored;
  }
  const source = host.getAttribute(`on${event}`);
  if (source === null) {
    return null;
  }
  const handler = (domEvent: unknown) => {
    const windowObject = host.ownerDocument?.defaultView ?? {};
    new Function("event", "window", source).call(host, domEvent, windowObject);
  };
  handlers.set(event, handler);
  return handler;
}

function eventHandlersFor(host: object): Map<string, (event: unknown) => void> {
  let handlers = eventHandlerCache.get(host);
  if (!handlers) {
    handlers = new Map();
    eventHandlerCache.set(host, handlers);
  }
  return handlers;
}

function defineSVGMethods(prototype: object): void {
  Object.assign(prototype, {
    pauseAnimations() {},
    unpauseAnimations() {},
    getCurrentTime() {
      return 0;
    },
    setCurrentTime(_time: number) {},
    setOrientToAuto() {
      (this as unknown as AttributeHost).setAttribute("orient", "auto");
    },
    setStdDeviation(x: number, y: number) {
      (this as unknown as AttributeHost).setAttribute(
        "stdDeviationX",
        formatNumber(numberValue(x))
      );
      (this as unknown as AttributeHost).setAttribute(
        "stdDeviationY",
        formatNumber(numberValue(y))
      );
    },
    getNumberOfChars() {
      return 0;
    },
    getComputedTextLength() {
      return withGeometry(
        this,
        () => 0,
        (element) => svgGeometry.textLength(element)
      );
    },
    getSubStringLength() {
      return 0;
    },
    getStartPositionOfChar() {
      return new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    getEndPositionOfChar() {
      return new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    getExtentOfChar() {
      return new SVGRect(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    getRotationOfChar() {
      return 0;
    },
    getCharNumAtPosition() {
      return 0;
    },
    getIntersectionList() {
      return (this as unknown as AttributeHost).querySelectorAll?.("__native_dom_no_match__") ?? [];
    },
    getEnclosureList() {
      return (this as unknown as AttributeHost).querySelectorAll?.("__native_dom_no_match__") ?? [];
    },
    getElementById(id: string) {
      return (this as unknown as AttributeHost).querySelector?.(`#${String(id)}`) ?? null;
    },
    checkIntersection() {
      return false;
    },
    checkEnclosure() {
      return false;
    },
    isPointInFill(point?: { x?: number; y?: number }) {
      return withGeometry(
        this,
        () => false,
        (element) => svgGeometry.pointInFill(element, Number(point?.x ?? 0), Number(point?.y ?? 0))
      );
    },
    isPointInStroke(point?: { x?: number; y?: number }) {
      return withGeometry(
        this,
        () => false,
        (element) =>
          svgGeometry.pointInStroke(element, Number(point?.x ?? 0), Number(point?.y ?? 0))
      );
    },
    getTotalLength() {
      return withGeometry(
        this,
        () => 0,
        (element) => svgGeometry.totalLength(element)
      );
    },
    getPointAtLength(distance: number) {
      const point = new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
      withGeometry(
        this,
        () => undefined,
        (element) => {
          [point.x, point.y] = svgGeometry.pointAtLength(element, Number(distance));
        }
      );
      return point;
    },
    getBBox() {
      return withGeometry(
        this,
        () => new DOMRect(),
        (element) => {
          const b = svgGeometry.bbox(element);
          return b ? new DOMRect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY) : new DOMRect();
        }
      );
    },
    getCTM() {
      return withGeometry(
        this,
        () => new DOMMatrix(),
        (element) => matrixOf(svgGeometry.ctm(element))
      );
    },
    getScreenCTM() {
      return withGeometry(
        this,
        () => new DOMMatrix(),
        (element) => {
          const m = svgGeometry.screenCtm(element);
          return m ? matrixOf(m) : new DOMMatrix();
        }
      );
    },
    deselectAll() {},
    decode() {
      return Promise.resolve();
    },
    createSVGNumber() {
      return new SVGNumber(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGLength() {
      return new SVGLength(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGAngle() {
      return new SVGAngle(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGPoint() {
      return new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGMatrix() {
      return new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGRect() {
      return new SVGRect(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGTransform() {
      return new SVGTransform(ILLEGAL_CONSTRUCTOR_SYMBOL);
    },
    createSVGTransformFromMatrix(matrix: SVGMatrix) {
      return new SVGTransform(ILLEGAL_CONSTRUCTOR_SYMBOL, null, matrix);
    }
  });
  Object.defineProperty(prototype, "crossOrigin", {
    configurable: true,
    enumerable: true,
    get() {
      return (this as unknown as AttributeHost).getAttribute("crossorigin");
    },
    set(value: string | null) {
      (this as unknown as AttributeHost).setAttribute("crossorigin", String(value));
    }
  });
  Object.defineProperty(prototype, "decoding", {
    configurable: true,
    enumerable: true,
    get() {
      const value = (this as unknown as AttributeHost).getAttribute("decoding");
      return value === "sync" || value === "async" || value === "auto"
        ? value
        : value
          ? "auto"
          : "sync";
    },
    set(value: string) {
      (this as unknown as AttributeHost).setAttribute("decoding", String(value));
    }
  });
}

function isSVGPointLight(host: AttributeHost): boolean {
  const localName = host.localName?.toLowerCase();
  return localName === "fepointlight" || localName === "fespotlight";
}

function isSVGTextPositioning(host: AttributeHost): boolean {
  const localName = host.localName?.toLowerCase();
  return localName === "text" || localName === "tspan" || localName === "textpath";
}

function closestSVGAncestor(host: AttributeHost): AttributeHost | null {
  let parent = host.parentElement ?? null;
  while (parent) {
    if (parent.localName?.toLowerCase() === "svg") {
      return parent;
    }
    parent = parent.parentElement ?? null;
  }
  return null;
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

/** Real SVG geometry needs native layout (for the outer <svg>'s box); stubs otherwise. */
function withGeometry<T>(host: unknown, stub: () => T, real: (element: RuntimeElement) => T): T {
  const element = host as RuntimeElement;
  return element.isConnected && hasNativeLayout(element) ? real(element) : stub();
}

function matrixOf([a, b, c, d, e, f]: svgGeometry.Matrix): DOMMatrix {
  return new DOMMatrix([a, b, c, d, e, f]);
}
