const cssUnitNames = new Set([
  "Hz",
  "Q",
  "ch",
  "cm",
  "deg",
  "dpcm",
  "dpi",
  "dppx",
  "em",
  "ex",
  "fr",
  "grad",
  "in",
  "kHz",
  "mm",
  "ms",
  "number",
  "pc",
  "percent",
  "pt",
  "px",
  "rad",
  "rem",
  "s",
  "turn",
  "vh",
  "vmax",
  "vmin",
  "vw"
]);

export class CSSUnitValue {
  value: number;
  readonly unit: string;

  constructor(value: number, unit: string) {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new TypeError("The provided double value is non-finite");
    }
    if (!cssUnitNames.has(unit)) {
      throw new TypeError(`Invalid unit: ${unit}`);
    }
    this.value = value;
    this.unit = unit;
  }

  toString(): string {
    return this.unit === "number" ? String(this.value) : `${this.value}${this.unit}`;
  }
}

export class CSSStyleValue {
  readonly #value: string;

  constructor(value = "") {
    this.#value = String(value);
  }

  toString(): string {
    return this.#value;
  }
}

export class CSSKeywordValue extends CSSStyleValue {
  value: string;

  constructor(value: string) {
    super(String(value));
    this.value = String(value);
  }

  toString(): string {
    return this.value;
  }
}

type StyleMapInput = string | CSSStyleValue | CSSUnitValue;

export class StylePropertyMapReadOnly {
  readonly #values = new Map<string, CSSStyleValue[]>();

  constructor(entries: Iterable<readonly [string, StyleMapInput | StyleMapInput[]]> = []) {
    for (const [property, value] of entries) {
      this.#values.set(String(property), normalizeStyleMapValues(value));
    }
  }

  get size(): number {
    return this.#values.size;
  }

  [Symbol.iterator](): IterableIterator<[string, CSSStyleValue[]]> {
    return this.entries();
  }

  entries(): IterableIterator<[string, CSSStyleValue[]]> {
    return this.#values.entries();
  }

  keys(): IterableIterator<string> {
    return this.#values.keys();
  }

  values(): IterableIterator<CSSStyleValue[]> {
    return this.#values.values();
  }

  get(property: string): CSSStyleValue | undefined {
    return this.#values.get(String(property))?.[0];
  }

  getAll(property: string): CSSStyleValue[] {
    return [...(this.#values.get(String(property)) ?? [])];
  }

  has(property: string): boolean {
    return this.#values.has(String(property));
  }

  protected _setValues(property: string, values: CSSStyleValue[]): void {
    this.#values.set(property, values);
  }

  protected _deleteValue(property: string): boolean {
    return this.#values.delete(property);
  }

  protected _clearValues(): void {
    this.#values.clear();
  }
}

export class StylePropertyMap extends StylePropertyMapReadOnly {
  append(property: string, ...values: StyleMapInput[]): void {
    const name = String(property);
    this._setValues(name, [...this.getAll(name), ...normalizeStyleMapValues(values)]);
  }

  clear(): void {
    this._clearValues();
  }

  delete(property: string): void {
    this._deleteValue(String(property));
  }

  set(property: string, ...values: StyleMapInput[]): void {
    this._setValues(String(property), normalizeStyleMapValues(values));
  }
}

export function cssUnitFactory(unit: string): (value: number) => CSSUnitValue {
  return (value: number) => new CSSUnitValue(value, unit);
}

function normalizeStyleMapValues(value: StyleMapInput | StyleMapInput[]): CSSStyleValue[] {
  const values = Array.isArray(value) ? value : [value];
  return values.map((entry) =>
    entry instanceof CSSStyleValue ? entry : new CSSStyleValue(String(entry))
  );
}
