import { DOMException } from "./errors.js";
import {
  colorProperties,
  numberProperties,
  zeroLengthProperties
} from "./css-properties.generated.js";
import type { Element, Node } from "./index.js";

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

/** native-core's `styloSupports`: `CSS.supports()` as Stylo's `@supports` answers it. */
let styloSupports: ((conditionOrProperty: string, value?: string) => boolean) | null = null;

export function enableStyloSupports(
  supports: (conditionOrProperty: string, value?: string) => boolean
): void {
  styloSupports = supports;
}

export const CSS = {
  escape: cssEscape,
  supports(...args: [conditionText: string] | [property: string, value: string]): boolean {
    const count: number = args.length;
    if (count === 0) {
      throw new TypeError(
        "Failed to execute 'supports' on 'CSS': 1 argument required, but only 0 present."
      );
    }
    if (!styloSupports) {
      throw new Error("@native-dom/native-core was built without the stylo feature");
    }
    return count === 1
      ? styloSupports(String(args[0]))
      : styloSupports(String(args[0]), String(args[1]));
  },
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
export function isStyleRelevantAttribute(name: string, element?: object): boolean {
  const lower = name.toLowerCase();
  return (
    alwaysStyleRelevantAttributes.has(lower) ||
    selectorAttributeNames.has(lower) ||
    // A style sheet owner's media and title decide whether its sheet applies.
    ((lower === "media" || lower === "title") && element !== undefined && "sheet" in element) ||
    // A link's href and rel decide which sheet it has.
    ((lower === "href" || lower === "rel") &&
      (element as { localName?: string } | undefined)?.localName === "link")
  );
}

export function cssMutationVersion(): number {
  return cssMutationVersionCounter;
}

export function bumpCssMutationVersion(): void {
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

/** A Stylo declaration block: native-core's StyloDeclarations. */
export interface NativeDeclarations {
  setCssText(css: string): void;
  cssText(): string;
  getPropertyValue(name: string): string;
  getPropertyPriority(name: string): string;
  /** -1 for an invalid property or value, 0 when nothing changed, 1 when changed. */
  setProperty(name: string, value: string, important: boolean): number;
  removeProperty(name: string): string;
  /** setProperty, then the new cssText when the declarations changed, else null. */
  setPropertyCssText(name: string, value: string, important: boolean): string | null;
  /** removeProperty: [removed value], or [removed value, new cssText] when one was removed. */
  removePropertyCssText(name: string): string[];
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
  /** [href, mediaText, layerName, supportsText, "1" when the import applies] of the
   *  @import rule at `path`, or null for any other rule. */
  importInfo(path: number[]): (string | null)[] | null;
  setImportMedia(path: number[], text: string): boolean;
  /** The sheet an @import rule's rules load into. */
  importSheet(path: number[]): NativeStyleSheet | null;
  ruleCount(path: number[]): number;
  ruleKind(path: number[]): string;
  /** [kind, prelude, child rule count] for the rule at `path`. */
  ruleInfo(path: number[]): string[];
  ruleCssText(path: number[]): string;
  rulePrelude(path: number[]): string;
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
}

let createNativeSheet: (() => NativeStyleSheet) | null = null;

/** Reads a Stylo stylesheet rule's declaration block, on first use. */
type StyloRuleBlock = () => NativeDeclarations | null;

function newNativeSheet(): NativeStyleSheet {
  if (!createNativeSheet) {
    throw new Error("@native-dom/native-core was built without the stylo feature");
  }
  return createNativeSheet();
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

// One handler for every declaration's Proxy. Indices read the declaration's items; other
// properties read the declaration itself, with methods bound to it, as its private
// fields are not reachable through the Proxy.
const declarationProxyHandler: ProxyHandler<CSSStyleDeclaration> = {
  get(target, property): unknown {
    if (typeof property === "string" && isStyleIndex(property, target)) {
      return target.item(Number(property));
    }
    // Methods come back unbound, as Chromium's are the prototype's own functions (so a spy
    // on CSSStyleDeclaration.prototype sees calls); they find the declaration behind the
    // Proxy themselves (see `CSSStyleDeclaration.#target`).
    return Reflect.get(target, property, target);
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
};

// The declaration behind each Proxy that CSSStyleDeclaration's constructor returns.
const declarationTargets = new WeakMap<object, CSSStyleDeclaration>();

// While true, CSSStyleDeclaration's constructor returns the instance itself, not an
// index-aware Proxy of it: for declarations the runtime keeps to itself (computed styles
// behind getComputedStyle), which no script reads by index.
let constructingInternalDeclaration = false;

/** Constructs `create()`'s declaration without the Proxy (see above). */
export function internalDeclaration<T extends CSSStyleDeclaration>(create: () => T): T {
  constructingInternalDeclaration = true;
  try {
    return create();
  } finally {
    constructingInternalDeclaration = false;
  }
}

// What getComputedStyle declarations read: the element's computed style, and the used
// value of a property that resolves to one (width, margins, ...) or null. Set by the
// runtime's setup, as they live in modules that import this one.
let computedDeclarationFor: (element: Element, pseudo: string) => CSSStyleDeclaration = () =>
  new CSSStyleDeclaration();
let usedValueFor: (element: Element, property: string) => string | null = () => null;

export function enableComputedDeclarations(
  computed: (element: Element, pseudo: string) => CSSStyleDeclaration,
  used: (element: Element, property: string) => string | null
): void {
  computedDeclarationFor = computed;
  usedValueFor = used;
}

// getComputedStyle's declarations are read-only (CSSOM's readonly flag), with
// Chromium's message.
function readonlyComputedStyle(action: string, what: string): DOMException {
  return new DOMException(
    `${action} on 'CSSStyleDeclaration': These styles are computed, and therefore ${what}.`,
    "NoModificationAllowedError"
  );
}

export class CSSStyleDeclaration {
  parentRule: CSSRule | null = null;

  readonly #element: Element | null;
  // getComputedStyle's element and pseudoElt: the declaration then reads that element's
  // computed style through `computedDeclarationFor`.
  readonly #computedElement: Element | null;
  readonly #computedPseudo: string;
  // Whether a Stylo declaration block holds the declarations: an element's inline style
  // or a style rule's or keyframe's. Other blocks (@font-face descriptors, computed
  // styles' bases) keep their declarations as written in #descriptors.
  readonly #native: boolean;
  // Whether #styloBlock is a stylesheet rule's block, which the engine cascades directly.
  readonly #sharesRuleBlock: boolean;
  // Stylo's declaration block, created and parsed on first use (see #stylo).
  #styloBlock: NativeDeclarations | null = null;
  // Text set since the last parse; most style rules are never read through CSSOM.
  #pendingText: string | null = null;
  // A stylesheet rule's block, until first use.
  #ruleBlock: StyloRuleBlock | null = null;
  // Values read from #styloBlock, valid while #version is #nativeReadVersion; created on
  // the first read.
  #nativeReads: Map<string, string> | null = null;
  #nativeReadVersion = -1;
  // Bumped on every change to the declarations; see `_declarationVersion`.
  #version = 0;
  // Declarations of a block without Stylo, created when the first is set.
  #descriptors: Map<string, { value: string; priority: string }> | null = null;

  constructor(
    cssText = "",
    element: Element | null = null,
    // getComputedStyle's element, whose computed style this declaration reads.
    computedElement: Element | null = null,
    // A style rule's or keyframe's declarations: true to parse `cssText` into a Stylo
    // block of their own, or the block a Stylo stylesheet holds (`cssText` is then
    // ignored).
    styleRule: boolean | StyloRuleBlock = false,
    // getComputedStyle's pseudoElt ("" for the element itself).
    computedPseudo = ""
  ) {
    this.#element = element;
    this.#computedElement = computedElement;
    this.#computedPseudo = computedPseudo;
    this.#sharesRuleBlock = typeof styleRule === "function";
    this.#native = this.#sharesRuleBlock || Boolean(element || styleRule);
    if (typeof styleRule === "function") {
      this.#ruleBlock = styleRule;
    } else if (cssText !== "" || this.#native) {
      this.#setCssText(cssText, false);
    } else {
      // An empty block without Stylo: what #setCssText("") leaves.
      this.#version = 1;
    }
    if (!constructingInternalDeclaration) {
      // Scripts read declarations by index (`style[0]`), which only a Proxy can answer.
      const proxy = new Proxy(this, declarationProxyHandler);
      declarationTargets.set(proxy, this);
      return proxy;
    }
  }

  /**
   * The declaration a method is called on: `value` itself, or the declaration behind it
   * when it is the Proxy scripts hold.
   */
  static #target(value: CSSStyleDeclaration): CSSStyleDeclaration {
    if (#version in value) {
      return value;
    }
    const target = declarationTargets.get(value);
    if (target === undefined) {
      throw new TypeError("Illegal invocation");
    }
    return target;
  }

  /** The computed style a getComputedStyle declaration reads, or null for other blocks. */
  #computed(): CSSStyleDeclaration | null {
    const element = this.#computedElement;
    return element ? computedDeclarationFor(element, this.#computedPseudo) : null;
  }

  get cssText(): string {
    const computed = this.#computed();
    if (computed) {
      return computed.cssText;
    }
    const stylo = this.#stylo();
    if (stylo) {
      let text = this.#nativeRead("");
      if (text === undefined) {
        text = stylo.cssText();
        this.#nativeReads!.set("", text);
      }
      return text;
    }
    if (!this.#descriptors) {
      return "";
    }
    return [...this.#descriptors]
      .map(([name, { value, priority }]) =>
        priority ? `${name}: ${value} !${priority};` : `${name}: ${value};`
      )
      .join(" ");
  }

  /** Stylo's declaration block, after parsing any pending text, or null. */
  #stylo(): NativeDeclarations | null {
    if (!this.#native) {
      return null;
    }
    const ruleBlock = this.#ruleBlock;
    if (ruleBlock) {
      this.#ruleBlock = null;
      this.#styloBlock = ruleBlock();
    }
    if (!this.#styloBlock) {
      if (!createNativeDeclarations) {
        throw new Error("@native-dom/native-core was built without the stylo feature");
      }
      this.#styloBlock = createNativeDeclarations();
    }
    const text = this.#pendingText;
    if (text !== null) {
      this.#pendingText = null;
      this.#styloBlock.setCssText(text);
    }
    return this.#styloBlock;
  }

  /**
   * A read from #styloBlock cached since the declarations last changed ("" keys cssText),
   * or undefined; the caller reads it and stores it in #nativeReads, which this creates.
   */
  #nativeRead(key: string): string | undefined {
    if (this.#nativeReads === null) {
      this.#nativeReads = new Map();
      this.#nativeReadVersion = this.#version;
      return undefined;
    }
    if (this.#nativeReadVersion !== this.#version) {
      this.#nativeReads.clear();
      this.#nativeReadVersion = this.#version;
      return undefined;
    }
    return this.#nativeReads.get(key);
  }

  set cssText(value: string) {
    if (this.#computedElement) {
      throw readonlyComputedStyle("Failed to set the 'cssText' property", "cannot be modified");
    }
    this.#setCssText(value, true);
  }

  _setCssTextFromAttribute(value: string): void {
    const self = CSSStyleDeclaration.#target(this);
    self.#setCssText(value, false);
  }

  #setCssText(value: string, sync: boolean): void {
    if (this.#native) {
      this.#pendingText = String(value);
      if (this.#sharesRuleBlock) {
        // The engine reads the rule's block itself.
        this.#stylo();
      }
    } else {
      this.#descriptors?.clear();
      for (const declaration of String(value).split(";")) {
        const colon = declaration.indexOf(":");
        if (colon === -1) {
          continue;
        }
        const name = normalizeStyleName(declaration.slice(0, colon));
        const { value: text, priority } = parseCssDeclarationValue(declaration.slice(colon + 1));
        if (name && text) {
          (this.#descriptors ??= new Map()).set(name, { value: text, priority });
        }
      }
    }
    this.#changed();
    if (sync) {
      this.#sync();
    }
  }

  /** Internal: reads a stylesheet rule's declarations now, while its rule is in place. */
  _styloResolve(): void {
    const self = CSSStyleDeclaration.#target(this);
    self.#stylo();
  }

  get length(): number {
    const computed = this.#computed();
    if (computed) {
      return computed.length;
    }
    return this.#stylo()?.length() ?? this.#descriptors?.size ?? 0;
  }

  /**
   * Internal: a counter that changes whenever these declarations change, so
   * callers can cache work derived from `cssText`. Returns -1 for computed
   * style views, whose contents follow the element instead.
   */
  _declarationVersion(): number {
    const self = CSSStyleDeclaration.#target(this);
    return self.#computedElement ? -1 : self.#version;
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
    const self = CSSStyleDeclaration.#target(this);
    const computed = self.#computed();
    if (computed) {
      return computed.item(index);
    }
    const stylo = self.#stylo();
    if (stylo) {
      return stylo.item(index);
    }
    return self.#descriptors ? ([...self.#descriptors.keys()][index] ?? "") : "";
  }

  getPropertyValue(name: string): string {
    const self = CSSStyleDeclaration.#target(this);
    const element = self.#computedElement;
    if (element) {
      if (self.#computedPseudo === "") {
        const used = usedValueFor(element, String(name).toLowerCase());
        if (used != null) {
          return used;
        }
      }
      return computedDeclarationFor(element, self.#computedPseudo).getPropertyValue(name);
    }
    const normalized = normalizeStyleName(name);
    const stylo = self.#stylo();
    if (stylo) {
      let value = self.#nativeRead(normalized);
      if (value === undefined) {
        value = stylo.getPropertyValue(normalized);
        self.#nativeReads!.set(normalized, value);
      }
      return value;
    }
    return self.#descriptors?.get(normalized)?.value ?? "";
  }

  getPropertyPriority(name: string): string {
    const self = CSSStyleDeclaration.#target(this);
    const computed = self.#computed();
    if (computed) {
      return computed.getPropertyPriority(name);
    }
    const normalized = normalizeStyleName(name);
    const stylo = self.#stylo();
    if (stylo) {
      return stylo.getPropertyPriority(normalized);
    }
    return self.#descriptors?.get(normalized)?.priority ?? "";
  }

  setProperty(name: string, value: string | number | null, priority = ""): void {
    const self = CSSStyleDeclaration.#target(this);
    const normalized = normalizeStyleName(name);
    if (self.#computedElement) {
      throw readonlyComputedStyle(
        "Failed to execute 'setProperty'",
        `the '${normalized}' property is read-only`
      );
    }
    const lowerPriority = String(priority).toLowerCase();
    if (lowerPriority !== "" && lowerPriority !== "important") {
      return;
    }
    const text = value == null ? "" : String(value);
    if (text.trim() === "") {
      self.#removeProperty(normalized);
      return;
    }
    const stylo = self.#stylo();
    if (stylo) {
      // An inline style writes its attribute back, so it takes the new text in the same
      // call; a rule's block isn't serialized on every write.
      if (self.#element) {
        const cssText = stylo.setPropertyCssText(normalized, text, lowerPriority === "important");
        if (cssText !== null) {
          self.#changed();
          self.#syncText(cssText);
        }
      } else if (stylo.setProperty(normalized, text, lowerPriority === "important") === 1) {
        self.#changed();
      }
      return;
    }
    (self.#descriptors ??= new Map()).set(normalized, {
      value: text.trim(),
      priority: lowerPriority
    });
    self.#changed();
  }

  removeProperty(name: string): string {
    return CSSStyleDeclaration.#target(this).#removeProperty(normalizeStyleName(name));
  }

  // removeProperty's steps, which setProperty also takes for an empty value without
  // calling the page-visible method, as Chromium.
  #removeProperty(normalized: string): string {
    if (this.#computedElement) {
      throw readonlyComputedStyle(
        "Failed to execute 'removeProperty'",
        `the '${normalized}' property is read-only`
      );
    }
    const stylo = this.#stylo();
    if (stylo) {
      const result = stylo.removePropertyCssText(normalized);
      if (result.length === 2) {
        this.#changed();
        this.#syncText(result[1]!);
      }
      return result[0]!;
    }
    const previous = this.#descriptors?.get(normalized)?.value ?? "";
    if (this.#descriptors?.delete(normalized)) {
      this.#changed();
    }
    return previous;
  }

  #changed(): void {
    this.#version++;
    // A rule's declarations feed computed styles, which are cached by the
    // CSS version; inline styles go through the style attribute instead.
    if (this.parentRule) {
      bumpCssMutationVersion();
    }
  }

  /**
   * Writes the declarations back to the style attribute after a change. Emptying them
   * leaves `style=""`, as in Chromium.
   */
  #sync(): void {
    this.#element?.setAttribute("style", this.cssText);
  }

  /** #sync with the declarations' new text, already serialized, which cssText then reads. */
  #syncText(cssText: string): void {
    if (this.#nativeReads === null) {
      this.#nativeReads = new Map();
    } else {
      this.#nativeReads.clear();
    }
    this.#nativeReadVersion = this.#version;
    this.#nativeReads.set("", cssText);
    this.#element?.setAttribute("style", cssText);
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

// V8 keeps a class prototype in fast mode and copies its property table on
// every addition, so adding ~750 accessors one by one costs about 13 ms per
// import. Deleting a property first switches the prototype to dictionary mode,
// where each addition is cheap; V8 makes it fast again once it is used as a
// prototype, so lookups are unaffected.
(CSSStyleDeclaration.prototype as unknown as Record<string, unknown>).__nativeDomDictionaryMode =
  true;
delete (CSSStyleDeclaration.prototype as unknown as Record<string, unknown>)
  .__nativeDomDictionaryMode;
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
    const native = detachedRuleSheet(this);
    this.cssRules[normalizedIndex]?._styloResolve();
    throwStyloMutateError(
      Number.isInteger(normalizedIndex) && normalizedIndex >= 0
        ? native.deleteRule(this._styloPath(), normalizedIndex)
        : -2,
      ""
    );
    this.cssRules.splice(normalizedIndex, 1);
    bumpCssMutationVersion();
  }

  insertRule(ruleText: string, index?: number): number {
    const native = detachedRuleSheet(this);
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

  /** `native` reads the rule's block in its Stylo stylesheet. */
  constructor(selectorText: string, native: StyloRuleBlock) {
    super(CSSRule.STYLE_RULE);
    this.#selectorText = selectorText.trim();
    recordSelectorAttributeNames(this.#selectorText);
    this.style = new CSSStyleDeclaration("", null, null, native);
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

// Called when a sheet's media list changes, so its sheet re-evaluates where it applies.
const mediaListChangeListeners = new WeakMap<MediaList, () => void>();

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
    mediaListChangeListeners.get(this)?.();
  }

  appendMedium(medium: string): void {
    const normalizedMedium = String(medium).trim();
    if (normalizedMedium && !this.includes(normalizedMedium)) {
      this.push(normalizedMedium);
      mediaListChangeListeners.get(this)?.();
    }
  }

  deleteMedium(medium: string): void {
    const normalizedMedium = String(medium).trim();
    const index = this.indexOf(normalizedMedium);
    if (index === -1) {
      throw new DOMException("The medium was not found.", "NotFoundError");
    }
    this.splice(index, 1);
    mediaListChangeListeners.get(this)?.();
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

export class CSSImportRule extends CSSRule {
  readonly #href: string;
  readonly #layerName: string | null;
  readonly #supportsText: string | null;
  readonly #media: MediaList;
  // Whether the supports condition holds: Chromium exposes no sheet otherwise.
  readonly #applies: boolean;
  // The imported sheet, made on first read (undefined until then).
  #styleSheet: CSSStyleSheet | null | undefined = undefined;

  constructor(info: readonly (string | null)[]) {
    super(CSSRule.IMPORT_RULE);
    this.#href = info[0] ?? "";
    this.#layerName = info[2];
    this.#supportsText = info[3];
    this.#applies = info[4] === "1";
    this.#media = new MediaList(info[1] ?? "");
    mediaListChangeListeners.set(this.#media, () => {
      const native = this._styloSheet();
      if (native) {
        native.setImportMedia(this._styloPath(), this.#media.mediaText);
        bumpCssMutationVersion();
      }
    });
  }

  override get cssText(): string {
    return this._styloSheet()?.ruleCssText(this._styloPath()) ?? "";
  }

  get href(): string {
    return this.#href;
  }

  get layerName(): string | null {
    return this.#layerName;
  }

  get supportsText(): string | null {
    return this.#supportsText;
  }

  /** The imported sheet's media list too, as in Chromium. */
  get media(): MediaList {
    return this.#media;
  }

  set media(value: string) {
    this.#media.mediaText = String(value);
  }

  get styleSheet(): CSSStyleSheet | null {
    if (this.#styleSheet === undefined) {
      const parent = this.parentStyleSheet;
      const native = this.#applies
        ? parent?._styloNativeSheet().importSheet(this._styloPath())
        : null;
      if (!parent || !native) {
        return null;
      }
      const sheet = createImportedStyleSheet(native, this.#media);
      sheet.href = resolveImportURL(this.href, parent) ?? this.href;
      sheet.ownerRule = this;
      sheet.parentStyleSheet = parent;
      this.#styleSheet = sheet;
    }
    return this.#styleSheet;
  }

  override _styloResolve(): void {
    // The imported sheet is reached through the rule's place in its sheet.
    void this.styleSheet;
  }

  /** Internal: the rule left its sheet, and so does the imported sheet. */
  _detachImportedSheet(): void {
    if (this.#styleSheet) {
      this.#styleSheet.parentStyleSheet = null;
      this.#styleSheet.ownerRule = null;
    }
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

  /** `native` reads the keyframe's block in its Stylo stylesheet. */
  constructor(keyText: string, native: StyloRuleBlock) {
    super(CSSRule.KEYFRAME_RULE);
    this.keyText = keyText.trim();
    this.style = new CSSStyleDeclaration("", null, null, native);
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
    const native = detachedRuleSheet(this);
    const path = this._styloPath();
    if (!native.appendKeyframe(path, String(ruleText))) {
      throw new DOMException(`Failed to parse the rule '${String(ruleText)}'.`, "SyntaxError");
    }
    const keyframe = buildStyloRule(this.parentStyleSheet!, this, [
      ...path,
      this.cssRules.length
    ]) as CSSKeyframeRule;
    this.cssRules.push(keyframe);
    bumpCssMutationVersion();
  }

  deleteRule(key: string): void {
    const native = detachedRuleSheet(this);
    const path = this._styloPath();
    const index = native.findKeyframe(path, String(key));
    this.cssRules[index]?._styloResolve();
    if (index !== -1 && native.deleteKeyframe(path, index)) {
      this.cssRules.splice(index, 1);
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
    return `@keyframes ${this.name} { \n${inner}\n}`;
  }
}

/** Set while createOwnedStyleSheet() runs, so the sheet is not marked constructed. */
let creatingOwnedSheet = false;

/** Set while createImportedStyleSheet() runs: the native sheet the new sheet holds. */
let adoptedNativeSheet: NativeStyleSheet | null = null;

/** The sheet of an @import rule, holding the native sheet its rules are in. */
function createImportedStyleSheet(native: NativeStyleSheet, media: MediaList): CSSStyleSheet {
  creatingOwnedSheet = true;
  adoptedNativeSheet = native;
  try {
    const sheet = new CSSStyleSheet();
    sheet._shareMedia(media);
    return sheet;
  } finally {
    creatingOwnedSheet = false;
    adoptedNativeSheet = null;
  }
}

/**
 * Reads the text of an imported sheet from its absolute URL: data: and file: URLs only,
 * as for `<link>` sheets (index.ts sets it). `root` is the sheet of the style or link
 * element the import chain starts from; null means no load.
 */
type ImportedSheetReader = (url: string, root: CSSStyleSheet) => string | null;
let importedSheetReader: ImportedSheetReader | null = null;

export function setImportedSheetReader(reader: ImportedSheetReader): void {
  importedSheetReader = reader;
}

/** The URL @import rules in `sheet` resolve against: its own, or its owner's base URL. */
function sheetBaseURL(sheet: CSSStyleSheet): string | null {
  if (sheet.href !== null) {
    return sheet.href;
  }
  const owner = sheet.ownerNode as { baseURI?: string } | null;
  return owner?.baseURI ?? null;
}

function resolveImportURL(href: string, sheet: CSSStyleSheet): string | null {
  try {
    const base = sheetBaseURL(sheet);
    return (base === null ? new URL(href) : new URL(href, base)).href;
  } catch {
    return null;
  }
}

// Imports nested deeper than this don't load, which also ends an import cycle.
const maxImportDepth = 16;

/** Loads the @import rules among the top-level rules of `native` (a sheet `text` set). */
function loadImports(
  root: CSSStyleSheet,
  native: NativeStyleSheet,
  text: string,
  base: string | null,
  depth: number
): void {
  if (importedSheetReader === null || depth >= maxImportDepth || !/@import/i.test(text)) {
    return;
  }
  const count = native.ruleCount([]);
  for (let index = 0; index < count; index++) {
    if (!loadImport(root, native, index, base, depth)) {
      // Only @layer statements may sit between @import rules.
      if (native.ruleKind([index]) !== "layer-statement") {
        break;
      }
    }
  }
}

/** Loads the imported sheet of the rule at top-level `index`; false for no @import rule. */
function loadImport(
  root: CSSStyleSheet,
  native: NativeStyleSheet,
  index: number,
  base: string | null,
  depth: number
): boolean {
  const info = native.importInfo([index]);
  if (info === null) {
    return false;
  }
  let url: string;
  try {
    url = (base === null ? new URL(info[0] ?? "") : new URL(info[0] ?? "", base)).href;
  } catch {
    return true;
  }
  const css = importedSheetReader?.(url, root) ?? null;
  const imported = css === null ? null : native.importSheet([index]);
  if (css !== null && imported) {
    imported.replace(css);
    loadImports(root, imported, css, url, depth + 1);
  }
  return true;
}

/** A sheet for a style or link element, which replace() and replaceSync() refuse. */
export function createOwnedStyleSheet(cssText = "", owner: Node | null = null): CSSStyleSheet {
  creatingOwnedSheet = true;
  let sheet: CSSStyleSheet;
  try {
    sheet = new CSSStyleSheet();
  } finally {
    creatingOwnedSheet = false;
  }
  sheet._setOwnerNode(owner);
  if (cssText) {
    sheet._replaceText(cssText);
  }
  return sheet;
}

export interface CSSStyleSheetInit {
  disabled?: boolean;
  media?: string | MediaList;
}

export class CSSStyleSheet {
  // The CSSOM rule objects, built on the first read of cssRules
  // (null until then): the engine cascades the native sheet, and most <style> sheets
  // are never inspected through CSSOM.
  #rules: CSSRule[] | null = null;
  #disabled = false;
  #media: MediaList | null = null;
  #title: string | null = null;
  // The owner's media attribute last synced (undefined before the first sync).
  #ownerMedia: string | null | undefined = undefined;
  #ownerNode: Node | null = null;
  href: string | null = null;
  ownerRule: CSSRule | null = null;
  /** The sheet whose @import rule imports this one. */
  parentStyleSheet: CSSStyleSheet | null = null;
  // A `<link rel="alternate stylesheet">` sheet: it doesn't set the preferred set name.
  #alternate = false;
  // The Stylo stylesheet holding the rules: cssRules mirror its rules, and edits go to
  // it.
  readonly #stylo: NativeStyleSheet = adoptedNativeSheet ?? newNativeSheet();
  /** Made with `new CSSStyleSheet()` rather than for a style or link element. */
  readonly #constructed: boolean;

  constructor(options: CSSStyleSheetInit = {}) {
    this.#constructed = !creatingOwnedSheet;
    if (options !== null && typeof options === "object") {
      if (options.disabled) {
        this.#disabled = true;
      }
      if (options.media !== undefined) {
        this.media.mediaText =
          options.media instanceof MediaList ? options.media.mediaText : String(options.media);
      }
    }
  }

  /** Made with `new CSSStyleSheet()`, so it can be adopted. */
  _isConstructed(): boolean {
    return this.#constructed;
  }

  // Whether a sheet applies (disabled, media, title) changes the cascade like an edit
  // does, so each change advances the CSS version that keys cached computed styles.
  get disabled(): boolean {
    return this.#disabled;
  }

  set disabled(value: boolean) {
    const disabled = Boolean(value);
    if (disabled !== this.#disabled) {
      this.#disabled = disabled;
      bumpCssMutationVersion();
    }
  }

  get media(): MediaList {
    if (!this.#media) {
      this.#media = new MediaList();
      mediaListChangeListeners.set(this.#media, bumpCssMutationVersion);
    }
    return this.#media;
  }

  set media(value: string) {
    this.media.mediaText = String(value);
  }

  get title(): string | null {
    return this.#title;
  }

  get ownerNode(): Node | null {
    return this.#ownerNode;
  }

  /** Internal: the style element that owns this sheet. */
  _setOwnerNode(owner: Node | null): void {
    this.#ownerNode = owner;
  }

  /** Internal: an imported sheet's media list is its @import rule's. */
  _shareMedia(media: MediaList): void {
    this.#media = media;
  }

  /** Internal: marks a sheet as an alternate style sheet (see `#alternate`). */
  _markAlternate(): void {
    this.#alternate = true;
  }

  _isAlternate(): boolean {
    return this.#alternate;
  }

  /** The owner element's media query list, or "" for all media. */
  _mediaText(): string {
    return this.#media?.mediaText ?? "";
  }

  /**
   * Internal: an owner element's `media` and `title` attributes (null when absent). The
   * sheet's media list follows the attribute when it changes, as in Chromium, so an edit
   * through `sheet.media` lasts until then.
   */
  _syncOwnerAttributes(media: string | null, title: string | null): void {
    if (media !== this.#ownerMedia) {
      this.#ownerMedia = media;
      if ((media ?? "") !== this._mediaText()) {
        this.media.mediaText = media ?? "";
      }
    }
    // An empty title is no title.
    const sheetTitle = title || null;
    if (sheetTitle !== this.#title) {
      this.#title = sheetTitle;
      bumpCssMutationVersion();
    }
  }

  get cssRules(): CSSRule[] {
    this.#rules ??= buildStyloRules(this, null, []);
    return this.#rules;
  }

  /** The number of top-level rules, without building their CSSOM objects. */
  #ruleCount(): number {
    return this.#rules?.length ?? this.#stylo.ruleCount([]);
  }

  /** Internal: the Stylo stylesheet holding the rules. */
  _styloNativeSheet(): NativeStyleSheet {
    return this.#stylo;
  }

  insertRule(ruleText: string, index?: number): number {
    // Chromium inserts at the start when no index is given.
    const normalizedIndex = Number(index ?? 0);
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
    throwStyloMutateError(this.#stylo.insertRule([], normalizedIndex, text), text);
    if (!this.#constructed && /@import/i.test(text)) {
      loadImport(this, this.#stylo, normalizedIndex, sheetBaseURL(this), 0);
    }
    recordSelectorAttributeNames(text);
    this.#rules?.splice(normalizedIndex, 0, buildStyloRule(this, null, [normalizedIndex]));
    bumpCssMutationVersion();
    return normalizedIndex;
  }

  deleteRule(index = 0): void {
    const normalizedIndex = Number(index);
    this.#rules?.[normalizedIndex]?._styloResolve();
    throwStyloMutateError(
      Number.isInteger(normalizedIndex) && normalizedIndex >= 0
        ? this.#stylo.deleteRule([], normalizedIndex)
        : -2,
      ""
    );
    const removed = this.#rules?.splice(normalizedIndex, 1)[0];
    if (removed) {
      detachRule(removed);
    }
    bumpCssMutationVersion();
  }

  // The legacy aliases Chromium keeps (CSSOM "Legacy CSSStyleSheet members").
  get rules(): CSSRule[] {
    return this.cssRules;
  }

  addRule(selector = "undefined", style = "undefined", index?: number): number {
    const rule = `${String(selector)} { ${String(style)} }`;
    this.insertRule(rule, index === undefined ? this.#ruleCount() : index);
    return -1;
  }

  removeRule(index = 0): void {
    this.deleteRule(index);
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
    this.#stylo.replace(cssText);
    if (!this.#constructed) {
      loadImports(this, this.#stylo, cssText, sheetBaseURL(this), 0);
    }
    // The rule objects record their selectors' attribute names, which decide what
    // attribute changes restyle; without them, the text does.
    recordSelectorAttributeNames(cssText);
    const rules = this.#rules;
    if (rules) {
      // The rule list keeps its identity, as in Chromium.
      rules.length = 0;
      for (const rule of buildStyloRules(this, null, [])) {
        rules.push(rule);
      }
    }
    bumpCssMutationVersion();
  }
}

/**
 * The Stylo stylesheet holding a grouping or keyframes rule, which its CSSOM edits go
 * to. A rule taken out of its sheet has none, and editing it throws.
 */
function detachedRuleSheet(rule: CSSRule): NativeStyleSheet {
  const native = rule._styloSheet();
  if (!native) {
    throw new DOMException("The rule is not in a stylesheet.", "InvalidStateError");
  }
  return native;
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
      const styleRule: CSSStyleRule = new CSSStyleRule(prelude, () =>
        native.ruleStyle(styleRule._styloPath())
      );
      // Nested rules (CSS nesting).
      if (Number(count) > 0) {
        styleRule.cssRules.push(...children());
      }
      rule = styleRule;
      break;
    }
    case "keyframe": {
      const keyframe: CSSKeyframeRule = new CSSKeyframeRule(prelude, () =>
        native.ruleStyle(keyframe._styloPath())
      );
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
    case "import":
      rule = new CSSImportRule(native.importInfo(path) ?? []);
      break;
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

// adoptedStyleSheets is an ObservableArray<CSSStyleSheet> (WebIDL), as in Chromium: the
// owner returns one array-like Proxy over its backing list, and assigning to it or
// changing it in place (push, splice, an index, length) checks each sheet and restyles.
// The traps follow WebIDL's observable array exotic object.

function adoptedSheetIndex(key: string | symbol): number {
  if (typeof key !== "string") {
    return -1;
  }
  const index = Number(key);
  return index >>> 0 === index && index !== 0xffffffff && String(index) === key ? index : -1;
}

function adoptedSheetTypeError(): TypeError {
  return new TypeError(
    "Failed to set an indexed property on 'ObservableArray<CSSStyleSheet>': Failed to convert value to 'CSSStyleSheet'."
  );
}

// Chromium's checks when a sheet is added. It also requires the sheet's constructor
// document to be the owner's document; constructors are shared between windows here,
// so a sheet has no constructor document to check.
function checkAdoptedSheet(sheet: CSSStyleSheet): void {
  if (!sheet._isConstructed()) {
    throw new DOMException("Can't adopt non-constructed stylesheets.", "NotAllowedError");
  }
}

// Defines rather than assigns, so an Array.prototype setter for an index never sees the
// backing list.
function defineAdoptedSheet(list: CSSStyleSheet[], index: number, sheet: CSSStyleSheet): void {
  Object.defineProperty(list, index, {
    value: sheet,
    writable: true,
    enumerable: true,
    configurable: true
  });
}

function setAdoptedSheet(list: CSSStyleSheet[], index: number, value: unknown): boolean {
  if (index > list.length) {
    return false;
  }
  if (!(value instanceof CSSStyleSheet)) {
    throw adoptedSheetTypeError();
  }
  checkAdoptedSheet(value);
  defineAdoptedSheet(list, index, value);
  bumpCssMutationVersion();
  return true;
}

function setAdoptedSheetsLength(list: CSSStyleSheet[], value: unknown): boolean {
  const number = Number(value);
  const length = number >>> 0;
  if (length !== number) {
    throw new RangeError("Invalid array length");
  }
  if (length > list.length) {
    return false;
  }
  if (length < list.length) {
    list.length = length;
    bumpCssMutationVersion();
  }
  return true;
}

const adoptedSheetsHandler: ProxyHandler<CSSStyleSheet[]> = {
  set(list, key, value) {
    const index = adoptedSheetIndex(key);
    if (index !== -1) {
      return setAdoptedSheet(list, index, value);
    }
    if (key === "length") {
      return setAdoptedSheetsLength(list, value);
    }
    return Reflect.set(list, key, value);
  },
  defineProperty(list, key, descriptor) {
    const index = adoptedSheetIndex(key);
    const isLength = key === "length";
    if (index === -1 && !isLength) {
      return Reflect.defineProperty(list, key, descriptor);
    }
    if (
      "get" in descriptor ||
      "set" in descriptor ||
      descriptor.writable === false ||
      descriptor.configurable === isLength ||
      descriptor.enumerable === isLength
    ) {
      return false;
    }
    if (!("value" in descriptor)) {
      return true;
    }
    return isLength
      ? setAdoptedSheetsLength(list, descriptor.value)
      : setAdoptedSheet(list, index, descriptor.value);
  },
  deleteProperty(list, key) {
    const index = adoptedSheetIndex(key);
    if (index !== -1) {
      if (index !== list.length - 1) {
        return false;
      }
      list.length = index;
      bumpCssMutationVersion();
      return true;
    }
    if (key === "length") {
      return false;
    }
    return Reflect.deleteProperty(list, key);
  },
  preventExtensions() {
    return false;
  }
};

/** The `adoptedStyleSheets` scripts see for the backing list `sheets`. */
export function observeAdoptedStyleSheets(sheets: CSSStyleSheet[]): CSSStyleSheet[] {
  return new Proxy(sheets, adoptedSheetsHandler);
}

/** Assigning `value` to `adoptedStyleSheets`, whose backing list is `sheets`. */
export function replaceAdoptedStyleSheets(sheets: CSSStyleSheet[], value: unknown): void {
  // Convert to sequence<CSSStyleSheet> first, then check each sheet, as WebIDL does.
  if (value === null || (typeof value !== "object" && typeof value !== "function")) {
    throw new TypeError(
      "Failed to set the 'adoptedStyleSheets' property: The provided value cannot be converted to a sequence."
    );
  }
  if (typeof (value as Iterable<unknown>)[Symbol.iterator] !== "function") {
    throw new TypeError(
      "Failed to set the 'adoptedStyleSheets' property: The object must have a callable @@iterator property."
    );
  }
  // Array.from defines its elements, so no Array.prototype setter sees them.
  const next = Array.from(value as Iterable<unknown>);
  for (let index = 0; index < next.length; index++) {
    if (!(next[index] instanceof CSSStyleSheet)) {
      throw adoptedSheetTypeError();
    }
  }
  for (let index = 0; index < next.length; index++) {
    checkAdoptedSheet(next[index] as CSSStyleSheet);
  }
  sheets.length = 0;
  for (let index = 0; index < next.length; index++) {
    defineAdoptedSheet(sheets, index, next[index] as CSSStyleSheet);
  }
  // Cached computed styles are keyed by the CSS version.
  bumpCssMutationVersion();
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
  if (rule instanceof CSSImportRule) {
    rule._detachImportedSheet();
  }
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

function parseMediaList(mediaText: string): string[] {
  return mediaText
    .split(",")
    .map((medium) => medium.trim())
    .filter(Boolean);
}

// normalizeStyleName's results for the names it has seen, bounded: scripts choose them.
const normalizedStyleNames = new Map<string, string>();

function normalizeStyleName(name: string): string {
  let normalized = normalizedStyleNames.get(name);
  if (normalized !== undefined) {
    return normalized;
  }
  const trimmed = name.trim();
  // Custom property names are case-sensitive and never camel-cased.
  normalized = trimmed.startsWith("--")
    ? trimmed
    : trimmed.replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`).toLowerCase();
  if (normalizedStyleNames.size >= 2048) {
    normalizedStyleNames.clear();
  }
  normalizedStyleNames.set(name, normalized);
  return normalized;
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

// Reads `length` only for index-like keys: every proxied property access
// comes through here, and computing `length` for names such as
// `getPropertyValue` made each declaration method call O(properties). Property names
// start with a letter, so most keys are ruled out by their first character.
function isStyleIndex(property: string, declaration: CSSStyleDeclaration): boolean {
  const first = property.charCodeAt(0);
  if (first < 48 || first > 57 || !/^(0|[1-9]\d*)$/.test(property)) {
    return false;
  }
  const index = Number(property);
  return Number.isSafeInteger(index) && index >= 0 && index < declaration.length;
}
