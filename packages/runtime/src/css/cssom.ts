import { DOMException } from "../errors.js";
import { HTMLStyleElement, type Node } from "../index.js";
import {
  bumpCssMutationVersion,
  noteCssomText,
  recordSelectorAttributeNames,
  sheetsParseMediaSettings
} from "./css-namespace.js";
import { CSSStyleDeclaration, throwStyloMutateError } from "./style-declaration.js";
import type { NativeDeclarations } from "./style-declaration.js";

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
  /** Sets the media list of the @media rule at `path`. */
  setMediaText(path: number[], text: string): boolean;
  setKeyframesName(path: number[], name: string): boolean;
  /** False when `text` doesn't parse as a keyframe selector list. */
  setKeyText(path: number[], text: string): boolean;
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
export type StyloRuleBlock = () => NativeDeclarations | null;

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

// Scripts can't construct the CSSOM's rules, lists and media lists ("Illegal
// constructor" in Chromium): only this module does, inside `internally`.
let constructingInternally = 0;

function internally<T>(make: () => T): T {
  constructingInternally++;
  try {
    return make();
  } finally {
    constructingInternally--;
  }
}

function checkConstructor(): void {
  if (constructingInternally === 0) {
    throw new TypeError("Illegal constructor");
  }
}

const charsetRule = /^\s*@charset\b/i;

/** WebIDL's `unsigned long` conversion of a rule index (1.7 is 1, "abc" is 0). */
function ruleIndex(index: unknown): number {
  return Number(index) >>> 0;
}

/** Throws the TypeError WebIDL throws when a required argument is missing. */
function requireArguments(count: number, needed: number, method: string, type: string): void {
  if (count < needed) {
    throw new TypeError(
      `Failed to execute '${method}' on '${type}': ${needed} argument${needed === 1 ? "" : "s"} required, but only ${count} present.`
    );
  }
}

/** A Stylo-backed rule's cssText, serialized by Stylo ("" once the rule is detached). */
function styloRuleCssText(rule: CSSRule): string {
  return rule._styloSheet()?.ruleCssText(rule._styloPath()) ?? "";
}

/** A grouping rule's child rules as cssText lines, each indented by two spaces. */
function childRuleLines(rules: readonly CSSRule[]): string {
  return rules.map((rule) => `  ${rule.cssText}`).join("\n");
}

/** The rules a CSSRuleList shows: a sheet's or a rule's child rules. */
interface RuleListSource {
  _ruleCount(): number;
  _ruleAt(index: number): CSSRule | null;
}

// The list's source, under a key scripts can't name: the list is used through a Proxy,
// which a private field can't see through.
const listSource = Symbol("source");

/** A canonical array index ("0", "17"), or -1 for any other property key. */
function arrayIndex(key: string | symbol): number {
  if (typeof key !== "string" || key === "" || key.length > 10) {
    return -1;
  }
  const index = Number(key);
  return index >>> 0 === index && index !== 0xffffffff && String(index) === key ? index : -1;
}

// The indexed properties of CSSRuleList and StyleSheetList, read through the list's
// `item()`: WebIDL's legacy platform object with an indexed getter.
const indexedListHandler: ProxyHandler<{ item(index: number): unknown; length: number }> = {
  get(target, key, receiver) {
    const index = arrayIndex(key);
    return index === -1 ? Reflect.get(target, key, receiver) : (target.item(index) ?? undefined);
  },
  has(target, key) {
    const index = arrayIndex(key);
    return index === -1 ? Reflect.has(target, key) : index < target.length;
  },
  getOwnPropertyDescriptor(target, key) {
    const index = arrayIndex(key);
    if (index === -1) {
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
    const value = target.item(index);
    return value === null
      ? undefined
      : { value, writable: false, enumerable: true, configurable: true };
  },
  ownKeys(target) {
    const keys: (string | symbol)[] = [];
    for (let index = 0, length = target.length; index < length; index++) {
      keys.push(String(index));
    }
    return [...keys, ...Reflect.ownKeys(target)];
  },
  set(target, key, value, receiver) {
    // Indexed properties have no setter: assigning one does nothing.
    return arrayIndex(key) === -1 ? Reflect.set(target, key, value, receiver) : false;
  },
  defineProperty(target, key, descriptor) {
    return arrayIndex(key) === -1 ? Reflect.defineProperty(target, key, descriptor) : false;
  },
  deleteProperty(target, key) {
    const index = arrayIndex(key);
    return index === -1 ? Reflect.deleteProperty(target, key) : index >= target.length;
  }
};

/**
 * CSSOM's CSSRuleList: a live view of a sheet's or a rule's child rules. A sheet makes
 * the object of a rule only when an index reaches it, so `sheet.cssRules.length` and
 * insertRule() cost no rule objects.
 */
export class CSSRuleList<T extends CSSRule = CSSRule> {
  declare [listSource]: RuleListSource;
  // Read through the Proxy (`indexedListHandler`).
  readonly [index: number]: T;
  declare [Symbol.iterator]: () => ArrayIterator<T>;

  constructor() {
    checkConstructor();
  }

  get length(): number {
    return this[listSource]._ruleCount();
  }

  item(index: number): T | null {
    requireArguments(arguments.length, 1, "item", "CSSRuleList");
    const normalizedIndex = ruleIndex(index);
    return normalizedIndex < this.length
      ? (this[listSource]._ruleAt(normalizedIndex) as T | null)
      : null;
  }

  get [Symbol.toStringTag](): string {
    return "CSSRuleList";
  }
}

Object.defineProperty(CSSRuleList.prototype, Symbol.iterator, {
  value: Array.prototype.values,
  writable: true,
  configurable: true
});

function createRuleList<T extends CSSRule>(source: RuleListSource): CSSRuleList<T> {
  const list = internally(() => new CSSRuleList<T>());
  Object.defineProperty(list, listSource, { value: source });
  return new Proxy(list, indexedListHandler) as CSSRuleList<T>;
}

/** A source over a rule's own array of child rules. */
function arrayRuleSource(rules: CSSRule[]): RuleListSource {
  return {
    _ruleCount: () => rules.length,
    _ruleAt: (index) => rules[index] ?? null
  };
}

/** CSSOM's StyleSheet, the base of CSSStyleSheet. */
export class StyleSheet {
  constructor() {
    if (new.target === StyleSheet) {
      throw new TypeError("Illegal constructor");
    }
  }

  get type(): string {
    return "text/css";
  }
}

/** CSSOM's StyleSheetList: a live view of a document's or shadow root's sheets. */
export class StyleSheetList {
  declare [listSource]: () => readonly CSSStyleSheet[];
  readonly [index: number]: CSSStyleSheet;
  declare [Symbol.iterator]: () => Generator<CSSStyleSheet>;

  constructor() {
    checkConstructor();
  }

  get length(): number {
    return this[listSource]().length;
  }

  item(index: number): CSSStyleSheet | null {
    requireArguments(arguments.length, 1, "item", "StyleSheetList");
    return this[listSource]()[ruleIndex(index)] ?? null;
  }

  get [Symbol.toStringTag](): string {
    return "StyleSheetList";
  }
}

Object.defineProperty(StyleSheetList.prototype, Symbol.iterator, {
  value: function* (this: StyleSheetList) {
    // One read of the sheets for the whole iteration.
    yield* this[listSource]();
  },
  writable: true,
  configurable: true
});

/** The `styleSheets` of a document or shadow root, which `sheets` reads. */
export function createStyleSheetList(sheets: () => readonly CSSStyleSheet[]): StyleSheetList {
  const list = internally(() => new StyleSheetList());
  Object.defineProperty(list, listSource, { value: sheets });
  return new Proxy(list, indexedListHandler) as StyleSheetList;
}

const ruleTypeConstants = {
  STYLE_RULE: 1,
  CHARSET_RULE: 2,
  IMPORT_RULE: 3,
  MEDIA_RULE: 4,
  FONT_FACE_RULE: 5,
  PAGE_RULE: 6,
  KEYFRAMES_RULE: 7,
  KEYFRAME_RULE: 8,
  MARGIN_RULE: 9,
  NAMESPACE_RULE: 10,
  COUNTER_STYLE_RULE: 11,
  SUPPORTS_RULE: 12,
  FONT_FEATURE_VALUES_RULE: 14
} as const;

export class CSSRule {
  // The type constants Chromium 158 has, on the interface and its prototype.
  static readonly STYLE_RULE = 1;
  static readonly CHARSET_RULE = 2;
  static readonly IMPORT_RULE = 3;
  static readonly MEDIA_RULE = 4;
  static readonly FONT_FACE_RULE = 5;
  static readonly PAGE_RULE = 6;
  static readonly KEYFRAMES_RULE = 7;
  static readonly KEYFRAME_RULE = 8;
  static readonly MARGIN_RULE = 9;
  static readonly NAMESPACE_RULE = 10;
  static readonly COUNTER_STYLE_RULE = 11;
  static readonly SUPPORTS_RULE = 12;
  static readonly FONT_FEATURE_VALUES_RULE = 14;

  readonly type: number;
  parentRule: CSSRule | null = null;
  parentStyleSheet: CSSStyleSheet | null = null;
  // Where the rule last was in its parent's rule list, checked before it is trusted.
  #indexHint = 0;

  constructor(type: number) {
    checkConstructor();
    this.type = type;
  }

  get cssText(): string {
    return "";
  }

  /** Internal: the rule objects of the child rules, made so far (a sheet's are sparse). */
  _childRules(): readonly (CSSRule | undefined)[] {
    return [];
  }

  /** Internal: records where the rule is in its parent's list. */
  _setIndexHint(index: number): void {
    this.#indexHint = index;
  }

  /** Internal: this rule's index path in its Stylo stylesheet (see NativeStyleSheet). */
  _styloPath(): number[] {
    const list = this.parentRule
      ? this.parentRule._childRules()
      : (this.parentStyleSheet?._childRules() ?? []);
    let index = this.#indexHint;
    if (list[index] !== this) {
      index = list.indexOf(this);
      this.#indexHint = index;
    }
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
    for (const child of this._childRules()) {
      child?._styloResolve();
    }
  }
}

for (const [name, value] of Object.entries(ruleTypeConstants)) {
  Object.defineProperty(CSSRule.prototype, name, { value, enumerable: true });
}

export class CSSGroupingRule extends CSSRule {
  /** Internal: the child rules' objects. */
  readonly _rules: CSSRule[] = [];
  #list: CSSRuleList | null = null;

  constructor(type: number, rules: CSSRule[] = []) {
    super(type);
    for (const rule of rules) {
      rule.parentRule = this;
      this._rules.push(rule);
    }
  }

  get cssRules(): CSSRuleList {
    return (this.#list ??= createRuleList(arrayRuleSource(this._rules)));
  }

  override _childRules(): readonly CSSRule[] {
    return this._rules;
  }

  deleteRule(index: number): void {
    requireArguments(arguments.length, 1, "deleteRule", this.constructor.name);
    const normalizedIndex = ruleIndex(index);
    const native = detachedRuleSheet(this);
    this._rules[normalizedIndex]?._styloResolve();
    throwStyloMutateError(native.deleteRule(this._styloPath(), normalizedIndex), "");
    this._rules.splice(normalizedIndex, 1);
    bumpCssMutationVersion(this.parentStyleSheet);
  }

  insertRule(ruleText: string, index?: number): number {
    requireArguments(arguments.length, 1, "insertRule", this.constructor.name);
    const native = detachedRuleSheet(this);
    const normalizedIndex = ruleIndex(index ?? 0);
    const path = this._styloPath();
    throwStyloMutateError(
      native.insertRule(path, normalizedIndex, String(ruleText)),
      String(ruleText)
    );
    const rule = buildStyloRule(this.parentStyleSheet!, this, [...path, normalizedIndex]);
    this._rules.splice(normalizedIndex, 0, rule);
    noteSheetText(this.parentStyleSheet, String(ruleText));
    bumpCssMutationVersion(this.parentStyleSheet);
    return normalizedIndex;
  }
}

export class CSSConditionRule extends CSSGroupingRule {
  readonly #conditionText: string;

  constructor(type: number, conditionText: string, rules: CSSRule[] = []) {
    super(type, rules);
    this.#conditionText = conditionText.trim();
  }

  get conditionText(): string {
    return this.#conditionText;
  }
}

/** A style rule, whose nested rules (CSS nesting) make it a grouping rule. */
export class CSSStyleRule extends CSSGroupingRule {
  #selectorText: string;
  readonly style: CSSStyleDeclaration;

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
    bumpCssMutationVersion(this.parentStyleSheet);
  }

  get cssText(): string {
    if (this._rules.length > 0) {
      return styloRuleCssText(this);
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
    checkConstructor();
    super();
    Object.setPrototypeOf(this, new.target.prototype);
    this.mediaText = mediaText;
  }

  get mediaText(): string {
    return this.join(", ");
  }

  set mediaText(value: string) {
    this.splice(0, this.length, ...commaList(String(value)));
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
  readonly #media: MediaList;

  constructor(conditionText: string, rules: CSSRule[] = []) {
    super(CSSRule.MEDIA_RULE, conditionText, rules);
    this.#media = new MediaList(conditionText.trim());
    // Edits reach the Stylo rule, and the list reads back as Stylo serializes it.
    mediaListChangeListeners.set(this.#media, () => {
      const native = this._styloSheet();
      if (native) {
        const path = this._styloPath();
        native.setMediaText(path, this.#media.mediaText);
        this.#media.splice(0, this.#media.length, ...commaList(native.rulePrelude(path)));
        bumpCssMutationVersion(this.parentStyleSheet);
      }
    });
  }

  get media(): MediaList {
    return this.#media;
  }

  set media(value: string) {
    this.#media.mediaText = String(value);
  }

  override get conditionText(): string {
    return this.#media.mediaText;
  }

  get cssText(): string {
    const inner = childRuleLines(this._rules);
    return `@media ${this.media.mediaText} {\n${inner}\n}`;
  }
}

export class CSSScopeRule extends CSSConditionRule {
  constructor(conditionText: string, rules: CSSRule[] = []) {
    super(0, conditionText, rules);
  }

  get cssText(): string {
    const inner = childRuleLines(this._rules);
    return `@scope ${this.conditionText} {\n${inner}\n}`;
  }
}

export class CSSSupportsRule extends CSSConditionRule {
  constructor(conditionText: string, rules: CSSRule[] = []) {
    super(CSSRule.SUPPORTS_RULE, conditionText, rules);
  }

  get cssText(): string {
    const inner = childRuleLines(this._rules);
    return `@supports ${this.conditionText} {\n${inner}\n}`;
  }
}

export class CSSContainerRule extends CSSConditionRule {
  constructor(conditionText: string, rules: CSSRule[] = []) {
    super(0, conditionText, rules);
  }

  get cssText(): string {
    const inner = childRuleLines(this._rules);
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
    return styloRuleCssText(this);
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

/** The descriptors of an at-rule's serialized block (`@property --x { a: b; ... }`). */
function ruleDescriptors(cssText: string): Map<string, string> {
  const descriptors = new Map<string, string>();
  const body = cssText.slice(cssText.indexOf("{") + 1, cssText.lastIndexOf("}"));
  let start = 0;
  let quote = "";
  for (let index = 0; index <= body.length; index++) {
    const character = body[index];
    if (quote) {
      if (character === "\\") {
        index++;
      } else if (character === quote) {
        quote = "";
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === ";" || index === body.length) {
      const declaration = body.slice(start, index);
      const colon = declaration.indexOf(":");
      if (colon !== -1) {
        descriptors.set(declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim());
      }
      start = index + 1;
    }
  }
  return descriptors;
}

/** The value of a serialized CSS string (`"<length>"`). */
function cssStringValue(text: string): string {
  const quoted = /^(["'])(.*)\1$/s.exec(text);
  return quoted ? quoted[2]!.replace(/\\(.)/gs, "$1") : text;
}

export class CSSPropertyRule extends CSSRule {
  readonly #cssText: string;

  constructor(cssText: string) {
    super(0);
    this.#cssText = cssText;
  }

  get cssText(): string {
    return this.#cssText;
  }

  get name(): string {
    return /^@property\s+(\S+)/.exec(this.#cssText)?.[1] ?? "";
  }

  get syntax(): string {
    return cssStringValue(ruleDescriptors(this.#cssText).get("syntax") ?? "");
  }

  get inherits(): boolean {
    return ruleDescriptors(this.#cssText).get("inherits") === "true";
  }

  get initialValue(): string | null {
    return ruleDescriptors(this.#cssText).get("initial-value") ?? null;
  }
}

export class CSSNamespaceRule extends CSSRule {
  readonly #cssText: string;

  constructor(cssText: string) {
    super(CSSRule.NAMESPACE_RULE);
    this.#cssText = cssText;
  }

  get cssText(): string {
    return this.#cssText;
  }

  get prefix(): string {
    return /^@namespace\s+(?!url\()([^\s"']+)\s/.exec(this.#cssText)?.[1] ?? "";
  }

  get namespaceURI(): string {
    const url = /url\((.*)\)\s*;?$/s.exec(this.#cssText)?.[1] ?? "";
    return cssStringValue(url.trim());
  }
}

/** A Stylo-backed grouping rule whose cssText comes from Stylo. */
class CSSStyloGroupingRule extends CSSGroupingRule {
  override get cssText(): string {
    return styloRuleCssText(this);
  }
}

export class CSSStartingStyleRule extends CSSStyloGroupingRule {
  constructor(rules: CSSRule[] = []) {
    super(0, rules);
  }
}

/**
 * Declarations that follow a nested rule in a style rule. Its style is a copy: Stylo's
 * deep clone of a shared sheet shares these blocks, so writes don't reach the cascade
 * (as a font-face rule's).
 */
export class CSSNestedDeclarations extends CSSRule {
  readonly style: CSSStyleDeclaration;

  constructor(styleText: string) {
    super(0);
    this.style = new CSSStyleDeclaration(styleText);
    this.style.parentRule = this;
  }

  get cssText(): string {
    return this.style.cssText;
  }
}

export class CSSImportRule extends CSSRule {
  readonly #href: string;
  readonly #layerName: string | null;
  readonly #supportsText: string | null;
  readonly #media: MediaList;
  // Whether the supports condition holds. Chromium exposes the sheet either way, but a
  // false condition leaves its rules out of the cascade.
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
        bumpCssMutationVersion(this.parentStyleSheet);
      }
    });
  }

  override get cssText(): string {
    return styloRuleCssText(this);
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
      const native = !parent
        ? null
        : this.#applies
          ? parent._styloNativeSheet().importSheet(this._styloPath())
          : inertImportSheet(this.href, parent);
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
  #keyText: string;
  readonly style: CSSStyleDeclaration;

  /** `native` reads the keyframe's block in its Stylo stylesheet. */
  constructor(keyText: string, native: StyloRuleBlock) {
    super(CSSRule.KEYFRAME_RULE);
    this.#keyText = keyText.trim();
    this.style = new CSSStyleDeclaration("", null, null, native);
    this.style.parentRule = this;
  }

  get keyText(): string {
    return this.#keyText;
  }

  set keyText(value: string) {
    const text = String(value);
    const native = this._styloSheet();
    if (!native) {
      this.#keyText = text.trim();
      return;
    }
    const path = this._styloPath();
    if (!native.setKeyText(path, text)) {
      throw new DOMException(
        `Failed to set the 'keyText' property on 'CSSKeyframeRule': The key '${text}' is invalid and cannot be parsed`,
        "SyntaxError"
      );
    }
    this.#keyText = native.rulePrelude(path);
    bumpCssMutationVersion(this.parentStyleSheet);
  }

  get cssText(): string {
    return `${this.keyText} {${this.style.cssText ? ` ${this.style.cssText} ` : " "}}`;
  }
}

export class CSSKeyframesRule extends CSSRule {
  #name: string;
  /** Internal: the keyframes' objects. */
  readonly _rules: CSSKeyframeRule[] = [];
  #list: CSSRuleList<CSSKeyframeRule> | null = null;

  constructor(name = "", rules: CSSKeyframeRule[] = []) {
    super(CSSRule.KEYFRAMES_RULE);
    this.#name = name.trim();
    for (const rule of rules) {
      rule.parentRule = this;
      this._rules.push(rule);
    }
  }

  get cssRules(): CSSRuleList<CSSKeyframeRule> {
    return (this.#list ??= createRuleList(arrayRuleSource(this._rules)));
  }

  get length(): number {
    return this._rules.length;
  }

  declare [Symbol.iterator]: () => ArrayIterator<CSSKeyframeRule>;

  override _childRules(): readonly CSSRule[] {
    return this._rules;
  }

  get name(): string {
    return this.#name;
  }

  set name(value: string) {
    const name = String(value);
    const native = this._styloSheet();
    if (native?.setKeyframesName(this._styloPath(), name)) {
      bumpCssMutationVersion(this.parentStyleSheet);
    }
    this.#name = name;
  }

  appendRule(ruleText: string): void {
    const native = detachedRuleSheet(this);
    const path = this._styloPath();
    if (!native.appendKeyframe(path, String(ruleText))) {
      // A keyframe that doesn't parse is ignored (css-animations-1, appendRule()).
      return;
    }
    const keyframe = buildStyloRule(this.parentStyleSheet!, this, [
      ...path,
      this._rules.length
    ]) as CSSKeyframeRule;
    this._rules.push(keyframe);
    bumpCssMutationVersion(this.parentStyleSheet);
  }

  deleteRule(key: string): void {
    const native = detachedRuleSheet(this);
    const path = this._styloPath();
    const index = native.findKeyframe(path, String(key));
    this._rules[index]?._styloResolve();
    if (index !== -1 && native.deleteKeyframe(path, index)) {
      this._rules.splice(index, 1);
      bumpCssMutationVersion(this.parentStyleSheet);
    }
  }

  findRule(key: string): CSSKeyframeRule | null {
    const native = this._styloSheet();
    if (native) {
      return this._rules[native.findKeyframe(this._styloPath(), String(key))] ?? null;
    }
    const normalizedKey = String(key).trim();
    return this._rules.find((rule) => rule.keyText === normalizedKey) ?? null;
  }

  get cssText(): string {
    const inner = childRuleLines(this._rules);
    // Chromium writes a space after the opening brace.
    return `@keyframes ${this.name} { \n${inner}\n}`;
  }
}

// WebIDL's @@iterator for an indexed getter and a length (Chromium 158: [...rule] lists
// the keyframes). The rule has no indexed properties here, so Array's values() runs over
// its keyframes instead, live as in Chromium.
Object.defineProperty(CSSKeyframesRule.prototype, Symbol.iterator, {
  configurable: true,
  writable: true,
  value: {
    values(this: CSSKeyframesRule): ArrayIterator<CSSKeyframeRule> {
      return this._rules.values();
    }
  }.values
});

/** Set while createOwnedStyleSheet() runs, so the sheet is not marked constructed. */
let creatingOwnedSheet = false;

/** Set while createImportedStyleSheet() runs: the native sheet the new sheet holds. */
let adoptedNativeSheet: NativeStyleSheet | null = null;

/**
 * The native sheet of an @import rule whose supports() condition is false: the imported
 * text in a sheet of its own, outside the cascade. Its own @import rules don't load.
 */
function inertImportSheet(href: string, parent: CSSStyleSheet): NativeStyleSheet | null {
  let root = parent;
  while (root.parentStyleSheet) {
    root = root.parentStyleSheet;
  }
  const url = resolveImportURL(href, parent);
  const css = url === null ? null : (importedSheetReader?.(url, root) ?? null);
  if (css === null) {
    return null;
  }
  const native = newNativeSheet();
  native.replace(css);
  return native;
}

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
  return resolveURL(href, sheetBaseURL(sheet));
}

/** `href` resolved against `base` (none: `href` must be absolute), or null if invalid. */
function resolveURL(href: string, base: string | null): string | null {
  try {
    return (base === null ? new URL(href) : new URL(href, base)).href;
  } catch {
    return null;
  }
}

// Imports nested deeper than this don't load.
const maxImportDepth = 16;

/** The import chain of a sheet at the top: its own URL (`base`), if it has one. */
function rootChain(base: string | null): readonly string[] {
  return base === null ? [] : [withoutFragment(base)];
}

/** `url` without its fragment, as Chromium compares the sheets of an import chain. */
function withoutFragment(url: string): string {
  const hash = url.indexOf("#");
  return hash === -1 ? url : url.slice(0, hash);
}

/** Loads the @import rules among the top-level rules of `native` (a sheet `text` set). */
function loadImports(
  root: CSSStyleSheet,
  native: NativeStyleSheet,
  text: string,
  base: string | null,
  depth: number,
  chain: readonly string[] = rootChain(base)
): void {
  if (importedSheetReader === null || depth >= maxImportDepth || !/@import/i.test(text)) {
    return;
  }
  const count = native.ruleCount([]);
  for (let index = 0; index < count; index++) {
    if (!loadImport(root, native, index, base, depth, chain)) {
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
  depth: number,
  chain: readonly string[] = rootChain(base)
): boolean {
  const info = native.importInfo([index]);
  if (info === null) {
    return false;
  }
  // A false supports() condition: the rules don't apply (the rule's styleSheet reads
  // them into a sheet of their own).
  if (info[4] !== "1") {
    return true;
  }
  const url = resolveURL(info[0] ?? "", base);
  // `chain` holds the URLs of the importing sheets, the root's base URL first. An @import of
  // one of them is a cycle, which Chromium 158 skips, leaving the rule without a sheet
  // (StyleRuleImport::RequestStyleSheet).
  if (url === null || chain.includes(withoutFragment(url))) {
    return true;
  }
  const css = importedSheetReader?.(url, root) ?? null;
  const imported = css === null ? null : native.importSheet([index]);
  if (css !== null && imported) {
    imported.replace(css);
    loadImports(root, imported, css, url, depth + 1, [...chain, withoutFragment(url)]);
  }
  return true;
}

/**
 * Notes rule text an edit adds to `sheet`: a style or link element's sheet applies to the
 * element's document, others (constructed or imported sheets) to any.
 */
function noteSheetText(sheet: CSSStyleSheet | null, text: string): void {
  const document = (sheet?.ownerNode as { ownerDocument?: unknown } | null | undefined)
    ?.ownerDocument as { _noteAnimationText?(text: string): void } | null | undefined;
  if (document?._noteAnimationText) {
    document._noteAnimationText(text);
  } else {
    noteCssomText(text);
  }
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

export class CSSStyleSheet extends StyleSheet implements RuleListSource {
  // The CSSOM rule objects made so far, by index (null until an index is read): the
  // engine cascades the native sheet, most sheets are never inspected through CSSOM, and
  // CSS-in-JS libraries read `cssRules.length` after each insertRule. A rule's object is
  // made when `cssRules[i]` first reaches it.
  #rules: (CSSRule | undefined)[] | null = null;
  #list: CSSRuleList | null = null;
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
  // The device settings the rules were parsed with (sheetsParseMediaSettings).
  #parsedMediaSettings = sheetsParseMediaSettings();

  constructor(options: CSSStyleSheetInit = {}) {
    super();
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
      bumpCssMutationVersion(this);
    }
  }

  get media(): MediaList {
    if (!this.#media) {
      this.#media = internally(() => new MediaList());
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
    if (this.#ownerNode instanceof HTMLStyleElement && !this.#ownerNode.isConnected) {
      this.#ownerNode = null;
    }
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
      bumpCssMutationVersion(this);
    }
  }

  get cssRules(): CSSRuleList {
    return (this.#list ??= createRuleList(this));
  }

  /** The number of top-level rules, without building their CSSOM objects. */
  #ruleCount(): number {
    return this.#rules?.length ?? this.#stylo.ruleCount([]);
  }

  /** Internal (CSSRuleList): the number of top-level rules. */
  _ruleCount(): number {
    return this.#ruleCount();
  }

  /** Internal (CSSRuleList): the object of the top-level rule at `index`, made on first use. */
  _ruleAt(index: number): CSSRule | null {
    const rules = (this.#rules ??= Array.from<CSSRule | undefined>({
      length: this.#stylo.ruleCount([])
    }));
    if (index >= rules.length) {
      return null;
    }
    let rule = rules[index];
    if (rule === undefined) {
      rule = buildStyloRule(this, null, [index]);
      rule._setIndexHint(index);
      rules[index] = rule;
    }
    return rule;
  }

  /** Internal: the top-level rule objects made so far. */
  _childRules(): readonly (CSSRule | undefined)[] {
    return this.#rules ?? [];
  }

  /** Internal: the Stylo stylesheet holding the rules. */
  _styloNativeSheet(): NativeStyleSheet {
    return this.#stylo;
  }

  insertRule(ruleText: string, index?: number): number {
    requireArguments(arguments.length, 1, "insertRule", "CSSStyleSheet");
    // Chromium inserts at the start when no index is given.
    const normalizedIndex = ruleIndex(index ?? 0);
    if (normalizedIndex > this.#ruleCount()) {
      throw new DOMException("The index provided is outside the rule list.", "IndexSizeError");
    }
    const text = String(ruleText);
    // An @charset rule isn't a rule CSSOM parses (css-syntax: only a sheet's first bytes).
    if (charsetRule.test(text)) {
      throw new DOMException(
        `Failed to execute 'insertRule' on 'CSSStyleSheet': Failed to parse the rule '${text}'.`,
        "SyntaxError"
      );
    }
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
    // The rule's object is made when an index reaches it.
    this.#rules?.splice(normalizedIndex, 0, undefined);
    noteSheetText(this, text);
    bumpCssMutationVersion(this);
    return normalizedIndex;
  }

  deleteRule(index: number): void {
    requireArguments(arguments.length, 1, "deleteRule", "CSSStyleSheet");
    const normalizedIndex = ruleIndex(index);
    this.#rules?.[normalizedIndex]?._styloResolve();
    throwStyloMutateError(this.#stylo.deleteRule([], normalizedIndex), "");
    const removed = this.#rules?.splice(normalizedIndex, 1)[0];
    if (removed) {
      detachRule(removed);
    }
    bumpCssMutationVersion(this);
  }

  // The legacy aliases Chromium keeps (CSSOM "Legacy CSSStyleSheet members").
  get rules(): CSSRuleList {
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

  /**
   * Internal: evaluates the media lists that name a device setting (prefers-reduced-motion
   * and the like) again when the settings changed since the rules were parsed: parsing
   * bakes them into the media queries. The lists are set again in place, from their own
   * text, so the rule objects scripts hold stay in the sheet and keep reaching the
   * engine, as in Chromium, where a media environment change re-evaluates the queries.
   */
  _applyMediaSettings(): void {
    const settings = sheetsParseMediaSettings();
    if (this.#parsedMediaSettings === settings) {
      return;
    }
    this.#parsedMediaSettings = settings;
    if (applySettingsMedia(this.#stylo, [], 0)) {
      bumpCssMutationVersion(this);
    }
  }

  #replaceRules(cssText: string): void {
    for (const rule of this.#rules ?? []) {
      if (rule) {
        detachRule(rule);
      }
    }
    this.#parsedMediaSettings = sheetsParseMediaSettings();
    this.#stylo.replace(cssText);
    if (!this.#constructed) {
      loadImports(this, this.#stylo, cssText, sheetBaseURL(this), 0);
    }
    // The rule objects record their selectors' attribute names, which decide what
    // attribute changes restyle; without them, the text does.
    recordSelectorAttributeNames(cssText);
    if (this.#constructed) {
      noteCssomText(cssText);
    }
    // The rule list (`cssRules`) keeps its identity, as in Chromium; the rule objects
    // are made again as indexes reach them.
    this.#rules = null;
    bumpCssMutationVersion(this);
  }
}

// The media features whose result follows the device settings (native-core's media.rs):
// "pointer" and "hover" also cover any-pointer and any-hover.
const settingsMediaFeature =
  /prefers-reduced-motion|prefers-color-scheme|forced-colors|pointer|hover/i;
// Rule kinds (NativeStyleSheet.ruleKind) whose child rules can hold @media rules.
const mediaParentKinds = new Set([
  "style",
  "media",
  "supports",
  "container",
  "scope",
  "layer-block",
  "starting-style",
  "document"
]);

/**
 * Sets the media lists that name a device setting under `path` in `native` again from
 * their text, so they match as the current settings say; imported sheets too. Returns
 * whether it set any.
 */
function applySettingsMedia(native: NativeStyleSheet, path: number[], depth: number): boolean {
  let changed = false;
  const count = native.ruleCount(path);
  for (let index = 0; index < count; index++) {
    const at = [...path, index];
    const kind = native.ruleKind(at);
    if (kind === "import") {
      const media = native.importInfo(at)?.[1] ?? "";
      if (settingsMediaFeature.test(media)) {
        changed = native.setImportMedia(at, media) || changed;
      }
      const imported = depth < maxImportDepth ? native.importSheet(at) : null;
      if (imported) {
        changed = applySettingsMedia(imported, [], depth + 1) || changed;
      }
      continue;
    }
    if (kind === "media") {
      const media = native.rulePrelude(at);
      if (settingsMediaFeature.test(media)) {
        changed = native.setMediaText(at, media) || changed;
      }
    }
    if (mediaParentKinds.has(kind)) {
      changed = applySettingsMedia(native, at, depth) || changed;
    }
  }
  return changed;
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
    return styloRuleCssText(this);
  }
}

const styloRuleTypes: Record<string, number> = {
  import: CSSRule.IMPORT_RULE,
  page: CSSRule.PAGE_RULE,
  margin: CSSRule.MARGIN_RULE,
  "counter-style": CSSRule.COUNTER_STYLE_RULE,
  "font-feature-values": CSSRule.FONT_FEATURE_VALUES_RULE
};

/** The CSSOM object for the rule at `path` in `sheet`'s Stylo stylesheet. */
function buildStyloRule(sheet: CSSStyleSheet, parent: CSSRule | null, path: number[]): CSSRule {
  return internally(() => makeStyloRule(sheet, parent, path));
}

function makeStyloRule(sheet: CSSStyleSheet, parent: CSSRule | null, path: number[]): CSSRule {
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
        styleRule._rules.push(...children());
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
        keyframes._rules.push(keyframe as CSSKeyframeRule);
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
      rule = new CSSLayerStatementRule(commaList(prelude));
      break;
    case "starting-style":
      rule = new CSSStartingStyleRule(children());
      break;
    case "document":
      rule = new CSSStyloGroupingRule(0, children());
      break;
    case "property":
      rule = new CSSPropertyRule(native.ruleCssText(path));
      break;
    case "namespace":
      rule = new CSSNamespaceRule(native.ruleCssText(path));
      break;
    case "nested-declarations":
      rule = new CSSNestedDeclarations(native.ruleCssText(path));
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
  const children = rule._childRules();
  for (let index = 0; index < children.length; index++) {
    const child = children[index]!;
    child.parentRule = rule;
    child._setIndexHint(index);
    setParentStyleSheet(child, sheet);
  }
}

// adoptedStyleSheets is an ObservableArray<CSSStyleSheet> (WebIDL), as in Chromium: the
// owner returns one array-like Proxy over its backing list, and assigning to it or
// changing it in place (push, splice, an index, length) checks each sheet and restyles.
// The traps follow WebIDL's observable array exotic object.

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
  bumpCssMutationVersion(list);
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
    bumpCssMutationVersion(list);
  }
  return true;
}

const adoptedSheetsHandler: ProxyHandler<CSSStyleSheet[]> = {
  set(list, key, value) {
    const index = arrayIndex(key);
    if (index !== -1) {
      return setAdoptedSheet(list, index, value);
    }
    if (key === "length") {
      return setAdoptedSheetsLength(list, value);
    }
    return Reflect.set(list, key, value);
  },
  defineProperty(list, key, descriptor) {
    const index = arrayIndex(key);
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
    const index = arrayIndex(key);
    if (index !== -1) {
      if (index !== list.length - 1) {
        return false;
      }
      list.length = index;
      bumpCssMutationVersion(list);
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
  bumpCssMutationVersion(sheets);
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
  for (const child of rule._childRules()) {
    if (child) {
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

/** A comma-separated list (a media list, layer names), trimmed and without empty items. */
function commaList(text: string): string[] {
  return text
    .split(",")
    .map((medium) => medium.trim())
    .filter(Boolean);
}
