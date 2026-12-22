import {
  FLAG_HAS_STYLE_ATTR,
  FLAG_MAY_AFFECT_ANIMATION,
  FLAG_MAY_AFFECT_BOX_MISC,
  FLAG_MAY_AFFECT_CONTAINING_BLOCK,
  FLAG_MAY_AFFECT_DIRECTION,
  FLAG_MAY_AFFECT_OPACITY,
  FLAG_MAY_AFFECT_OVERFLOW,
  FLAG_MAY_AFFECT_POINTER_EVENTS,
  FLAG_MAY_AFFECT_POSITION,
  FLAG_MAY_AFFECT_VISIBILITY,
  FLAG_NODE_TYPE_MASK,
  FLAG_UA_DISPLAY_BLOCK,
  FLAG_UA_DISPLAY_INLINE,
  FLAG_UA_DISPLAY_TABLE_PART,
  HTML_ELEMENT_MASK,
  LINK_PARENT,
  SHEET_CAP_MAY_ANIMATE,
  SHEET_CAP_MAY_BOX_MISC,
  SHEET_CAP_MAY_CONTAINING_BLOCK,
  SHEET_CAP_MAY_DIRECTION,
  SHEET_CAP_MAY_FLOAT,
  SHEET_CAP_MAY_HIDE,
  SHEET_CAP_MAY_OPACITY,
  SHEET_CAP_MAY_OVERFLOW,
  SHEET_CAP_MAY_POINTER_EVENTS,
  SHEET_CAP_MAY_POSITION,
  SHEET_CAP_SYNCED
} from "../tree-links.js";
import { getAttributeOf, hasAttributeOf } from "../attribute-access.js";
import { asciiLowercase } from "../element-names.js";
import { DOMException } from "../errors.js";
import {
  CSSStyleDeclaration,
  type NativeDeclarations,
  enableStyloDeclarations,
  internalDeclaration
} from "../css/style-declaration.js";
import {
  CSSStyleSheet,
  createOwnedStyleSheet,
  type NativeStyleSheet,
  enableStyloStyleSheets
} from "../css/cssom.js";
import {
  bumpCssMutationVersion,
  cssMutationVersion,
  cssomMayAnimate,
  enableStyloSupports,
  enablePresentationalHintAttributes,
  setCssMutationListener,
  setSheetsParseMediaSettings
} from "../css/css-namespace.js";
import { nativeCore } from "../native-binding.js";
import { assignedSlotFor, HTML_NAMESPACE } from "../dom/node-helpers.js";
import { elementShadowRootSymbol } from "../element-symbols.js";
import { happyDOMApiOf, CREATION_ORDER, NODE_ID } from "../internal-symbols.js";
import {
  controlStateFlags,
  enableStyloControlTracking,
  htmlElementState,
  styloDirtyControls
} from "../html-state.js";
import {
  Element,
  SVGElement,
  type Document,
  type HTMLElement,
  type HTMLSlotElement,
  type Node,
  type ShadowRoot
} from "../index.js";
import { AnimationEvent, TransitionEvent } from "../events/event-types.js";
import { setAnimationListenerHook, trustedEvent } from "../events/event.js";
import { type TypeTable, typeTableGet, typeTableWith } from "../type-table.js";
import {
  afterMicrotaskCheckpoint,
  hostQueueMicrotask,
  hostSetImmediate,
  hostSetTimeout,
  isFakeTimer
} from "../window/host-timers.js";
import {
  cssFrameSettledFinished,
  dispatchCssFinishEvents,
  forEachWebAnimationEffect,
  forEachWebAnimationEffectUpTo,
  hasWebAnimations,
  setCssAnimationHost,
  setScriptAnimationHost,
  syncCssAnimations,
  webAnimationsVersion,
  type Animation,
  type KeyframeEffect,
  type NativeCssAnimation
} from "../animations/animations.js";

/** A node's native id (the `_nativeId` getter without the getter call). */
export function nodeIdOf(node: object): number {
  return (node as unknown as { [NODE_ID]: number })[NODE_ID];
}

// Stylo (Servo's style engine, in native-core) computes the styles of elements in the
// document and its shadow trees.
export interface StyloBinding {
  // Queue sheets, then apply them to the document or a shadow root.
  styloQueueSheet(sheet: NativeStyleSheet): void;
  styloApplySheets(width: number, height: number, keep: number): void;
  styloApplyShadowSheets(rootId: number): void;
  // Which elements sheets come from (see `sheetOwnerChanges`).
  styloSheetOwnerAttributes(): number;
  styloSheetOwnerChanges(): number[];
  // `pseudo` names a pseudo-element of the element, as getComputedStyle's pseudoElt does.
  styloComputedValue(id: number, property: string, version: number, pseudo?: string): string | null;
  styloComputedAll(id: number, version: number, pseudo?: string): string[] | null;
  // An SVG length attribute's value (a CSS length, percentage, number or math function of
  // them) in CSS pixels, resolved against the element's computed style; percentages
  // against `basis`. Null when the element has no style or the text isn't a length.
  styloResolveLength(id: number, version: number, text: string, basis: number): number | null;
  // styloComputedValue for several properties, named with spaces between them: their
  // values in order, separated by NUL.
  styloComputedValues(
    id: number,
    properties: string,
    version: number,
    pseudo?: string
  ): string | null;
  // checkVisibility()'s style checks over the flat tree; flags: 1 display, 2 opacity,
  // 4 visibility.
  styloCheckVisibility(id: number, version: number, flags: number): boolean;
  // Whether the element's box contains absolute boxes without being positioned
  // (transforms, filters, containment), for offsetParent. Older bindings lack it.
  styloContainsAbsolutes?(id: number, version: number): boolean;
  // CSS animations and transitions: the timeline time, in milliseconds; a frame's
  // restyle that returns the events due in it as [type, element id, name, elapsed
  // seconds, pseudo, ...] (those its restyle found are due in the next frame, or go
  // when nothing observed this one), and whether it found any.
  styloSetAnimationTime(time: number, presented?: number): void;
  styloTickAnimations(observed: boolean): string[];
  styloHasNextFrameEvents(): boolean;
  styloAnimating(): boolean;
  styloNeedsAnimationTicks(): boolean;
  styloMayAnimate(): boolean;
  // The CSS animations and transitions of connected elements, after a restyle at the
  // set time: [kind, element id, pseudo, name, created, delay, duration, iterations,
  // direction, fill, state, paused time, transition id, ...], times in milliseconds.
  // Ended animations that don't fill forwards are listed only for the elements whose
  // ids are in `endedTargets`.
  styloCssAnimations(endedTargets: number[] | null): string[];
  // Of the listed CSS animations' runs (transition ids), the ones that are gone.
  styloGoneCssAnimationRuns(runs: number[]): number[];
  // finish() (`finish` true) or cancel() of one of them.
  styloControlCssAnimation(
    id: number,
    pseudo: string,
    transition: boolean,
    name: string,
    transitionId: number,
    finish: boolean
  ): boolean;
  // Script's timing of one of them: held at `local` at timeline time `at`, moving at `rate`.
  styloHoldCssAnimation(
    id: number,
    pseudo: string,
    transition: boolean,
    name: string,
    transitionId: number,
    local: number,
    at: number,
    rate: number
  ): boolean;
  // Web Animations effects: register one's easing, composite and keyframes ([offset,
  // easing, composite, declarations, ...]), then set those in effect as the first
  // `length` numbers of `effects`, [element id, effect id, directed progress, before flag,
  // pseudo-element code, ...] (0: unchanged, 1: changed, 2: an effect is not registered).
  styloSetWebEffect(id: number, easing: string, composite: string, keyframes: string[]): boolean;
  styloSetWebAnimations(effects: Float64Array, length: number): number;
  // The values effect `effect` gives element `id` after a flush, as declarations
  // (commitStyles()): null when the element has no style.
  styloWebEffectValues(id: number, effect: number, version: number): string | null;
}
// native-core's styloSerializeSvgLength (see serializeStyleLength).
let serializeSvgLength: (text: string) => string | null = () => null;

{
  const { StyloDeclarations, StyloStyleSheet, styloSupports, styloSerializeSvgLength } =
    nativeCore as unknown as {
      StyloDeclarations?: new () => NativeDeclarations;
      StyloStyleSheet?: new (css: string) => NativeStyleSheet;
      styloSupports?: (conditionOrProperty: string, value?: string) => boolean;
      styloSerializeSvgLength?: (text: string) => string | null;
    };
  if (!StyloDeclarations || !StyloStyleSheet || !styloSupports || !styloSerializeSvgLength) {
    throw new Error("@native-dom/native-core was built without the stylo feature");
  }
  // A changed value can change a text control's laid-out size (field-sizing: content),
  // which observers see once the change reaches the engine. Without a style or layout read
  // that would not happen before the next one, so flush in a microtask.
  enableStyloControlTracking(() => hostQueueMicrotask(flushStyloControls));
  enablePresentationalHintAttributes();
  enableStyloDeclarations(() => new StyloDeclarations());
  setScriptAnimationHost(scriptAnimationHost(() => new StyloDeclarations()));
  enableStyloStyleSheets(() => new StyloStyleSheet(""));
  enableStyloSupports(styloSupports);
  serializeSvgLength = styloSerializeSvgLength;
}

/**
 * An SVG length attribute's math function (`calc()`, `min()`, ...) as Stylo serializes the
 * specified value, simplified (`calc(10px + 5px)` as `calc(15px)`); null when `text` isn't a
 * length, percentage or number.
 */
export function serializeStyleLength(text: string): string | null {
  return serializeSvgLength(text);
}

/**
 * An SVG length attribute's value in CSS pixels, resolved by Stylo against the element's
 * computed style as getComputedStyle's lengths are (font-relative units against its font,
 * rem against the root's, viewport units against the viewport, calc()); percentages
 * against `basis`. Null when the element has no computed style (outside a document) or
 * `text` isn't a length.
 */
export function resolveStyleLength(element: Element, text: string, basis: number): number | null {
  const style = computedStyleFor(element);
  return style instanceof StyloComputedStyle
    ? style._styloNative.styloResolveLength(style._styloId, style._styloVersion, text, basis)
    : null;
}

/**
 * A window's device as its media queries see it, beyond the viewport: the device settings
 * that the media features Stylo's Servo build lacks follow (1 for
 * `prefers-reduced-motion: reduce`, 2 for `prefers-color-scheme: dark`, 4 for
 * `forced-colors: active`, as native-core takes them), plus 8 for the `print` media type.
 */
export function mediaDeviceOf(view: unknown): number {
  const device = happyDOMApiOf(view)?.settings?.device as
    | {
        prefersReducedMotion?: unknown;
        prefersColorScheme?: unknown;
        forcedColors?: unknown;
        mediaType?: unknown;
      }
    | undefined;
  if (!device) {
    return 0;
  }
  return (
    (deviceSettingIs(device.prefersReducedMotion, "reduce") ? 1 : 0) |
    (deviceSettingIs(device.prefersColorScheme, "dark") ? 2 : 0) |
    (deviceSettingIs(device.forcedColors, "active") ? 4 : 0) |
    (deviceSettingIs(device.mediaType, "print") ? 8 : 0)
  );
}

// Read on every style flush: only a value of the expected length is lowercased.
function deviceSettingIs(value: unknown, expected: string): boolean {
  return (
    value === expected ||
    (typeof value === "string" &&
      value.length === expected.length &&
      value.toLowerCase() === expected)
  );
}

/** Whether the media query list `text` matches a window with this viewport and device
 *  (`mediaDeviceOf`), as Stylo evaluates it for the window's sheets. */
export function styloMediaMatches(
  text: string,
  width: number,
  height: number,
  device: number
): boolean {
  return nativeCore.styloMediaMatches(text, width, height, (device & 8) !== 0, device & 7);
}

/** A media query list's text as Chromium serializes it. */
export function styloMediaText(text: string): string {
  return nativeCore.styloMediaText(text);
}

let styloMediaSettings = 0;

/** Tells native-core the window's device settings (`mediaDeviceOf`), which the media
 *  features Stylo's Servo build lacks follow: native-core rewrites those features when
 *  it parses a stylesheet, so the settings apply to the stylesheets parsed after they
 *  change. */
export function syncStyloMediaSettings(view: unknown): void {
  const settings = mediaDeviceOf(view) & 7;
  if (settings !== styloMediaSettings) {
    styloMediaSettings = settings;
    nativeCore.styloSetMediaSettings(settings);
    // Sheets parsed before take them when pushed again (styloBindingFor).
    setSheetsParseMediaSettings(settings);
    // Styles computed before, cached by the CSS version, are stale.
    bumpCssMutationVersion();
  }
}

/** Mirrors runtime-only form-control state into the store, for :placeholder-shown,
 *  :invalid, :indeterminate and friends, and for layout (a text control's value). */
export function flushStyloControls(): void {
  for (const element of styloDirtyControls) {
    const document = element.ownerDocument;
    if (!document?._ownsWrapper(element)) {
      continue;
    }
    const state = htmlElementState.get(element);
    const value = state?.files ? (state.files.length > 0 ? "file" : null) : (state?.value ?? null);
    const native = document._native as unknown as {
      setControlState?(id: number, value: string | null, flags: number): boolean;
    };
    if (native.setControlState?.(element._nativeId, value, controlStateFlags(state))) {
      document._bumpMutationVersion(true, false);
    }
  }
  styloDirtyControls.clear();
}
const styloPushedSheets = new WeakMap<
  object,
  { version: string; viewport: string; sheets: CSSStyleSheet[] }
>();
// Shadow roots by document, and the stylesheet key last pushed for each. Roots are held
// weakly, so a shadow host that is gone doesn't stay for its document's life; `attached`
// counts the roots ever noted, which tells the engine's inputs a root was added.
interface DocumentShadowRoots {
  roots: Set<WeakRef<ShadowRoot>>;
  attached: number;
}
const styloShadowRoots = new WeakMap<object, DocumentShadowRoots>();
// Per shadow root: its style and link elements, and the sheets last pushed with the CSS
// version and media settings they were read under.
const styloPushedShadowSheets = new WeakMap<
  ShadowRoot,
  { key: string; owners: Element[]; sheets: CSSStyleSheet[] }
>();

/**
 * Hands `sheets` to the engine. It keeps the first `keep` sheets it has (the caller
 * knows they are the same) and `apply(keep)` appends the queued rest.
 */
function pushSheetsTo(
  binding: StyloBinding,
  sheets: CSSStyleSheet[],
  keep: number,
  apply: (keep: number) => void
): void {
  for (const sheet of sheets.slice(keep)) {
    binding.styloQueueSheet(sheet._styloNativeSheet());
  }
  apply(keep);
}

/** Called when a shadow root is attached, so Stylo can cascade its stylesheets. */
export function noteShadowRootForStyle(root: ShadowRoot): void {
  const document = root.ownerDocument;
  if (!document) {
    return;
  }
  let shadowRoots = styloShadowRoots.get(document);
  if (!shadowRoots) {
    shadowRoots = { roots: new Set(), attached: 0 };
    styloShadowRoots.set(document, shadowRoots);
  }
  shadowRoots.roots.add(new WeakRef(root));
  shadowRoots.attached++;
}

/**
 * Registers `root`, whose host was just adopted into another document, with its new
 * document's style engine; the old document drops it at its next push.
 */
export function noteShadowRootAdopted(root: ShadowRoot): void {
  styloPushedShadowSheets.delete(root);
  noteShadowRootForStyle(root);
}

/** A Document or ShadowRoot: its adopted sheets, without the Proxy scripts see. */
interface AdoptedSheetsOwner {
  _adoptedSheets(): readonly CSSStyleSheet[];
}

/**
 * Pushes the sheets of the document's shadow roots that may have changed: with `all`,
 * every root's (the CSS version, the media or a sheet owner's attributes changed);
 * otherwise the roots never pushed and those whose sheet owners changed (`changedTrees`,
 * native ids). A root's style and link elements are kept until its owners change.
 */
function pushShadowSheets(
  binding: StyloBinding,
  document: object,
  view: MediaView | null,
  all: boolean,
  changedTrees: readonly number[]
): void {
  const shadowRoots = styloShadowRoots.get(document);
  if (!shadowRoots) {
    return;
  }
  if (changedTrees.length > 0) {
    // Forget the changed roots' elements first, so a push that throws can't leave one
    // with elements the store no longer reports as changed.
    const changed = new Set(changedTrees);
    for (const reference of shadowRoots.roots) {
      const root = reference.deref();
      if (root && changed.has(nodeIdOf(root))) {
        styloPushedShadowSheets.delete(root);
      }
    }
  }
  for (const reference of shadowRoots.roots) {
    const root = reference.deref();
    if (root === undefined || root.ownerDocument !== document) {
      // Collected, or adopted into another document with its host.
      shadowRoots.roots.delete(reference);
      continue;
    }
    const rootId = nodeIdOf(root);
    const pushed = styloPushedShadowSheets.get(root);
    const ownersChanged = pushed === undefined;
    if (!all && !ownersChanged) {
      continue;
    }
    const owners = ownersChanged ? [...root.querySelectorAll("style,link")] : pushed.owners;
    const candidates: CSSStyleSheet[] = [];
    for (const element of owners) {
      const sheet = styleSheetForElement(element);
      if (sheet) {
        candidates.push(sheet);
      }
    }
    const adopted = (root as unknown as AdoptedSheetsOwner)._adoptedSheets();
    const sheets = activeSheets(candidates, adopted, view, null);
    // Take the key after reading the sheets: reading a <style> element's sheet can
    // reparse it, which changes the CSS version. A changed text gives a new sheet.
    const key = `${cssMutationVersion()}:${styloMediaSettings}`;
    if (
      pushed?.key === key &&
      pushed.sheets.length === sheets.length &&
      pushed.sheets.every((sheet, index) => sheet === sheets[index])
    ) {
      pushed.owners = owners;
      continue;
    }
    // Sheets parsed under other device settings evaluate their media again, which
    // changes the CSS version: key the push after it.
    for (const sheet of sheets) {
      sheet._applyMediaSettings();
    }
    pushSheetsTo(binding, sheets, 0, () => binding.styloApplyShadowSheets(rootId));
    styloPushedShadowSheets.set(root, {
      key: `${cssMutationVersion()}:${styloMediaSettings}`,
      owners,
      sheets
    });
    bumpRenderInputs();
  }
}

// The window's own media evaluation, not the script-visible matchMedia (see Window).
type MediaView = { _mediaMatches(query: string): boolean };

/**
 * The window whose viewport and device settings a document's sheet media is evaluated
 * against, or null for a document without a browsing context, whose sheets all apply.
 * Not defaultView itself: the Vitest environments make that the global object, where
 * tests stub matchMedia.
 */
function mediaViewOf(document: Document): MediaView | null {
  return document.defaultView
    ? (document as unknown as { _associatedWindow: MediaView })._associatedWindow
    : null;
}

// Each document's preferred style sheet set name: as in Chromium, the title of the first
// titled sheet added to it, kept once set.
const preferredSheetSetNames = new WeakMap<object, string>();

/**
 * The sheets that apply, as Chromium activates them: enabled, matching their media
 * list, and, in a document (`preferredOf`), without a title or with the preferred one; a
 * shadow tree ignores titles. Adopted sheets have no title.
 */
function activeSheets(
  owned: readonly CSSStyleSheet[],
  adopted: readonly CSSStyleSheet[] | undefined,
  view: MediaView | null,
  preferredOf: object | null
): CSSStyleSheet[] {
  let preferred: string | null = null;
  if (preferredOf) {
    preferred = preferredSheetSetNames.get(preferredOf) ?? null;
    if (preferred === null) {
      // Sheets are read lazily, so the first added is the one whose owner was created
      // first, as its wrapper's creation order records.
      let first = Infinity;
      for (const sheet of owned) {
        const id =
          (sheet.ownerNode as unknown as { [CREATION_ORDER]?: number } | null)?.[CREATION_ORDER] ??
          Infinity;
        if (sheet.title !== null && !sheet._isAlternate() && (preferred === null || id < first)) {
          preferred = sheet.title;
          first = id;
        }
      }
      if (preferred !== null) {
        preferredSheetSetNames.set(preferredOf, preferred);
      }
    }
  }
  const sheets: CSSStyleSheet[] = [];
  for (const sheet of owned) {
    if (
      sheetApplies(sheet, view) &&
      // An alternate sheet starts disabled and applies once script enables it.
      (preferredOf === null ||
        sheet.title === null ||
        sheet.title === preferred ||
        sheet._isAlternate())
    ) {
      sheets.push(sheet);
    }
  }
  if (adopted) {
    for (let index = 0; index < adopted.length; index++) {
      const sheet = adopted[index];
      // A sheet may be adopted more than once. Stylo takes each sheet once, so keep its
      // last occurrence: every rule there outranks the same rule at an earlier one, so
      // the cascade is Chromium's, which applies every occurrence. (Cascade layer order
      // still follows the first, so this can differ for sheets declaring shared layers.)
      if (sheetApplies(sheet, view) && adopted.indexOf(sheet, index + 1) === -1) {
        sheets.push(sheet);
      }
    }
  }
  return sheets;
}

function sheetApplies(sheet: CSSStyleSheet, view: MediaView | null): boolean {
  if (sheet.disabled) {
    return false;
  }
  const media = sheet._mediaText();
  return media === "" || !view || view._mediaMatches(media);
}

/**
 * What the sheets last pushed for a document were read from. Until one of these changes,
 * the document and its shadow roots have the same sheets, so styloBindingFor skips
 * collecting them: sheet contents and whether a sheet applies (`disabled`, media, title)
 * change with the CSS version or a sheet owner's attributes, media queries with the
 * viewport, and owner elements and a <style>'s text only with the tree, which the store
 * then checks (`styloSheetOwnerChanges`), so other mutations collect nothing. Assigning or
 * changing an adoptedStyleSheets list also bumps the CSS version.
 */
interface StyloSheetInputs {
  binding: StyloBinding;
  mutationVersion: number;
  // The tree version and sheet-owner tree epoch the store last checked the sheet owners at.
  treeVersion: number;
  ownerTreeEpoch: number | undefined;
  ownerAttributes: number;
  cssVersion: number;
  // The viewport the sheets' media were evaluated at: its rounded size and the device
  // settings (styloMediaSettings), compared as numbers so a read builds no key string.
  width: number;
  height: number;
  mediaSettings: number;
  shadowRoots: number;
}

/** `a === b`, with NaN equal to itself, as the string keys these replaced compared. */
function sameNumber(a: number, b: number): boolean {
  return a === b || (a !== a && b !== b);
}

const styloSheetInputs = new WeakMap<object, StyloSheetInputs>();
const noTrees: readonly number[] = [];

// Advances whenever the engine is given something besides the document's tree that can
// change styles or layout: stylesheets, the animation timeline, Web Animations effects
// and scroll offsets. With the document's mutation version, it keys cached layout reads.
let renderInputs = 0;

export function bumpRenderInputs(): void {
  renderInputs++;
}

// Documents whose window closed (disposeDocumentRendering).
const renderingDisposed = new WeakSet<object>();

/**
 * Ends the rendering of `document`, whose window closed: as in Chromium, a document
 * without a browsing context is not rendered, so computed styles and geometry fall back
 * to what unrendered documents get. The native style and layout engines (most of a
 * document's native memory, more than its nodes) are dropped now instead of when V8
 * finalizes the document; the nodes stay, so scripts that run after the window closed
 * can still use the document.
 */
export function disposeDocumentRendering(document: Document): void {
  if (renderingDisposed.has(document)) {
    return;
  }
  renderingDisposed.add(document);
  styloSheetInputs.delete(document);
  styloPushedSheets.delete(document);
  // The memos are among the few strong references rendering keeps to a document.
  if (animationTimeMemo.document === document || engineMayAnimateMemo.document === document) {
    clearAnimationTimeMemo();
  }
  if (frameCheckAfterRead === document) {
    frameCheckAfterRead = null;
  }
  (document._native as unknown as { disposeRendering?(): void }).disposeRendering?.();
  // Cached boxes and styles were computed with the engines.
  bumpRenderInputs();
}

/** See `renderInputs`. */
export function renderInputsVersion(): number {
  return renderInputs;
}

class StyloComputedStyle extends CSSStyleDeclaration {
  _styloNative!: StyloBinding;
  _styloId!: number;
  _styloVersion!: number;
  // The values read so far (see type-table.ts: most elements' few reads fit a flat table).
  _styloValues!: TypeTable<string>;
  _styloAll!: string[] | null;
  _styloPseudo: string | undefined;
  // checkVisibility results by flags: bit `flags` says one is known, bit `8 + flags` is it.
  _styloVisibility!: number;
  // The last list _styloPrefetch read, whose values are all in _styloValues.
  _styloPrefetched!: string | null;

  _styloInit(
    native: StyloBinding,
    id: number,
    version: number,
    property: string,
    value: string,
    pseudo: string | undefined
  ): this {
    this._styloNative = native;
    this._styloId = id;
    this._styloVersion = version;
    this._styloPseudo = pseudo;
    if (Array.isArray(this._styloValues)) {
      this._styloValues.length = 2;
      this._styloValues[0] = property;
      this._styloValues[1] = value;
    } else {
      this._styloValues = [property, value];
    }
    this._styloAll = null;
    this._styloVisibility = 0;
    this._styloPrefetched = null;
    return this;
  }

  /**
   * Reads the values of `properties` (`list` is their names joined with spaces) that
   * aren't read yet in one native call, instead of one call each.
   */
  _styloPrefetch(list: string, properties: readonly string[]): void {
    if (this._styloPrefetched === list) {
      return;
    }
    this._styloPrefetched = list;
    let values = this._styloValues;
    let missing = false;
    for (let index = 0; index < properties.length; index++) {
      if (typeTableGet(values, properties[index]!) === undefined) {
        missing = true;
        break;
      }
    }
    if (!missing) {
      return;
    }
    const read = this._styloNative.styloComputedValues(
      this._styloId,
      list,
      this._styloVersion,
      this._styloPseudo
    );
    const parts = read === null ? null : read.split("\0");
    for (let index = 0; index < properties.length; index++) {
      values = typeTableWith(values, properties[index]!, parts?.[index] ?? "");
    }
    this._styloValues = values;
  }

  /** styloContainsAbsolutes (see StyloBinding), or undefined when the binding lacks it. */
  _styloContainsAbsolutes(): boolean | undefined {
    return this._styloNative.styloContainsAbsolutes?.(this._styloId, this._styloVersion);
  }

  /** checkVisibility()'s style checks (see StyloBinding), cached with these values. */
  _styloVisible(flags: number): boolean {
    const known = this._styloVisibility;
    if (known & (1 << flags)) {
      return (known & (1 << (8 + flags))) !== 0;
    }
    const visible = this._styloNative.styloCheckVisibility(
      this._styloId,
      this._styloVersion,
      flags
    );
    this._styloVisibility = known | (1 << flags) | (visible ? 1 << (8 + flags) : 0);
    return visible;
  }

  // getPropertyValue's steps for a CSS property name (see CSSStyleDeclaration).
  override _propertyValue(property: string): string {
    let value = typeTableGet(this._styloValues, property);
    if (value === undefined) {
      value =
        this._styloNative.styloComputedValue(
          this._styloId,
          property,
          this._styloVersion,
          this._styloPseudo
        ) ?? "";
      this._styloValues = typeTableWith(this._styloValues, property, value);
    }
    return value;
  }

  override getPropertyPriority(): string {
    return "";
  }

  _styloAllValues(): string[] {
    this._styloAll ??=
      this._styloNative.styloComputedAll(this._styloId, this._styloVersion, this._styloPseudo) ??
      [];
    return this._styloAll;
  }

  override get length(): number {
    return this._styloAllValues().length / 2;
  }

  override item(index: number): string {
    return this._styloAllValues()[index * 2] ?? "";
  }

  override get cssText(): string {
    return "";
  }
}

/**
 * The native binding with the document's style sheets pushed to Stylo, or null when
 * `element` is not connected. Shadow trees are styled too: each shadow root's sheets are
 * pushed along with the document's.
 */
export function styloBindingFor(element: Element, flushDirtyStyles = true): StyloBinding | null {
  const document = element.ownerDocument;
  if (!document || !element.isConnected) {
    return null;
  }
  if (flushDirtyStyles && document._hasDirtyStyles()) {
    document._flushDirtyStyles();
  }
  const binding = document._native as unknown as StyloBinding;
  // `:target` is an element state the sheets read.
  document._syncSelectorTargetForStyle();
  // The window's own viewport, not the script-visible innerWidth (see Window).
  const docWithWindow = document as unknown as {
    _withoutBrowsingContext?: boolean;
    _associatedWindow?: {
      _viewportWidth?: number;
      _viewportHeight?: number;
    };
  };
  const view = docWithWindow._withoutBrowsingContext
    ? null
    : (docWithWindow._associatedWindow ?? null);
  syncStyloMediaSettings(view);
  const width = view?._viewportWidth ?? 1024;
  const height = view?._viewportHeight ?? 768;
  const roundedWidth = Math.round(width);
  const roundedHeight = Math.round(height);
  const known = styloSheetInputs.get(document);
  const mutationVersion = document._mutationVersion();
  const attached = styloShadowRoots.get(document)?.attached ?? 0;
  // Whether every tree's sheets may have changed, not just those whose owners did.
  const all =
    known === undefined ||
    known.binding !== binding ||
    known.cssVersion !== cssMutationVersion() ||
    !sameNumber(known.width, roundedWidth) ||
    !sameNumber(known.height, roundedHeight) ||
    // A device settings change evaluates the sheets' media again (below).
    known.mediaSettings !== styloMediaSettings;
  if (!all && known.mutationVersion === mutationVersion && known.shadowRoots === attached) {
    syncWebAnimations(document, binding);
    return binding;
  }
  // A mutation: only one to a sheet owner or the tree can change the sheets.
  const treeVersion = document._treeVersion();
  const ownerTreeEpoch = document._links.sheetOwnerTreeEpoch();
  const ownerAttributes =
    document._links.sheetOwnerAttributes() ?? binding.styloSheetOwnerAttributes();
  const allTrees = all || known.ownerAttributes !== ownerAttributes;
  if (renderingDisposed.has(document)) {
    return null;
  }
  // The trees whose style and link elements (or a <style>'s text) changed. The store
  // compares with its last check, so check whenever a sheet-owner tree change occurred,
  // also when every tree is collected anyway.
  const ownersUnchanged =
    known?.binding === binding &&
    (known.treeVersion === treeVersion ||
      (ownerTreeEpoch !== undefined && known.ownerTreeEpoch === ownerTreeEpoch));
  const changedTrees =
    ownersUnchanged || document._links.hasSheetOwners() === false
      ? noTrees
      : binding.styloSheetOwnerChanges();
  if (!allTrees && changedTrees.length === 0 && known.shadowRoots === attached) {
    known.mutationVersion = mutationVersion;
    known.treeVersion = treeVersion;
    known.ownerTreeEpoch = ownerTreeEpoch;
    syncWebAnimations(document, binding);
    return binding;
  }
  const inputs: StyloSheetInputs = {
    binding,
    mutationVersion,
    treeVersion,
    ownerTreeEpoch,
    ownerAttributes,
    cssVersion: 0,
    width: roundedWidth,
    height: roundedHeight,
    mediaSettings: styloMediaSettings,
    shadowRoots: attached
  };
  const size = `${roundedWidth}x${roundedHeight}`;
  const viewport = styloMediaSettings === 0 ? size : `${size}:${styloMediaSettings}`;
  // The store reported these changes once: if a push below throws, the next read
  // collects every tree, and the changed roots' elements again.
  styloSheetInputs.delete(document);
  const mediaView = mediaViewOf(document);
  if (allTrees || changedTrees.includes(document._documentNodeId())) {
    pushDocumentSheets(binding, document, mediaView, viewport, size, width, height);
  }
  pushShadowSheets(binding, document, mediaView, allTrees, changedTrees);
  // Reading the sheets can reparse a <style> element's text, so take the versions after.
  inputs.mutationVersion = document._mutationVersion();
  inputs.cssVersion = cssMutationVersion();
  styloSheetInputs.set(document, inputs);
  syncWebAnimations(document, binding);
  return binding;
}

/** Pushes the document's own sheets (its style and link elements and adopted sheets). */
function pushDocumentSheets(
  binding: StyloBinding,
  document: Document,
  mediaView: MediaView | null,
  viewport: string,
  size: string,
  width: number,
  height: number
): void {
  // The sheets as the document owns them, not through `document.styleSheets`, which a
  // test can replace.
  const owned = document._ownedStyleSheets();
  const adopted = (document as unknown as AdoptedSheetsOwner)._adoptedSheets();
  const sheets = activeSheets(owned, adopted, mediaView, document);
  const sheetsKey = `${cssMutationVersion()}:${viewport}`;
  const pushed = styloPushedSheets.get(document);
  if (
    !pushed ||
    pushed.version !== sheetsKey ||
    pushed.sheets.length !== sheets.length ||
    pushed.sheets.some((sheet, index) => sheet !== sheets[index])
  ) {
    // The engine still has the sheets this document pushed for the same viewport (a
    // new viewport starts a new engine): only the ones after the common prefix go.
    // Sheets parsed under other device settings evaluate their media again in place
    // (the engine finds the kept ones changed), which changes the CSS version: key the
    // push after it.
    for (const sheet of sheets) {
      sheet._applyMediaSettings();
    }
    let keep = 0;
    if (pushed?.viewport === size) {
      while (
        keep < pushed.sheets.length &&
        keep < sheets.length &&
        pushed.sheets[keep] === sheets[keep]
      ) {
        keep++;
      }
    }
    pushSheetsTo(binding, sheets, keep, (kept) =>
      binding.styloApplySheets(Math.round(width), Math.round(height), kept)
    );
    styloPushedSheets.set(document, {
      version: `${cssMutationVersion()}:${viewport}`,
      viewport: size,
      sheets
    });
    bumpRenderInputs();
    // Text the hooks miss (a <style> inserted inside a subtree, parsed inline styles)
    // reaches the engine here. No style change comes with it: a frame is due only if
    // the flush after the push starts something (styloReadStartedAnimations).
    if (!document._mayAnimate && binding.styloMayAnimate()) {
      // A read that skipped the clock (styloAnimationTime) sets it before its restyle,
      // which may start transitions.
      setAnimationTime(document, binding, documentTime(document));
      trackAnimationDocument(document);
      document._mayAnimate = true;
      if (document._animationObserved || observedAnywhere) {
        frameCheckAfterRead = document;
      }
    }
  }
}

// Per document: the effects native-core has registered (id to native version, and the
// sync that last listed them), whether the last effects it was given were none, a
// version that changes with them, and what the last sync was keyed on: when none of
// those changed, the effects and their progress are the same and nothing is redone.
interface WebAnimationState {
  registered: Map<number, { version: number; listed: number }>;
  empty: boolean;
  version: number;
  syncs: number;
  buffer: Float64Array;
  memoAnimations: number;
  memoTree: number;
  memoTime: number;
  memoSheets: object | undefined;
}
const webAnimationState = new WeakMap<object, WebAnimationState>();

function createWebAnimationState(document: object): WebAnimationState {
  const state: WebAnimationState = {
    registered: new Map(),
    empty: true,
    version: 0,
    syncs: 0,
    buffer: new Float64Array(40),
    memoAnimations: -1,
    memoTree: -1,
    memoTime: Number.NaN,
    memoSheets: undefined
  };
  webAnimationState.set(document, state);
  return state;
}

/**
 * Gives native-core the Web Animations effects in effect at the animations' current
 * times, so computed styles and layout apply them. Returns a version that changes
 * whenever they change. With nothing changed since the last call (no animation or effect
 * changed, no tree change, the same timeline time, the same engine), it returns at once.
 */
function syncWebAnimations(document: Document, binding: StyloBinding): number {
  let state = webAnimationState.get(document);
  if (!state && !hasWebAnimations(document)) {
    return 0;
  }
  const animations = webAnimationsVersion();
  const tree = (document as unknown as { _treeVersion(): number })._treeVersion();
  const time = documentTime(document);
  const sheets = styloPushedSheets.get(document);
  if (
    state !== undefined &&
    state.memoAnimations === animations &&
    state.memoTree === tree &&
    state.memoTime === time &&
    state.memoSheets === sheets
  ) {
    return state.version;
  }
  state ??= createWebAnimationState(document);
  sendWebAnimations(state, binding, (visit) => forEachWebAnimationEffect(document, visit));
  state.memoAnimations = animations;
  state.memoTree = tree;
  state.memoTime = time;
  state.memoSheets = sheets;
  return state.version;
}

/** Registers the effects `list` visits that native-core lacks and sets them in effect. */
function sendWebAnimations(
  state: WebAnimationState,
  binding: StyloBinding,
  list: (visit: Parameters<typeof forEachWebAnimationEffect>[1]) => void
): void {
  for (let attempt = 0; attempt < 2; attempt++) {
    const sync = ++state.syncs;
    let length = 0;
    list((effect, target, pseudo, progress, before) => {
      const id = effect._nativeId;
      let registered = state.registered.get(id);
      if (registered === undefined || registered.version !== effect._nativeVersion) {
        if (
          !binding.styloSetWebEffect(
            id,
            effect._easing,
            effect.composite,
            effect._nativeKeyframes()
          )
        ) {
          return;
        }
        registered = { version: effect._nativeVersion, listed: sync };
        state.registered.set(id, registered);
      }
      registered.listed = sync;
      if (length + 5 > state.buffer.length) {
        const grown = new Float64Array(state.buffer.length * 2);
        grown.set(state.buffer);
        state.buffer = grown;
      }
      const buffer = state.buffer;
      buffer[length] = nodeIdOf(target);
      buffer[length + 1] = id;
      buffer[length + 2] = progress;
      buffer[length + 3] = before ? 1 : 0;
      buffer[length + 4] = pseudo;
      length += 5;
    });
    if (length === 0 && state.empty) {
      return;
    }
    const result = binding.styloSetWebAnimations(state.buffer, length);
    // native-core forgets the effects it is not given.
    for (const [id, registered] of state.registered) {
      if (registered.listed !== sync) {
        state.registered.delete(id);
      }
    }
    if (result === 2) {
      // A new engine (the viewport changed) has none of them.
      state.registered.clear();
      continue;
    }
    if (result === 1) {
      state.version++;
      bumpRenderInputs();
    }
    state.empty = length === 0;
    return;
  }
}

/**
 * Parses keyframe values and easings with Stylo, and commits animations' values to
 * inline styles (Animation.commitStyles()).
 */
function scriptAnimationHost(create: () => NativeDeclarations) {
  let scratch: NativeDeclarations | null = null;
  const declarations = (): NativeDeclarations => {
    scratch ??= create();
    scratch.setCssText("");
    return scratch;
  };
  return {
    property(property: string, value: string): { value: string; longhands: string[] } | null {
      const block = declarations();
      if (block.setProperty(property, value, false) < 0) {
        return null;
      }
      const longhands: string[] = [];
      for (let index = 0; index < block.length(); index++) {
        longhands.push(block.item(index));
      }
      return { value: block.getPropertyValue(property), longhands };
    },
    easing(text: string): string | null {
      // A single easing function: no list, CSS-wide keyword or var().
      if (
        /^\s*(initial|inherit|unset|revert|revert-layer|default)\s*$/i.test(text) ||
        /var\(/i.test(text) ||
        hasTopLevelComma(text)
      ) {
        return null;
      }
      const block = declarations();
      if (block.setProperty("animation-timing-function", text, false) < 0) {
        return null;
      }
      return block.getPropertyValue("animation-timing-function") || null;
    },
    commitStyles(animation: Animation, effect: KeyframeEffect, target: object): void {
      const element = target as Element;
      const binding = styloBindingFor(element);
      const document = element.ownerDocument as Document;
      // Base values, and whether it is rendered, follow the current :focus.
      document._syncSelectorFocusForStyle();
      if (!binding || !isRendered(element, binding)) {
        throw new DOMException("Target element is not rendered.", "InvalidStateError");
      }
      const state = webAnimationState.get(document) ?? createWebAnimationState(document);
      // The effect stack up to this animation, its own effect included even when it was
      // removed; the next sync gives native-core the whole stack again.
      sendWebAnimations(state, binding, (visit) =>
        forEachWebAnimationEffectUpTo(document, animation, visit)
      );
      state.memoAnimations = -1;
      state.version++;
      bumpRenderInputs();
      const css = binding.styloWebEffectValues(
        nodeIdOf(element),
        effect._nativeId,
        document._styleVersion()
      );
      // Properties the effect doesn't apply now (it isn't in effect) commit their base
      // values, the stack below it, as computed.
      const values = create();
      values.setCssText(css ?? "");
      const committed = new Set<string>();
      for (let index = 0; index < values.length(); index++) {
        committed.add(values.item(index));
      }
      const style = create();
      style.setCssText(element.getAttribute("style") ?? "");
      const id = nodeIdOf(element);
      // Chromium writes them in its own order: these are written by name, last first.
      const longhands = [...effect._longhands()].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
      for (const longhand of longhands) {
        const value = committed.has(longhand)
          ? values.getPropertyValue(longhand)
          : binding.styloComputedValue(id, longhand, document._styleVersion());
        if (value) {
          style.setProperty(longhand, value, false);
        }
      }
      element.setAttribute("style", style.cssText());
    }
  };
}

function hasTopLevelComma(text: string): boolean {
  let depth = 0;
  for (const char of text) {
    if (char === "(") {
      depth++;
    } else if (char === ")") {
      depth--;
    } else if (char === "," && depth === 0) {
      return true;
    }
  }
  return false;
}

// Displays whose boxes size containment has no effect on (CSS Containment 2): no principal
// box, a non-atomic inline box, a table or an internal table box.
export const uncontainedDisplays = new Set([
  "contents",
  "inline",
  "table",
  "inline-table",
  "table-row-group",
  "table-header-group",
  "table-footer-group",
  "table-row",
  "table-cell",
  "table-column-group",
  "table-column"
]);

/**
 * Whether `element` is being rendered, which Chromium checks as having a layout object: it
 * is in the flat tree (a shadow host's child only when slotted, closed shadow trees
 * included), has no `display: none` on it or a flat-tree ancestor, isn't `display:
 * contents` and has no `content-visibility: hidden` ancestor.
 */
function isRendered(element: Element, binding: StyloBinding): boolean {
  const version = (element.ownerDocument as Document)._styleVersion();
  const value = (node: Element, name: string) =>
    binding.styloComputedValue(nodeIdOf(node), name, version);
  for (let current: Element | null = element; current;) {
    const display = value(current, "display");
    if (display === null || display === "none" || (current === element && display === "contents")) {
      return false;
    }
    if (
      current !== element &&
      !uncontainedDisplays.has(display) &&
      value(current, "content-visibility") === "hidden"
    ) {
      return false;
    }
    const parent: Node | null = current.parentNode;
    if (parent?.nodeType === 11) {
      current = (parent as ShadowRoot).host;
    } else if (parent?.nodeType !== 1) {
      break;
    } else if ((parent as unknown as Record<symbol, unknown>)[elementShadowRootSymbol]) {
      // A shadow host's children are in the flat tree only through a slot.
      current = assignedSlotFor(current, false);
      if (!current) {
        return false;
      }
    } else if (
      (parent as Element).localName === "slot" &&
      (parent as Element).namespaceURI === HTML_NAMESPACE &&
      (parent as HTMLSlotElement).assignedNodes().length > 0
    ) {
      // A slot's fallback content is in the flat tree only while nothing is assigned.
      return false;
    } else {
      current = parent as unknown as Element;
    }
  }
  return true;
}

function styloComputedStyleFor(
  element: Element,
  version: number,
  pseudo: string | undefined,
  initialProperty: string,
  reuse: CSSStyleDeclaration | undefined
): CSSStyleDeclaration | null {
  const binding = styloBindingFor(element);
  if (!binding) {
    return null;
  }
  const id = nodeIdOf(element);
  // null for an element without a style or a pseudoElt that names no pseudo-element,
  // which get an empty declaration, as in Chromium.
  const value = binding.styloComputedValue(id, initialProperty, version, pseudo);
  if (value === null) {
    return null;
  }
  // The runtime's own: getComputedStyle hands out declarations that read this one.
  const target =
    reuse instanceof StyloComputedStyle
      ? reuse
      : internalDeclaration(() => new StyloComputedStyle());
  return target._styloInit(binding, id, version, initialProperty, value, pseudo);
}

// What an element without a computed style reads (see computedStyleFor).
let emptyComputedStyle: CSSStyleDeclaration | null = null;

/** A computed style and the inputs it was computed from. */
interface CachedComputedStyle {
  document: Document | null;
  treeVersion: number;
  animationTime: number;
  webAnimations: number;
  cssControls: number;
  cssVersion: number;
  documentVersion: number;
  rendered: boolean;
  style: CSSStyleDeclaration;
}

// Each element's computed style, and its pseudo-elements' keyed by pseudoElt. Entries are
// updated in place.
const computedStyleCache = new WeakMap<Element, CachedComputedStyle>();
const pseudoComputedStyleCache = new WeakMap<Element, Map<string, CachedComputedStyle>>();

/**
 * Returns the active author-sheet capability bitmask (`SHEET_CAP_*`), or `-1` when fast
 * paths cannot apply (disposed, shadow roots, Web Animations, or external buffers unavailable).
 * When a document has zero sheet owners and zero adoptedStyleSheets, returns `0` without
 * touching Stylo; otherwise syncs sheets via `styloBindingFor` (never flushing Stylo's tree)
 * and reads `STATUS_SHEET_CAPABILITIES`.
 */
function documentSheetCaps(element: Element): number {
  const document = element.ownerDocument;
  if (
    !document ||
    renderingDisposed.has(document) ||
    styloShadowRoots.has(document) ||
    hasWebAnimations(document)
  ) {
    return -1;
  }
  const hasOwners = document._links.hasSheetOwners();
  if (hasOwners === undefined) {
    return -1;
  }
  if (!hasOwners && document.adoptedStyleSheets.length === 0) {
    return 0;
  }
  const known = styloSheetInputs.get(document);
  if (
    known !== undefined &&
    known.shadowRoots === 0 &&
    known.binding === (document._native as unknown as StyloBinding) &&
    known.cssVersion === cssMutationVersion() &&
    known.ownerAttributes === document._links.sheetOwnerAttributes()
  ) {
    const ownerTreeEpoch = document._links.sheetOwnerTreeEpoch();
    if (
      known.treeVersion === document._treeVersion() ||
      (ownerTreeEpoch !== undefined && known.ownerTreeEpoch === ownerTreeEpoch)
    ) {
      const docWithWindow = document as unknown as {
        _withoutBrowsingContext?: boolean;
        _associatedWindow?: {
          _viewportWidth?: number;
          _viewportHeight?: number;
        };
      };
      const view = docWithWindow._withoutBrowsingContext
        ? null
        : (docWithWindow._associatedWindow ?? null);
      if (
        (mediaDeviceOf(view) & 7) === known.mediaSettings &&
        sameNumber(known.width, Math.round(view?._viewportWidth ?? 1024)) &&
        sameNumber(known.height, Math.round(view?._viewportHeight ?? 768))
      ) {
        const caps = document._links.sheetCapabilities();
        if (caps !== undefined && (caps & SHEET_CAP_SYNCED) !== 0) {
          return caps;
        }
      }
    }
  }
  if (!styloBindingFor(element, false)) {
    return -1;
  }
  const caps = document._links.sheetCapabilities();
  if (caps === undefined || (caps & SHEET_CAP_SYNCED) === 0) {
    return -1;
  }
  return caps;
}

/**
 * Walks the shared `LinkMirror` from `element` to `Document` and returns `true` when every
 * ancestor has `(flags & rejectMask) === 0`. Returns `null` to fall back to Stylo.
 */
function walkLinkFlagsToDocument(element: Element, rejectMask: number): boolean | null {
  const document = element.ownerDocument;
  if (!document) {
    return null;
  }
  const links = document._links;
  let cur: number | null | undefined = (element as unknown as { [NODE_ID]: number })[NODE_ID];
  while (cur !== 0) {
    const flags = links.flags(cur);
    if (flags === undefined) {
      return null;
    }
    if ((flags & FLAG_NODE_TYPE_MASK) === 9) {
      return true;
    }
    if ((flags & rejectMask) !== 0) {
      return null;
    }
    const parent = links.read(cur, LINK_PARENT);
    if (parent === undefined || parent === null) {
      return null;
    }
    cur = parent;
  }
  return null;
}

/**
 * Fast-path visibility check when no active author sheet can hide/collapse elements:
 * walks the shared `LinkMirror` to `Document` and returns `true` when no node on the chain
 * can hide/collapse the element under UA CSS or inline `style`/`hidden`/`popover` attributes.
 * Returns `null` whenever Stylo must answer.
 */
export function sheetlessIsRendered(element: Element): boolean | null {
  const caps = documentSheetCaps(element);
  if (caps < 0 || (caps & (SHEET_CAP_MAY_HIDE | SHEET_CAP_MAY_ANIMATE)) !== 0) {
    return null;
  }
  return walkLinkFlagsToDocument(element, FLAG_MAY_AFFECT_VISIBILITY | FLAG_MAY_AFFECT_ANIMATION);
}

/**
 * Fast-path `Element.prototype.checkVisibility()` in non-layout mode: returns `true` when
 * no active author sheet and no node on the ancestor chain to `Document` can hide, collapse,
 * skip contents of, or (when `checkOpacity` is set) zero-opacity `element`. Returns `null`
 * whenever Stylo must answer.
 */
export function sheetlessCheckVisibility(element: Element, checkOpacity: boolean): boolean | null {
  const caps = documentSheetCaps(element);
  const capMask = checkOpacity
    ? SHEET_CAP_MAY_HIDE | SHEET_CAP_MAY_OPACITY | SHEET_CAP_MAY_ANIMATE
    : SHEET_CAP_MAY_HIDE | SHEET_CAP_MAY_ANIMATE;
  if (caps < 0 || (caps & capMask) !== 0) {
    return null;
  }
  const flagMask = checkOpacity
    ? FLAG_MAY_AFFECT_VISIBILITY | FLAG_MAY_AFFECT_OPACITY | FLAG_MAY_AFFECT_ANIMATION
    : FLAG_MAY_AFFECT_VISIBILITY | FLAG_MAY_AFFECT_ANIMATION;
  return walkLinkFlagsToDocument(element, flagMask);
}

function sheetlessLocalValue(
  element: Element,
  sheetMask: number,
  nodeMask: number,
  value: string
): string | null {
  const document = element.ownerDocument;
  if (!document) return null;
  const caps = documentSheetCaps(element);
  if (caps < 0 || (caps & (sheetMask | SHEET_CAP_MAY_ANIMATE)) !== 0) return null;
  const flags = document._links.flags((element as unknown as { [NODE_ID]: number })[NODE_ID]);
  if (flags === undefined || (flags & (nodeMask | FLAG_MAY_AFFECT_ANIMATION)) !== 0) return null;
  return element.isConnected ? value : null;
}

/**
 * `inline-block` for the HTML form controls whose UA display it is (ua.css), or null. A
 * hidden input is `display: none` there, which Stylo answers.
 */
function uaInlineBlock(element: Element): string | null {
  const name = element.localName;
  if (name === "button" || name === "select" || name === "textarea") {
    return "inline-block";
  }
  if (name !== "input") {
    return null;
  }
  const type = getAttributeOf(element, "type");
  if (type === null) {
    return "inline-block";
  }
  if (type.length === 6 && asciiLowercase(type) === "hidden") {
    return null;
  }
  // `align` floats an image button (a presentational hint), which blockifies it.
  return type.length === 5 && asciiLowercase(type) === "image" && hasAttributeOf(element, "align")
    ? null
    : "inline-block";
}

/** The UA display of each HTML table part (`FLAG_UA_DISPLAY_TABLE_PART`). */
const tablePartDisplays = new Map([
  ["table", "table"],
  ["caption", "table-caption"],
  ["colgroup", "table-column-group"],
  ["col", "table-column"],
  ["thead", "table-header-group"],
  ["tbody", "table-row-group"],
  ["tfoot", "table-footer-group"],
  ["tr", "table-row"],
  ["td", "table-cell"],
  ["th", "table-cell"]
]);

/**
 * Fast-path computed values when active author sheets cannot touch the queried property
 * family (animation/transition, visibility, pointer-events). Returns `null` to fall back.
 */
export function sheetlessComputedValue(element: Element, property: string): string | null {
  if (property === "display") {
    const document = element.ownerDocument;
    if (!document) {
      return null;
    }
    const caps = documentSheetCaps(element);
    if (caps < 0 || (caps & (SHEET_CAP_MAY_HIDE | SHEET_CAP_MAY_ANIMATE)) !== 0) {
      return null;
    }
    const links = document._links;
    const id = (element as unknown as { [NODE_ID]: number })[NODE_ID];
    const flags = links.flags(id);
    if (flags === undefined) {
      return null;
    }
    // Block-level UA displays, which blockification (a flex or grid parent, a float, an
    // absolute position) leaves as they are. Role queries read every `li`'s display.
    const blockLevel =
      (flags & (FLAG_UA_DISPLAY_BLOCK | FLAG_MAY_AFFECT_VISIBILITY | FLAG_MAY_AFFECT_ANIMATION)) ===
      FLAG_UA_DISPLAY_BLOCK
        ? "block"
        : (flags & (HTML_ELEMENT_MASK | FLAG_MAY_AFFECT_VISIBILITY | FLAG_MAY_AFFECT_ANIMATION)) ===
              1 && element.localName === "li"
          ? "list-item"
          : null;
    if (blockLevel !== null) {
      const parent = links.read(id, LINK_PARENT);
      if (parent === undefined || parent === null) {
        return null;
      }
      const parentFlags = links.flags(parent);
      if (parentFlags === undefined || (parentFlags & FLAG_MAY_AFFECT_VISIBILITY) !== 0) {
        return null;
      }
      return element.isConnected ? blockLevel : null;
    }
    // Inline-level and table-part UA displays (no inline style, no hidden/popover) stay as
    // they are when no author sheet sets display/position/float/animation and the parent's
    // UA display is block, inline or a table part. The UA sheet makes no element flex or
    // grid, and its one `display: contents` (slot) may hide, so such a parent doesn't
    // blockify its children. Role queries read the display of every control in a table cell
    // or a label, and of the table parts above it.
    if (
      (caps & (SHEET_CAP_MAY_POSITION | SHEET_CAP_MAY_FLOAT)) === 0 &&
      (flags &
        (FLAG_MAY_AFFECT_VISIBILITY |
          FLAG_MAY_AFFECT_POSITION |
          FLAG_MAY_AFFECT_ANIMATION |
          FLAG_HAS_STYLE_ATTR)) ===
        0
    ) {
      const uaDisplay =
        (flags & FLAG_UA_DISPLAY_INLINE) !== 0
          ? "inline"
          : (flags & FLAG_UA_DISPLAY_TABLE_PART) !== 0
            ? (tablePartDisplays.get(element.localName) ?? null)
            : (flags & HTML_ELEMENT_MASK) === 1
              ? uaInlineBlock(element)
              : null;
      if (uaDisplay === null) {
        return null;
      }
      const parent = links.read(id, LINK_PARENT);
      if (parent === undefined || parent === null) {
        return null;
      }
      const parentFlags = links.flags(parent);
      if (
        parentFlags === undefined ||
        (parentFlags & (FLAG_MAY_AFFECT_VISIBILITY | FLAG_MAY_AFFECT_ANIMATION)) !== 0 ||
        (parentFlags &
          (FLAG_UA_DISPLAY_BLOCK | FLAG_UA_DISPLAY_INLINE | FLAG_UA_DISPLAY_TABLE_PART)) ===
          0
      ) {
        return null;
      }
      return element.isConnected ? uaDisplay : null;
    }
    return null;
  }
  if (property === "content-visibility") {
    return sheetlessLocalValue(element, SHEET_CAP_MAY_HIDE, FLAG_MAY_AFFECT_VISIBILITY, "visible");
  }
  if (property === "z-index" || property === "scrollbar-gutter") {
    return sheetlessLocalValue(element, SHEET_CAP_MAY_BOX_MISC, FLAG_MAY_AFFECT_BOX_MISC, "auto");
  }
  if (property === "margin-left" || property === "margin-right") {
    if (element.localName !== "body") {
      return null;
    }
    return sheetlessLocalValue(element, SHEET_CAP_MAY_BOX_MISC, FLAG_MAY_AFFECT_BOX_MISC, "8px");
  }
  if (
    property === "padding-top" ||
    property === "padding-bottom" ||
    property === "padding-left" ||
    property === "padding-right" ||
    property === "padding-block-start" ||
    property === "padding-block-end" ||
    property === "padding-inline-start" ||
    property === "padding-inline-end" ||
    property === "border-top-width" ||
    property === "border-bottom-width" ||
    property === "border-left-width" ||
    property === "border-right-width"
  ) {
    return sheetlessLocalValue(element, SHEET_CAP_MAY_BOX_MISC, FLAG_MAY_AFFECT_BOX_MISC, "0px");
  }
  if (property === "opacity") {
    return sheetlessLocalValue(element, SHEET_CAP_MAY_OPACITY, FLAG_MAY_AFFECT_OPACITY, "1");
  }
  if (property === "overflow" || property === "overflow-x" || property === "overflow-y") {
    return sheetlessLocalValue(
      element,
      SHEET_CAP_MAY_OVERFLOW,
      FLAG_MAY_AFFECT_OVERFLOW,
      "visible"
    );
  }
  if (property === "pointer-events") {
    const document = element.ownerDocument;
    if (!document || (mediaDeviceOf(document.defaultView) & 8) !== 0) {
      return null;
    }
    const caps = documentSheetCaps(element);
    if (caps < 0 || (caps & (SHEET_CAP_MAY_POINTER_EVENTS | SHEET_CAP_MAY_ANIMATE)) !== 0) {
      return null;
    }
    return walkLinkFlagsToDocument(
      element,
      FLAG_MAY_AFFECT_POINTER_EVENTS | FLAG_MAY_AFFECT_ANIMATION
    ) === true
      ? "auto"
      : null;
  }
  if (property === "direction") {
    const caps = documentSheetCaps(element);
    if (caps < 0 || (caps & (SHEET_CAP_MAY_DIRECTION | SHEET_CAP_MAY_ANIMATE)) !== 0) {
      return null;
    }
    return walkLinkFlagsToDocument(
      element,
      FLAG_MAY_AFFECT_DIRECTION | FLAG_MAY_AFFECT_ANIMATION
    ) === true
      ? "ltr"
      : null;
  }
  if (property === "position") {
    return sheetlessLocalValue(element, SHEET_CAP_MAY_POSITION, FLAG_MAY_AFFECT_POSITION, "static");
  }
  if (
    property === "transform" ||
    property === "translate" ||
    property === "scale" ||
    property === "rotate" ||
    property === "perspective" ||
    property === "filter" ||
    property === "backdrop-filter" ||
    property === "contain" ||
    property === "will-change"
  ) {
    return sheetlessLocalValue(
      element,
      SHEET_CAP_MAY_CONTAINING_BLOCK,
      FLAG_MAY_AFFECT_CONTAINING_BLOCK,
      property === "will-change" ? "auto" : "none"
    );
  }
  if (property === "animation-name") {
    return sheetlessLocalValue(element, 0, 0, "none");
  }
  if (
    property === "animation-duration" ||
    property === "animation-delay" ||
    property === "transition-duration" ||
    property === "transition-delay"
  ) {
    return sheetlessLocalValue(element, 0, 0, "0s");
  }
  if (property === "visibility") {
    return sheetlessIsRendered(element) === true ? "visible" : null;
  }
  return null;
}

/**
 * checkVisibility()'s style checks in one native call (flags as StyloBinding's
 * styloCheckVisibility), given the element's computed style; null when it has no Stylo
 * style, and the caller checks the values itself.
 */
export function styloCheckVisibility(style: CSSStyleDeclaration, flags: number): boolean | null {
  return style instanceof StyloComputedStyle ? style._styloVisible(flags) : null;
}

export function elementDisplay(element: Element): string {
  if (hasAttributeOf(element, "hidden")) {
    return "none";
  }
  return computedStyleFor(element).display;
}

/** getComputedStyle(element, pseudo): `pseudo` is the pseudoElt argument, if any. */
export function computedStyleFor(
  element: Element,
  pseudo?: string,
  initialProperty = "display"
): CSSStyleDeclaration {
  if (styloDirtyControls.size > 0) {
    flushStyloControls();
  }
  // Elements in the document or a shadow tree keep their styles across
  // attribute changes that no selector or UA rule reads. Detached trees skip
  // those version bumps, so their styles follow every mutation instead.
  const document = element.ownerDocument;
  document?._syncSelectorFocusForStyle();
  // An empty pseudoElt means the element itself.
  const pseudoKey = pseudo || "";
  const cached =
    pseudoKey === ""
      ? computedStyleCache.get(element)
      : pseudoComputedStyleCache.get(element)?.get(pseudoKey);
  // Whether the element is rendered changes only with the tree, so an entry from the same
  // tree version answers it without asking native-core.
  const treeVersion = document ? document._treeVersion() : -1;
  const rendered =
    cached !== undefined && cached.document === document && cached.treeVersion === treeVersion
      ? cached.rendered
      : document
        ? document._isRenderedForStyle(element)
        : false;
  const documentVersion = !document
    ? -1
    : rendered
      ? document._styleVersion()
      : document._mutationVersion();
  if (rendered && document) {
    // A device settings change (prefers-reduced-motion and the like) advances the CSS
    // version, which the cached styles were computed with.
    syncStyloMediaSettings(document.defaultView);
  }
  const cssVersion = cssMutationVersion();
  // While CSS animations or transitions run, styles also follow the timeline.
  const animationTime = rendered && document ? styloAnimationTime(document) : 0;
  // And Web Animations effects follow their animations' times.
  const webAnimations =
    rendered && document
      ? syncWebAnimations(document, document._native as unknown as StyloBinding)
      : 0;
  if (
    cached?.documentVersion === documentVersion &&
    cached.cssVersion === cssVersion &&
    cached.rendered === rendered &&
    cached.animationTime === animationTime &&
    cached.webAnimations === webAnimations &&
    cached.cssControls === cssAnimationControls
  ) {
    return cached.style;
  }

  // Like Chromium, an element outside a document or shadow tree has no computed style.
  const style =
    (rendered &&
      styloComputedStyleFor(
        element,
        documentVersion,
        pseudoKey || undefined,
        initialProperty,
        cached?.style
      )) ||
    (emptyComputedStyle ??= internalDeclaration(() => new CSSStyleDeclaration()));
  if (rendered && document && !document._mayAnimate) {
    noteEngineMayAnimate(document);
  }
  if (frameCheckAfterRead !== null && frameCheckAfterRead === document) {
    styloReadStartedAnimations(document);
  }
  if (hostFrames.size !== 0 && document && hostFrames.has(document)) {
    styloReadStartedFrames(document);
  }
  if (cached) {
    cached.document = document;
    cached.treeVersion = treeVersion;
    cached.animationTime = animationTime;
    cached.cssVersion = cssVersion;
    cached.documentVersion = documentVersion;
    cached.rendered = rendered;
    cached.style = style;
    cached.webAnimations = webAnimations;
    cached.cssControls = cssAnimationControls;
    return style;
  }
  const entry: CachedComputedStyle = {
    document,
    treeVersion,
    animationTime,
    cssVersion,
    documentVersion,
    rendered,
    style,
    webAnimations,
    cssControls: cssAnimationControls
  };
  if (pseudoKey === "") {
    computedStyleCache.set(element, entry);
  } else {
    let pseudoStyles = pseudoComputedStyleCache.get(element);
    if (!pseudoStyles) {
      pseudoStyles = new Map();
      pseudoComputedStyleCache.set(element, pseudoStyles);
    }
    pseudoStyles.set(pseudoKey, entry);
  }
  return style;
}

/**
 * Moves the document's Stylo animation timeline to now, so a style change starts its
 * transitions now and running ones apply their current values. Returns the time while
 * animations or transitions run (which then key cached styles), else a value that
 * changes with each animation frame (which can end them without a mutation).
 */
function styloAnimationTime(document: Document): number {
  const binding = document._native as unknown as StyloBinding;
  if (
    !document._mayAnimate &&
    !cssomMayAnimate() &&
    (document._links.mayAnimate() === false || engineStill(document))
  ) {
    // Nothing can animate, so the engine's time changes no style: skip the clock. A change
    // that could start something gives the next read new inputs, which sets the clock.
    const time = -document._animationEpoch;
    if (lastAnimationTime.get(document) !== time) {
      lastAnimationTime.set(document, time);
      bumpRenderInputs();
    }
    return time;
  }
  const now = documentTime(document);
  // Asked again at the same time with nothing changed since, the engine's time is
  // already `now`. A restyle since may have started a transition the memo doesn't know
  // of, but its styles are still those at `now`, which are what is cached; the first read
  // at a later time asks the engine again.
  const memo = animationTimeMemo;
  if (
    memo.document === document &&
    memo.now === now &&
    memo.styleVersion === document._styleVersion() &&
    memo.cssVersion === cssMutationVersion() &&
    memo.renderInputs === renderInputs
  ) {
    return memo.time;
  }
  setAnimationTime(document, binding, now);
  const time = binding.styloAnimating() ? now : -document._animationEpoch;
  if (lastAnimationTime.get(document) !== time) {
    lastAnimationTime.set(document, time);
    bumpRenderInputs();
  }
  memo.document = document;
  memo.now = now;
  memo.styleVersion = document._styleVersion();
  memo.cssVersion = cssMutationVersion();
  memo.renderInputs = renderInputs;
  memo.time = time;
  return time;
}

/**
 * Before a layout read flushes styles (layout.ts): when the document's CSS may animate
 * and its styles changed since a layout read last set the Stylo animation clock, sets the
 * clock to now, so the transitions and animations the flush starts start now, as those a
 * computed-style read starts do (styloAnimationTime). Otherwise they started at the
 * clock's last time and `getAnimations()` could drop them as finished while they run
 * (t232 cause A). With styles unchanged, a flush starts nothing, and the read samples
 * running animations now through styloAnimationTime, as a computed-style read does.
 * Cached computed styles key on the style version,
 * which changed, and native layout counts a flush after the clock moved as a restyle
 * while an animation moves layout (`animating_layout`), so moving the clock needs no
 * other invalidation.
 */
export function syncAnimationClockForFlush(document: Document): void {
  if (!document._mayAnimate && !cssomMayAnimate()) {
    return;
  }
  const styleVersion = document._styleVersion();
  const cssVersion = cssMutationVersion();
  let synced = flushClockSyncs.get(document);
  if (synced === undefined) {
    synced = { styleVersion, cssVersion };
    flushClockSyncs.set(document, synced);
  } else if (synced.styleVersion === styleVersion && synced.cssVersion === cssVersion) {
    // Running animations and transitions are sampled now, as a computed-style read samples
    // them: otherwise geometry read after one ends kept the values of the last frame that
    // restyled (39.95 of 40px after a 300 ms height animation's `finished`, t718).
    styloAnimationTime(document);
    return;
  } else {
    synced.styleVersion = styleVersion;
    synced.cssVersion = cssVersion;
  }
  setAnimationTime(document, document._native as unknown as StyloBinding, documentTime(document));
}

// Per document, the style and CSS versions at which syncAnimationClockForFlush last set the
// clock.
const flushClockSyncs = new WeakMap<object, { styleVersion: number; cssVersion: number }>();

// styloAnimationTime's last answer and its inputs, for the one document read most.
const animationTimeMemo: {
  document: Document | null;
  now: number;
  styleVersion: number;
  cssVersion: number;
  renderInputs: number;
  time: number;
} = { document: null, now: 0, styleVersion: 0, cssVersion: 0, renderInputs: 0, time: 0 };

function clearAnimationTimeMemo(): void {
  animationTimeMemo.document = null;
  engineMayAnimateMemo.document = null;
}

// Whether the engine could animate after the last computed-style read's restyle
// (noteEngineMayAnimate), for the one document read most, and the inputs it restyled
// with. The engine learns that a parsed inline style animates, and starts it, during a
// restyle, and a restyle with the same style and CSS versions and render inputs (sheets,
// viewport, engine) starts nothing new, so a "no" holds until one of them changes.
const engineMayAnimateMemo: {
  document: Document | null;
  styleVersion: number;
  cssVersion: number;
  renderInputs: number;
  mayAnimate: boolean;
} = { document: null, styleVersion: 0, cssVersion: 0, renderInputs: 0, mayAnimate: true };

/** Whether a restyle with the current inputs found that nothing may animate. */
function engineStill(document: Document): boolean {
  const memo = engineMayAnimateMemo;
  return (
    !memo.mayAnimate &&
    memo.document === document &&
    memo.styleVersion === document._styleVersion() &&
    memo.cssVersion === cssMutationVersion() &&
    memo.renderInputs === renderInputs
  );
}

/** Records, after a read's restyle, whether the engine may animate (see engineStill). */
function noteEngineMayAnimate(document: Document): void {
  if (document._links.mayAnimate() === false) {
    return;
  }
  const memo = engineMayAnimateMemo;
  const styleVersion = document._styleVersion();
  const cssVersion = cssMutationVersion();
  if (
    memo.document !== document ||
    memo.styleVersion !== styleVersion ||
    memo.cssVersion !== cssVersion ||
    memo.renderInputs !== renderInputs
  ) {
    memo.document = document;
    memo.styleVersion = styleVersion;
    memo.cssVersion = cssVersion;
    memo.renderInputs = renderInputs;
    memo.mayAnimate = (document._native as unknown as StyloBinding).styloMayAnimate();
  }
}

// Per document, what styloAnimationTime last returned.
const lastAnimationTime = new WeakMap<object, number>();

// Counts tasks in which a timeline was read: a document's timeline time stays the same for
// reads in one, its microtasks included, as a browser frame's does, however long the task
// runs (a transition a style change starts then reads at its start until the next task).
// While the global timers are fake, the time follows the clock once it moved by a
// millisecond or more, so a test that advances them in one task sees animations move.
let taskSerial = 0;
let taskSerialQueued = false;

// Per document (`document._clock`), the last clock reading and the timeline time it gave,
// and the time of the checkpoint `serial` (documentTime). Each document has its own:
// windows' clocks differ (fake timers installed for one).
// `frame` is the time of the rendering step running, if any (pinDocumentTime).

/**
 * Holds the document timeline at the current time until `releaseDocumentTime`, for one
 * rendering step: as in Chromium 158, the CSS animation tick, its events and every
 * animation frame callback of a step see one time, however long they run, so animations
 * that callbacks start in one frame start together. Callers release it at frame end and
 * on window close.
 */
export function pinDocumentTime(document: Document): void {
  document._framePinned = true;
}

/** Releases the time a rendering step pinned. */
export function releaseDocumentTime(document: Document): void {
  document._framePinned = false;
  const clock = document._clock;
  if (clock !== null && clock.frame !== null) {
    clock.presented = clock.frame;
    clock.frame = null;
    // The next read, in this checkpoint or a later one, takes the clock's time.
    clock.serial = -1;
  }
}

/**
 * The document timeline's time: it follows the window's performance.now(), which fake
 * timers drive. `document.timeline` reads it too.
 */
function documentTime(document: Document): number {
  const view = document.defaultView as { performance?: { now(): number } } | null;
  const source = view?.performance?.now() ?? globalThis.performance.now();
  // The timeline only moves forward, by the clock's forward steps: installing fake
  // timers can restart performance.now() near 0, and native-core's animation time
  // never goes back, so following the clock there would freeze running transitions.
  let clock = document._clock;
  if (clock === null) {
    clock = { source, time: source, serial: -1, taskTime: 0, presented: -1, frame: null };
    document._clock = clock;
  } else {
    clock.time += Math.max(0, source - clock.source);
    clock.source = source;
  }
  if (clock.frame !== null) {
    return clock.frame;
  }
  if (document._framePinned) {
    clock.frame = clock.time;
    return clock.time;
  }
  const now = clock.time;
  if (!taskSerialQueued) {
    taskSerialQueued = true;
    hostSetImmediate(() => {
      taskSerialQueued = false;
      taskSerial++;
    });
  }
  if (clock.serial === taskSerial && (now - clock.taskTime < 1 || !fakeGlobalTimers())) {
    return clock.taskTime;
  }
  clock.serial = taskSerial;
  clock.taskTime = now;
  return now;
}

// A task can last longer than a transition it starts. Style and layout reads
// before the first rendering opportunity must still see the initial sample.
// Fake timers explicitly advance transitions from the original style change.
function presentedTime(document: Document): number | undefined {
  return fakeGlobalTimers() ? undefined : document._clock?.presented;
}

function setAnimationTime(document: Document, binding: StyloBinding, now: number): void {
  binding.styloSetAnimationTime(now, presentedTime(document));
}

// Documents with an animation frame scheduled, and the setTimeout it was scheduled with.
const animationTicks = new WeakMap<object, typeof globalThis.setTimeout>();
// The pending frame timer's token: only the latest timer scheduled runs a frame, and none
// once a window's animation frame has run it.
const animationTickTokens = new WeakMap<object, object>();

// When CSS animation frames run (docs/design/stylo-servo-gaps.md, "Animation frames").
// A style change in a document whose CSS may animate (`_mayAnimate`, from the text of its
// style sheets and inline styles) gets a frame, which restyles at that frame's time as a
// browser's does, so transitions start then and fire their events without a style read.
// Frames continue while transitions or finite animations run only where something can see
// them (`_animationObserved`: an event listener or handler, or getAnimations()); a computed
// style read restyles at the current time anyway.

// How long after a style change its frame runs (scheduleAnimationTick's timer).
const frameDelay = 16;

// A document whose sheets a read pushed first, learning that they may animate: once the
// read's flush ran, a frame is scheduled if it started anything that needs frames.
let frameCheckAfterRead: Document | null = null;

function styloReadStartedAnimations(document: Document): void {
  frameCheckAfterRead = null;
  if ((document._native as unknown as StyloBinding).styloNeedsAnimationTicks()) {
    scheduleAnimationTick(document);
  }
}

// Documents whose CSS may animate or whose frames are observed: CSSOM edits, which
// change no document, reach them as style changes. Held weakly.
let animationDocuments: WeakRef<Document>[] = [];

// Set once a node of a document without a window got an animation or transition event
// listener: the frames of every document are then observed.
let observedAnywhere = false;

// When animationDocuments reaches this length, collected documents are dropped from it.
let animationDocumentsPruneAt = 64;

function trackAnimationDocument(document: Document): void {
  if (document._mayAnimate || document._animationObserved) {
    return;
  }
  if (animationDocuments.length >= animationDocumentsPruneAt) {
    animationDocuments = animationDocuments.filter((reference) => {
      const tracked = reference.deref();
      return tracked !== undefined && !renderingDisposed.has(tracked);
    });
    animationDocumentsPruneAt = Math.max(64, animationDocuments.length * 2);
  }
  animationDocuments.push(new WeakRef(document));
}

/** The document's CSS mentions transitions or animations (Document._noteAnimationText). */
export function noteMayAnimate(document: Document): void {
  trackAnimationDocument(document);
  document._mayAnimate = true;
  // Browsers style a document at every frame, so a change, even in the task that set
  // the transition, has a style to transition from. A document never styled here is
  // styled now.
  if (!styloPushedSheets.has(document)) {
    styleDocumentNow(document);
  }
  noteStyleMutation(document);
}

/**
 * Brings the styles of a document with a window up to date at the current time, as a
 * style read does: transitions and animations that its changes start start now, and
 * their events come in the next frame. Returns whether it restyled.
 */
function styleDocumentNow(document: Document): boolean {
  const root = document.documentElement;
  if (root === null || !document.defaultView || renderingDisposed.has(document)) {
    return false;
  }
  const binding = styloBindingFor(root);
  if (!binding) {
    return false;
  }
  setAnimationTime(document, binding, documentTime(document));
  clearAnimationTimeMemo();
  document._syncSelectorFocusForStyle();
  binding.styloComputedValue(nodeIdOf(root), "display", document._styleVersion(), undefined);
  return true;
}

/**
 * Focus moved (focus(), blur(), a press or a label), and its events ran: Chromium then
 * updates style, so a :focus transition, and one that a focus handler's change starts,
 * starts in the task that focused, and its events come before the next frame's callbacks.
 */
export function updateStyleAfterFocus(document: Document): void {
  if ((document._mayAnimate || cssomMayAnimate()) && styleDocumentNow(document)) {
    styloReadStartedFrames(document);
  }
}

/**
 * The style update of a window's rendering step, after its animation frame callbacks
 * and their microtasks: as in Chromium, what the callbacks changed starts transitions
 * and animations in this frame, and their events come in the next one.
 */
export function updateFrameStyle(document: Document): void {
  // A style change waits for a frame (noteStyleMutation).
  if (animationTicks.has(document) && styleDocumentNow(document)) {
    styloReadStartedFrames(document);
  }
}

/**
 * Called after style-relevant mutations: when the document's CSS mentions transitions or
 * animations, the next animation frame restyles it, so transitions and animations start
 * and fire their events even if nothing reads a computed style.
 */
export function noteStyleMutation(document: Document): void {
  if (document._mayAnimate || cssomMayAnimate()) {
    scheduleAnimationTick(document);
  }
}

/** Something can see the document's animation frames from now on. */
function observeAnimationFrames(document: Document): void {
  if (document._animationObserved) {
    return;
  }
  trackAnimationDocument(document);
  document._animationObserved = true;
  // Transitions may be running without frames.
  if (
    (document._mayAnimate || cssomMayAnimate()) &&
    (document._native as unknown as StyloBinding).styloNeedsAnimationTicks()
  ) {
    scheduleAnimationTick(document);
  }
}

// CSSOM edits change the styles of the documents using the sheet: an element's sheet
// applies to its document, a document's adopted sheet list to it; for constructed and
// shadow-adopted sheets, every tracked document.
setCssMutationListener((source) => {
  if (animationDocuments.length === 0) {
    return;
  }
  let sheet = source instanceof CSSStyleSheet ? source : null;
  while (sheet?.parentStyleSheet) {
    sheet = sheet.parentStyleSheet;
  }
  const owner = sheet?.ownerNode?.ownerDocument;
  if (owner) {
    if (!renderingDisposed.has(owner)) {
      noteStyleMutation(owner);
    }
    return;
  }
  let kept = 0;
  let found = false;
  for (const reference of animationDocuments) {
    const document = reference.deref();
    if (document !== undefined && !renderingDisposed.has(document)) {
      animationDocuments[kept++] = reference;
      if (Array.isArray(source) && document._adoptedSheets() === source) {
        noteStyleMutation(document);
        found = true;
      }
    }
  }
  animationDocuments.length = kept;
  if (found) {
    return;
  }
  for (let index = 0; index < kept; index++) {
    noteStyleMutation(animationDocuments[index].deref()!);
  }
});

// An animation or transition event listener or handler makes its document's frames
// observed.
setAnimationListenerHook((target) => {
  const candidate = target as {
    nodeType?: unknown;
    ownerDocument?: Document | null;
    document?: Document | null;
  };
  let document: Document | null | undefined;
  if (candidate.nodeType === 9) {
    document = target as unknown as Document;
  } else if (typeof candidate.nodeType === "number") {
    document = candidate.ownerDocument ?? null;
  } else {
    // A window; other targets get no animation events.
    document = candidate.document;
    if (!document || document.nodeType !== 9) {
      return;
    }
  }
  if (document && document.defaultView) {
    observeAnimationFrames(document);
    return;
  }
  // The node may move to a rendered document later.
  if (!observedAnywhere) {
    observedAnywhere = true;
    for (const reference of animationDocuments) {
      const tracked = reference.deref();
      if (
        tracked !== undefined &&
        (tracked._mayAnimate || cssomMayAnimate()) &&
        (tracked._native as unknown as StyloBinding).styloNeedsAnimationTicks()
      ) {
        scheduleAnimationTick(tracked);
      }
    }
  }
});

// Whether the global setTimeout is a fake clock's.
function fakeGlobalTimers(): boolean {
  return isFakeTimer(globalThis.setTimeout);
}

// Documents whose frame is on the host's timer (scheduleAnimationTick).
const hostFrames = new Set<Document>();

// Frames for running CSS animations and transitions run on the global timers as they are
// when scheduled, so a test's fake timers advance them. Chromium's frames never run on a
// fake clock, so while the global timers are fake, a frame due only to a style change,
// with nothing running yet, runs on the host's timer: a test counting or advancing fake
// timers doesn't see it (vi.getTimerCount(), vi.advanceTimersToNextTimer()). A style
// read that starts a transition or animation before it fires moves it to the global
// timers (styloReadStartedFrames). Timers are unreferenced: an infinite animation keeps
// no process alive. A frame scheduled on fake timers that a test uninstalls before they
// fire never runs. `due` frames (pending CSSAnimation or CSSTransition plays, events of
// their finish() or cancel()) are then scheduled again on the current timers; others
// wait.
//
// The frame after a host frame whose restyle started or canceled something is a real one
// too (`onHost`): it fires their events, as Chromium's next frame does.
function scheduleAnimationTick(document: Document, due = false, onHost = false): void {
  const scheduled = animationTicks.get(document);
  if (scheduled !== undefined && !due) {
    return;
  }
  // On real timers, every frame is on the global setTimeout.
  const setTimer =
    !onHost &&
    (due ||
      !fakeGlobalTimers() ||
      (document._native as unknown as StyloBinding).styloNeedsAnimationTicks())
      ? globalThis.setTimeout
      : (hostSetTimeout as typeof globalThis.setTimeout);
  if (scheduled === setTimer) {
    return;
  }
  animationTicks.set(document, setTimer);
  if (setTimer === hostSetTimeout) {
    hostFrames.add(document);
  } else {
    hostFrames.delete(document);
  }
  const token = {};
  animationTickTokens.set(document, token);
  const timer = setTimer(() => {
    // Moved to other timers by a style read, or run by a window's animation frame.
    if (animationTickTokens.get(document) !== token) {
      return;
    }
    cancelAnimationTick(document);
    runAnimationTick(document, () => releaseDocumentTime(document), setTimer === hostSetTimeout);
  }, frameDelay) as unknown as { unref?(): void };
  timer?.unref?.();
}

/** The pending frame timer, if any, runs nothing. */
function cancelAnimationTick(document: Document): void {
  animationTicks.delete(document);
  animationTickTokens.delete(document);
  hostFrames.delete(document);
}

/**
 * After a style read restyled a document whose frame is on the host's timer: when the
 * read started a transition or animation, the frame moves to the global timers, which
 * may be a test's fake ones, as frames for running ones are.
 */
function styloReadStartedFrames(document: Document): void {
  if ((document._native as unknown as StyloBinding).styloNeedsAnimationTicks()) {
    scheduleAnimationTick(document, true);
  }
}

/**
 * The rendering update's "update animations and send events" step, run by a window's
 * animation frame before its callbacks: when CSS animations or transitions wait for a
 * frame, they tick now, as in browsers, rather than on their own 16 ms timer.
 */
export function runAnimationFrameSteps(document: Document, next: () => void): void {
  if (animationTicks.has(document)) {
    // This frame runs the tick that the timer waits for.
    cancelAnimationTick(document);
    runAnimationTick(document, next);
  } else {
    next();
  }
}

const transitionEventTypes = new Set([
  "transitionrun",
  "transitionstart",
  "transitionend",
  "transitioncancel"
]);

/**
 * One animation frame: restyles at the current time and fires the events it found, then
 * runs `next` (the rest of a window's rendering step).
 */
function runAnimationTick(document: Document, next?: () => void, onHost = false): void {
  const root = document.documentElement as Element | null;
  if (!root || !document.defaultView) {
    next?.();
    return;
  }
  if (styloDirtyControls.size > 0) {
    flushStyloControls();
  }
  const binding = styloBindingFor(root);
  if (!binding) {
    next?.();
    return;
  }
  pinDocumentTime(document);
  let handedOff = false;
  try {
    const now = documentTime(document);
    setAnimationTime(document, binding, now);
    // The restyle can end transitions and animations without a mutation: cached computed
    // styles key on the epoch (styloAnimationTime).
    document._animationEpoch++;
    clearAnimationTimeMemo();
    // The frame's restyle matches :focus against the current focus, as style reads do.
    document._syncSelectorFocusForStyle();
    const events = binding.styloTickAnimations(document._animationObserved || observedAnywhere);
    bumpRenderInputs();
    // CSS animation objects take the frame's times first: their pending plays settle,
    // and those that ended resolve `finished`. Chromium 158 then runs a microtask
    // checkpoint, so `finished` reactions run before the frame's events: when script waits
    // for one that settled, the events and the rest of the frame follow that checkpoint.
    syncCssAnimations(document, true, now);
    const finishTick = (): void => {
      let passedToNext = false;
      try {
        dispatchAnimationFrameEvents(document, binding, events, onHost);
        if (next) {
          passedToNext = true;
          next();
        }
      } finally {
        if (!passedToNext) {
          releaseDocumentTime(document);
        }
      }
    };
    if (cssFrameSettledFinished()) {
      handedOff = true;
      afterMicrotaskCheckpoint(finishTick);
      return;
    }
    handedOff = true;
    finishTick();
  } finally {
    if (!handedOff) {
      releaseDocumentTime(document);
    }
  }
}

/** The CSS animation and transition events of a frame, then their objects' `finish`. */
function dispatchAnimationFrameEvents(
  document: Document,
  binding: StyloBinding,
  events: string[],
  onHost: boolean
): void {
  for (let index = 0; index < events.length; index += 5) {
    const target = document._wrap(Number(events[index + 1])) as Element;
    if (!target.isConnected) {
      continue;
    }
    const type = events[index];
    const name = events[index + 2];
    const elapsedTime = Number(events[index + 3]);
    const pseudoElement = events[index + 4];
    // As in Chromium, these events are trusted, bubble and are cancelable.
    target.dispatchEvent(
      trustedEvent(
        transitionEventTypes.has(type)
          ? new TransitionEvent(type, {
              bubbles: true,
              cancelable: true,
              elapsedTime,
              pseudoElement,
              propertyName: name
            })
          : new AnimationEvent(type, {
              bubbles: true,
              cancelable: true,
              elapsedTime,
              pseudoElement,
              animationName: name
            })
      )
    );
  }
  dispatchCssFinishEvents();
  // Frames continue while events are due and something can see them: an infinite
  // animation alone schedules none, so vi.runAllTimers() still ends.
  if ((document._animationObserved || observedAnywhere) && binding.styloNeedsAnimationTicks()) {
    scheduleAnimationTick(
      document,
      false,
      onHost && fakeGlobalTimers() && binding.styloHasNextFrameEvents()
    );
  }
}

// Bumped by finish() and cancel() of CSS animations, which change computed styles
// without a mutation: cached computed styles key on it.
let cssAnimationControls = 0;

/** After script finished, canceled or held a CSS animation: computed styles change. */
function noteCssAnimationControl(): void {
  cssAnimationControls++;
  bumpRenderInputs();
  clearAnimationTimeMemo();
}

/** Splits a computed list value (transition-property, animation-name) at top-level commas. */
function computedList(value: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (char === "(") {
      depth++;
    } else if (char === ")") {
      depth--;
    } else if (char === "," && depth === 0) {
      items.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  items.push(value.slice(start).trim());
  return items;
}

setCssAnimationHost({
  presented(document) {
    return presentedTime(document as Document);
  },
  now(document) {
    return documentTime(document as Document);
  },
  mayAnimate(document) {
    const doc = document as Document;
    const root = doc.documentElement;
    // Pushing the sheets notes what their text says.
    if (root === null || doc._native === undefined || !styloBindingFor(root)) {
      return false;
    }
    return doc._mayAnimate || cssomMayAnimate();
  },
  list(document, endedTargets) {
    const doc = document as Document;
    const root = doc.documentElement as Element | null;
    if (!root || !doc.defaultView) {
      return null;
    }
    if (styloDirtyControls.size > 0) {
      flushStyloControls();
    }
    doc._syncSelectorFocusForStyle();
    const binding = styloBindingFor(root);
    if (!binding) {
      return null;
    }
    // The objects settle and finish with frames.
    observeAnimationFrames(doc);
    setAnimationTime(doc, binding, documentTime(doc));
    clearAnimationTimeMemo();
    let ids: number[] | null = null;
    if (endedTargets) {
      ids = [];
      for (const target of endedTargets) {
        ids.push(nodeIdOf(target));
      }
    }
    const raw = binding.styloCssAnimations(ids);
    const items: NativeCssAnimation[] = [];
    for (let index = 0; index < raw.length; index += 13) {
      const target = doc._wrap(Number(raw[index + 1])) as Element;
      items.push({
        transition: raw[index] === "transition",
        transitionId: Number(raw[index + 12]),
        target,
        pseudo: raw[index + 2] || null,
        name: raw[index + 3],
        created: Number(raw[index + 4]),
        delay: Number(raw[index + 5]),
        duration: Number(raw[index + 6]),
        iterations: Number(raw[index + 7]),
        direction: raw[index + 8] as NativeCssAnimation["direction"],
        fill: raw[index + 9] as NativeCssAnimation["fill"],
        state: raw[index + 10] as NativeCssAnimation["state"],
        pausedTime: Number(raw[index + 11])
      });
    }
    if (items.length > 0) {
      // Restyled at the current time.
      bumpRenderInputs();
    }
    return items;
  },
  transitionEasing(target, pseudo, property) {
    const style = computedStyleFor(target as Element, pseudo ?? undefined);
    const properties = computedList(style.getPropertyValue("transition-property"));
    const easings = computedList(style.getPropertyValue("transition-timing-function"));
    // The last matching entry wins, as in the transition's lookup.
    let match = -1;
    for (let index = 0; index < properties.length; index++) {
      if (properties[index] === property || properties[index] === "all") {
        match = index;
      }
    }
    return easings[Math.max(match, 0) % easings.length] || "ease";
  },
  animationIndex(target, pseudo, name) {
    const style = computedStyleFor(target as Element, pseudo ?? undefined);
    return computedList(style.getPropertyValue("animation-name")).indexOf(name);
  },
  goneRuns(document, runs) {
    const root = (document as Document).documentElement as Element | null;
    const binding = root ? styloBindingFor(root) : null;
    return binding ? binding.styloGoneCssAnimationRuns(runs) : runs;
  },
  control(animation, finish) {
    const native = animation._native;
    const target = native.target as Element;
    const binding = styloBindingFor(target);
    if (!binding) {
      return;
    }
    const done = binding.styloControlCssAnimation(
      nodeIdOf(target),
      native.pseudo ?? "",
      native.transition,
      native.name,
      native.transitionId,
      finish
    );
    if (done) {
      noteCssAnimationControl();
      // The end or cancel event fires with the next frame.
      if (target.ownerDocument) {
        scheduleAnimationTick(target.ownerDocument, true);
      }
    }
  },
  hold(animation, local, at, rate) {
    const native = animation._native;
    const target = native.target as Element;
    const binding = styloBindingFor(target);
    if (!binding) {
      return;
    }
    const held = binding.styloHoldCssAnimation(
      nodeIdOf(target),
      native.pseudo ?? "",
      native.transition,
      native.name,
      native.transitionId,
      local,
      at,
      rate
    );
    if (held) {
      noteCssAnimationControl();
      // A moving one restyles and fires its events with frames, and a pending play or
      // pause completes with the next.
      if ((rate !== 0 || animation.pending) && target.ownerDocument) {
        scheduleAnimationTick(target.ownerDocument, true);
      }
    }
  },
  requestFrame(document) {
    scheduleAnimationTick(document as Document, true);
  }
});

function styleSheetForElement(element: Element): CSSStyleSheet | null {
  return (
    (element as unknown as { sheet?: CSSStyleSheet | null }).sheet ??
    (element.localName === "style" ? createOwnedStyleSheet(element.textContent, element) : null)
  );
}

export function renderedInnerText(element: HTMLElement): string {
  if (!element.isConnected) {
    return element.textContent;
  }
  if (element.localName === "script" || element.localName === "style") {
    return element.textContent;
  }
  const parts: string[] = [];
  collectRenderedInnerText(element, "", parts, true);
  return parts.join("").replace(/^\n+|\n+$/g, "");
}

function collectRenderedInnerText(
  node: Node,
  inheritedTextTransform: string,
  parts: string[],
  isRoot = false
): boolean {
  if (node.nodeType === 3) {
    const text = applyTextTransform(node.textContent, inheritedTextTransform);
    if (text === "") {
      return false;
    }
    parts.push(text);
    return true;
  }

  if (!(node instanceof Element)) {
    let produced = false;
    for (const child of node.childNodes) {
      produced = collectRenderedInnerText(child, inheritedTextTransform, parts) || produced;
    }
    return produced;
  }

  if (
    node.localName === "script" ||
    node.localName === "style" ||
    node.localName === "svg" ||
    node instanceof SVGElement
  ) {
    return false;
  }

  const style = computedStyleFor(node);
  if (style.display === "none" || style.visibility === "hidden") {
    return false;
  }

  const isBlock = !isRoot && isInnerTextBlockDisplay(style.display);
  const textTransform = style.getPropertyValue("text-transform") || inheritedTextTransform;
  if (isBlock && hasRenderedInnerText(parts)) {
    appendInnerTextLineBreak(parts);
  }

  let produced = false;
  for (const child of node.childNodes) {
    produced = collectRenderedInnerText(child, textTransform, parts) || produced;
  }

  if (isBlock && produced) {
    appendInnerTextLineBreak(parts);
  }
  return produced;
}

function hasRenderedInnerText(parts: readonly string[]): boolean {
  return parts.some((part) => part !== "\n" && part !== "");
}

function appendInnerTextLineBreak(parts: string[]): void {
  if (parts.length > 0 && !parts[parts.length - 1].endsWith("\n")) {
    parts.push("\n");
  }
}

function isInnerTextBlockDisplay(display: string): boolean {
  return (
    display === "block" ||
    display === "flex" ||
    display === "grid" ||
    display === "list-item" ||
    display === "table" ||
    display === "table-row" ||
    display === "table-cell"
  );
}

function applyTextTransform(text: string, transform: string): string {
  switch (transform) {
    case "uppercase":
      return text.toUpperCase();
    case "lowercase":
      return text.toLowerCase();
    case "capitalize":
      return text.replace(
        /(^|[\t\n\f\r ])([^\t\n\f\r ])/g,
        (_match, prefix: string, char: string) => `${prefix}${char.toUpperCase()}`
      );
    default:
      return text;
  }
}
