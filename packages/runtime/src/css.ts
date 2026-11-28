import { DOMException } from "./errors.js";
import {
  colorProperties,
  numberProperties,
  zeroLengthProperties
} from "./css-properties.generated.js";
import type { Element } from "./index.js";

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

export const CSS = {
  escape: cssEscape,
  supports: (_condition: string, _value?: string) => true,
  Hz: cssUnitFactory("Hz"),
  Q: cssUnitFactory("Q"),
  ch: cssUnitFactory("ch"),
  cm: cssUnitFactory("cm"),
  deg: cssUnitFactory("deg"),
  dpcm: cssUnitFactory("dpcm"),
  dpi: cssUnitFactory("dpi"),
  dppx: cssUnitFactory("dppx"),
  em: cssUnitFactory("em"),
  ex: cssUnitFactory("ex"),
  fr: cssUnitFactory("fr"),
  grad: cssUnitFactory("grad"),
  in: cssUnitFactory("in"),
  kHz: cssUnitFactory("kHz"),
  mm: cssUnitFactory("mm"),
  ms: cssUnitFactory("ms"),
  number: cssUnitFactory("number"),
  pc: cssUnitFactory("pc"),
  percent: cssUnitFactory("percent"),
  pt: cssUnitFactory("pt"),
  px: cssUnitFactory("px"),
  rad: cssUnitFactory("rad"),
  rem: cssUnitFactory("rem"),
  s: cssUnitFactory("s"),
  turn: cssUnitFactory("turn"),
  vh: cssUnitFactory("vh"),
  vmax: cssUnitFactory("vmax"),
  vmin: cssUnitFactory("vmin"),
  vw: cssUnitFactory("vw")
};

let cssMutationVersionCounter = 0;

/**
 * Attribute names that style resolution reads regardless of style sheets:
 * the style attribute and selectors' class and id, UA rules (hidden, open),
 * and pseudo-classes such as :disabled, :checked, :link, :placeholder-shown,
 * :read-only, :required, :valid, :lang, and :dir.
 */
const alwaysStyleRelevantAttributes = new Set([
  "style",
  "class",
  "id",
  "hidden",
  "open",
  "popover",
  "inert",
  "dir",
  "lang",
  "type",
  "disabled",
  "checked",
  "selected",
  "readonly",
  "required",
  "multiple",
  "placeholder",
  "href",
  "value",
  "min",
  "max",
  "step",
  "pattern",
  "minlength",
  "maxlength",
  "contenteditable",
  "slot"
]);

/**
 * Attributes Stylo maps to presentational hints (legacy HTML attributes and SVG
 * presentation attributes). The TypeScript cascade ignores them, so they count as
 * style-relevant only once `enablePresentationalHintAttributes` runs.
 */
const presentationalHintAttributes = [
  "align",
  "valign",
  "width",
  "height",
  "hspace",
  "vspace",
  "border",
  "bordercolor",
  "frameborder",
  "rules",
  "color",
  "face",
  "size",
  "noshade",
  "marginwidth",
  "marginheight",
  "leftmargin",
  "topmargin",
  "text",
  "background",
  "bgcolor",
  "cellspacing",
  "cellpadding",
  "nowrap",
  "wrap",
  "alignment-baseline",
  "baseline-shift",
  "clip-path",
  "cursor",
  "direction",
  "display",
  "fill",
  "fill-opacity",
  "fill-rule",
  "filter",
  "font-family",
  "font-size",
  "font-size-adjust",
  "font-stretch",
  "font-style",
  "font-variant",
  "font-weight",
  "image-rendering",
  "letter-spacing",
  "mask",
  "mask-type",
  "opacity",
  "overflow",
  "pointer-events",
  "stroke",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-opacity",
  "stroke-width",
  "text-decoration",
  "text-overflow",
  "text-rendering",
  "transform-origin",
  "unicode-bidi",
  "visibility",
  "white-space",
  "word-spacing",
  "writing-mode",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "x",
  "y",
  "d"
];

/** Treats presentational hint attributes as style-relevant (Stylo computes their hints). */
export function enablePresentationalHintAttributes(): void {
  for (const name of presentationalHintAttributes) {
    alwaysStyleRelevantAttributes.add(name);
  }
}

/**
 * Attribute names that appear in any selector seen so far, lowercased. It only
 * grows, so an attribute is treated as style-relevant once any style sheet has
 * selected on it.
 */
const selectorAttributeNames = new Set<string>();
const attributeSelectorNamePattern = /\[\s*(?:[\w*-]*\|)?([^\s~|^$*!=\]]+)/g;

/** Records the attribute names `selectorText`'s attribute selectors test. */
export function recordSelectorAttributeNames(selectorText: string): void {
  if (!selectorText.includes("[")) {
    return;
  }
  for (const match of selectorText.matchAll(attributeSelectorNamePattern)) {
    selectorAttributeNames.add(match[1].toLowerCase());
  }
}

/**
 * Whether changing attribute `name` can change any element's computed style:
 * attributes the cascade always reads, and those some selector tests.
 */
export function isStyleRelevantAttribute(name: string): boolean {
  const lower = name.toLowerCase();
  return alwaysStyleRelevantAttributes.has(lower) || selectorAttributeNames.has(lower);
}

export function cssMutationVersion(): number {
  return cssMutationVersionCounter;
}

function bumpCssMutationVersion(): void {
  cssMutationVersionCounter++;
}

export function cssEscape(value: unknown): string {
  const string = String(value);
  let result = "";
  for (let index = 0; index < string.length; index += 1) {
    const codeUnit = string.charCodeAt(index);
    const character = string.charAt(index);

    if (codeUnit === 0x0000) {
      result += "\uFFFD";
      continue;
    }
    if (
      (codeUnit >= 0x0001 && codeUnit <= 0x001f) ||
      codeUnit === 0x007f ||
      (index === 0 && codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
      (index === 1 && codeUnit >= 0x0030 && codeUnit <= 0x0039 && string.charCodeAt(0) === 0x002d)
    ) {
      result += `\\${codeUnit.toString(16)} `;
      continue;
    }
    if (index === 0 && codeUnit === 0x002d && string.length === 1) {
      result += "\\-";
      continue;
    }
    if (
      codeUnit >= 0x0080 ||
      codeUnit === 0x002d ||
      codeUnit === 0x005f ||
      (codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
      (codeUnit >= 0x0041 && codeUnit <= 0x005a) ||
      (codeUnit >= 0x0061 && codeUnit <= 0x007a)
    ) {
      result += character;
      continue;
    }
    result += `\\${character}`;
  }
  return result;
}

function cssUnitFactory(unit: string): (value: number) => CSSUnitValue {
  return (value: number) => new CSSUnitValue(value, unit);
}

function normalizeStyleMapValues(value: StyleMapInput | StyleMapInput[]): CSSStyleValue[] {
  const values = Array.isArray(value) ? value : [value];
  return values.map((entry) =>
    entry instanceof CSSStyleValue ? entry : new CSSStyleValue(String(entry))
  );
}

/**
 * Properties Stylo implements only when built for Gecko, so the Servo build used here
 * drops their declarations. Chromium supports them, so declaration blocks keep them in
 * TypeScript and computed styles read them from the TypeScript cascade.
 */
export const styloGeckoOnlyProperties: ReadonlySet<string> = new Set(
  (
    "accent-color animation-range break-after break-before break-inside clip-rule " +
    "column-fill column-rule column-rule-color column-rule-style column-rule-width " +
    "color-interpolation color-interpolation-filters contain-intrinsic-block-size " +
    "contain-intrinsic-height contain-intrinsic-inline-size contain-intrinsic-size " +
    "contain-intrinsic-width container content-visibility field-sizing flood-color " +
    "flood-opacity font-palette image-orientation lighting-color marker marker-end " +
    "marker-mid marker-start math-shift offset offset-anchor offset-distance " +
    "offset-position offset-rotate overflow-anchor page page-break-after page-break-before " +
    "page-break-inside paint-order print-color-adjust resize scroll-margin " +
    "scroll-margin-block scroll-margin-block-end scroll-margin-block-start " +
    "scroll-margin-bottom scroll-margin-inline scroll-margin-inline-end " +
    "scroll-margin-inline-start scroll-margin-left scroll-margin-right scroll-margin-top " +
    "scroll-padding scroll-padding-block scroll-padding-block-end " +
    "scroll-padding-block-start scroll-padding-bottom scroll-padding-inline " +
    "scroll-padding-inline-end scroll-padding-inline-start scroll-padding-left " +
    "scroll-padding-right scroll-padding-top scroll-snap-align scroll-snap-stop " +
    "scroll-snap-type scroll-timeline scroll-timeline-axis scroll-timeline-name " +
    "scrollbar-gutter shape-image-threshold shape-margin shape-outside shape-rendering " +
    "stop-color stop-opacity text-anchor text-decoration-skip-ink timeline-scope " +
    "transform-box vector-effect view-timeline view-timeline-axis view-timeline-inset " +
    "view-timeline-name -webkit-line-clamp -webkit-text-stroke -webkit-text-stroke-color " +
    "-webkit-text-stroke-width"
  ).split(" ")
);


/** Whether a declaration of `name` can be one that #keptInTypeScript keeps. */
function mayKeepInTypeScript(name: string): boolean {
  return (
    styloGeckoOnlyProperties.has(name) ||
    name.startsWith("-webkit-box-") ||
    name === "pointer-events" ||
    name === "display"
  );
}

/** SVG pointer-events keywords, which Stylo's Servo build rejects. */
const svgPointerEventsKeywords = new Set([
  "visiblepainted",
  "visiblefill",
  "visiblestroke",
  "visible",
  "painted",
  "fill",
  "stroke",
  "all",
  "bounding-box"
]);

/** A Stylo declaration block: native-core's StyloDeclarations. */
export interface NativeDeclarations {
  setCssText(css: string): void;
  cssText(): string;
  getPropertyValue(name: string): string;
  getPropertyPriority(name: string): string;
  /** -1 for an invalid property or value, 0 when nothing changed, 1 when changed. */
  setProperty(name: string, value: string, important: boolean): number;
  removeProperty(name: string): string;
  length(): number;
  item(index: number): string;
}

let createNativeDeclarations: (() => NativeDeclarations) | null = null;

/** Backs inline styles and style rules' declarations with Stylo declaration blocks. */
export function enableStyloDeclarations(create: () => NativeDeclarations): void {
  createNativeDeclarations = create;
}

/**
 * A Stylo stylesheet: native-core's StyloStyleSheet. Rules are addressed by their index
 * path from the sheet's rule list, through grouping rules and into @keyframes rules.
 */
export interface NativeStyleSheet {
  replace(css: string): void;
  ruleCount(path: number[]): number;
  ruleKind(path: number[]): string;
  /** [kind, prelude, child rule count] for the rule at `path`. */
  ruleInfo(path: number[]): string[];
  ruleCssText(path: number[]): string;
  rulePrelude(path: number[]): string;
  ruleBodySource(path: number[]): string;
  setSelectorText(path: number[], text: string): boolean;
  /** The new rule's index, or -1 to -4 for SyntaxError, IndexSizeError,
   *  HierarchyRequestError and InvalidStateError. */
  insertRule(path: number[], index: number, text: string): number;
  /** 0, or an error code as for insertRule. */
  deleteRule(path: number[], index: number): number;
  appendKeyframe(path: number[], text: string): boolean;
  findKeyframe(path: number[], key: string): number;
  deleteKeyframe(path: number[], index: number): boolean;
  ruleStyle(path: number[]): NativeDeclarations | null;
  usesHostContext(): boolean;
}

let createNativeSheet: (() => NativeStyleSheet) | null = null;

/** A Stylo stylesheet rule's declarations, read on first use. */
interface StyloRuleBlock {
  /** The block the stylesheet holds. */
  block(): NativeDeclarations | null;
  /** The declarations as written, for the ones Stylo drops. */
  declared(): string;
}

function newNativeSheet(): NativeStyleSheet | null {
  return createNativeSheet?.() ?? null;
}

/** Backs stylesheets with Stylo stylesheets, which the style engine cascades directly. */
export function enableStyloStyleSheets(create: () => NativeStyleSheet): void {
  createNativeSheet = create;
}

function throwStyloMutateError(code: number, ruleText: string): void {
  if (code >= 0) {
    return;
  }
  if (code === -2) {
    throw new DOMException("The index provided is outside the rule list.", "IndexSizeError");
  }
  if (code === -3) {
    throw new DOMException(
      `Failed to insert the rule '${ruleText}' here.`,
      "HierarchyRequestError"
    );
  }
  if (code === -4) {
    throw new DOMException(`Failed to insert the rule '${ruleText}'.`, "InvalidStateError");
  }
  throw new DOMException(`Failed to parse the rule '${ruleText}'.`, "SyntaxError");
}

export class CSSStyleDeclaration {
  parentRule: CSSRule | null = null;

  readonly #properties = new Map<string, string>();
  readonly #priorities = new Map<string, string>();
  readonly #element: Element | null;
  readonly #computedResolver: (() => CSSStyleDeclaration) | null;
  readonly #computedDefault: ((name: string) => string) | null;
  // getComputedStyle's resolved values that are used values (width, margins, ...), or null
  // to read the computed value.
  readonly #computedUsed: ((name: string) => string | null) | null;
  // Whether Stylo holds the declarations: an inline style or a style rule's, when the
  // binding has Stylo. #properties then holds only the declarations Stylo cannot
  // represent (see #keptInTypeScript).
  readonly #usesStylo: boolean;
  // Whether #styloBlock is a stylesheet rule's block, which the engine cascades directly
  // (it carries SVG pointer-events keywords itself).
  readonly #sharesRuleBlock: boolean;
  // Stylo's declaration block, created and parsed on first use (see #stylo).
  #styloBlock: NativeDeclarations | null = null;
  // Text set since the last parse; most style rules are never read through CSSOM.
  #pendingText: string | null = null;
  // A stylesheet rule's block, until first use.
  #ruleBlock: StyloRuleBlock | null = null;
  // Values read from #native, valid while #version is #nativeReadVersion.
  readonly #nativeReads = new Map<string, string>();
  #nativeReadVersion = -1;
  // Bumped on every change to the declarations; see `_declarationVersion`.
  #version = 0;
  // Indexed property names (`item()`/`length`). They depend only on which
  // properties exist and in what order, so value-only updates keep the cache.
  #indexedNames: string[] | null = null;

  constructor(
    cssText = "",
    element: Element | null = null,
    computedResolver: (() => CSSStyleDeclaration) | null = null,
    computedDefault: ((name: string) => string) | null = null,
    // A style rule's declarations: true to parse `cssText` into a Stylo block of their
    // own, or the block a Stylo stylesheet holds (`cssText` is then ignored).
    styleRule: boolean | StyloRuleBlock = false,
    computedUsed: ((name: string) => string | null) | null = null
  ) {
    this.#element = element;
    this.#computedResolver = computedResolver;
    this.#computedDefault = computedDefault;
    this.#computedUsed = computedUsed;
    this.#sharesRuleBlock = typeof styleRule === "object";
    this.#usesStylo =
      this.#sharesRuleBlock || Boolean((element || styleRule) && createNativeDeclarations);
    if (typeof styleRule === "object") {
      this.#ruleBlock = styleRule;
    } else {
      this.#setCssText(cssText, false);
    }
    return new Proxy(this, {
      get(target, property): unknown {
        if (typeof property === "string" && isStyleIndex(property, target)) {
          return target.item(Number(property));
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
      set(target, property, value): boolean {
        return Reflect.set(target, property, value, target);
      },
      getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
        if (typeof property === "string" && isStyleIndex(property, target)) {
          return {
            configurable: true,
            enumerable: true,
            value: target.item(Number(property))
          };
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      has(target, property): boolean {
        return (
          (typeof property === "string" && isStyleIndex(property, target)) ||
          Reflect.has(target, property)
        );
      }
    });
  }

  get cssText(): string {
    if (this.#computedResolver) {
      return this.#computedResolver().cssText;
    }
    const stylo = this.#stylo();
    if (stylo) {
      return this.#nativeRead("", () => {
        const native = stylo.cssText();
        const kept = this.#keptCssText();
        return native && kept ? `${native} ${kept}` : native || kept;
      });
    }
    return this.#keptCssText();
  }

  /** Stylo's declaration block, after parsing any pending text, or null. */
  #stylo(): NativeDeclarations | null {
    if (!this.#usesStylo) {
      return null;
    }
    const ruleBlock = this.#ruleBlock;
    if (ruleBlock) {
      this.#ruleBlock = null;
      this.#styloBlock = ruleBlock.block();
      this.#parseIntoProperties(ruleBlock.declared(), true);
    }
    this.#styloBlock ??= createNativeDeclarations!();
    const text = this.#pendingText;
    if (text !== null) {
      this.#pendingText = null;
      this.#styloBlock.setCssText(text);
      this.#parseIntoProperties(text, true);
    }
    return this.#styloBlock;
  }

  /** A read from #native, cached until the declarations change ("" keys cssText). */
  #nativeRead(key: string, read: () => string): string {
    if (this.#nativeReadVersion !== this.#version) {
      this.#nativeReads.clear();
      this.#nativeReadVersion = this.#version;
    }
    let value = this.#nativeReads.get(key);
    if (value === undefined) {
      value = read();
      this.#nativeReads.set(key, value);
    }
    return value;
  }

  /** The cssText of #properties. */
  #keptCssText(): string {
    return this.#orderedProperties()
      .map(([name, value, priority]) =>
        priority ? `${name}: ${value} !${priority};` : `${name}: ${value};`
      )
      .join(" ");
  }

  set cssText(value: string) {
    this.#setCssText(value, true);
  }

  _setCssTextFromAttribute(value: string): void {
    this.#setCssText(value, false);
  }

  #setCssText(value: string, sync: boolean): void {
    this.#properties.clear();
    this.#priorities.clear();
    if (this.#usesStylo) {
      this.#pendingText = value;
      if (this.#sharesRuleBlock) {
        // The engine reads the rule's block itself.
        this.#stylo();
      }
    } else {
      this.#parseIntoProperties(value, false);
    }
    this.#changed(true);
    if (sync) {
      this.#sync();
    }
  }

  /** Parses declarations into #properties: all of them, or only those Stylo can't hold. */
  #parseIntoProperties(value: string, keptOnly: boolean): void {
    for (const declaration of value.split(";")) {
      const [name, ...rest] = declaration.split(":");
      if (!name || rest.length === 0) {
        continue;
      }
      const normalized = normalizeStyleName(name);
      if (keptOnly && !mayKeepInTypeScript(normalized)) {
        continue;
      }
      const parsed = parseCssDeclarationValue(rest.join(":").trim());
      if (keptOnly && !this.#keptInTypeScript(normalized, parsed.value)) {
        continue;
      }
      if (isOutlineLonghand(normalized)) {
        this.#expandOutline();
      }
      this.#properties.set(
        normalized,
        normalized === "outline"
          ? normalizeOutline(parsed.value)
          : normalizeStyleValue(normalized, parsed.value)
      );
      if (parsed.priority) {
        this.#priorities.set(normalized, parsed.priority);
      } else {
        this.#priorities.delete(normalized);
      }
    }
  }

  /** Internal: reads a stylesheet rule's declarations now, while its rule is in place. */
  _styloResolve(): void {
    this.#stylo();
  }

  get length(): number {
    if (this.#computedResolver) {
      return this.#computedResolver().length;
    }
    return (this.#stylo()?.length() ?? 0) + this.#indexedPropertyNames().length;
  }

  /**
   * Internal: a counter that changes whenever these declarations change, so
   * callers can cache work derived from `cssText`. Returns -1 for computed
   * style views, whose contents follow the element instead.
   */
  _declarationVersion(): number {
    return this.#computedResolver ? -1 : this.#version;
  }

  get display(): string {
    return this.getPropertyValue("display");
  }

  set display(value: string) {
    this.setProperty("display", value);
  }

  get flexDirection(): string {
    return this.getPropertyValue("flex-direction");
  }

  set flexDirection(value: string) {
    this.setProperty("flex-direction", value);
  }

  get backgroundColor(): string {
    return this.getPropertyValue("background-color");
  }

  set backgroundColor(value: string) {
    this.setProperty("background-color", value);
  }

  get color(): string {
    return this.getPropertyValue("color");
  }

  set color(value: string) {
    this.setProperty("color", value);
  }

  get cursor(): string {
    return this.getPropertyValue("cursor");
  }

  set cursor(value: string) {
    this.setProperty("cursor", value);
  }

  get direction(): string {
    return this.getPropertyValue("direction");
  }

  set direction(value: string) {
    this.setProperty("direction", value);
  }

  get font(): string {
    return this.getPropertyValue("font");
  }

  set font(value: string) {
    this.setProperty("font", value);
  }

  get fontSize(): string {
    return this.getPropertyValue("font-size");
  }

  set fontSize(value: string) {
    this.setProperty("font-size", value);
  }

  get visibility(): string {
    return this.getPropertyValue("visibility");
  }

  set visibility(value: string) {
    this.setProperty("visibility", value);
  }

  get pointerEvents(): string {
    return this.getPropertyValue("pointer-events");
  }

  set pointerEvents(value: string) {
    this.setProperty("pointer-events", value);
  }

  get opacity(): string {
    return this.getPropertyValue("opacity");
  }

  set opacity(value: string) {
    this.setProperty("opacity", value);
  }

  get outlineColor(): string {
    return this.getPropertyValue("outline-color");
  }

  set outlineColor(value: string) {
    this.setProperty("outline-color", value);
  }

  get outlineStyle(): string {
    return this.getPropertyValue("outline-style");
  }

  set outlineStyle(value: string) {
    this.setProperty("outline-style", value);
  }

  get outlineWidth(): string {
    return this.getPropertyValue("outline-width");
  }

  set outlineWidth(value: string) {
    this.setProperty("outline-width", value);
  }

  get outline(): string {
    return this.getPropertyValue("outline");
  }

  set outline(value: string) {
    this.setProperty("outline", value);
  }

  get animation(): string {
    return this.getPropertyValue("animation");
  }

  set animation(value: string) {
    this.setProperty("animation", value);
  }

  get content(): string {
    return this.getPropertyValue("content");
  }

  set content(value: string) {
    this.setProperty("content", value);
  }

  get width(): string {
    return this.getPropertyValue("width");
  }

  set width(value: string) {
    this.setProperty("width", value);
  }

  get inlineSize(): string {
    return this.getPropertyValue("inline-size");
  }

  set inlineSize(value: string) {
    this.setProperty("inline-size", value);
  }

  get minWidth(): string {
    return this.getPropertyValue("min-width");
  }

  set minWidth(value: string) {
    this.setProperty("min-width", value);
  }

  get height(): string {
    return this.getPropertyValue("height");
  }

  set height(value: string) {
    this.setProperty("height", value);
  }

  get blockSize(): string {
    return this.getPropertyValue("block-size");
  }

  set blockSize(value: string) {
    this.setProperty("block-size", value);
  }

  get border(): string {
    return this.getPropertyValue("border");
  }

  set border(value: string) {
    this.setProperty("border", value);
  }

  get borderColor(): string {
    return this.getPropertyValue("border-color");
  }

  set borderColor(value: string) {
    this.setProperty("border-color", value);
  }

  get borderRadius(): string {
    return this.getPropertyValue("border-radius");
  }

  set borderRadius(value: string) {
    this.setProperty("border-radius", value);
  }

  get clip(): string {
    return this.getPropertyValue("clip");
  }

  set clip(value: string) {
    this.setProperty("clip", value);
  }

  get clipPath(): string {
    return this.getPropertyValue("clip-path");
  }

  set clipPath(value: string) {
    this.setProperty("clip-path", value);
  }

  get caretColor(): string {
    return this.getPropertyValue("caret-color");
  }

  set caretColor(value: string) {
    this.setProperty("caret-color", value);
  }

  get margin(): string {
    return this.getPropertyValue("margin");
  }

  set margin(value: string) {
    this.setProperty("margin", value);
  }

  get overflow(): string {
    return this.getPropertyValue("overflow");
  }

  set overflow(value: string) {
    this.setProperty("overflow", value);
  }

  get padding(): string {
    return this.getPropertyValue("padding");
  }

  set padding(value: string) {
    this.setProperty("padding", value);
  }

  get whiteSpace(): string {
    return this.getPropertyValue("white-space");
  }

  set whiteSpace(value: string) {
    this.setProperty("white-space", value);
  }

  get wordWrap(): string {
    return this.getPropertyValue("word-wrap");
  }

  set wordWrap(value: string) {
    this.setProperty("word-wrap", value);
  }

  get transitionDuration(): string {
    return this.getPropertyValue("transition-duration");
  }

  set transitionDuration(value: string) {
    this.setProperty("transition-duration", value);
  }

  get animationDuration(): string {
    return this.getPropertyValue("animation-duration");
  }

  set animationDuration(value: string) {
    this.setProperty("animation-duration", value);
  }

  get animationName(): string {
    return this.getPropertyValue("animation-name");
  }

  set animationName(value: string) {
    this.setProperty("animation-name", value);
  }

  get top(): string {
    return this.getPropertyValue("top");
  }

  set top(value: string) {
    this.setProperty("top", value);
  }

  get right(): string {
    return this.getPropertyValue("right");
  }

  set right(value: string) {
    this.setProperty("right", value);
  }

  get bottom(): string {
    return this.getPropertyValue("bottom");
  }

  set bottom(value: string) {
    this.setProperty("bottom", value);
  }

  get left(): string {
    return this.getPropertyValue("left");
  }

  set left(value: string) {
    this.setProperty("left", value);
  }

  get position(): string {
    return this.getPropertyValue("position");
  }

  set position(value: string) {
    this.setProperty("position", value);
  }

  get transform(): string {
    return this.getPropertyValue("transform");
  }

  set transform(value: string) {
    this.setProperty("transform", value);
  }

  get transformOrigin(): string {
    return this.getPropertyValue("transform-origin");
  }

  set transformOrigin(value: string) {
    this.setProperty("transform-origin", value);
  }

  get WebkitTransform(): string {
    return this.getPropertyValue("WebkitTransform");
  }

  set WebkitTransform(value: string) {
    this.setProperty("WebkitTransform", value);
  }

  get MozTransform(): string {
    return this.getPropertyValue("MozTransform");
  }

  set MozTransform(value: string) {
    this.setProperty("MozTransform", value);
  }

  get msTransform(): string {
    return this.getPropertyValue("msTransform");
  }

  set msTransform(value: string) {
    this.setProperty("msTransform", value);
  }

  get OTransform(): string {
    return this.getPropertyValue("OTransform");
  }

  set OTransform(value: string) {
    this.setProperty("OTransform", value);
  }

  get boxSizing(): string {
    return this.getPropertyValue("boxSizing");
  }

  set boxSizing(value: string) {
    this.setProperty("boxSizing", value);
  }

  get zIndex(): string {
    return this.getPropertyValue("zIndex");
  }

  set zIndex(value: string) {
    this.setProperty("zIndex", value);
  }

  get touchAction(): string {
    return this.getPropertyValue("touchAction");
  }

  set touchAction(value: string) {
    this.setProperty("touchAction", value);
  }

  get userSelect(): string {
    return this.getPropertyValue("userSelect");
  }

  set userSelect(value: string) {
    this.setProperty("userSelect", value);
  }

  item(index: number): string {
    if (this.#computedResolver) {
      return this.#computedResolver().item(index);
    }
    const stylo = this.#stylo();
    if (stylo) {
      const nativeLength = stylo.length();
      if (index < nativeLength) {
        return stylo.item(index);
      }
      return this.#indexedPropertyNames()[index - nativeLength] ?? "";
    }
    return this.#indexedPropertyNames()[index] ?? "";
  }

  getPropertyValue(name: string): string {
    if (this.#computedResolver) {
      const used = this.#computedUsed?.(name);
      if (used != null) {
        return used;
      }
      const value = this.#computedResolver().getPropertyValue(name);
      return value === "" && this.#computedDefault ? this.#computedDefault(name) : value;
    }
    const normalized = normalizeStyleName(name);
    const stylo = this.#stylo();
    if (stylo && !this.#properties.has(normalized)) {
      return styloGeckoOnlyProperties.has(normalized)
        ? ""
        : this.#nativeRead(normalized, () => stylo.getPropertyValue(normalized));
    }
    if (isOutlineProperty(normalized)) {
      return this.#outlineValue(normalized);
    }
    if (normalized === "border-radius" && !this.#properties.has("border-radius")) {
      const topLeft = this.#properties.get("border-top-left-radius") ?? "";
      if (
        topLeft &&
        topLeft === this.#properties.get("border-top-right-radius") &&
        topLeft === this.#properties.get("border-bottom-right-radius") &&
        topLeft === this.#properties.get("border-bottom-left-radius")
      ) {
        return topLeft;
      }
    }
    if (normalized === "background-color" && !this.#properties.has("background-color")) {
      const background = this.#properties.get("background") ?? "";
      if (/^rgb\(/i.test(background)) {
        return background;
      }
    }
    return this.#properties.get(normalized) ?? "";
  }

  getPropertyPriority(name: string): string {
    if (this.#computedResolver) {
      return this.#computedResolver().getPropertyPriority(name);
    }
    const normalized = normalizeStyleName(name);
    const stylo = this.#stylo();
    if (stylo && !this.#properties.has(normalized)) {
      return styloGeckoOnlyProperties.has(normalized) ? "" : stylo.getPropertyPriority(normalized);
    }
    if (isOutlineLonghand(normalized) && !this.#properties.has(normalized)) {
      return this.#properties.has("outline") ? (this.#priorities.get("outline") ?? "") : "";
    }
    if (normalized === "outline" && !this.#properties.has("outline")) {
      const priorities = outlineLonghands.map((longhand) => this.#priorities.get(longhand) ?? "");
      return priorities.every((priority) => priority === priorities[0]) ? priorities[0] : "";
    }
    return this.#priorities.get(normalized) ?? "";
  }

  setProperty(name: string, value: string | number | null, priority = ""): void {
    const normalized = normalizeStyleName(name);
    const stylo = this.#stylo();
    if (stylo) {
      const lowerPriority = String(priority).toLowerCase();
      if (lowerPriority !== "" && lowerPriority !== "important") {
        return;
      }
      const text = value == null ? "" : String(value);
      if (text.trim() === "") {
        this.removeProperty(normalized);
        return;
      }
      if (!this.#keptInTypeScript(normalized, text)) {
        const result = stylo.setProperty(normalized, text, lowerPriority === "important");
        // A valid value replaces one only TypeScript could hold (SVG pointer-events).
        const replacedKept = result !== -1 && this.#properties.delete(normalized);
        if (result === 1 || replacedKept) {
          this.#priorities.delete(normalized);
          this.#changed(true);
          this.#sync();
        }
        return;
      }
      stylo.removeProperty(normalized);
    }
    const normalizedPriority = String(priority);
    if (normalizedPriority !== "" && normalizedPriority !== "important") {
      return;
    }
    if (value != null && /!\s*important\s*$/i.test(String(value))) {
      return;
    }
    let structural = false;
    if (normalized === "outline") {
      structural = this.#removeOutlineLonghands();
    } else if (isOutlineLonghand(normalized)) {
      structural = this.#expandOutline();
    }
    if (value == null || String(value).trim() === "") {
      structural = this.#properties.delete(normalized) || structural;
      this.#priorities.delete(normalized);
    } else {
      const normalizedValue =
        normalized === "outline"
          ? normalizeOutline(String(value))
          : normalizeStyleValue(normalized, value);
      structural = !this.#properties.has(normalized) || structural;
      this.#properties.set(normalized, normalizedValue);
      if (normalizedPriority) {
        this.#priorities.set(normalized, normalizedPriority);
      } else {
        this.#priorities.delete(normalized);
      }
    }
    this.#changed(structural);
    this.#sync();
  }

  removeProperty(name: string): string {
    const normalized = normalizeStyleName(name);
    const stylo = this.#stylo();
    if (stylo && !this.#properties.has(normalized)) {
      const length = stylo.length();
      const previous = stylo.removeProperty(normalized);
      if (stylo.length() !== length) {
        this.#changed(true);
        this.#sync();
      }
      return previous;
    }
    const previous = this.getPropertyValue(normalized);
    let structural = false;
    if (normalized === "outline") {
      structural = this.#removeOutlineLonghands();
    } else if (isOutlineLonghand(normalized)) {
      structural = this.#expandOutline();
    }
    structural = this.#properties.delete(normalized) || structural;
    this.#priorities.delete(normalized);
    this.#changed(structural);
    this.#sync();
    return previous;
  }

  /**
   * Whether a declaration stays in #properties rather than Stylo's block: what Stylo's
   * Servo build drops and Chromium keeps (properties Stylo implements only for Gecko,
   * the legacy -webkit-box layout, SVG pointer-events keywords).
   */
  #keptInTypeScript(name: string, value: string): boolean {
    if (styloGeckoOnlyProperties.has(name) || name.startsWith("-webkit-box-")) {
      return true;
    }
    const keyword = value
      .replace(/!\s*important\s*$/i, "")
      .trim()
      .toLowerCase();
    return (
      (name === "pointer-events" &&
        !this.#sharesRuleBlock &&
        svgPointerEventsKeywords.has(keyword)) ||
      (name === "display" && (keyword === "-webkit-box" || keyword === "-webkit-inline-box"))
    );
  }

  #changed(structural: boolean): void {
    this.#version++;
    // A rule's declarations feed computed styles, which are cached by the
    // CSS version; inline styles go through the style attribute instead.
    if (this.parentRule) {
      this.parentRule.parentStyleSheet?._styloInvalidate();
      bumpCssMutationVersion();
    }
    if (structural) {
      this.#indexedNames = null;
    }
  }

  #orderedProperties(): [string, string, string][] {
    const entries: [string, string, string][] = [...this.#properties].map(([name, value]) => [
      name,
      value,
      this.#priorities.get(name) ?? ""
    ]);
    // Like Chromium, serialize the three outline longhands as the shorthand,
    // where the first of them was, once all three are set with one priority.
    const longhands = outlineLonghands.map((name) => this.#properties.get(name));
    const priority = this.#priorities.get("outline-color") ?? "";
    if (
      longhands.every((value) => value !== undefined) &&
      outlineLonghands.every((name) => (this.#priorities.get(name) ?? "") === priority)
    ) {
      const first = entries.findIndex(([name]) => isOutlineLonghand(name));
      const combined = combineOutline(longhands as string[]);
      const result = entries.filter(([name]) => !isOutlineLonghand(name));
      result.splice(first, 0, ["outline", combined, priority]);
      return result;
    }
    return entries;
  }

  /** The outline shorthand or longhand value, from whichever form is stored. */
  #outlineValue(name: string): string {
    const shorthand = this.#properties.get("outline");
    if (name === "outline") {
      if (shorthand !== undefined) {
        return shorthand;
      }
      const longhands = outlineLonghands.map((longhand) => this.#properties.get(longhand));
      return longhands.every((value) => value !== undefined)
        ? combineOutline(longhands as string[])
        : "";
    }
    const own = this.#properties.get(name);
    if (own !== undefined) {
      return own;
    }
    return shorthand === undefined ? "" : parseOutline(shorthand)[name as OutlineLonghand];
  }

  /** Replaces a stored outline shorthand with its three longhands, in place. */
  #expandOutline(): boolean {
    const shorthand = this.#properties.get("outline");
    if (shorthand === undefined) {
      return false;
    }
    const parts = parseOutline(shorthand);
    const priority = this.#priorities.get("outline");
    const entries = [...this.#properties];
    this.#properties.clear();
    for (const [name, value] of entries) {
      if (name === "outline") {
        for (const longhand of outlineLonghands) {
          this.#properties.set(longhand, parts[longhand]);
          if (priority) {
            this.#priorities.set(longhand, priority);
          }
        }
      } else {
        this.#properties.set(name, value);
      }
    }
    this.#priorities.delete("outline");
    return true;
  }

  #removeOutlineLonghands(): boolean {
    let removed = false;
    for (const longhand of outlineLonghands) {
      removed = this.#properties.delete(longhand) || removed;
      this.#priorities.delete(longhand);
    }
    return removed;
  }

  #indexedPropertyNames(): string[] {
    if (this.#indexedNames) {
      return this.#indexedNames;
    }
    const names: string[] = [];
    for (const name of this.#properties.keys()) {
      const expansion = shorthandIndexProperties.get(name);
      if (expansion) {
        names.push(...expansion);
      } else {
        names.push(name);
      }
    }
    this.#indexedNames = names;
    return names;
  }

  #sync(): void {
    if (this.#element) {
      const cssText = this.cssText;
      if (cssText) {
        this.#element.setAttribute("style", cssText);
      } else {
        this.#element.removeAttribute("style");
      }
    }
  }
}

// The camelCase attributes of CSSStyleDeclaration, as Chromium 158 defines them, for
// properties without an accessor of their own above.
const cssStyleDeclarationPropertyNames = `
accentColor additiveSymbols alignContent alignItems alignSelf alignmentBaseline all
anchorName anchorScope animation animationComposition animationDelay
animationDirection animationDuration animationFillMode animationIterationCount
animationName animationPlayState animationRange animationRangeEnd
animationRangeStart animationTimeline animationTimingFunction animationTrigger
appRegion appearance ascentOverride aspectRatio backdropFilter backfaceVisibility
background backgroundAttachment backgroundBlendMode backgroundClip backgroundColor
backgroundImage backgroundOrigin backgroundPosition backgroundPositionX
backgroundPositionY backgroundRepeat backgroundRepeatX backgroundRepeatY
backgroundSize basePalette baselineShift baselineSource blockSize border borderBlock
borderBlockColor borderBlockEnd borderBlockEndColor borderBlockEndStyle
borderBlockEndWidth borderBlockStart borderBlockStartColor borderBlockStartStyle
borderBlockStartWidth borderBlockStyle borderBlockWidth borderBottom
borderBottomColor borderBottomLeftRadius borderBottomRightRadius borderBottomStyle
borderBottomWidth borderCollapse borderColor borderEndEndRadius borderEndStartRadius
borderImage borderImageOutset borderImageRepeat borderImageSlice borderImageSource
borderImageWidth borderInline borderInlineColor borderInlineEnd borderInlineEndColor
borderInlineEndStyle borderInlineEndWidth borderInlineStart borderInlineStartColor
borderInlineStartStyle borderInlineStartWidth borderInlineStyle borderInlineWidth
borderLeft borderLeftColor borderLeftStyle borderLeftWidth borderRadius borderRight
borderRightColor borderRightStyle borderRightWidth borderShape borderSpacing
borderStartEndRadius borderStartStartRadius borderStyle borderTop borderTopColor
borderTopLeftRadius borderTopRightRadius borderTopStyle borderTopWidth borderWidth
bottom boxDecorationBreak boxShadow boxSizing breakAfter breakBefore breakInside
bufferedRendering captionSide caretAnimation caretColor caretShape clear clip
clipPath clipRule color colorInterpolation colorInterpolationFilters colorRendering
colorScheme columnCount columnFill columnGap columnHeight columnRule columnRuleBreak
columnRuleColor columnRuleInset columnRuleInsetCap columnRuleInsetCapEnd
columnRuleInsetCapStart columnRuleInsetEnd columnRuleInsetJunction
columnRuleInsetJunctionEnd columnRuleInsetJunctionStart columnRuleInsetStart
columnRuleStyle columnRuleVisibilityItems columnRuleWidth columnSpan columnWidth
columnWrap columns contain containIntrinsicBlockSize containIntrinsicHeight
containIntrinsicInlineSize containIntrinsicSize containIntrinsicWidth container
containerName containerType content contentVisibility cornerBlockEndShape
cornerBlockStartShape cornerBottomLeftShape cornerBottomRightShape cornerBottomShape
cornerEndEndShape cornerEndStartShape cornerInlineEndShape cornerInlineStartShape
cornerLeftShape cornerRightShape cornerShape cornerStartEndShape
cornerStartStartShape cornerTopLeftShape cornerTopRightShape cornerTopShape
counterIncrement counterReset counterSet cssFloat cursor cx cy d descentOverride
direction display dominantBaseline dynamicRangeLimit emptyCells fallback fieldSizing
fill fillOpacity fillRule filter flex flexBasis flexDirection flexFlow flexGrow
flexLineCount flexShrink flexWrap float floodColor floodOpacity font fontDisplay
fontFamily fontFeatureSettings fontKerning fontLanguageOverride fontOpticalSizing
fontPalette fontSize fontSizeAdjust fontStretch fontStyle fontSynthesis
fontSynthesisSmallCaps fontSynthesisStyle fontSynthesisWeight fontVariant
fontVariantAlternates fontVariantCaps fontVariantEastAsian fontVariantEmoji
fontVariantLigatures fontVariantNumeric fontVariantPosition fontVariationSettings
fontWeight forcedColorAdjust frameSizing gap grid gridArea gridAutoColumns
gridAutoFlow gridAutoRows gridColumn gridColumnEnd gridColumnGap gridColumnStart
gridGap gridRow gridRowEnd gridRowGap gridRowStart gridTemplate gridTemplateAreas
gridTemplateColumns gridTemplateRows height hyphenateCharacter hyphenateLimitChars
hyphens imageOrientation imageRendering inherits initialLetter initialValue
inlineSize inset insetBlock insetBlockEnd insetBlockStart insetInline insetInlineEnd
insetInlineStart interactivity interestDelay interestDelayEnd interestDelayStart
interpolateSize isolation justifyContent justifyItems justifySelf left letterSpacing
lightingColor lineBreak lineGapOverride lineHeight listStyle listStyleImage
listStylePosition listStyleType margin marginBlock marginBlockEnd marginBlockStart
marginBottom marginInline marginInlineEnd marginInlineStart marginLeft marginRight
marginTop marginTrim marker markerEnd markerMid markerStart mask maskClip
maskComposite maskImage maskMode maskOrigin maskPosition maskRepeat maskSize
maskType mathDepth mathShift mathStyle maxBlockSize maxHeight maxInlineSize maxWidth
maxZoom minBlockSize minHeight minInlineSize minWidth minZoom mixBlendMode
navigation negative objectFit objectPosition objectViewBox offset offsetAnchor
offsetDistance offsetPath offsetPosition offsetRotate opacity order orientation
orphans outline outlineColor outlineOffset outlineStyle outlineWidth overflow
overflowAnchor overflowBlock overflowClipMargin overflowInline overflowWrap
overflowX overflowY overlay overrideColors overscrollBehavior
overscrollBehaviorBlock overscrollBehaviorInline overscrollBehaviorX
overscrollBehaviorY pad padding paddingBlock paddingBlockEnd paddingBlockStart
paddingBottom paddingInline paddingInlineEnd paddingInlineStart paddingLeft
paddingRight paddingTop page pageBreakAfter pageBreakBefore pageBreakInside
pageMarginSafety pageOrientation paintOrder perspective perspectiveOrigin
placeContent placeItems placeSelf pointerEvents position positionAnchor positionArea
positionTry positionTryFallbacks positionTryOrder positionVisibility prefix
printColorAdjust quotes r range readingFlow readingOrder resize result right rotate
rowGap rowRule rowRuleBreak rowRuleColor rowRuleInset rowRuleInsetCap
rowRuleInsetCapEnd rowRuleInsetCapStart rowRuleInsetEnd rowRuleInsetJunction
rowRuleInsetJunctionEnd rowRuleInsetJunctionStart rowRuleInsetStart rowRuleStyle
rowRuleVisibilityItems rowRuleWidth rubyAlign rubyOverhang rubyPosition rule
ruleBreak ruleColor ruleInset ruleInsetCap ruleInsetEnd ruleInsetJunction
ruleInsetStart ruleOverlap ruleStyle ruleVisibilityItems ruleWidth rx ry scale
scrollAxisLock scrollBehavior scrollInitialTarget scrollMargin scrollMarginBlock
scrollMarginBlockEnd scrollMarginBlockStart scrollMarginBottom scrollMarginInline
scrollMarginInlineEnd scrollMarginInlineStart scrollMarginLeft scrollMarginRight
scrollMarginTop scrollMarkerGroup scrollPadding scrollPaddingBlock
scrollPaddingBlockEnd scrollPaddingBlockStart scrollPaddingBottom
scrollPaddingInline scrollPaddingInlineEnd scrollPaddingInlineStart
scrollPaddingLeft scrollPaddingRight scrollPaddingTop scrollSnapAlign scrollSnapStop
scrollSnapType scrollTargetGroup scrollTimeline scrollTimelineAxis
scrollTimelineName scrollbarColor scrollbarGutter scrollbarWidth shapeImageThreshold
shapeMargin shapeOutside shapeRendering size sizeAdjust speak speakAs src stopColor
stopOpacity stroke strokeDasharray strokeDashoffset strokeLinecap strokeLinejoin
strokeMiterlimit strokeOpacity strokeWidth suffix symbols syntax system tabSize
tableLayout textAlign textAlignLast textAnchor textAutospace textBox textBoxEdge
textBoxTrim textCombineUpright textDecoration textDecorationColor
textDecorationInset textDecorationLine textDecorationSkipInk textDecorationStyle
textDecorationThickness textEmphasis textEmphasisColor textEmphasisPosition
textEmphasisStyle textFit textIndent textJustify textOrientation textOverflow
textRendering textShadow textSizeAdjust textSpacingTrim textTransform
textUnderlineOffset textUnderlinePosition textWrap textWrapMode textWrapStyle
timelineScope timelineTrigger timelineTriggerActivationRange
timelineTriggerActivationRangeEnd timelineTriggerActivationRangeStart
timelineTriggerActiveRange timelineTriggerActiveRangeEnd
timelineTriggerActiveRangeStart timelineTriggerName timelineTriggerSource top
touchAction transform transformBox transformOrigin transformStyle transition
transitionBehavior transitionDelay transitionDuration transitionProperty
transitionTimingFunction translate triggerScope types unicodeBidi unicodeRange
userSelect userZoom vectorEffect verticalAlign viewTimeline viewTimelineAxis
viewTimelineInset viewTimelineName viewTransitionClass viewTransitionGroup
viewTransitionName viewTransitionScope visibility whiteSpace whiteSpaceCollapse
widows width willChange windowDrag wordBreak wordSpacing wordWrap writingMode x y
zIndex zoom webkitAlignContent webkitAlignItems webkitAlignSelf webkitAnimation
webkitAnimationDelay webkitAnimationDirection webkitAnimationDuration
webkitAnimationFillMode webkitAnimationIterationCount webkitAnimationName
webkitAnimationPlayState webkitAnimationTimingFunction webkitAppRegion
webkitAppearance webkitBackdropFilter webkitBackfaceVisibility webkitBackgroundClip
webkitBackgroundOrigin webkitBackgroundSize webkitBorderAfter webkitBorderAfterColor
webkitBorderAfterStyle webkitBorderAfterWidth webkitBorderBefore
webkitBorderBeforeColor webkitBorderBeforeStyle webkitBorderBeforeWidth
webkitBorderBottomLeftRadius webkitBorderBottomRightRadius webkitBorderEnd
webkitBorderEndColor webkitBorderEndStyle webkitBorderEndWidth
webkitBorderHorizontalSpacing webkitBorderImage webkitBorderRadius webkitBorderStart
webkitBorderStartColor webkitBorderStartStyle webkitBorderStartWidth
webkitBorderTopLeftRadius webkitBorderTopRightRadius webkitBorderVerticalSpacing
webkitBoxAlign webkitBoxDecorationBreak webkitBoxDirection webkitBoxFlex
webkitBoxOrdinalGroup webkitBoxOrient webkitBoxPack webkitBoxReflect webkitBoxShadow
webkitBoxSizing webkitClipPath webkitColumnBreakAfter webkitColumnBreakBefore
webkitColumnBreakInside webkitColumnCount webkitColumnGap webkitColumnRule
webkitColumnRuleColor webkitColumnRuleStyle webkitColumnRuleWidth webkitColumnSpan
webkitColumnWidth webkitColumns webkitFilter webkitFlex webkitFlexBasis
webkitFlexDirection webkitFlexFlow webkitFlexGrow webkitFlexShrink webkitFlexWrap
webkitFontFeatureSettings webkitFontSmoothing webkitHyphenateCharacter
webkitJustifyContent webkitLineBreak webkitLineClamp webkitLocale
webkitLogicalHeight webkitLogicalWidth webkitMarginAfter webkitMarginBefore
webkitMarginEnd webkitMarginStart webkitMask webkitMaskBoxImage
webkitMaskBoxImageOutset webkitMaskBoxImageRepeat webkitMaskBoxImageSlice
webkitMaskBoxImageSource webkitMaskBoxImageWidth webkitMaskClip webkitMaskComposite
webkitMaskImage webkitMaskOrigin webkitMaskPosition webkitMaskPositionX
webkitMaskPositionY webkitMaskRepeat webkitMaskSize webkitMaxLogicalHeight
webkitMaxLogicalWidth webkitMinLogicalHeight webkitMinLogicalWidth webkitOpacity
webkitOrder webkitPaddingAfter webkitPaddingBefore webkitPaddingEnd
webkitPaddingStart webkitPerspective webkitPerspectiveOrigin
webkitPerspectiveOriginX webkitPerspectiveOriginY webkitPrintColorAdjust
webkitRtlOrdering webkitRubyPosition webkitShapeImageThreshold webkitShapeMargin
webkitShapeOutside webkitTapHighlightColor webkitTextCombine
webkitTextDecorationsInEffect webkitTextEmphasis webkitTextEmphasisColor
webkitTextEmphasisPosition webkitTextEmphasisStyle webkitTextFillColor
webkitTextOrientation webkitTextSecurity webkitTextSizeAdjust webkitTextStroke
webkitTextStrokeColor webkitTextStrokeWidth webkitTransform webkitTransformOrigin
webkitTransformOriginX webkitTransformOriginY webkitTransformOriginZ
webkitTransformStyle webkitTransition webkitTransitionDelay webkitTransitionDuration
webkitTransitionProperty webkitTransitionTimingFunction webkitUserDrag
webkitUserModify webkitUserSelect webkitWritingMode
`
  .trim()
  .split(/\s+/);

for (const property of cssStyleDeclarationPropertyNames) {
  if (Object.prototype.hasOwnProperty.call(CSSStyleDeclaration.prototype, property)) {
    continue;
  }
  Object.defineProperty(CSSStyleDeclaration.prototype, property, {
    configurable: true,
    enumerable: true,
    get(this: CSSStyleDeclaration): string {
      return this.getPropertyValue(cssPropertyNameForIDLAttribute(property));
    },
    set(this: CSSStyleDeclaration, value: string): void {
      this.setProperty(cssPropertyNameForIDLAttribute(property), String(value));
    }
  });
}

export class CSSRule {
  static readonly CONTAINER_RULE = 0;
  static readonly STYLE_RULE = 1;
  static readonly IMPORT_RULE = 3;
  static readonly MEDIA_RULE = 4;
  static readonly FONT_FACE_RULE = 5;
  static readonly PAGE_RULE = 6;
  static readonly KEYFRAMES_RULE = 7;
  static readonly KEYFRAME_RULE = 8;
  static readonly NAMESPACE_RULE = 10;
  static readonly COUNTER_STYLE_RULE = 11;
  static readonly SUPPORTS_RULE = 12;
  static readonly DOCUMENT_RULE = 13;
  static readonly FONT_FEATURE_VALUES_RULE = 14;
  static readonly REGION_STYLE_RULE = 16;
  static readonly SCOPE_RULE = 20;

  readonly type: number;
  parentRule: CSSRule | null = null;
  parentStyleSheet: CSSStyleSheet | null = null;

  constructor(type: number) {
    this.type = type;
  }

  get cssText(): string {
    return "";
  }

  /** Internal: this rule's index path in its Stylo stylesheet (see NativeStyleSheet). */
  _styloPath(): number[] {
    const parent = this.parentRule as unknown as { cssRules: CSSRule[] } | null;
    const list = parent ? parent.cssRules : (this.parentStyleSheet?.cssRules ?? []);
    const index = list.indexOf(this);
    return this.parentRule ? [...this.parentRule._styloPath(), index] : [index];
  }

  /** Internal: the Stylo stylesheet holding this rule, if the sheet is Stylo-backed. */
  _styloSheet(): NativeStyleSheet | null {
    return this.parentStyleSheet?._styloNativeSheet() ?? null;
  }

  /**
   * Internal: reads, while the rule is still in its sheet, the declarations of this rule
   * and the rules in it that a Stylo stylesheet otherwise reads on first use.
   */
  _styloResolve(): void {
    (this as unknown as { style?: CSSStyleDeclaration }).style?._styloResolve();
    for (const child of (this as unknown as { cssRules?: CSSRule[] }).cssRules ?? []) {
      child._styloResolve();
    }
  }
}

export class CSSGroupingRule extends CSSRule {
  readonly cssRules: CSSRule[] = [];

  constructor(type: number, rules: CSSRule[] = []) {
    super(type);
    for (const rule of rules) {
      rule.parentRule = this;
      this.cssRules.push(rule);
    }
  }

  deleteRule(index = 0): void {
    const normalizedIndex = Number(index);
    const native = this._styloSheet();
    if (native) {
      this.cssRules[normalizedIndex]?._styloResolve();
      throwStyloMutateError(
        Number.isInteger(normalizedIndex) && normalizedIndex >= 0
          ? native.deleteRule(this._styloPath(), normalizedIndex)
          : -2,
        ""
      );
      this.cssRules.splice(normalizedIndex, 1);
      this.parentStyleSheet!._styloInvalidate();
      bumpCssMutationVersion();
      return;
    }
    if (
      Number.isInteger(normalizedIndex) &&
      normalizedIndex >= 0 &&
      normalizedIndex < this.cssRules.length
    ) {
      this.cssRules.splice(normalizedIndex, 1);
      this.parentStyleSheet?._styloInvalidate();
    }
  }

  insertRule(ruleText: string, index?: number): number {
    const native = this._styloSheet();
    if (native) {
      const normalizedIndex = Number(index ?? 0);
      const path = this._styloPath();
      throwStyloMutateError(
        Number.isInteger(normalizedIndex) && normalizedIndex >= 0
          ? native.insertRule(path, normalizedIndex, String(ruleText))
          : -2,
        String(ruleText)
      );
      const rule = buildStyloRule(this.parentStyleSheet!, this, [...path, normalizedIndex]);
      this.cssRules.splice(normalizedIndex, 0, rule);
      this.parentStyleSheet!._styloInvalidate();
      bumpCssMutationVersion();
      return normalizedIndex;
    }
    const sheet = this.parentStyleSheet ?? new CSSStyleSheet();
    const rules = parseCssRules(String(ruleText), sheet);
    const normalizedIndex = Number(index ?? this.cssRules.length);
    if (rules.length !== 1) {
      throw new DOMException(`Failed to parse the rule '${String(ruleText)}'.`, "SyntaxError");
    }
    if (
      !Number.isInteger(normalizedIndex) ||
      normalizedIndex < 0 ||
      normalizedIndex > this.cssRules.length
    ) {
      throw new DOMException("The index provided is outside the rule list.", "IndexSizeError");
    }
    rules[0].parentRule = this;
    rules[0].parentStyleSheet = this.parentStyleSheet;
    this.cssRules.splice(normalizedIndex, 0, rules[0]);
    this.parentStyleSheet?._styloInvalidate();
    bumpCssMutationVersion();
    return normalizedIndex;
  }
}

export class CSSConditionRule extends CSSGroupingRule {
  readonly conditionText: string;

  constructor(type: number, conditionText: string, rules: CSSRule[] = []) {
    super(type, rules);
    this.conditionText = conditionText.trim();
  }
}

export class CSSStyleRule extends CSSRule {
  #selectorText: string;
  readonly style: CSSStyleDeclaration;
  /** Rules nested in this one (CSS nesting), for Stylo-backed sheets. */
  readonly cssRules: CSSRule[] = [];

  /** `native` reads the rule's block in a Stylo stylesheet (`styleText` is then ignored). */
  constructor(selectorText: string, styleText: string, native?: StyloRuleBlock) {
    super(CSSRule.STYLE_RULE);
    this.#selectorText = selectorText.trim();
    recordSelectorAttributeNames(this.#selectorText);
    this.style = new CSSStyleDeclaration(styleText, null, null, null, native ?? true);
    this.style.parentRule = this;
  }

  get selectorText(): string {
    return this.#selectorText;
  }

  set selectorText(value: string) {
    const native = this._styloSheet();
    if (native) {
      const path = this._styloPath();
      if (!native.setSelectorText(path, String(value))) {
        return;
      }
      this.#selectorText = native.rulePrelude(path);
      this.parentStyleSheet!._styloInvalidate();
    } else {
      this.#selectorText = String(value).trim();
    }
    recordSelectorAttributeNames(this.#selectorText);
    bumpCssMutationVersion();
  }

  get cssText(): string {
    if (this.cssRules.length > 0) {
      return this._styloSheet()?.ruleCssText(this._styloPath()) ?? "";
    }
    const declarations = this.style.cssText;
    const selectorText =
      (this as unknown as Record<symbol, unknown>)[Symbol.for("selectorText")] ?? this.selectorText;
    return `${String(selectorText)} {${declarations ? ` ${declarations} ` : " "}}`;
  }
}

export class MediaList extends Array<string> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  constructor(mediaText = "") {
    super();
    Object.setPrototypeOf(this, new.target.prototype);
    this.mediaText = mediaText;
  }

  get mediaText(): string {
    return this.join(", ");
  }

  set mediaText(value: string) {
    this.splice(0, this.length, ...parseMediaList(String(value)));
  }

  appendMedium(medium: string): void {
    const normalizedMedium = String(medium).trim();
    if (normalizedMedium && !this.includes(normalizedMedium)) {
      this.push(normalizedMedium);
    }
  }

  deleteMedium(medium: string): void {
    const normalizedMedium = String(medium).trim();
    const index = this.indexOf(normalizedMedium);
    if (index === -1) {
      throw new DOMException("The medium was not found.", "NotFoundError");
    }
    this.splice(index, 1);
  }

  item(index: number): string | null {
    const normalizedIndex = Number(index);
    if (!Number.isInteger(normalizedIndex) || normalizedIndex < 0) {
      return null;
    }
    return this[normalizedIndex] ?? null;
  }

  toString(): string {
    return this.mediaText;
  }
}

export class CSSMediaRule extends CSSConditionRule {
  readonly media: MediaList;

  constructor(conditionText: string, rules: CSSRule[] = []) {
    super(CSSRule.MEDIA_RULE, conditionText, rules);
    this.media = new MediaList(this.conditionText);
  }

  get cssText(): string {
    const inner = this.cssRules.map((rule) => `  ${rule.cssText}`).join("\n");
    return `@media ${this.media.mediaText} {\n${inner}\n}`;
  }
}

export class CSSScopeRule extends CSSConditionRule {
  constructor(conditionText: string, rules: CSSRule[] = []) {
    super(CSSRule.SCOPE_RULE, conditionText, rules);
  }

  get cssText(): string {
    const inner = this.cssRules.map((rule) => `  ${rule.cssText}`).join("\n");
    return `@scope ${this.conditionText} {\n${inner}\n}`;
  }
}

function parseMediaList(mediaText: string): string[] {
  return mediaText
    .split(",")
    .map((medium) => medium.trim())
    .filter(Boolean);
}

export class CSSSupportsRule extends CSSConditionRule {
  constructor(conditionText: string, rules: CSSRule[] = []) {
    super(CSSRule.SUPPORTS_RULE, conditionText, rules);
  }

  get cssText(): string {
    const inner = this.cssRules.map((rule) => `  ${rule.cssText}`).join("\n");
    return `@supports ${this.conditionText} {\n${inner}\n}`;
  }
}

export class CSSContainerRule extends CSSConditionRule {
  constructor(conditionText: string, rules: CSSRule[] = []) {
    super(CSSRule.CONTAINER_RULE, conditionText, rules);
  }

  get cssText(): string {
    const inner = this.cssRules.map((rule) => `  ${rule.cssText}`).join("\n");
    return `@container ${this.conditionText} {\n${inner}\n}`;
  }
}

export class CSSLayerBlockRule extends CSSGroupingRule {
  readonly name: string;

  constructor(name = "", rules: CSSRule[] = []) {
    super(0, rules);
    this.name = name;
  }

  get cssText(): string {
    return this._styloSheet()?.ruleCssText(this._styloPath()) ?? "";
  }
}

export class CSSLayerStatementRule extends CSSRule {
  readonly nameList: readonly string[];

  constructor(nameList: string[] = []) {
    super(0);
    this.nameList = Object.freeze([...nameList]);
  }

  get cssText(): string {
    return `@layer ${this.nameList.join(", ")};`;
  }
}

export class CSSFontFaceRule extends CSSRule {
  readonly style: CSSStyleDeclaration;

  constructor(styleText = "") {
    super(CSSRule.FONT_FACE_RULE);
    this.style = new CSSStyleDeclaration(styleText);
    this.style.parentRule = this;
  }

  get cssText(): string {
    return `@font-face {${this.style.cssText ? ` ${this.style.cssText} ` : " "}}`;
  }
}

export class CSSKeyframeRule extends CSSRule {
  keyText: string;
  readonly style: CSSStyleDeclaration;

  /** `native` reads the keyframe's block in a Stylo stylesheet. */
  constructor(keyText = "", styleText = "", native?: StyloRuleBlock) {
    super(CSSRule.KEYFRAME_RULE);
    this.keyText = keyText.trim();
    this.style = new CSSStyleDeclaration(styleText, null, null, null, native ?? false);
    this.style.parentRule = this;
  }

  get cssText(): string {
    return `${this.keyText} {${this.style.cssText ? ` ${this.style.cssText} ` : " "}}`;
  }
}

export class CSSKeyframesRule extends CSSRule {
  name: string;
  readonly cssRules: CSSKeyframeRule[] = [];

  constructor(name = "", rules: CSSKeyframeRule[] = []) {
    super(CSSRule.KEYFRAMES_RULE);
    this.name = name.trim();
    for (const rule of rules) {
      rule.parentRule = this;
      this.cssRules.push(rule);
    }
  }

  appendRule(ruleText: string): void {
    const native = this._styloSheet();
    if (native) {
      const path = this._styloPath();
      if (!native.appendKeyframe(path, String(ruleText))) {
        throw new DOMException(`Failed to parse the rule '${String(ruleText)}'.`, "SyntaxError");
      }
      const keyframe = buildStyloRule(this.parentStyleSheet!, this, [
        ...path,
        this.cssRules.length
      ]) as CSSKeyframeRule;
      this.cssRules.push(keyframe);
      this.parentStyleSheet!._styloInvalidate();
      bumpCssMutationVersion();
      return;
    }
    const rule = parseKeyframeRule(String(ruleText));
    rule.parentRule = this;
    rule.parentStyleSheet = this.parentStyleSheet;
    this.cssRules.push(rule);
    this.parentStyleSheet?._styloInvalidate();
    bumpCssMutationVersion();
  }

  deleteRule(key: string): void {
    const native = this._styloSheet();
    if (native) {
      const path = this._styloPath();
      const index = native.findKeyframe(path, String(key));
      this.cssRules[index]?._styloResolve();
      if (index !== -1 && native.deleteKeyframe(path, index)) {
        this.cssRules.splice(index, 1);
        this.parentStyleSheet!._styloInvalidate();
        bumpCssMutationVersion();
      }
      return;
    }
    const normalizedKey = String(key).trim();
    const index = this.cssRules.findIndex((rule) => rule.keyText === normalizedKey);
    if (index !== -1) {
      this.cssRules.splice(index, 1);
      this.parentStyleSheet?._styloInvalidate();
      bumpCssMutationVersion();
    }
  }

  findRule(key: string): CSSKeyframeRule | null {
    const native = this._styloSheet();
    if (native) {
      return this.cssRules[native.findKeyframe(this._styloPath(), String(key))] ?? null;
    }
    const normalizedKey = String(key).trim();
    return this.cssRules.find((rule) => rule.keyText === normalizedKey) ?? null;
  }

  get cssText(): string {
    const inner = this.cssRules.map((rule) => `  ${rule.cssText}`).join("\n");
    // Chromium writes a space after the opening brace.
    return `@keyframes ${this.name} {${this._styloSheet() ? " " : ""}\n${inner}\n}`;
  }
}

/** Set while createOwnedStyleSheet() runs, so the sheet is not marked constructed. */
let creatingOwnedSheet = false;

/** A sheet for a style or link element, which replace() and replaceSync() refuse. */
export function createOwnedStyleSheet(cssText = ""): CSSStyleSheet {
  creatingOwnedSheet = true;
  let sheet: CSSStyleSheet;
  try {
    sheet = new CSSStyleSheet();
  } finally {
    creatingOwnedSheet = false;
  }
  if (cssText) {
    sheet._replaceText(cssText);
  }
  return sheet;
}

export interface CSSStyleSheetInit {
  disabled?: boolean;
}

export class CSSStyleSheet {
  // The CSSOM rule objects. A Stylo-backed sheet builds them on first read of cssRules
  // (null until then): the engine cascades the native sheet, and most <style> sheets
  // are never inspected through CSSOM.
  #rules: CSSRule[] | null = [];
  disabled = false;
  href: string | null = null;
  ownerRule: CSSRule | null = null;
  title: string | null = null;
  // The text the rules were parsed from, until CSSOM edits them; Stylo reparses it.
  #source: string | null = "";
  // The Stylo stylesheet holding the rules, when the binding has Stylo: cssRules then
  // mirror its rules, and edits go to it.
  readonly #stylo: NativeStyleSheet | null = newNativeSheet();
  // For a Stylo-backed sheet whose text uses :host-context(), whose rules Stylo drops:
  // the rules as the TypeScript parser reads them, for the TypeScript cascade, which
  // styles the shadow trees that use them.
  #hostContextRules: CSSRule[] | null = null;
  /** Made with `new CSSStyleSheet()` rather than for a style or link element. */
  readonly #constructed: boolean;

  constructor(options: CSSStyleSheetInit = {}) {
    this.#constructed = !creatingOwnedSheet;
    if (options !== null && typeof options === "object" && options.disabled) {
      this.disabled = true;
    }
  }

  get cssRules(): CSSRule[] {
    this.#rules ??= buildStyloRules(this, null, []);
    return this.#rules;
  }

  /** The number of top-level rules, without building their CSSOM objects. */
  #ruleCount(): number {
    return this.#rules?.length ?? this.#stylo!.ruleCount([]);
  }

  /** Internal: the Stylo stylesheet holding the rules, if any. */
  _styloNativeSheet(): NativeStyleSheet | null {
    return this.#stylo;
  }

  /** Internal: the rules the TypeScript cascade applies. */
  _cascadeRules(): CSSRule[] {
    return this.#hostContextRules ?? this.cssRules;
  }

  insertRule(ruleText: string, index?: number): number {
    // Chromium inserts at the start when no index is given.
    const normalizedIndex = Number(index ?? (this.#stylo ? 0 : this.#ruleCount()));
    if (
      !Number.isInteger(normalizedIndex) ||
      normalizedIndex < 0 ||
      normalizedIndex > this.#ruleCount()
    ) {
      throw new DOMException("The index provided is outside the rule list.", "IndexSizeError");
    }
    const text = String(ruleText);
    // Constructed sheets may not import other sheets.
    if (this.#constructed && removeImportRules(text) !== text) {
      throw new DOMException(
        "Failed to execute 'insertRule' on 'CSSStyleSheet': Can't insert @import rules into a constructed stylesheet.",
        "SyntaxError"
      );
    }
    if (this.#stylo) {
      throwStyloMutateError(this.#stylo.insertRule([], normalizedIndex, text), text);
      recordSelectorAttributeNames(text);
      this.#rules?.splice(normalizedIndex, 0, buildStyloRule(this, null, [normalizedIndex]));
      if (this.#hostContextRules) {
        const parsed = parseCssRules(text, this, { tolerant: true });
        this.#hostContextRules.splice(normalizedIndex, 0, ...parsed);
      }
      this.#source = null;
      bumpCssMutationVersion();
      return normalizedIndex;
    }
    const rules = parseCssRules(text, this);
    if (rules.length !== 1) {
      throw new DOMException(`Failed to parse the rule '${text}'.`, "SyntaxError");
    }
    this.cssRules.splice(normalizedIndex, 0, rules[0]);
    this.#source = null;
    bumpCssMutationVersion();
    return normalizedIndex;
  }

  deleteRule(index = 0): void {
    const normalizedIndex = Number(index);
    if (this.#stylo) {
      this.#rules?.[normalizedIndex]?._styloResolve();
      throwStyloMutateError(
        Number.isInteger(normalizedIndex) && normalizedIndex >= 0
          ? this.#stylo.deleteRule([], normalizedIndex)
          : -2,
        ""
      );
      this.#rules?.splice(normalizedIndex, 1);
      this.#hostContextRules?.splice(normalizedIndex, 1);
      this.#source = null;
      bumpCssMutationVersion();
      return;
    }
    if (
      Number.isInteger(normalizedIndex) &&
      normalizedIndex >= 0 &&
      normalizedIndex < this.cssRules.length
    ) {
      this.cssRules.splice(normalizedIndex, 1);
      this.#source = null;
      bumpCssMutationVersion();
    }
  }

  replace(cssText: string): Promise<CSSStyleSheet> {
    if (!this.#constructed) {
      return Promise.reject(notConstructedError("replace"));
    }
    this.#replaceRules(removeImportRules(String(cssText)));
    return Promise.resolve(this);
  }

  replaceSync(cssText: string): void {
    if (!this.#constructed) {
      throw notConstructedError("replaceSync");
    }
    this.#replaceRules(removeImportRules(String(cssText)));
  }

  /** Replaces the rules of a style or link element's sheet with its new text. */
  _replaceText(cssText: string): void {
    this.#replaceRules(cssText);
  }

  #replaceRules(cssText: string): void {
    for (const rule of this.#rules ?? []) {
      detachRule(rule);
    }
    if (this.#stylo) {
      this.#stylo.replace(cssText);
      // The rule objects record their selectors' attribute names, which decide what
      // attribute changes restyle; without them, the text does.
      recordSelectorAttributeNames(cssText);
      this.#rules = null;
      this.#hostContextRules = cssText.includes(":host-context(")
        ? parseCssRules(cssText, this, { tolerant: true })
        : null;
    } else {
      this.cssRules.splice(
        0,
        this.cssRules.length,
        ...parseCssRules(cssText, this, { tolerant: true })
      );
    }
    // Drop the text Stylo read for the old rules, then keep the new text.
    this._styloInvalidate();
    this.#source = cssText;
    bumpCssMutationVersion();
  }

  _styloInvalidate(): void {
    this.#source = null;
  }

  /** The sheet's CSS text for the Stylo spike: its source, or its rules once CSSOM edited them. */
  _styloSource(): string {
    return this.#source ?? this.cssRules.map((rule) => rule.cssText).join("\n");
  }
}

/** The CSSOM rule objects for the rules under `path` in `sheet`'s Stylo stylesheet. */
function buildStyloRules(sheet: CSSStyleSheet, parent: CSSRule | null, path: number[]): CSSRule[] {
  const count = sheet._styloNativeSheet()!.ruleCount(path);
  const rules: CSSRule[] = [];
  for (let index = 0; index < count; index++) {
    rules.push(buildStyloRule(sheet, parent, [...path, index]));
  }
  return rules;
}

/** A Stylo-backed rule whose cssText comes from Stylo. */
class CSSStyloRule extends CSSRule {
  override get cssText(): string {
    return this._styloSheet()?.ruleCssText(this._styloPath()) ?? "";
  }
}

/** A Stylo-backed grouping rule (@layer, @starting-style) whose cssText comes from Stylo. */
class CSSStyloGroupingRule extends CSSGroupingRule {
  override get cssText(): string {
    return this._styloSheet()?.ruleCssText(this._styloPath()) ?? "";
  }
}

const styloRuleTypes: Record<string, number> = {
  import: CSSRule.IMPORT_RULE,
  page: CSSRule.PAGE_RULE,
  margin: 9,
  namespace: CSSRule.NAMESPACE_RULE,
  "counter-style": CSSRule.COUNTER_STYLE_RULE,
  document: CSSRule.DOCUMENT_RULE,
  "font-feature-values": CSSRule.FONT_FEATURE_VALUES_RULE
};

/** The CSSOM object for the rule at `path` in `sheet`'s Stylo stylesheet. */
function buildStyloRule(sheet: CSSStyleSheet, parent: CSSRule | null, path: number[]): CSSRule {
  const native = sheet._styloNativeSheet()!;
  const [kind, prelude, count] = native.ruleInfo(path);
  const children = (): CSSRule[] => buildStyloRules(sheet, null, path);
  let rule: CSSRule;
  switch (kind) {
    case "style": {
      // The declarations are read on first use, at the rule's path then.
      const styleRule: CSSStyleRule = new CSSStyleRule(prelude, "", {
        block: () => native.ruleStyle(styleRule._styloPath()),
        declared: () => native.ruleBodySource(styleRule._styloPath())
      });
      // Nested rules (CSS nesting).
      if (Number(count) > 0) {
        styleRule.cssRules.push(...children());
      }
      rule = styleRule;
      break;
    }
    case "keyframe": {
      const keyframe: CSSKeyframeRule = new CSSKeyframeRule(prelude, "", {
        block: () => native.ruleStyle(keyframe._styloPath()),
        declared: () => ""
      });
      rule = keyframe;
      break;
    }
    case "media":
      rule = new CSSMediaRule(prelude, children());
      break;
    case "supports":
      rule = new CSSSupportsRule(prelude, children());
      break;
    case "container":
      rule = new CSSContainerRule(prelude, children());
      break;
    case "scope":
      rule = new CSSScopeRule(prelude, children());
      break;
    case "keyframes": {
      const keyframes = new CSSKeyframesRule(prelude);
      // Keyframes need their parent set to build their paths.
      keyframes.parentRule = parent;
      keyframes.parentStyleSheet = sheet;
      for (const keyframe of buildStyloRules(sheet, keyframes, path)) {
        keyframes.cssRules.push(keyframe as CSSKeyframeRule);
      }
      rule = keyframes;
      break;
    }
    case "font-face": {
      const text = native.ruleCssText(path);
      rule = new CSSFontFaceRule(text.slice(text.indexOf("{") + 1, text.lastIndexOf("}")));
      break;
    }
    case "layer-block":
      rule = new CSSLayerBlockRule(prelude, children());
      break;
    case "layer-statement":
      rule = new CSSLayerStatementRule(
        prelude
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean)
      );
      break;
    case "starting-style":
    case "document":
      rule = new CSSStyloGroupingRule(styloRuleTypes[kind] ?? 0, children());
      break;
    default:
      rule = new CSSStyloRule(styloRuleTypes[kind] ?? 0);
  }
  rule.parentRule = parent;
  setParentStyleSheet(rule, sheet);
  return rule;
}

function setParentStyleSheet(rule: CSSRule, sheet: CSSStyleSheet): void {
  rule.parentStyleSheet = sheet;
  const children = (rule as unknown as { cssRules?: CSSRule[] }).cssRules ?? [];
  for (const child of children) {
    child.parentRule = rule;
    setParentStyleSheet(child, sheet);
  }
}

interface CssParseOptions {
  tolerant?: boolean;
}

function notConstructedError(method: string): DOMException {
  return new DOMException(
    `Failed to execute '${method}' on 'CSSStyleSheet': Can't call ${method} on non-constructed CSSStyleSheets.`,
    "NotAllowedError"
  );
}

/** A rule taken out of its sheet: it and its descendants lose their sheet. */
function detachRule(rule: CSSRule): void {
  // A Stylo-backed rule reads its declarations by its place in the sheet.
  rule._styloResolve();
  rule.parentStyleSheet = null;
  const children = (rule as { cssRules?: unknown }).cssRules;
  if (Array.isArray(children)) {
    for (const child of children as CSSRule[]) {
      detachRule(child);
    }
  }
}

/**
 * The text without its top-level @import statements, which replace() and
 * replaceSync() ignore. Strings, comments and blocks are skipped over, so an
 * "@import" inside them stays.
 */
function removeImportRules(cssText: string): string {
  let result = "";
  let depth = 0;
  let index = 0;
  let statementStart = true;
  while (index < cssText.length) {
    const character = cssText[index];
    if (character === "/" && cssText[index + 1] === "*") {
      const end = cssText.indexOf("*/", index + 2);
      const next = end === -1 ? cssText.length : end + 2;
      result += cssText.slice(index, next);
      index = next;
      continue;
    }
    if (character === '"' || character === "'") {
      const next = endOfCssString(cssText, index);
      result += cssText.slice(index, next);
      index = next;
      statementStart = false;
      continue;
    }
    if (
      depth === 0 &&
      statementStart &&
      character === "@" &&
      /^@import\b/i.test(cssText.slice(index, index + 8))
    ) {
      index = endOfCssStatement(cssText, index);
      continue;
    }
    if (character === "{" || character === "(" || character === "[") {
      depth++;
    } else if ((character === "}" || character === ")" || character === "]") && depth > 0) {
      depth--;
    }
    if (!/\s/.test(character)) {
      statementStart = depth === 0 && (character === ";" || character === "}");
    }
    result += character;
    index++;
  }
  return result;
}

function endOfCssString(cssText: string, start: number): number {
  const quote = cssText[start];
  let index = start + 1;
  while (index < cssText.length && cssText[index] !== quote && cssText[index] !== "\n") {
    index += cssText[index] === "\\" ? 2 : 1;
  }
  return Math.min(index + 1, cssText.length);
}

/** The index just past the `;` that ends the statement at `start`, or the end of input. */
function endOfCssStatement(cssText: string, start: number): number {
  let depth = 0;
  let index = start;
  while (index < cssText.length) {
    const character = cssText[index];
    if (character === '"' || character === "'") {
      index = endOfCssString(cssText, index);
      continue;
    }
    if (character === "(" || character === "[") {
      depth++;
    } else if ((character === ")" || character === "]") && depth > 0) {
      depth--;
    } else if (character === ";" && depth === 0) {
      return index + 1;
    }
    index++;
  }
  return index;
}

function parseCssRules(
  cssText: string,
  sheet: CSSStyleSheet,
  options: CssParseOptions = {}
): CSSRule[] {
  const rules: CSSRule[] = [];
  const source = stripCssComments(cssText);
  let cursor = 0;
  while (cursor < source.length) {
    while (/\s/.test(source[cursor] ?? "")) {
      cursor++;
    }
    if (cursor >= source.length) {
      break;
    }

    const openBrace = source.indexOf("{", cursor);
    if (openBrace === -1) {
      if (options.tolerant) {
        break;
      }
      throw new DOMException(`Failed to parse the rule '${cssText}'.`, "SyntaxError");
    }
    const closeBrace = findMatchingCssBrace(source, openBrace);
    if (closeBrace === -1) {
      if (options.tolerant) {
        break;
      }
      throw new DOMException(`Failed to parse the rule '${cssText}'.`, "SyntaxError");
    }

    const prelude = source.slice(cursor, openBrace).trim();
    const block = source.slice(openBrace + 1, closeBrace).trim();
    const rule = createCssRule(prelude, block, sheet, cssText, options);
    if (rule) {
      rules.push(rule);
    }
    cursor = closeBrace + 1;
  }
  return rules;
}

function createCssRule(
  prelude: string,
  block: string,
  sheet: CSSStyleSheet,
  sourceText: string,
  options: CssParseOptions
): CSSRule | null {
  if (!prelude) {
    if (options.tolerant) {
      return null;
    }
    throw new DOMException(`Failed to parse the rule '${sourceText}'.`, "SyntaxError");
  }
  if (prelude.toLowerCase().startsWith("@media ")) {
    const mediaRule = new CSSMediaRule(prelude.slice(7), parseCssRules(block, sheet, options));
    mediaRule.parentStyleSheet = sheet;
    for (const child of mediaRule.cssRules) {
      child.parentRule = mediaRule;
      child.parentStyleSheet = sheet;
    }
    return mediaRule;
  }
  if (prelude.toLowerCase().startsWith("@supports ")) {
    const supportsRule = new CSSSupportsRule(
      prelude.slice(10),
      parseCssRules(block, sheet, options)
    );
    supportsRule.parentStyleSheet = sheet;
    for (const child of supportsRule.cssRules) {
      child.parentRule = supportsRule;
      child.parentStyleSheet = sheet;
    }
    return supportsRule;
  }
  if (prelude.toLowerCase().startsWith("@container")) {
    const containerRule = new CSSContainerRule(
      prelude.slice(10).trim(),
      parseCssRules(block, sheet, options)
    );
    containerRule.parentStyleSheet = sheet;
    for (const child of containerRule.cssRules) {
      child.parentRule = containerRule;
      child.parentStyleSheet = sheet;
    }
    return containerRule;
  }
  if (prelude.toLowerCase() === "@font-face") {
    const fontFaceRule = new CSSFontFaceRule(block);
    fontFaceRule.parentStyleSheet = sheet;
    return fontFaceRule;
  }
  if (prelude.toLowerCase().startsWith("@keyframes ")) {
    const keyframesRule = new CSSKeyframesRule(prelude.slice(11));
    for (const keyframe of parseKeyframeRules(block)) {
      keyframe.parentRule = keyframesRule;
      keyframe.parentStyleSheet = sheet;
      keyframesRule.cssRules.push(keyframe);
    }
    keyframesRule.parentStyleSheet = sheet;
    return keyframesRule;
  }
  if (prelude.toLowerCase().startsWith("@scope")) {
    const scopeRule = new CSSScopeRule(
      prelude.slice(6).trim(),
      parseCssRules(block, sheet, options)
    );
    scopeRule.parentStyleSheet = sheet;
    for (const child of scopeRule.cssRules) {
      child.parentRule = scopeRule;
      child.parentStyleSheet = sheet;
    }
    return scopeRule;
  }
  // Only the prelude can invalidate a style rule. Its block is a declaration
  // list whose invalid entries are dropped, so `.a {}` and `.a { junk }` are
  // valid rules with no declarations.
  if (prelude.startsWith("@") || prelude.endsWith(":")) {
    if (options.tolerant) {
      return null;
    }
    throw new DOMException(`Failed to parse the rule '${sourceText}'.`, "SyntaxError");
  }
  const rule = new CSSStyleRule(prelude, block);
  rule.parentStyleSheet = sheet;
  return rule;
}

function parseKeyframeRules(block: string): CSSKeyframeRule[] {
  const rules: CSSKeyframeRule[] = [];
  let cursor = 0;
  while (cursor < block.length) {
    while (/\s/.test(block[cursor] ?? "")) {
      cursor++;
    }
    if (cursor >= block.length) {
      break;
    }
    const openBrace = block.indexOf("{", cursor);
    if (openBrace === -1) {
      break;
    }
    const closeBrace = findMatchingCssBrace(block, openBrace);
    if (closeBrace === -1) {
      break;
    }
    const keyText = block.slice(cursor, openBrace).trim();
    const styleText = block.slice(openBrace + 1, closeBrace).trim();
    if (keyText) {
      rules.push(new CSSKeyframeRule(keyText, styleText));
    }
    cursor = closeBrace + 1;
  }
  return rules;
}

function parseKeyframeRule(ruleText: string): CSSKeyframeRule {
  const rules = parseKeyframeRules(ruleText);
  if (rules.length !== 1) {
    throw new DOMException(`Failed to parse the rule '${ruleText}'.`, "SyntaxError");
  }
  return rules[0];
}

function findMatchingCssBrace(source: string, openBrace: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let index = openBrace; index < source.length; index++) {
    const character = source[index];
    if (quote) {
      if (character === "\\" && index + 1 < source.length) {
        index++;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "{") {
      depth++;
      continue;
    }
    if (character === "}") {
      depth--;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

function stripCssComments(cssText: string): string {
  return cssText.replace(/\/\*[\s\S]*?\*\//g, "");
}

type OutlineLonghand = "outline-color" | "outline-style" | "outline-width";
const outlineLonghands: OutlineLonghand[] = ["outline-color", "outline-style", "outline-width"];
const outlineStyles = new Set([
  "auto",
  "none",
  "hidden",
  "dotted",
  "dashed",
  "solid",
  "double",
  "groove",
  "ridge",
  "inset",
  "outset"
]);
const cssWideKeywords = new Set(["initial", "inherit", "unset", "revert", "revert-layer"]);

function isOutlineLonghand(name: string): name is OutlineLonghand {
  return name === "outline-color" || name === "outline-style" || name === "outline-width";
}

/** Splits an outline shorthand into its longhands; missing parts are `initial`. */
function parseOutline(value: string): Record<OutlineLonghand, string> {
  const text = value.trim();
  if (cssWideKeywords.has(text.toLowerCase()) || /\b(?:var|env)\(/i.test(text)) {
    return { "outline-color": text, "outline-style": text, "outline-width": text };
  }
  const parts: Record<OutlineLonghand, string> = {
    "outline-color": "initial",
    "outline-style": "initial",
    "outline-width": "initial"
  };
  for (const token of splitCssTokens(text)) {
    const lower = token.toLowerCase();
    if (outlineStyles.has(lower)) {
      parts["outline-style"] = lower;
    } else if (
      /^(?:thin|medium|thick)$/.test(lower) ||
      /^-?(?:\d+\.?\d*|\.\d+)[a-z%]*$/.test(lower)
    ) {
      parts["outline-width"] = normalizeStyleValue("outline-width", lower === "0" ? "0px" : token);
    } else {
      parts["outline-color"] = normalizeStyleValue("outline-color", token);
    }
  }
  return parts;
}

/** Serializes outline longhands as Chromium does: color style width, without `initial`. */
function combineOutline([color, style, width]: string[]): string {
  if (color === style && style === width && (cssWideKeywords.has(color) || /\(/.test(color))) {
    return color;
  }
  const parts = [color, style, width].filter((part) => part !== "initial");
  return parts.length > 0 ? parts.join(" ") : "initial";
}

function normalizeOutline(value: string): string {
  return combineOutline(outlineLonghands.map((name) => parseOutline(value)[name]));
}

/** Whitespace-separated tokens, keeping parenthesized groups such as rgb(...) whole. */
function splitCssTokens(text: string): string[] {
  const tokens: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of text) {
    if (character === "(") {
      depth++;
    } else if (character === ")") {
      depth--;
    }
    if (/\s/.test(character) && depth === 0) {
      if (current) {
        tokens.push(current);
      }
      current = "";
    } else {
      current += character;
    }
  }
  if (current) {
    tokens.push(current);
  }
  return tokens;
}

function isOutlineProperty(name: string): boolean {
  return (
    name === "outline" ||
    name === "outline-color" ||
    name === "outline-style" ||
    name === "outline-width"
  );
}

function normalizeStyleName(name: string): string {
  const trimmed = name.trim();
  // Custom property names are case-sensitive and never camel-cased.
  if (trimmed.startsWith("--")) {
    return trimmed;
  }
  return trimmed.replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`).toLowerCase();
}

function cssPropertyNameForIDLAttribute(name: string): string {
  if (name === "cssFloat") {
    return "float";
  }
  // Chromium also names -webkit- properties with a lowercase `webkit` prefix.
  return /^webkit[A-Z]/.test(name) ? `-${normalizeStyleName(name)}` : normalizeStyleName(name);
}

function parseCssDeclarationValue(value: string): { priority: string; value: string } {
  const text = String(value).trim();
  if (!/!\s*important\s*$/i.test(text)) {
    return { priority: "", value: text };
  }
  return {
    priority: "important",
    value: text.replace(/!\s*important\s*$/i, "").trim()
  };
}

const shorthandIndexProperties = new Map<string, string[]>([
  [
    "border-radius",
    [
      "border-top-left-radius",
      "border-top-right-radius",
      "border-bottom-right-radius",
      "border-bottom-left-radius"
    ]
  ],
  ["padding", ["padding-top", "padding-right", "padding-bottom", "padding-left"]],
  ["outline", ["outline-color", "outline-style", "outline-width"]]
]);

// Reads `length` only for index-like keys: every proxied property access
// comes through here, and computing `length` for names such as
// `getPropertyValue` made each declaration method call O(properties).
function isStyleIndex(property: string, declaration: CSSStyleDeclaration): boolean {
  if (!/^(0|[1-9]\d*)$/.test(property)) {
    return false;
  }
  const index = Number(property);
  return Number.isSafeInteger(index) && index >= 0 && index < declaration.length;
}

const numericLengthProperties = new Set([
  "block-size",
  "border",
  "bottom",
  "height",
  "inline-size",
  "left",
  "margin",
  "min-width",
  "padding",
  "right",
  "top",
  "width"
]);

const cssNumberPattern = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i;
const cssRatioPattern =
  /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(?:\s*\/\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?))?$/i;

function canonicalCssNumber(text: string): string {
  const number = Number(text);
  return Object.is(number, -0) ? "0" : String(number);
}

function normalizeStyleValue(name: string, value: string | number): string {
  if (typeof value === "number" && numericLengthProperties.has(name)) {
    return `${value}px`;
  }
  const text = String(value).trim();
  if (name === "pointer-events") {
    // Keywords serialize lowercased.
    return text.toLowerCase();
  }
  if (numericLengthProperties.has(name) && /^-?\d+(?:\.\d+)?$/.test(text)) {
    return `${text}px`;
  }
  if (zeroLengthProperties.has(name) && cssNumberPattern.test(text) && Number(text) === 0) {
    return "0px";
  }
  if (numberProperties.has(name) && cssNumberPattern.test(text)) {
    return canonicalCssNumber(text);
  }
  if (name === "aspect-ratio") {
    // A <ratio> serializes as `a / b`, with a missing denominator as 1.
    const ratio = cssRatioPattern.exec(text);
    if (ratio) {
      return `${canonicalCssNumber(ratio[1])} / ${canonicalCssNumber(ratio[2] ?? "1")}`;
    }
  }
  // Values with var() or env() stay as written: browsers keep them unparsed
  // until computed-value time.
  if (colorProperties.has(name) && text.includes("#") && !/\b(?:var|env)\(/i.test(text)) {
    return text.replace(hexColorPattern, (_match, digits: string) => hexColorToRgb(digits));
  }
  return text;
}

const hexColorPattern = /#([\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\w-])/gi;

function hexColorToRgb(digits: string): string {
  const full = digits.length <= 4 ? [...digits].map((digit) => digit + digit).join("") : digits;
  const [red, green, blue] = [0, 2, 4].map((offset) =>
    Number.parseInt(full.slice(offset, offset + 2), 16)
  );
  if (full.length === 6) {
    return `rgb(${red}, ${green}, ${blue})`;
  }
  return `rgba(${red}, ${green}, ${blue}, ${serializeAlpha(Number.parseInt(full.slice(6), 16))})`;
}

/** The shortest of 2 or 3 decimals that maps back to the same 8-bit alpha, as Chromium prints it. */
function serializeAlpha(byte: number): string {
  const twoDecimals = Math.round((byte / 255) * 100) / 100;
  if (Math.round(twoDecimals * 255) === byte) {
    return String(twoDecimals);
  }
  return String(Math.round((byte / 255) * 1000) / 1000);
}

// Named colors and their sRGB values, as 0xRRGGBB.
const namedColors: Record<string, number> = {
  aliceblue: 0xf0f8ff,
  antiquewhite: 0xfaebd7,
  aqua: 0x00ffff,
  aquamarine: 0x7fffd4,
  azure: 0xf0ffff,
  beige: 0xf5f5dc,
  bisque: 0xffe4c4,
  black: 0x000000,
  blanchedalmond: 0xffebcd,
  blue: 0x0000ff,
  blueviolet: 0x8a2be2,
  brown: 0xa52a2a,
  burlywood: 0xdeb887,
  cadetblue: 0x5f9ea0,
  chartreuse: 0x7fff00,
  chocolate: 0xd2691e,
  coral: 0xff7f50,
  cornflowerblue: 0x6495ed,
  cornsilk: 0xfff8dc,
  crimson: 0xdc143c,
  cyan: 0x00ffff,
  darkblue: 0x00008b,
  darkcyan: 0x008b8b,
  darkgoldenrod: 0xb8860b,
  darkgray: 0xa9a9a9,
  darkgreen: 0x006400,
  darkgrey: 0xa9a9a9,
  darkkhaki: 0xbdb76b,
  darkmagenta: 0x8b008b,
  darkolivegreen: 0x556b2f,
  darkorange: 0xff8c00,
  darkorchid: 0x9932cc,
  darkred: 0x8b0000,
  darksalmon: 0xe9967a,
  darkseagreen: 0x8fbc8f,
  darkslateblue: 0x483d8b,
  darkslategray: 0x2f4f4f,
  darkslategrey: 0x2f4f4f,
  darkturquoise: 0x00ced1,
  darkviolet: 0x9400d3,
  deeppink: 0xff1493,
  deepskyblue: 0x00bfff,
  dimgray: 0x696969,
  dimgrey: 0x696969,
  dodgerblue: 0x1e90ff,
  firebrick: 0xb22222,
  floralwhite: 0xfffaf0,
  forestgreen: 0x228b22,
  fuchsia: 0xff00ff,
  gainsboro: 0xdcdcdc,
  ghostwhite: 0xf8f8ff,
  gold: 0xffd700,
  goldenrod: 0xdaa520,
  gray: 0x808080,
  green: 0x008000,
  greenyellow: 0xadff2f,
  grey: 0x808080,
  honeydew: 0xf0fff0,
  hotpink: 0xff69b4,
  indianred: 0xcd5c5c,
  indigo: 0x4b0082,
  ivory: 0xfffff0,
  khaki: 0xf0e68c,
  lavender: 0xe6e6fa,
  lavenderblush: 0xfff0f5,
  lawngreen: 0x7cfc00,
  lemonchiffon: 0xfffacd,
  lightblue: 0xadd8e6,
  lightcoral: 0xf08080,
  lightcyan: 0xe0ffff,
  lightgoldenrodyellow: 0xfafad2,
  lightgray: 0xd3d3d3,
  lightgreen: 0x90ee90,
  lightgrey: 0xd3d3d3,
  lightpink: 0xffb6c1,
  lightsalmon: 0xffa07a,
  lightseagreen: 0x20b2aa,
  lightskyblue: 0x87cefa,
  lightslategray: 0x778899,
  lightslategrey: 0x778899,
  lightsteelblue: 0xb0c4de,
  lightyellow: 0xffffe0,
  lime: 0x00ff00,
  limegreen: 0x32cd32,
  linen: 0xfaf0e6,
  magenta: 0xff00ff,
  maroon: 0x800000,
  mediumaquamarine: 0x66cdaa,
  mediumblue: 0x0000cd,
  mediumorchid: 0xba55d3,
  mediumpurple: 0x9370db,
  mediumseagreen: 0x3cb371,
  mediumslateblue: 0x7b68ee,
  mediumspringgreen: 0x00fa9a,
  mediumturquoise: 0x48d1cc,
  mediumvioletred: 0xc71585,
  midnightblue: 0x191970,
  mintcream: 0xf5fffa,
  mistyrose: 0xffe4e1,
  moccasin: 0xffe4b5,
  navajowhite: 0xffdead,
  navy: 0x000080,
  oldlace: 0xfdf5e6,
  olive: 0x808000,
  olivedrab: 0x6b8e23,
  orange: 0xffa500,
  orangered: 0xff4500,
  orchid: 0xda70d6,
  palegoldenrod: 0xeee8aa,
  palegreen: 0x98fb98,
  paleturquoise: 0xafeeee,
  palevioletred: 0xdb7093,
  papayawhip: 0xffefd5,
  peachpuff: 0xffdab9,
  peru: 0xcd853f,
  pink: 0xffc0cb,
  plum: 0xdda0dd,
  powderblue: 0xb0e0e6,
  purple: 0x800080,
  rebeccapurple: 0x663399,
  red: 0xff0000,
  rosybrown: 0xbc8f8f,
  royalblue: 0x4169e1,
  saddlebrown: 0x8b4513,
  salmon: 0xfa8072,
  sandybrown: 0xf4a460,
  seagreen: 0x2e8b57,
  seashell: 0xfff5ee,
  sienna: 0xa0522d,
  silver: 0xc0c0c0,
  skyblue: 0x87ceeb,
  slateblue: 0x6a5acd,
  slategray: 0x708090,
  slategrey: 0x708090,
  snow: 0xfffafa,
  springgreen: 0x00ff7f,
  steelblue: 0x4682b4,
  tan: 0xd2b48c,
  teal: 0x008080,
  thistle: 0xd8bfd8,
  tomato: 0xff6347,
  turquoise: 0x40e0d0,
  violet: 0xee82ee,
  wheat: 0xf5deb3,
  white: 0xffffff,
  whitesmoke: 0xf5f5f5,
  yellow: 0xffff00,
  yellowgreen: 0x9acd32
};

const colorFunctionPattern = /^(rgba?|hsla?)\(\s*([^()]*)\)$/i;

/**
 * The computed value of a CSS <color>, serialized as Chromium does: named,
 * hex, rgb() and hsl() colors become rgb()/rgba(), `transparent` becomes
 * rgba(0, 0, 0, 0) and `currentcolor` becomes `currentColor`. Returns
 * undefined for values that are not such a color, such as color-mix().
 */
export function resolveComputedColor(value: string, currentColor: string): string | undefined {
  const text = value.trim();
  const lower = text.toLowerCase();
  if (lower === "currentcolor") {
    return currentColor;
  }
  if (lower === "transparent") {
    return "rgba(0, 0, 0, 0)";
  }
  const named = Object.hasOwn(namedColors, lower) ? namedColors[lower] : undefined;
  if (named !== undefined) {
    return `rgb(${named >> 16}, ${(named >> 8) & 0xff}, ${named & 0xff})`;
  }
  const hex = /^#([\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})$/i.exec(text);
  if (hex) {
    return hexColorToRgb(hex[1]);
  }
  const match = colorFunctionPattern.exec(text);
  if (!match) {
    return undefined;
  }
  const args = colorFunctionArguments(match[2]);
  if (!args) {
    return undefined;
  }
  const [first, second, third, alpha] = args;
  let channels: number[] | undefined;
  if (match[1].toLowerCase().startsWith("rgb")) {
    channels = [first, second, third].map((channel) => {
      const number = channel.endsWith("%")
        ? (cssNumber(channel.slice(0, -1)) * 255) / 100
        : cssNumber(channel);
      return Math.round(Math.min(255, Math.max(0, number)));
    });
  } else {
    const hue = cssAngle(first);
    const saturation = cssPercentage(second);
    const lightness = cssPercentage(third);
    channels = hslToRgb(hue, saturation, lightness);
  }
  if (channels.some((channel) => Number.isNaN(channel))) {
    return undefined;
  }
  const alphaValue =
    alpha === undefined
      ? 1
      : alpha.endsWith("%")
        ? cssNumber(alpha.slice(0, -1)) / 100
        : cssNumber(alpha);
  if (Number.isNaN(alphaValue)) {
    return undefined;
  }
  const alphaByte = Math.round(Math.min(1, Math.max(0, alphaValue)) * 255);
  const [red, green, blue] = channels;
  return alphaByte === 255
    ? `rgb(${red}, ${green}, ${blue})`
    : `rgba(${red}, ${green}, ${blue}, ${serializeAlpha(alphaByte)})`;
}

// The channels of rgb()/hsl() in legacy comma or modern space syntax.
function colorFunctionArguments(text: string): string[] | undefined {
  const [channelText, alphaText, extra] = text.includes(",")
    ? [text, undefined, undefined]
    : text.split("/");
  if (extra !== undefined) {
    return undefined;
  }
  const parts = (text.includes(",") ? channelText.split(",") : channelText.trim().split(/\s+/)).map(
    (part) => part.trim().toLowerCase()
  );
  if (alphaText !== undefined) {
    parts.push(alphaText.trim());
  }
  if (parts.length < 3 || parts.length > 4 || parts.some((part) => part === "")) {
    return undefined;
  }
  return parts.map((part) => (part === "none" ? "0" : part));
}

function cssNumber(text: string): number {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text) : Number.NaN;
}

function cssPercentage(text: string): number {
  const number = cssNumber(text.endsWith("%") ? text.slice(0, -1) : text);
  return Math.min(100, Math.max(0, number)) / 100;
}

function cssAngle(text: string): number {
  const unit = /(deg|grad|rad|turn)$/i.exec(text)?.[1].toLowerCase();
  const number = cssNumber(unit ? text.slice(0, -unit.length) : text);
  const degrees =
    unit === "grad"
      ? number * 0.9
      : unit === "rad"
        ? (number * 180) / Math.PI
        : unit === "turn"
          ? number * 360
          : number;
  return ((degrees % 360) + 360) % 360;
}

function hslToRgb(hue: number, saturation: number, lightness: number): number[] {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12;
    return lightness - (chroma / 2) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)].map((value) => Math.round(value * 255));
}

/** Replaces each color token of a shorthand such as `border` with its computed value. */
export function resolveComputedColorTokens(value: string, currentColor: string): string {
  return value.replace(
    /(?:rgba?|hsla?)\([^()]*\)|#[\da-f]+(?![\w-])|(?<![\w#-])[a-z]+(?![\w(-])/gi,
    (token) => resolveComputedColor(token, currentColor) ?? token
  );
}
