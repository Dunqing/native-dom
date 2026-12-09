import { getAttributeOf, setAttributeOf } from "../attribute-access.js";
import { assertIllegalConstructor, ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";
import { isObjectPrototypeMethod } from "../collections.js";
import { DOMException } from "../errors.js";
import type { Element } from "../index.js";
import { serializeStyleLength } from "../layout/rendering.js";
import { resolveLength, type LengthAxis } from "./geometry.js";

export type AttributeHost = {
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

export type AttributeAccess = {
  getAttribute: () => string | null;
  setAttribute?: (value: string) => void;
  readOnly?: boolean;
  defaultValue?: number | string;
  /** For lengths: what relative lengths resolve against (see `LengthContext`). */
  lengthContext?: LengthContext;
};

/**
 * What an attribute's SVGLength resolves relative lengths against, as Chromium's
 * SVGLengthContext does: its element, and the viewport dimension percentages take.
 */
export type LengthContext = { element: Element; axis: LengthAxis };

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

/**
 * The proxy handler of an SVG*List: reading an index, `length` or the iterator syncs the
 * list from its attribute first. Object.prototype's methods, such as hasOwnProperty(), see
 * the proxy, so index and named properties count as own; the class's own methods get the
 * target, for its private fields.
 */
export function syncedListHandler<T extends object>(sync: (list: T) => void): ProxyHandler<T> {
  return {
    get(target, property) {
      if (
        property === "length" ||
        property === Symbol.iterator ||
        (typeof property === "string" && /^\d+$/.test(property))
      ) {
        sync(target);
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" && !isObjectPrototypeMethod(property, value)
        ? value.bind(target)
        : value;
    }
  };
}

export function access(host: AttributeHost, attribute: string): AttributeAccess {
  return {
    getAttribute: () => getAttributeOf(host, attribute),
    setAttribute: (value) => setAttributeOf(host, attribute, value)
  };
}

export function numberValue(value: unknown, fallback = 0): number {
  const number = typeof value === "number" ? value : Number.parseFloat(String(value));
  return Number.isNaN(number) ? fallback : number;
}

export function formatNumber(value: number): string {
  return String(value);
}

/**
 * A number as Chromium serializes SVG lengths and transforms: six significant digits, as
 * printf's %g, so very large and very small values take an exponent (`1e-07`).
 */
export function svgNumber(value: number): string {
  if (value === 0 || !Number.isFinite(value)) {
    return value === 0 ? "0" : String(value);
  }
  const [mantissa, exponentText] = value.toExponential(5).split("e");
  const exponent = Number(exponentText);
  if (exponent < -4 || exponent >= 6) {
    const digits = String(Math.abs(exponent)).padStart(2, "0");
    return `${trimFraction(mantissa)}e${exponent < 0 ? "-" : "+"}${digits}`;
  }
  return trimFraction(value.toFixed(5 - exponent));
}

function trimFraction(text: string): string {
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

/** CSS pixels per absolute length unit, the unitless number included. */
export const LENGTH_UNIT_PX: Readonly<Record<string, number>> = {
  "": 1,
  px: 1,
  pt: 4 / 3,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6
};

/** The units a length attribute takes: CSS's, as in Chromium; SVGLength names only some. */
const LENGTH_UNITS = new Set([
  ...Object.keys(LENGTH_UNIT_PX),
  "%",
  ...["em", "rem", "ex", "rex", "ch", "rch", "cap", "rcap", "ic", "ric", "lh", "rlh"],
  ...["vw", "vh", "vi", "vb", "vmin", "vmax"].flatMap((unit) => [
    unit,
    "s" + unit,
    "l" + unit,
    "d" + unit
  ]),
  ...["cqw", "cqh", "cqi", "cqb", "cqmin", "cqmax"]
]);

const LENGTH = /^[ \t\n\f\r]*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z]*|%)[ \t\n\f\r]*$/i;

/**
 * Parses a length attribute that is a number and unit, as Chromium does; null when it is
 * invalid or a math function (see `parseSvgLength`).
 */
export function parseLength(value: string): { number: number; unit: string } | null {
  const match = LENGTH.exec(value);
  const number = match ? Number(match[1]) : Number.NaN;
  const unit = match?.[2].toLowerCase() ?? "";
  return Number.isFinite(number) && LENGTH_UNITS.has(unit) ? { number, unit } : null;
}

/**
 * An SVGLength's value: a number and unit, or a math function (`math`, as Stylo serializes
 * it, in a calc(); `source` is the text it was parsed from, which keeps full precision).
 */
type SvgLengthValue = { number: number; unit: string; math: string | null; source: string };

const INVALID_LENGTH: SvgLengthValue = { number: 0, unit: "", math: null, source: "" };

/**
 * Parses a length as Chromium's SVGLength does, math functions included (`calc()`, `min()`
 * and the rest, which Stylo parses and simplifies); null when it is invalid.
 */
function parseSvgLength(value: string): SvgLengthValue | null {
  const plain = parseLength(value);
  if (plain) {
    return { ...plain, math: null, source: value };
  }
  const math = value.includes("(") ? serializeStyleLength(value) : null;
  // Stylo may simplify a function to a plain value (`min(1px, 2px)` to `1px`), which
  // Chromium keeps in a calc().
  return math === null
    ? null
    : {
        number: 0,
        unit: "",
        math: /^[a-z-]+\(/i.test(math) ? math : `calc(${math})`,
        source: value
      };
}

/** A math function as Chromium serializes it: its numbers to six significant digits. */
function mathString(math: string): string {
  return math.replace(/(?<![\w.-])[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi, (number) =>
    svgNumber(Number(number))
  );
}

/** A math function of absolute lengths, which Stylo simplifies to `calc(<n>px)`, in px. */
function absoluteMath(math: string): number | null {
  const match = /^calc\(([+-]?[\d.]+(?:e[+-]?\d+)?)(?:px)?\)$/i.exec(math);
  const number = match ? Number(match[1]) : Number.NaN;
  return Number.isFinite(number) ? number : null;
}

/** `px` in a unit of `unitPx` pixels; 0 when the unit resolves to 0, as in Chromium. */
function inUnits(px: number, unitPx: number): number {
  const number = px / unitPx;
  return Number.isFinite(number) ? number : 0;
}

function relativeLengthError(operation: string): DOMException {
  return new DOMException(
    `Failed to ${operation} 'SVGLength': Could not resolve relative length.`,
    "NotSupportedError"
  );
}

export function angleSuffix(value: string): string {
  return String(value).match(/(deg|rad|grad|turn)$/)?.[1] ?? "";
}

export function angleValueInDegrees(value: string): number {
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

export function angleFromDegrees(value: number, unit: string): number {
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
  #context: LengthContext | null = null;

  constructor(
    symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL,
    _window?: unknown,
    options?: AttributeAccess
  ) {
    assertIllegalConstructor(symbol);
    this.#getAttribute = options?.getAttribute ?? null;
    this.#setAttribute = options?.setAttribute ?? null;
    this.#readOnly = options?.readOnly ?? false;
    this.#context = options?.lengthContext ?? null;
  }

  get unitType(): number {
    const { unit, math } = this.#parsed();
    return math === null
      ? (SVG_LENGTH_UNITS.get(unit) ?? SVGLength.SVG_LENGTHTYPE_UNKNOWN)
      : SVGLength.SVG_LENGTHTYPE_UNKNOWN;
  }

  get value(): number {
    return this.#px(this.#parsed(), "read the 'value' property from");
  }

  set value(value: number) {
    const operation = "set the 'value' property on";
    this.#assertWritable(operation);
    const { unit, math } = this.#parsed();
    const px = numberValue(value);
    // Chromium writes a math function's new value as a number.
    this.#set(
      math === null
        ? `${svgNumber(inUnits(px, this.#unitPx(unit, operation)))}${unit}`
        : svgNumber(px)
    );
  }

  get valueAsString(): string {
    const { number, unit, math } = this.#parsed();
    return math === null ? `${svgNumber(number)}${unit}` : mathString(math);
  }

  set valueAsString(value: string) {
    this.#assertWritable("set the 'valueAsString' property on");
    const text = String(value);
    const parsed = parseSvgLength(text);
    if (!parsed) {
      throw new DOMException(
        `Failed to set the 'valueAsString' property on 'SVGLength': The value provided ('${text}') is invalid.`,
        "SyntaxError"
      );
    }
    this.#set(
      parsed.math === null ? `${svgNumber(parsed.number)}${parsed.unit}` : mathString(parsed.math)
    );
  }

  get valueInSpecifiedUnits(): number {
    return this.#parsed().number;
  }

  set valueInSpecifiedUnits(value: number) {
    this.#assertWritable("set the 'valueInSpecifiedUnits' property on");
    const { unit, math } = this.#parsed();
    this.#set(`${svgNumber(numberValue(value))}${math === null ? unit : ""}`);
  }

  newValueSpecifiedUnits(unitType: number, value: number): void {
    const operation = "execute 'newValueSpecifiedUnits' on";
    this.#assertWritable(operation);
    if (typeof unitType !== "number") {
      throw new TypeError(
        "Failed to execute 'newValueSpecifiedUnits' on 'SVGLength': parameter 1 ('unitType') is not of type 'number'."
      );
    }
    const suffix = this.#suffix(unitType, operation, "set value with");
    this.#set(`${svgNumber(numberValue(value))}${suffix}`);
  }

  convertToSpecifiedUnits(unitType: number): void {
    const operation = "execute 'convertToSpecifiedUnits' on";
    this.#assertWritable(operation);
    const suffix = this.#suffix(unitType, operation, "convert to");
    const px = this.#px(this.#parsed(), operation);
    this.#set(`${svgNumber(inUnits(px, this.#unitPx(suffix, operation)))}${suffix}`);
  }

  /** The unit an SVGLength unit type names; NotSupportedError for UNKNOWN or another number. */
  #suffix(unitType: number, operation: string, action: string): string {
    const suffix = SVG_LENGTH_UNIT_SUFFIX.get(Number(unitType));
    if (suffix === undefined) {
      throw new DOMException(
        `Failed to ${operation} 'SVGLength': Cannot ${action} unknown or invalid units (${Number(unitType)}).`,
        "NotSupportedError"
      );
    }
    return suffix;
  }

  /** The length in user units, as Chromium's SVGLength resolves it. */
  #px({ number, unit, math, source }: SvgLengthValue, operation: string): number {
    if (math === null) {
      return number * this.#unitPx(unit, operation);
    }
    // Without a computed style, Chromium resolves only an absolute math function; with no
    // element at all, the function reads as 0.
    const context = this.#context;
    return context
      ? (resolveLength(context.element, source, context.axis) ?? absoluteMath(math) ?? 0)
      : 0;
  }

  /** CSS pixels per `unit`: relative units resolve only for an element in a document. */
  #unitPx(unit: string, operation: string): number {
    if (Object.hasOwn(LENGTH_UNIT_PX, unit)) {
      return LENGTH_UNIT_PX[unit];
    }
    const context = this.#context;
    const px = context?.element.isConnected
      ? resolveLength(context.element, `1${unit}`, context.axis)
      : null;
    if (px === null || px === undefined) {
      throw relativeLengthError(operation);
    }
    return px;
  }

  #parsed(): SvgLengthValue {
    return parseSvgLength(this.#rawValue()) ?? INVALID_LENGTH;
  }

  _attach(onChange: () => void, readOnly = false, context: LengthContext | null = null): void {
    this.#getAttribute = null;
    this.#setAttribute = onChange;
    this.#readOnly = readOnly;
    this.#context = context;
  }

  _detach(): void {
    this.#getAttribute = null;
    this.#setAttribute = null;
    this.#readOnly = false;
    this.#context = null;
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
  static #proxyHandler = syncedListHandler<SVGLengthList>((list) => list.#syncFromAttribute());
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
    return new Proxy(this, SVGLengthList.#proxyHandler);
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
    length._attach(() => this.#write(), this.#readOnly, this.#access.lengthContext ?? null);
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
  static #proxyHandler = syncedListHandler<SVGNumberList>((list) => list.#syncFromAttribute());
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
    return new Proxy(this, SVGNumberList.#proxyHandler);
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
  static #proxyHandler = syncedListHandler<SVGStringList>((list) => list.#syncFromAttribute());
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
    return new Proxy(this, SVGStringList.#proxyHandler);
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
