const ILLEGAL_CONSTRUCTOR_SYMBOL = Symbol.for("illegalConstructor");

type AttributeHost = {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  localName?: string;
  ownerDocument?: { querySelectorAll(selector: string): unknown };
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

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
    assertIllegalConstructor(symbol);
    this.#getAttribute = options?.getAttribute ?? null;
    this.#setAttribute = options?.setAttribute ?? null;
    this.#readOnly = options?.readOnly ?? false;
  }

  get unitType(): number {
    return parseLength(this.valueAsString).unitType;
  }

  get value(): number {
    const parsed = parseLength(this.valueAsString);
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
    this.#set(String(numberValue(value)));
  }

  get valueAsString(): string {
    return this.#getAttribute?.() || this.#value || "0";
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
    const suffix = SVG_LENGTH_UNIT_SUFFIX.get(unitType) ?? "";
    this.#set(`${formatNumber(numberValue(value))}${suffix}`);
  }

  convertToSpecifiedUnits(unitType: number): void {
    this.#assertWritable("execute 'convertToSpecifiedUnits' on");
    const suffix = SVG_LENGTH_UNIT_SUFFIX.get(unitType) ?? "";
    this.#set(`${formatNumber(this.value)}${suffix}`);
  }

  #set(value: string): void {
    this.#value = value;
    this.#setAttribute?.(value);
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

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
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

export class SVGAnimatedString {
  #access: AttributeAccess;

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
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

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): number {
    return numberValue(this.#access.getAttribute() ?? "", numberValue(this.#access.defaultValue ?? 0));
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

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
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

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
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
    if (Number.isNaN(parsed) || parsed < 1 || parsed > this.#values.length) {
      throw new TypeError(
        `Failed to set the 'baseVal' property on 'SVGAnimatedEnumeration': The enumeration value provided is ${parsed}, which is not settable.`
      );
    }
    this.#access.setAttribute?.(this.#values[parsed - 1] ?? "0");
  }

  get animVal(): number {
    return this.baseVal;
  }

  set animVal(_value: number) {}
}

export class SVGNumber {
  value = 0;

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown) {
    assertIllegalConstructor(symbol);
  }
}

class ReflectedNumberList extends Array<SVGNumber> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  #access: AttributeAccess;
  #readOnly: boolean;
  #lastValue: string | null = null;

  constructor(accessOptions: AttributeAccess, readOnly = false) {
    super();
    this.#access = accessOptions;
    this.#readOnly = readOnly;
    return new Proxy(this, {
      get(target, property, receiver) {
        if (property === "length" || (typeof property === "string" && /^\d+$/.test(property))) {
          target.#syncFromAttribute();
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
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

  getItem(index: number): SVGNumber {
    this.#syncFromAttribute();
    return this[index] ?? new SVGNumber(ILLEGAL_CONSTRUCTOR_SYMBOL);
  }

  appendItem(number: SVGNumber): SVGNumber {
    this.#assertWritable();
    this.#syncFromAttribute();
    this.push(number);
    this.#write();
    return number;
  }

  clear(): void {
    this.#assertWritable();
    this.splice(0, this.length);
    this.#write();
  }

  #syncFromAttribute(): void {
    const raw = this.#access.getAttribute() ?? "";
    if (raw === this.#lastValue) {
      return;
    }
    this.splice(0, this.length);
    for (const part of raw.trim().split(/[\s,]+/).filter(Boolean)) {
      const number = new SVGNumber(ILLEGAL_CONSTRUCTOR_SYMBOL);
      number.value = numberValue(part);
      this.push(number);
    }
    this.#lastValue = raw;
  }

  #write(): void {
    const value = this.map((number) => formatNumber(number.value)).join(" ");
    this.#lastValue = value;
    this.#access.setAttribute?.(value);
  }

  #assertWritable(): void {
    if (this.#readOnly) {
      throw new TypeError("The object is read-only.");
    }
  }
}

export class SVGAnimatedNumberList {
  #access: AttributeAccess;
  #baseVal: ReflectedNumberList | null = null;
  #animVal: ReflectedNumberList | null = null;

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): ReflectedNumberList {
    this.#baseVal ??= new ReflectedNumberList(this.#access);
    return this.#baseVal;
  }

  get animVal(): ReflectedNumberList {
    this.#animVal ??= new ReflectedNumberList(this.#access, true);
    return this.#animVal;
  }
}

export class SVGStringList extends Array<string> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  #access: AttributeAccess;
  #lastValue: string | null = null;

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
    assertIllegalConstructor(symbol);
    super();
    this.#access = options ?? { getAttribute: () => null };
    return new Proxy(this, {
      get(target, property, receiver) {
        if (property === "length" || (typeof property === "string" && /^\d+$/.test(property))) {
          target.#syncFromAttribute();
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  }

  get numberOfItems(): number {
    this.#syncFromAttribute();
    return this.length;
  }

  getItem(index: number): string {
    this.#syncFromAttribute();
    return this[index] ?? "";
  }

  appendItem(value: string): string {
    this.#syncFromAttribute();
    this.push(String(value));
    this.#write();
    return String(value);
  }

  clear(): void {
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
}

export class SVGPoint {
  x = 0;
  y = 0;

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown) {
    assertIllegalConstructor(symbol);
  }
}

export class SVGPointList extends Array<SVGPoint> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  readonly #access: AttributeAccess;

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
    assertIllegalConstructor(symbol);
    super();
    this.#access = options ?? { getAttribute: () => null };
  }

  get numberOfItems(): number {
    this.#syncFromAttribute();
    return this.length;
  }

  getItem(index: number): SVGPoint {
    this.#syncFromAttribute();
    return this[index] ?? new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
  }

  #syncFromAttribute(): void {
    if (this.length > 0) {
      return;
    }
    const raw = this.#access.getAttribute() ?? "";
    const values = raw.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    for (let index = 0; index < values.length; index += 2) {
      const point = new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL);
      point.x = values[index] ?? 0;
      point.y = values[index + 1] ?? 0;
      this.push(point);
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
    const values = raw.trim().split(/[\s,]+/).filter(Boolean).map((value) => numberValue(value));
    if (values.length >= 4) {
      this.#values = values.slice(0, 4);
    }
    return this.#values;
  }

  #set(index: number, value: number, name: string): void {
    if (this.#readOnly) {
      throw new TypeError(`Failed to set the '${name}' property on 'SVGRect': The object is read-only.`);
    }
    const values = [...this.#read()];
    values[index] = numberValue(value);
    this.#values = values;
    this.#access?.setAttribute?.(values.map(formatNumber).join(" "));
  }
}

export class SVGAnimatedRect {
  #access: AttributeAccess;
  #baseVal: SVGRect | null = null;
  #animVal: SVGRect | null = null;

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): SVGRect {
    this.#baseVal ??= new SVGRect(ILLEGAL_CONSTRUCTOR_SYMBOL, null, this.#access);
    return this.#baseVal;
  }

  get animVal(): SVGRect {
    this.#animVal ??= new SVGRect(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      ...this.#access,
      readOnly: true,
      setAttribute: undefined
    });
    return this.#animVal;
  }
}

export class SVGAngle {
  value = 0;

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown) {
    assertIllegalConstructor(symbol);
  }
}

export class SVGMatrix {
  a = 1;
  b = 0;
  c = 0;
  d = 1;
  e = 0;
  f = 0;

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown) {
    assertIllegalConstructor(symbol);
  }
}

export class SVGTransform {
  matrix: SVGMatrix;

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, matrix?: SVGMatrix) {
    assertIllegalConstructor(symbol);
    this.matrix = matrix ?? new SVGMatrix(ILLEGAL_CONSTRUCTOR_SYMBOL);
  }
}

export class SVGTransformList extends Array<SVGTransform> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  get numberOfItems(): number {
    return this.length;
  }
}

export class SVGAnimatedTransformList {
  readonly baseVal = new SVGTransformList();
  readonly animVal = new SVGTransformList();

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL) {
    assertIllegalConstructor(symbol);
  }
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
    const raw = this.#access.getAttribute() || "xMidYMid meet";
    return raw.trim().split(/\s+/);
  }

  #write(align: number, meetOrSlice: number): void {
    this.#access.setAttribute?.(`${alignName(align)} ${meetOrSlice === 2 ? "slice" : "meet"}`);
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

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL, _window?: unknown, options?: AttributeAccess) {
    assertIllegalConstructor(symbol);
    this.#access = options ?? { getAttribute: () => null };
  }

  get baseVal(): SVGPreserveAspectRatio {
    this.#baseVal ??= new SVGPreserveAspectRatio(ILLEGAL_CONSTRUCTOR_SYMBOL, null, this.#access);
    return this.#baseVal;
  }

  get animVal(): SVGPreserveAspectRatio {
    this.#animVal ??= new SVGPreserveAspectRatio(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      ...this.#access,
      readOnly: true,
      setAttribute: undefined
    });
    return this.#animVal;
  }
}

export class SVGAnimatedAngle {
  readonly baseVal = new SVGAngle(ILLEGAL_CONSTRUCTOR_SYMBOL);
  readonly animVal = new SVGAngle(ILLEGAL_CONSTRUCTOR_SYMBOL);

  constructor(symbol: symbol = ILLEGAL_CONSTRUCTOR_SYMBOL) {
    assertIllegalConstructor(symbol);
  }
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
  clipPathUnits: { values: ["userSpaceOnUse", "objectBoundingBox"], defaultValue: "userSpaceOnUse" },
  edgeMode: { values: ["duplicate", "wrap", "none"], defaultValue: "duplicate" },
  filterUnits: { values: ["userSpaceOnUse", "objectBoundingBox"], defaultValue: "objectBoundingBox" },
  gradientUnits: { values: ["userSpaceOnUse", "objectBoundingBox"], defaultValue: "objectBoundingBox" },
  lengthAdjust: { values: ["spacing", "spacingAndGlyphs"], defaultValue: "spacing" },
  markerUnits: { values: ["strokeWidth", "userSpaceOnUse"], defaultValue: "strokeWidth" },
  maskContentUnits: { values: ["userSpaceOnUse", "objectBoundingBox"], defaultValue: "userSpaceOnUse" },
  maskUnits: { values: ["userSpaceOnUse", "objectBoundingBox"], defaultValue: "objectBoundingBox" },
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
  orientType: { values: ["auto", "auto-start-reverse"], defaultValue: "auto" },
  patternContentUnits: {
    values: ["userSpaceOnUse", "objectBoundingBox"],
    defaultValue: "userSpaceOnUse"
  },
  patternUnits: { values: ["userSpaceOnUse", "objectBoundingBox"], defaultValue: "objectBoundingBox" },
  primitiveUnits: { values: ["userSpaceOnUse", "objectBoundingBox"], defaultValue: "userSpaceOnUse" },
  spreadMethod: { values: ["pad", "reflect", "repeat"], defaultValue: "pad" },
  stitchTiles: { values: ["stitch", "noStitch"], defaultValue: "noStitch" },
  xChannelSelector: { values: ["R", "G", "B", "A"], defaultValue: "A" },
  yChannelSelector: { values: ["R", "G", "B", "A"], defaultValue: "A" }
};

function enumOptions(host: AttributeHost, property: string): AttributeAccess & {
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
    return {
      ...access(host, "type"),
      values: ["identity", "table", "discrete", "linear", "gamma"],
      defaultValue: "identity"
    };
  }
  if (property === "operator" && host.localName?.toLowerCase() === "femorphology") {
    return { ...access(host, property), values: ["erode", "dilate"], defaultValue: "erode" };
  }
  return { ...access(host, property), ...(enumValues[property] ?? { values: [], defaultValue: "" }) };
}

const lengthProperties = new Set([
  "cx",
  "cy",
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
  ["result", "result"]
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
  "mode",
  "operator",
  "orientType",
  "patternContentUnits",
  "patternUnits",
  "primitiveUnits",
  "spreadMethod",
  "stitchTiles",
  "type",
  "xChannelSelector",
  "yChannelSelector"
]);

export function installSVGElementAccessors(prototype: object): void {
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
  defineGetter(prototype, "x", (host) => animatedLength(host, "x"));
  defineGetter(prototype, "y", (host) => animatedLength(host, "y"));
  defineGetter(prototype, "preserveAlpha", (host) => animatedBoolean(host, "preserveAlpha"));
  defineGetter(prototype, "preserveAspectRatio", (host) =>
    cached(host, "svg:preserveAspectRatio", () =>
      new SVGAnimatedPreserveAspectRatio(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, "preserveAspectRatio"))
    )
  );
  defineGetter(prototype, "viewBox", (host) =>
    cached(host, "svg:viewBox", () => new SVGAnimatedRect(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, "viewBox")))
  );
  defineGetter(prototype, "currentTranslate", (host) =>
    cached(host, "svg:currentTranslate", () => new SVGPoint(ILLEGAL_CONSTRUCTOR_SYMBOL))
  );
  defineGetter(prototype, "points", (host) =>
    cached(host, "svg:points", () => new SVGPointList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, "points")))
  );
  defineGetter(prototype, "animatedPoints", (host) =>
    cached(host, "svg:animatedPoints", () => new SVGPointList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, "points")))
  );
  defineGetter(prototype, "transform", () => new SVGAnimatedTransformList(ILLEGAL_CONSTRUCTOR_SYMBOL));
  defineGetter(prototype, "gradientTransform", () => new SVGAnimatedTransformList(ILLEGAL_CONSTRUCTOR_SYMBOL));
  defineGetter(prototype, "patternTransform", () => new SVGAnimatedTransformList(ILLEGAL_CONSTRUCTOR_SYMBOL));
  defineCurrentScale(prototype);
  defineSVGMethods(prototype);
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
  return cached(host, `svg:length:${property}`, () =>
    new SVGAnimatedLength(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function animatedString(host: AttributeHost, property: string, attribute: string): SVGAnimatedString {
  return cached(host, `svg:string:${property}`, () =>
    new SVGAnimatedString(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, attribute))
  );
}

function animatedNumber(host: AttributeHost, property: string): SVGAnimatedNumber {
  return cached(host, `svg:number:${property}`, () =>
    new SVGAnimatedNumber(ILLEGAL_CONSTRUCTOR_SYMBOL, null, {
      ...access(host, property),
      defaultValue:
        property === "amplitude" ||
        property === "exponent" ||
        property === "slope" ||
        property === "specularExponent"
          ? 1
          : 0
    })
  );
}

function animatedBoolean(host: AttributeHost, property: string): SVGAnimatedBoolean {
  return cached(host, `svg:boolean:${property}`, () =>
    new SVGAnimatedBoolean(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function animatedInteger(host: AttributeHost, property: string): SVGAnimatedInteger {
  return cached(host, `svg:integer:${property}`, () =>
    new SVGAnimatedInteger(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function animatedNumberList(host: AttributeHost, property: string): SVGAnimatedNumberList {
  return cached(host, `svg:number-list:${property}`, () =>
    new SVGAnimatedNumberList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function svgStringList(host: AttributeHost, property: string): SVGStringList {
  return cached(host, `svg:string-list:${property}`, () =>
    new SVGStringList(ILLEGAL_CONSTRUCTOR_SYMBOL, null, access(host, property))
  );
}

function animatedEnumeration(host: AttributeHost, property: string): SVGAnimatedEnumeration {
  return cached(host, `svg:enum:${property}`, () =>
    new SVGAnimatedEnumeration(ILLEGAL_CONSTRUCTOR_SYMBOL, null, enumOptions(host, property))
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

function defineSVGMethods(prototype: object): void {
  Object.assign(prototype, {
    pauseAnimations() {},
    unpauseAnimations() {},
    getCurrentTime() {
      return 0;
    },
    setCurrentTime(_time: number) {},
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
    deselectAll() {},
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
