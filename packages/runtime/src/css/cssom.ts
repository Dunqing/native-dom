import { DOMException } from "../errors.js";
import type { Node } from "../index.js";
import { bumpCssMutationVersion, recordSelectorAttributeNames } from "./css-namespace.js";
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
  readonly #conditionText: string;

  constructor(type: number, conditionText: string, rules: CSSRule[] = []) {
    super(type, rules);
    this.#conditionText = conditionText.trim();
  }

  get conditionText(): string {
    return this.#conditionText;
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
        this.#media.splice(0, this.#media.length, ...parseMediaList(native.rulePrelude(path)));
        bumpCssMutationVersion();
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
    bumpCssMutationVersion();
  }

  get cssText(): string {
    return `${this.keyText} {${this.style.cssText ? ` ${this.style.cssText} ` : " "}}`;
  }
}

export class CSSKeyframesRule extends CSSRule {
  #name: string;
  readonly cssRules: CSSKeyframeRule[] = [];

  constructor(name = "", rules: CSSKeyframeRule[] = []) {
    super(CSSRule.KEYFRAMES_RULE);
    this.#name = name.trim();
    for (const rule of rules) {
      rule.parentRule = this;
      this.cssRules.push(rule);
    }
  }

  get name(): string {
    return this.#name;
  }

  set name(value: string) {
    const name = String(value);
    const native = this._styloSheet();
    if (native?.setKeyframesName(this._styloPath(), name)) {
      bumpCssMutationVersion();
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
