import {
  CSSMediaRule,
  CSSRule,
  CSSScopeRule,
  CSSStyleDeclaration,
  CSSStyleRule,
  CSSStyleSheet,
  createOwnedStyleSheet,
  cssMutationVersion,
  type NativeDeclarations,
  type NativeStyleSheet,
  enableStyloStyleSheets,
  enablePresentationalHintAttributes,
  enableStyloDeclarations,
  styloGeckoOnlyProperties,
  recordSelectorAttributeNames,
  resolveComputedColor,
  resolveComputedColorTokens
} from "./css.js";
import { expandShorthand, shorthandLonghandsOf } from "./css-shorthands.js";
import { createRequire } from "node:module";
import { nativeScrolling, scrollDestination, scrollElement } from "./scrolling.js";
import { enableStyloControlTracking, htmlElementState, styloDirtyControls } from "./html-state.js";
import { colorProperties, inheritedProperties, initialValues } from "./css-properties.generated.js";
import {
  Element,
  SVGElement,
  type Document,
  type HTMLElement,
  type Node,
  type ShadowRoot
} from "./index.js";
import { AnimationEvent, TransitionEvent } from "./events.js";

// Keep the CommonJS addon loader in Node when Vite evaluates a linked runtime.
const nativeCore = createRequire(import.meta.url)(
  "@native-dom/native-core"
) as typeof import("@native-dom/native-core");
const { selectorSpecificity: nativeSelectorSpecificity } = nativeCore;

// Spike: when the native core is built with the `stylo` feature, Stylo computes the
// styles of elements in the document tree. NATIVE_DOM_STYLO=0 keeps the TypeScript cascade.
export interface StyloBinding {
  styloSetSheets(sheets: string[], width: number, height: number): void;
  styloSetShadowSheets(rootId: number, sheets: string[]): void;
  // With Stylo-backed stylesheets: queue sheets, then apply them to the document or a
  // shadow root.
  styloQueueSheet?(sheet: NativeStyleSheet): void;
  styloApplySheets?(width: number, height: number, keep: number): void;
  styloApplyShadowSheets?(rootId: number): void;
  styloComputedValue(id: number, property: string, version: number): string | null;
  styloComputedAll(id: number, version: number): string[] | null;
  // CSS animations and transitions: the timeline time, in milliseconds; a restyle that
  // returns their events as [type, element id, name, elapsed seconds, pseudo, ...].
  styloSetAnimationTime?(time: number): void;
  styloTickAnimations?(): string[];
  styloAnimating?(): boolean;
  styloNeedsAnimationTicks?(): boolean;
  styloMayAnimate?(): boolean;
}
const styloEnabled = process.env.NATIVE_DOM_STYLO !== "0";
if (
  styloEnabled &&
  typeof (nativeCore.NativeDocument?.prototype as Partial<StyloBinding> | undefined)
    ?.styloComputedValue === "function"
) {
  enableStyloControlTracking();
  enablePresentationalHintAttributes();
  const { StyloDeclarations, StyloStyleSheet } = nativeCore as unknown as {
    StyloDeclarations?: new () => NativeDeclarations;
    StyloStyleSheet?: new (css: string) => NativeStyleSheet;
  };
  if (StyloDeclarations) {
    enableStyloDeclarations(() => new StyloDeclarations());
  }
  if (StyloStyleSheet) {
    enableStyloStyleSheets(() => new StyloStyleSheet(""));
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
      setControlState?(
        id: number,
        value: string | null,
        indeterminate: boolean,
        customError: boolean
      ): boolean;
    };
    if (
      native.setControlState?.(
        element._nativeId,
        value,
        Boolean(state?.indeterminate),
        Boolean(state?.customValidityMessage)
      )
    ) {
      document._bumpMutationVersion(true, false);
    }
  }
  styloDirtyControls.clear();
}
const styloPushedSheets = new WeakMap<
  object,
  { version: string; viewport: string; sheets: CSSStyleSheet[] }
>();
// Shadow roots by document, and the stylesheet key last pushed for each.
const styloShadowRoots = new WeakMap<object, Set<ShadowRoot>>();
const styloPushedShadowSheets = new WeakMap<
  ShadowRoot,
  { key: string; sheets: CSSStyleSheet[]; hostContext: boolean }
>();

/**
 * Hands `sheets` to the engine: Stylo-backed sheets by handle, others as text
 * (`setText`). With handles, the engine keeps the first `keep` sheets it has (the
 * caller knows they are the same) and `apply(keep)` appends the queued rest.
 */
function pushSheetsTo(
  binding: StyloBinding,
  sheets: CSSStyleSheet[],
  keep: number,
  apply: (keep: number) => void,
  setText: (sources: string[]) => void
): void {
  const natives = sheets.map((sheet) => sheet._styloNativeSheet());
  if (binding.styloQueueSheet && natives.every((native) => native !== null)) {
    for (const native of natives.slice(keep)) {
      binding.styloQueueSheet(native!);
    }
    apply(keep);
  } else {
    setText(sheets.map((sheet) => sheet._styloSource()));
  }
}

function sheetUsesHostContext(sheet: CSSStyleSheet): boolean {
  return (
    sheet._styloNativeSheet()?.usesHostContext() ?? sheet._styloSource().includes(":host-context")
  );
}

/** Called when a shadow root is attached, so Stylo can cascade its stylesheets. */
export function noteShadowRootForStyle(root: ShadowRoot): void {
  const document = root.ownerDocument;
  if (!document) {
    return;
  }
  let roots = styloShadowRoots.get(document);
  if (!roots) {
    roots = new Set();
    styloShadowRoots.set(document, roots);
  }
  roots.add(root);
}

function pushShadowSheets(binding: StyloBinding, document: object, treeVersion: number): void {
  const roots = styloShadowRoots.get(document);
  if (!roots) {
    return;
  }
  for (const root of roots) {
    const sheets: CSSStyleSheet[] = [];
    for (const element of root.querySelectorAll("style,link")) {
      const sheet = styleSheetForElement(element);
      if (sheet && !sheet.disabled) {
        sheets.push(sheet);
      }
    }
    const adopted = (root as unknown as { adoptedStyleSheets?: CSSStyleSheet[] })
      .adoptedStyleSheets;
    sheets.push(...(adopted ?? []).filter((sheet) => !sheet.disabled));
    // Take the key after reading the sheets: reading a <style> element's sheet can
    // reparse it, which changes the CSS version.
    const key = `${cssMutationVersion()}:${treeVersion}`;
    const pushed = styloPushedShadowSheets.get(root);
    if (
      pushed?.key === key &&
      pushed.sheets.length === sheets.length &&
      pushed.sheets.every((sheet, index) => sheet === sheets[index])
    ) {
      continue;
    }
    const rootId = (root as unknown as { _nativeId: number })._nativeId;
    pushSheetsTo(
      binding,
      sheets,
      0,
      () => binding.styloApplyShadowSheets!(rootId),
      (sources) => binding.styloSetShadowSheets(rootId, sources)
    );
    styloPushedShadowSheets.set(root, {
      key,
      sheets,
      hostContext: sheets.some(sheetUsesHostContext)
    });
  }
}

// Properties Stylo implements only when built for Gecko: their computed values come from
// the TypeScript cascade.
const styloUnsupportedProperties = styloGeckoOnlyProperties;

class StyloComputedStyle extends CSSStyleDeclaration {
  _styloElement!: Element;
  _styloFallback!: CSSStyleDeclaration | null;
  _styloNative!: StyloBinding;
  _styloId!: number;
  _styloVersion!: number;
  _styloValues!: Map<string, string>;
  _styloAll!: string[] | null;

  _styloInit(
    native: StyloBinding,
    id: number,
    version: number,
    display: string,
    element: Element
  ): this {
    this._styloElement = element;
    this._styloFallback = null;
    this._styloNative = native;
    this._styloId = id;
    this._styloVersion = version;
    this._styloValues = new Map([["display", display]]);
    this._styloAll = null;
    return this;
  }

  override getPropertyValue(name: string): string {
    const property = name.startsWith("--") ? name : cssPropertyName(name);
    if (styloUnsupportedProperties.has(property)) {
      this._styloFallback ??= computeStyleFor(this._styloElement);
      return this._styloFallback.getPropertyValue(property);
    }
    let value = this._styloValues.get(property);
    if (value === undefined) {
      value =
        this._styloNative.styloComputedValue(this._styloId, property, this._styloVersion) ?? "";
      this._styloValues.set(property, value);
    }
    return value;
  }

  override getPropertyPriority(): string {
    return "";
  }

  _styloAllValues(): string[] {
    this._styloAll ??= this._styloNative.styloComputedAll(this._styloId, this._styloVersion) ?? [];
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

function cssPropertyName(name: string): string {
  return name.includes("-")
    ? name.toLowerCase()
    : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/**
 * The native binding with the document's style sheets pushed to Stylo, or null when
 * Stylo does not style `element`: no `stylo` feature, NATIVE_DOM_STYLO=0, or an element
 * that is not connected. Shadow trees are styled too: each shadow root's sheets are pushed
 * along with the document's.
 */
export function styloBindingFor(element: Element): StyloBinding | null {
  const document = element.ownerDocument;
  if (!styloEnabled || !document || !element.isConnected) {
    return null;
  }
  const native = document._native as unknown as Partial<StyloBinding>;
  if (typeof native.styloComputedValue !== "function") {
    return null;
  }
  const binding = native as StyloBinding;
  const view = document.defaultView as { innerWidth?: number; innerHeight?: number } | null;
  const width = view?.innerWidth ?? 1024;
  const height = view?.innerHeight ?? 768;
  const docWithSheets = document as unknown as {
    styleSheets: readonly CSSStyleSheet[];
    adoptedStyleSheets?: CSSStyleSheet[];
  };
  const sheets = [...docWithSheets.styleSheets, ...(docWithSheets.adoptedStyleSheets ?? [])].filter(
    (sheet) => !sheet.disabled
  );
  const viewport = `${Math.round(width)}x${Math.round(height)}`;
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
    let keep = 0;
    if (pushed?.viewport === viewport) {
      while (
        keep < pushed.sheets.length &&
        keep < sheets.length &&
        pushed.sheets[keep] === sheets[keep]
      ) {
        keep++;
      }
    }
    pushSheetsTo(
      binding,
      sheets,
      keep,
      (kept) => binding.styloApplySheets!(Math.round(width), Math.round(height), kept),
      (sources) => binding.styloSetSheets(sources, Math.round(width), Math.round(height))
    );
    styloPushedSheets.set(document, { version: sheetsKey, viewport, sheets });
  }
  pushShadowSheets(
    binding,
    document,
    (document as unknown as { _treeVersion(): number })._treeVersion()
  );
  return binding;
}

/**
 * Whether `element` is in, or hosts, a shadow tree whose stylesheets use
 * `:host-context()`, which the selectors crate does not parse (Chromium supports it).
 * The TypeScript cascade styles those elements.
 */
function usesHostContext(element: Element): boolean {
  const roots = [
    element.getRootNode(),
    (element as unknown as { shadowRoot?: ShadowRoot | null }).shadowRoot
  ];
  return roots.some((root) => root && styloPushedShadowSheets.get(root as ShadowRoot)?.hostContext);
}

function styloComputedStyleFor(element: Element, version: number): CSSStyleDeclaration | null {
  const binding = styloBindingFor(element);
  if (!binding || usesHostContext(element)) {
    return null;
  }
  const id = (element as unknown as { _nativeId: number })._nativeId;
  const display = binding.styloComputedValue(id, "display", version);
  if (display === null) {
    return null;
  }
  return new StyloComputedStyle()._styloInit(binding, id, version, display, element);
}

const computedStyleCache = new WeakMap<
  Element,
  {
    animationTime: number;
    cssVersion: number;
    documentVersion: number;
    rendered: boolean;
    style: CSSStyleDeclaration;
  }
>();

export function inheritedVisibility(element: Element): string {
  let current: Element | null = element;
  while (current) {
    const visibility = new CSSStyleDeclaration(current.getAttribute("style") ?? "").visibility;
    if (visibility) {
      return visibility;
    }
    current = current.parentElement;
  }
  return "";
}

export function defaultDisplayFor(localName: string): string {
  switch (localName) {
    case "body":
    case "div":
    case "form":
    case "main":
    case "option":
    case "p":
    case "section":
      return "block";
    case "button":
    case "input":
    case "select":
    case "textarea":
      return "inline-block";
    case "table":
      return "table";
    case "tbody":
      return "table-row-group";
    case "tr":
      return "table-row";
    case "th":
    case "td":
      return "table-cell";
    default:
      return "";
  }
}

export function normalizeScrollValue(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function applyElementScroll(
  element: Element,
  functionName: "scroll" | "scrollBy" | "scrollTo",
  first: number | ScrollToOptions | undefined,
  second: number | undefined,
  relative: boolean,
  receiverName = "Element"
): void {
  const options = parseScrollArguments(functionName, first, second, receiverName);
  if (nativeScrolling(element)) {
    const base = scrollDestination(element);
    const left =
      options.left === undefined
        ? undefined
        : normalizeScrollValue(options.left) + (relative ? base[0] : 0);
    const top =
      options.top === undefined
        ? undefined
        : normalizeScrollValue(options.top) + (relative ? base[1] : 0);
    scrollElement(element, left, top, options.behavior, relative ? "direction" : "end");
    return;
  }
  const commit = () => {
    if (options.left !== undefined) {
      element.scrollLeft = relative
        ? element.scrollLeft + normalizeScrollValue(options.left)
        : normalizeScrollValue(options.left);
    }
    if (options.top !== undefined) {
      element.scrollTop = relative
        ? element.scrollTop + normalizeScrollValue(options.top)
        : normalizeScrollValue(options.top);
    }
  };
  if (options.behavior === "smooth") {
    globalThis.setTimeout(commit, 0);
    return;
  }
  commit();
}

function parseScrollArguments(
  functionName: "scroll" | "scrollBy" | "scrollTo",
  first: number | ScrollToOptions | undefined,
  second: number | undefined,
  receiverName: string
): { behavior?: ScrollBehavior; left?: number; top?: number } {
  if (first === undefined) {
    return {};
  }
  if (typeof first === "object" && first !== null) {
    return {
      behavior: first.behavior,
      left: first.left,
      top: first.top
    };
  }
  if (second === undefined) {
    throw new TypeError(
      `Failed to execute '${functionName}' on '${receiverName}': The provided value is not of type 'ScrollToOptions'.`
    );
  }
  return {
    left: first,
    top: second
  };
}

export function elementBox(element: Element): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
  if (elementDisplay(element) === "none") {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const style = computedStyleFor(element);
  return {
    left: pixelValue(style.getPropertyValue("left")),
    top: pixelValue(style.getPropertyValue("top")),
    width: pixelValue(style.getPropertyValue("width")),
    height: pixelValue(style.getPropertyValue("height"))
  };
}

export function elementDisplay(element: Element): string {
  if (element.hasAttribute("hidden")) {
    return "none";
  }
  return computedStyleFor(element).display;
}

export function computedStyleFor(element: Element): CSSStyleDeclaration {
  if (styloDirtyControls.size > 0) {
    flushStyloControls();
  }
  // Elements in the document or a shadow tree keep their styles across
  // attribute changes that no selector or UA rule reads. Detached trees skip
  // those version bumps, so their styles follow every mutation instead.
  const document = element.ownerDocument;
  const rendered = document ? document._isRenderedForStyle(element) : false;
  const documentVersion = !document
    ? -1
    : rendered
      ? document._styleVersion()
      : document._mutationVersion();
  const cssVersion = cssMutationVersion();
  // While CSS animations or transitions run, styles also follow the timeline.
  const animationTime = rendered && document ? styloAnimationTime(document) : 0;
  const cached = computedStyleCache.get(element);
  if (
    cached?.documentVersion === documentVersion &&
    cached.cssVersion === cssVersion &&
    cached.rendered === rendered &&
    cached.animationTime === animationTime
  ) {
    return cached.style;
  }

  const style =
    (rendered && styloComputedStyleFor(element, documentVersion)) || computeStyleFor(element);
  computedStyleCache.set(element, { animationTime, cssVersion, documentVersion, rendered, style });
  return style;
}

/**
 * Moves the document's Stylo animation timeline to now, so a style change starts its
 * transitions now and running ones apply their current values. Returns the time while
 * animations or transitions run (which then key cached styles), else 0.
 */
function styloAnimationTime(document: Document): number {
  const binding = document._native as unknown as Partial<StyloBinding>;
  if (!styloEnabled || typeof binding.styloSetAnimationTime !== "function") {
    return 0;
  }
  const now = documentTime(document);
  binding.styloSetAnimationTime(now);
  return binding.styloAnimating!() ? now : 0;
}

// The timeline time of the current task. Like a browser frame's, it stays the same
// for reads in one task, unless the clock moved by a millisecond or more since (fake
// timers advanced, or the task ran long).
let taskTime: number | null = null;

/** The document timeline's time: the window's performance.now(), which fake timers drive. */
function documentTime(document: Document): number {
  const view = document.defaultView as { performance?: { now(): number } } | null;
  const now = view?.performance?.now() ?? globalThis.performance.now();
  if (taskTime === null) {
    queueMicrotask(() => {
      taskTime = null;
    });
  } else if (now - taskTime < 1) {
    return taskTime;
  }
  taskTime = now;
  return now;
}

// Documents with an animation frame scheduled.
const animationTicks = new WeakSet<object>();

/**
 * Called after style-relevant mutations: when the document's styles mention CSS
 * transitions or animations, the next animation frame restyles it, so transitions and
 * animations start and fire their events even if nothing reads a computed style.
 */
export function noteStyleMutation(document: Document): void {
  const binding = document._native as unknown as Partial<StyloBinding>;
  if (styloEnabled && binding.styloMayAnimate?.()) {
    scheduleAnimationTick(document);
  }
}

// Frames run on the global timers as they are when scheduled, so a test's fake timers
// advance CSS animations and transitions (as they drive requestAnimationFrame in
// browsers). Real timers are unreferenced: an infinite animation keeps no process alive.
function scheduleAnimationTick(document: Document): void {
  if (animationTicks.has(document)) {
    return;
  }
  animationTicks.add(document);
  const timer = globalThis.setTimeout(() => {
    animationTicks.delete(document);
    runAnimationTick(document);
  }, 16) as unknown as { unref?(): void };
  timer?.unref?.();
}

const transitionEventTypes = new Set([
  "transitionrun",
  "transitionstart",
  "transitionend",
  "transitioncancel"
]);

/** One animation frame: restyles at the current time and fires the events it found. */
function runAnimationTick(document: Document): void {
  const root = document.documentElement as Element | null;
  if (!root || !document.defaultView) {
    return;
  }
  if (styloDirtyControls.size > 0) {
    flushStyloControls();
  }
  const binding = styloBindingFor(root) as Partial<StyloBinding> | null;
  if (!binding?.styloTickAnimations) {
    return;
  }
  binding.styloSetAnimationTime!(documentTime(document));
  const events = binding.styloTickAnimations();
  for (let index = 0; index < events.length; index += 5) {
    const [type, id, name, elapsed, pseudo] = events.slice(index, index + 5);
    const target = document._wrap(Number(id)) as Element;
    if (!target.isConnected) {
      continue;
    }
    // As in Chromium, these events bubble and are cancelable.
    const init = {
      bubbles: true,
      cancelable: true,
      elapsedTime: Number(elapsed),
      pseudoElement: pseudo
    };
    target.dispatchEvent(
      transitionEventTypes.has(type)
        ? new TransitionEvent(type, { ...init, propertyName: name })
        : new AnimationEvent(type, { ...init, animationName: name })
    );
  }
  // Frames continue while events are due: an infinite animation alone schedules none, so
  // vi.runAllTimers() still ends.
  if (binding.styloNeedsAnimationTicks!()) {
    scheduleAnimationTick(document);
  }
}

function computeStyleFor(element: Element): CSSStyleDeclaration {
  const style = new CSSStyleDeclaration();
  const declarations = new Map<string, CascadedDeclaration>();
  seedInheritedDeclarations(declarations, element);
  seedImportantInheritedDeclarations(declarations, element);
  let order = 0;
  const facts = new ElementFacts(element);
  for (const sheet of styleSheetsFor(element)) {
    order = applyStyleSheetRules(declarations, sheet, element, order, facts);
  }
  const inlineStyle = element.getAttribute("style");
  if (inlineStyle) {
    order = applyInlineDeclarations(declarations, inlineStyle, order);
  }
  const pending: Array<[string, string]> = [];
  for (const [name, declaration] of declarations) {
    if (declaration.value.startsWith(pendingShorthandMarker)) {
      pending.push([name, declaration.value]);
    } else {
      setCascadedValue(style, element, name, declaration.value);
    }
  }
  for (const [longhand, value] of pending) {
    const resolved = resolvePendingLonghand(longhand, value, style);
    if (resolved !== null) {
      setCascadedValue(style, element, longhand, resolved);
    }
  }
  zeroBorderWidthsWithoutStyle(style);
  if (element.hasAttribute("hidden")) {
    style.display = "none";
  }
  if (element.localName === "dialog" && !style.display) {
    style.display = element.hasAttribute("open") ? "block" : "none";
  }
  if (!style.display) {
    style.display = defaultDisplayFor(element.localName);
  }
  if (!style.direction) {
    style.direction = "ltr";
  }
  if (!style.fontSize && style.font) {
    style.fontSize = parseFontSize(style.font);
  }
  if (!style.fontSize) {
    style.fontSize = inheritedFontSize(element) || "16px";
  }
  if (!style.font) {
    style.font = `${style.fontSize} "Times New Roman"`;
  }
  if (!style.visibility) {
    style.visibility = inheritedVisibility(element);
  }
  normalizeComputedStyleValues(style, element);
  return style;
}

// A longhand of a shorthand whose value has var(): the marker, the
// shorthand's name, a NUL and its value.
const pendingShorthandMarker = "\u0000shorthand:";

function pendingShorthandValue(shorthand: string, value: string): string {
  return `${pendingShorthandMarker}${shorthand}\u0000${value}`;
}

function resolvePendingLonghand(
  longhand: string,
  pending: string,
  style: CSSStyleDeclaration
): string | null {
  const rest = pending.slice(pendingShorthandMarker.length);
  const separator = rest.indexOf("\u0000");
  const shorthand = rest.slice(0, separator);
  const value = resolveCssVariables(rest.slice(separator + 1), style);
  return expandShorthand(shorthand, value)?.find(([name]) => name === longhand)?.[1] ?? null;
}

// Sets a cascaded value, resolving the CSS-wide keywords: `inherit` takes
// the parent's computed value, and `initial` leaves the property to its
// initial value. `unset` is `inherit` for inherited properties, else
// `initial`.
function setCascadedValue(
  style: CSSStyleDeclaration,
  element: Element,
  name: string,
  value: string
): void {
  const keyword = value.length <= 7 ? value.trim().toLowerCase() : "";
  const inherits =
    keyword === "inherit" ||
    (keyword === "unset" && (inheritedProperties.has(name) || name.startsWith("--")));
  if (inherits) {
    const root = element.getRootNode() as { host?: Element } | null;
    const parent = element.parentElement ?? root?.host ?? null;
    const inherited =
      parent && isConnectedForStyle(parent) ? computedStyleFor(parent).getPropertyValue(name) : "";
    if (inherited) {
      style.setProperty(name, inherited);
    } else {
      style.removeProperty(name);
    }
  } else if (keyword === "initial" || keyword === "unset") {
    // Set it, since display and the font properties are otherwise filled in
    // from the element's defaults afterwards; currentcolor is resolved when
    // the value is read.
    const initial = initialValues.get(name);
    if (initial && initial !== "currentcolor") {
      style.setProperty(name, initial);
    } else {
      style.removeProperty(name);
    }
  } else {
    style.setProperty(name, value);
  }
}

// A border side whose style is none or hidden has a computed width of 0px.
function zeroBorderWidthsWithoutStyle(style: CSSStyleDeclaration): void {
  for (const side of ["top", "right", "bottom", "left"]) {
    const width = `border-${side}-width`;
    if (!style.getPropertyValue(width)) {
      continue;
    }
    const sideStyle = style.getPropertyValue(`border-${side}-style`).trim().toLowerCase();
    if (sideStyle === "" || sideStyle === "none" || sideStyle === "hidden") {
      style.setProperty(width, "0px");
    }
  }
}

type CascadedDeclaration = {
  important: boolean;
  order: number;
  specificity: number;
  value: string;
};

function applyStyleSheetRules(
  target: Map<string, CascadedDeclaration>,
  sheet: CSSStyleSheet,
  element: Element,
  order: number,
  facts: ElementFacts
): number {
  for (const rule of sheet._cascadeRules()) {
    if (rule instanceof CSSStyleRule) {
      try {
        const specificity = matchingSelectorSpecificity(element, rule.selectorText, facts);
        if (specificity !== null) {
          order = applyRuleDeclarations(target, rule.style, specificity, order);
        }
      } catch {
        continue;
      }
    } else if (rule instanceof CSSMediaRule) {
      if (mediaRuleMatches(rule, element)) {
        order = applyStyleRules(target, rule.cssRules, element, order, facts);
      }
    } else if (rule instanceof CSSScopeRule) {
      order = applyScopeRules(target, rule, element, order);
    }
  }
  return order;
}

function applyStyleRules(
  target: Map<string, CascadedDeclaration>,
  rules: readonly CSSRule[],
  element: Element,
  order: number,
  facts: ElementFacts
): number {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      try {
        const specificity = matchingSelectorSpecificity(element, rule.selectorText, facts);
        if (specificity !== null) {
          order = applyRuleDeclarations(target, rule.style, specificity, order);
        }
      } catch {
        continue;
      }
    } else if (rule instanceof CSSMediaRule) {
      if (mediaRuleMatches(rule, element)) {
        order = applyStyleRules(target, rule.cssRules, element, order, facts);
      }
    } else if (rule instanceof CSSScopeRule) {
      order = applyScopeRules(target, rule, element, order);
    }
  }
  return order;
}

function styleSheetsFor(element: Element): CSSStyleSheet[] {
  const document = element.ownerDocument;
  const root = element.getRootNode() as
    | (Node & {
        adoptedStyleSheets?: CSSStyleSheet[];
        querySelectorAll?: (selector: string) => Iterable<Element>;
      })
    | null;
  const sheets: CSSStyleSheet[] =
    root && root !== document ? [] : [...(document?.styleSheets ?? [])];
  const documentAdopted = (document as unknown as { adoptedStyleSheets?: CSSStyleSheet[] } | null)
    ?.adoptedStyleSheets;
  if (documentAdopted && (!root || root === document)) {
    sheets.push(...documentAdopted);
  }
  if (root && root !== document) {
    if (typeof root.querySelectorAll === "function") {
      for (const styleElement of root.querySelectorAll("style,link")) {
        const sheet = styleSheetForElement(styleElement);
        if (sheet) {
          sheets.push(sheet);
        }
      }
    }
    if (root.adoptedStyleSheets) {
      sheets.push(...root.adoptedStyleSheets);
    }
  }
  const shadowRoot = (element as unknown as { shadowRoot?: typeof root }).shadowRoot;
  if (shadowRoot && typeof shadowRoot.querySelectorAll === "function") {
    for (const styleElement of shadowRoot.querySelectorAll("style,link")) {
      const sheet = styleSheetForElement(styleElement);
      if (sheet) {
        sheets.push(sheet);
      }
    }
    if (shadowRoot.adoptedStyleSheets) {
      sheets.push(...shadowRoot.adoptedStyleSheets);
    }
  }
  return sheets;
}

function styleSheetForElement(element: Element): CSSStyleSheet | null {
  return (
    (element as unknown as { sheet?: CSSStyleSheet | null }).sheet ??
    (element.localName === "style" ? createOwnedStyleSheet(element.textContent) : null)
  );
}

function seedInheritedDeclarations(
  target: Map<string, CascadedDeclaration>,
  element: Element
): void {
  const root = element.getRootNode() as { host?: Element } | null;
  const parent = element.parentElement ?? root?.host ?? null;
  if (!parent || !isConnectedForStyle(parent)) {
    return;
  }
  const parentStyle = computedStyleFor(parent);
  for (let index = 0; index < parentStyle.length; index++) {
    const property = parentStyle.item(index);
    if (inheritedProperties.has(property) || property.startsWith("--")) {
      const value = parentStyle.getPropertyValue(property);
      if (value) {
        target.set(property, { important: false, order: -1, specificity: -1, value });
      }
    }
  }
}

/**
 * The computed value of a property no rule or inherited value sets: its
 * initial value as Chromium serializes it, with `currentcolor` resolved to
 * the element's color. Elements outside a document have no computed style,
 * so they read "" as in browsers.
 */
export function computedDefaultValue(element: Element, name: string): string {
  if (!isConnectedForStyle(element)) {
    return "";
  }
  const property = name.startsWith("--") ? name : name.trim().toLowerCase();
  const initial = initialValues.get(property);
  if (initial !== "currentcolor") {
    return initial ?? "";
  }
  return computedStyleFor(element).getPropertyValue("color") || "rgb(0, 0, 0)";
}

function isConnectedForStyle(element: Element): boolean {
  return (
    element.isConnected ||
    Boolean((element.getRootNode() as { host?: Element } | null)?.host?.isConnected)
  );
}

function seedImportantInheritedDeclarations(
  target: Map<string, CascadedDeclaration>,
  element: Element
): void {
  // Ancestors usually share the same sheets, so the rules that can contribute
  // are selected once per call. Nothing in this walk changes the CSSOM.
  const candidates: InheritedImportantCandidates = new Map();
  let ancestor = element.parentElement;
  while (ancestor) {
    let order = -1_000;
    const facts = new ElementFacts(ancestor);
    for (const sheet of styleSheetsFor(ancestor)) {
      order = applyInheritedImportantRules(
        target,
        sheet._cascadeRules(),
        ancestor,
        order,
        facts,
        candidates
      );
    }
    ancestor = ancestor.parentElement;
  }
}

type InheritedImportantCandidates = Map<readonly CSSRule[], readonly CSSRule[]>;

function applyInheritedImportantRules(
  target: Map<string, CascadedDeclaration>,
  rules: readonly CSSRule[],
  element: Element,
  order: number,
  facts: ElementFacts,
  candidates: InheritedImportantCandidates
): number {
  for (const rule of inheritedImportantCandidates(rules, candidates)) {
    if (rule instanceof CSSStyleRule) {
      const specificity = matchingSelectorSpecificity(element, rule.selectorText, facts);
      if (specificity !== null) {
        order = applyRuleDeclarations(target, rule.style, specificity, order, true);
      }
    } else if (rule instanceof CSSMediaRule && mediaRuleMatches(rule, element)) {
      order = applyInheritedImportantRules(
        target,
        rule.cssRules,
        element,
        order,
        facts,
        candidates
      );
    } else if (rule instanceof CSSScopeRule) {
      order = applyInheritedImportantRules(
        target,
        rule.cssRules,
        element,
        order,
        facts,
        candidates
      );
    }
  }
  return order;
}

// The rules of `rules` that can affect the inherited `!important` pass. A
// style rule without an `!important` inherited declaration changes neither
// the cascade nor `order` there, and matching a selector without `:host` has
// no other effect, so such rules (and groups holding only them) are dropped.
function inheritedImportantCandidates(
  rules: readonly CSSRule[],
  candidates: InheritedImportantCandidates
): readonly CSSRule[] {
  let selected = candidates.get(rules);
  if (selected) {
    return selected;
  }
  selected = rules.filter((rule) => {
    if (rule instanceof CSSStyleRule) {
      return (
        rule.selectorText.includes(":host") ||
        parsedDeclarationsFor(rule.style).hasInheritedImportant
      );
    }
    if (rule instanceof CSSMediaRule || rule instanceof CSSScopeRule) {
      return inheritedImportantCandidates(rule.cssRules, candidates).length > 0;
    }
    return false;
  });
  candidates.set(rules, selected);
  return selected;
}

function applyScopeRules(
  target: Map<string, CascadedDeclaration>,
  rule: CSSScopeRule,
  element: Element,
  order: number
): number {
  const scope = matchingScopeRoot(rule.conditionText, element);
  if (!scope) {
    return order;
  }
  const limitSelector = scopeLimitSelector(rule.conditionText);
  for (const child of rule.cssRules) {
    if (!(child instanceof CSSStyleRule)) {
      continue;
    }
    const selector = child.selectorText.trim();
    const matchesScope = selector === ":scope" && element === scope;
    const limited = Boolean(limitSelector && element.matches(limitSelector));
    const matchesDescendant =
      !matchesScope && !limited && element.matches(normalizeComputedSelector(selector));
    if (matchesScope || matchesDescendant) {
      order = applyRuleDeclarations(target, child.style, selectorSpecificity(selector), order);
    }
  }
  return order;
}

function matchingScopeRoot(conditionText: string, element: Element): Element | null {
  const selector = conditionText.match(/^\(([^)]*)\)/)?.[1]?.trim();
  if (!selector) {
    return null;
  }
  let current: Element | null = element;
  while (current) {
    if (current.matches(selector)) {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

function scopeLimitSelector(conditionText: string): string {
  return conditionText.match(/\bto\s*\(([^)]*)\)/)?.[1]?.trim() ?? "";
}

function applyInlineDeclarations(
  target: Map<string, CascadedDeclaration>,
  cssText: string,
  order: number
): number {
  return applyRuleDeclarations(target, new CSSStyleDeclaration(cssText), inlineSpecificity, order);
}

function applyRuleDeclarations(
  target: Map<string, CascadedDeclaration>,
  declarations: CSSStyleDeclaration,
  specificity: number,
  order: number,
  inheritedImportantOnly = false
): number {
  for (const declaration of parsedDeclarationsFor(declarations).entries) {
    if (inheritedImportantOnly && !declaration.inheritedImportant) {
      continue;
    }
    setCascadedDeclaration(target, declaration.name, declaration.value, {
      important: declaration.important,
      order: order++,
      specificity
    });
    const longhands = shorthandLonghandsOf(declaration.name.toLowerCase());
    if (longhands) {
      // The shorthand's longhands cascade with it, so a longhand declared
      // after it still wins. A value with var() is expanded once the custom
      // properties are known.
      const expanded = declaration.value.includes("var(")
        ? longhands.map((longhand): [string, string] => [
            longhand,
            pendingShorthandValue(declaration.name.toLowerCase(), declaration.value)
          ])
        : (expandShorthand(declaration.name.toLowerCase(), declaration.value) ?? []);
      for (const [longhand, value] of expanded) {
        setCascadedDeclaration(target, longhand, value, {
          important: declaration.important,
          order: order++,
          specificity
        });
      }
    }
    if (declaration.fontSize) {
      setCascadedDeclaration(target, "font-size", declaration.fontSize, {
        important: declaration.important,
        order: order++,
        specificity
      });
    }
  }
  return order;
}

type ParsedDeclaration = {
  name: string;
  value: string;
  important: boolean;
  // An `!important` declaration of an inherited or custom property.
  inheritedImportant: boolean;
  // The font size carried by a `font` shorthand, or "".
  fontSize: string;
};

type ParsedDeclarationBlock = {
  version: number;
  entries: ParsedDeclaration[];
  hasInheritedImportant: boolean;
};

const parsedDeclarationBlocks = new WeakMap<CSSStyleDeclaration, ParsedDeclarationBlock>();

// Parses `declarations.cssText` once per declaration version; rule styles are
// re-read for every element whose computed style is resolved.
function parsedDeclarationsFor(declarations: CSSStyleDeclaration): ParsedDeclarationBlock {
  const version = declarations._declarationVersion();
  const cached = parsedDeclarationBlocks.get(declarations);
  if (cached && cached.version === version && version !== -1) {
    return cached;
  }
  const entries: ParsedDeclaration[] = [];
  let hasInheritedImportant = false;
  for (const declaration of declarations.cssText.split(";")) {
    const [rawName, ...rawValue] = declaration.split(":");
    if (!rawName || rawValue.length === 0) {
      continue;
    }
    const name = rawName.trim();
    const parsed = parseDeclarationValue(rawValue.join(":").trim());
    const inheritedImportant =
      parsed.important && (inheritedProperties.has(name) || name.trim().startsWith("--"));
    hasInheritedImportant ||= inheritedImportant;
    entries.push({
      name,
      value: parsed.value,
      important: parsed.important,
      inheritedImportant,
      fontSize: name.trim().toLowerCase() === "font" ? parseFontSize(parsed.value) : ""
    });
  }
  const block = { version, entries, hasInheritedImportant };
  if (version !== -1) {
    parsedDeclarationBlocks.set(declarations, block);
  }
  return block;
}

function parseDeclarationValue(value: string): { important: boolean; value: string } {
  const important = /!\s*important\s*$/i.test(value);
  return {
    important,
    value: important ? value.replace(/!\s*important\s*$/i, "").trim() : value
  };
}

function setCascadedDeclaration(
  target: Map<string, CascadedDeclaration>,
  name: string,
  value: string,
  next: Omit<CascadedDeclaration, "value">
): void {
  const previous = target.get(name);
  if (
    previous &&
    (previous.important !== next.important
      ? previous.important
      : previous.specificity !== next.specificity
        ? previous.specificity > next.specificity
        : previous.order > next.order)
  ) {
    return;
  }
  target.set(name, { ...next, value });
}

function matchingSelectorSpecificity(
  element: Element,
  selectorText: string,
  facts = new ElementFacts(element)
): number | null {
  let best: number | null = null;
  for (const selector of parsedSelectorList(selectorText)) {
    if (selector.host) {
      if (shadowSelectorMatches(element, selector.source)) {
        best = best === null ? selector.specificity : Math.max(best, selector.specificity);
        continue;
      }
      // A shadow host is featureless to its shadow tree's rules, which only
      // :host can match. The native matcher has no shadow tree context and
      // would match `:not(:host)` there, so leave hosts to the matcher above.
      if (ownShadowRoot(element)) {
        continue;
      }
    }
    if (!selector.normalized || selector.pseudoElement) {
      continue;
    }
    if (selector.compound && !compoundCouldMatch(facts, selector.compound)) {
      continue;
    }
    try {
      if (element.matches(selector.normalized)) {
        best = best === null ? selector.specificity : Math.max(best, selector.specificity);
      }
    } catch {
      continue;
    }
  }
  return best;
}

type ParsedSelector = {
  // One comma-separated part of the selector text, untrimmed.
  source: string;
  // Whether `shadowSelectorMatches` can match it.
  host: boolean;
  normalized: string;
  pseudoElement: boolean;
  specificity: number;
  // Simple selectors from the rightmost compound that every match must
  // satisfy, or null when the compound cannot rule anything out.
  compound: CompoundFilter | null;
};

type CompoundFilter = {
  localName: string | null;
  ids: string[];
  classes: string[];
  attributes: string[];
};

const parsedSelectorLists = new Map<string, ParsedSelector[]>();
const parsedSelectorListLimit = 10_000;

// Selector texts repeat for every element and ancestor whose style is
// resolved, so derive their string-only properties once per text.
function parsedSelectorList(selectorText: string): ParsedSelector[] {
  let parsed = parsedSelectorLists.get(selectorText);
  if (parsed) {
    return parsed;
  }
  recordSelectorAttributeNames(selectorText);
  // Split on top-level commas only: `:is(a, b)` and `:not(.x, #y)` keep theirs.
  parsed = splitTopLevelSelectorList(selectorText).map((source) => {
    const normalized = normalizeComputedSelector(source);
    return {
      source,
      host: source.trim().includes(":host"),
      normalized,
      pseudoElement: normalized !== "" && selectorTargetsPseudoElement(normalized),
      specificity: selectorSpecificity(source),
      compound: normalized ? rightmostCompoundFilter(normalized) : null
    };
  });
  if (parsedSelectorLists.size >= parsedSelectorListLimit) {
    parsedSelectorLists.clear();
  }
  parsedSelectorLists.set(selectorText, parsed);
  return parsed;
}

// Element fields that the compound pre-filter reads, fetched at most once
// while one element is matched against a list of rules.
class ElementFacts {
  readonly element: Element;
  #localName: string | undefined;
  #id: string | undefined;
  #classes: Set<string> | undefined;

  constructor(element: Element) {
    this.element = element;
  }

  get localName(): string {
    return (this.#localName ??= this.element.localName);
  }

  get id(): string {
    return (this.#id ??= this.element.id);
  }

  hasClass(className: string): boolean {
    if (!this.#classes) {
      // Same tokens as `classList.contains`.
      const value = (this.element.getAttribute("class") ?? "").trim();
      this.#classes = new Set(value === "" ? [] : value.split(/[\t\n\f\r ]+/));
    }
    return this.#classes.has(className);
  }
}

function selectorTargetsPseudoElement(selector: string): boolean {
  return /(^|[^:])::[\w-]+|(^|[^:]):(?:after|before|first-letter|first-line)\b/i.test(selector);
}

function rightmostCompoundFilter(selector: string): CompoundFilter | null {
  // Only extract requirements from syntax this fast path understands. In
  // particular, never interpret punctuation in attribute values as selectors,
  // or extract a partial identifier from an escaped or Unicode name.
  if (/[\\\u0080-￿]/.test(selector)) return null;
  const attributeNamesOnly = selector.replace(
    /\[(?:[^\]"']|"[^"]*"|'[^']*')*\]/g,
    (attribute) => `[${attribute.match(/^\[\s*([\w-]+)(?=\s*(?:\]|[~|^$*]?=))/)?.[1] ?? ""}]`
  );
  const filtered = rightmostCompoundSelector(attributeNamesOnly).replace(
    /:(?:has|is|not|where)\([^()]*\)/g,
    ""
  );
  if (!filtered || filtered === "*" || /["'()|&]/.test(filtered)) return null;
  const withoutAttributes = filtered.replace(/\[[\w-]*\]/g, "");
  if (withoutAttributes.includes("[") || withoutAttributes.includes("]")) return null;
  const typeMatch = filtered.match(/^([a-zA-Z][\w-]*|\*)/);
  const filter: CompoundFilter = {
    localName: typeMatch && typeMatch[1] !== "*" ? typeMatch[1].toLowerCase() : null,
    ids: [],
    classes: [],
    attributes: []
  };
  for (const [, id] of withoutAttributes.matchAll(/#([\w-]+)/g)) {
    filter.ids.push(id);
  }
  for (const [, className] of withoutAttributes.matchAll(/\.([\w-]+)/g)) {
    filter.classes.push(className);
  }
  for (const attrMatch of filtered.matchAll(/\[\s*([^\s~|^$*=\]]+)/g)) {
    const attributeName = attrMatch[1];
    if (!attributeName.includes("\\") && !attributeName.includes("|")) {
      filter.attributes.push(attributeName);
    }
  }
  return filter;
}

function compoundCouldMatch(facts: ElementFacts, filter: CompoundFilter): boolean {
  if (filter.localName !== null && filter.localName !== facts.localName) {
    return false;
  }
  for (const id of filter.ids) {
    if (facts.id !== id) {
      return false;
    }
  }
  for (const className of filter.classes) {
    if (!facts.hasClass(className)) {
      return false;
    }
  }
  for (const attributeName of filter.attributes) {
    if (!facts.element.hasAttribute(attributeName)) {
      return false;
    }
  }
  return true;
}

function rightmostCompoundSelector(selector: string): string {
  let bracketDepth = 0;
  let parenDepth = 0;
  for (let index = selector.length - 1; index >= 0; index--) {
    const char = selector[index];
    if (char === "]") {
      bracketDepth++;
    } else if (char === "[") {
      bracketDepth--;
    } else if (char === ")") {
      parenDepth++;
    } else if (char === "(") {
      parenDepth--;
    } else if (
      bracketDepth === 0 &&
      parenDepth === 0 &&
      (char === ">" || char === "+" || char === "~" || /\s/.test(char))
    ) {
      return selector.slice(index + 1).trim();
    }
  }
  return selector.trim();
}

function shadowSelectorMatches(element: Element, selector: string): boolean {
  const trimmed = selector.trim();
  if (!trimmed.includes(":host")) {
    return false;
  }
  const host = shadowHostForElement(element);
  if (!host) {
    return false;
  }
  const contextMatch = trimmed.match(/^:host-context\(([^)]*)\)(.*)$/);
  if (contextMatch) {
    if (!hostMatchesContext(host, contextMatch[1])) {
      return false;
    }
    return shadowHostTailMatches(element, host, contextMatch[2]);
  }
  const hostMatch = trimmed.match(/^:host(?:\(([^)]*)\))?(.*)$/);
  if (hostMatch) {
    const [, hostSelector = "", tail = ""] = hostMatch;
    return hostMatchesContext(host, hostSelector) && shadowHostTailMatches(element, host, tail);
  }
  return false;
}

function shadowHostForElement(element: Element): Element | null {
  const root = element.getRootNode() as { host?: Element } | null;
  const shadowRoot = ownShadowRoot(element);
  return root?.host ?? shadowRoot?.host ?? (shadowRoot ? element : null);
}

/** The element's shadow root, open or closed. */
function ownShadowRoot(element: Element): { host?: Element } | null {
  return (
    (element as unknown as Record<symbol, { host?: Element } | undefined>)[
      Symbol.for("shadowRoot")
    ] ??
    (element as unknown as { shadowRoot?: { host?: Element } | null }).shadowRoot ??
    null
  );
}

function shadowHostTailMatches(element: Element, host: Element, tail: string): boolean {
  const trimmed = tail.trim();
  if (!trimmed) {
    return element === host;
  }
  if (element === host) {
    return false;
  }
  if (trimmed.startsWith(">")) {
    return shadowDirectTailMatches(element, trimmed.slice(1).trim());
  }
  if (trimmed.startsWith("+") || trimmed.startsWith("~")) {
    return false;
  }
  return element.matches(trimmed);
}

function shadowDirectTailMatches(element: Element, selector: string): boolean {
  const root = element.getRootNode();
  if (element.parentNode === root && element.matches(selector)) {
    return true;
  }
  const firstSelector = firstCompoundSelector(selector);
  if (!firstSelector) {
    return false;
  }
  let current = element.parentElement;
  while (current && current.parentNode !== root) {
    current = current.parentElement;
  }
  return Boolean(current?.matches(firstSelector) && element.matches(selector));
}

function firstCompoundSelector(selector: string): string {
  let bracketDepth = 0;
  let parenDepth = 0;
  for (let index = 0; index < selector.length; index++) {
    const char = selector[index];
    if (char === "[") {
      bracketDepth++;
    } else if (char === "]") {
      bracketDepth--;
    } else if (char === "(") {
      parenDepth++;
    } else if (char === ")") {
      parenDepth--;
    } else if (
      bracketDepth === 0 &&
      parenDepth === 0 &&
      (char === ">" || char === "+" || char === "~" || /\s/.test(char))
    ) {
      return selector.slice(0, index).trim();
    }
  }
  return selector.trim();
}

function hostMatchesContext(host: Element, selector: string): boolean {
  const normalized = selector.replace(/:root\s*/g, "").trim();
  return !normalized || host.matches(normalized) || Boolean(host.closest(normalized));
}

function normalizeComputedSelector(selector: string): string {
  return selector
    .trim()
    .replace(/:where\(([^()]*)\)/g, "$1")
    .replace(/:is\(([^()]*)\)/g, "$1")
    .replace(/:scope/g, ":root");
}

// Specificity per Selectors Level 4, from Servo's `selectors` crate, packed
// as `ids << 20 | classes << 10 | types` so packed values compare as
// specificities do. A selector that does not parse counts as 0.
function selectorSpecificity(selector: string): number {
  let specificity = selectorSpecificities.get(selector);
  if (specificity === undefined) {
    specificity = Math.max(0, nativeSelectorSpecificity(selector));
    if (selectorSpecificities.size >= parsedSelectorListLimit) {
      selectorSpecificities.clear();
    }
    selectorSpecificities.set(selector, specificity);
  }
  return specificity;
}

const selectorSpecificities = new Map<string, number>();

// Inline declarations win over every selector: packed specificities stay
// below 2 ** 30.
const inlineSpecificity = 2 ** 30;

function splitTopLevelSelectorList(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < list.length; index++) {
    const character = list[index];
    if (character === "(" || character === "[") {
      depth++;
    } else if (character === ")" || character === "]") {
      depth--;
    } else if (character === "," && depth === 0) {
      parts.push(list.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(list.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

function mediaRuleMatches(rule: CSSMediaRule, element: Element): boolean {
  const window = element.ownerDocument?.defaultView;
  if (!window) {
    return true;
  }
  const conditions = [...rule.conditionText.matchAll(/\(([^)]+)\)/g)].map((match) => match[1]);
  if (conditions.length === 0) {
    return true;
  }
  return conditions.every((condition) => {
    const [rawFeature, rawValue = ""] = condition.split(":");
    const feature = rawFeature.trim().toLowerCase();
    const value = cssLengthToPixels(rawValue.trim(), element, 16);
    switch (feature) {
      case "min-width":
        return window.innerWidth >= value;
      case "max-width":
        return window.innerWidth <= value;
      case "width":
        return window.innerWidth === value;
      case "min-height":
        return window.innerHeight >= value;
      case "max-height":
        return window.innerHeight <= value;
      case "height":
        return window.innerHeight === value;
      default:
        return true;
    }
  });
}

function inheritedFontSize(element: Element): string {
  const parent = element.parentElement;
  return parent?.isConnected ? computedStyleFor(parent).fontSize : "";
}

function normalizeComputedStyleValues(style: CSSStyleDeclaration, element: Element): void {
  if (style.font && !style.fontSize) {
    style.fontSize = parseFontSize(style.font);
  }
  const disableRendering = Boolean(
    element.ownerDocument?.defaultView?.happyDOM?.settings.disableComputedStyleRendering ||
    (element.ownerDocument?.defaultView as unknown as Record<symbol, unknown> | undefined)?.[
      Symbol.for("native-dom.disableComputedStyleRendering")
    ]
  );
  // `color` resolves first: `currentcolor` in the other properties refers to it.
  const color = resolveCssVariables(style.getPropertyValue("color"), style);
  const currentColor =
    resolveComputedColor(color, "") || parentComputedColor(element) || "rgb(0, 0, 0)";
  for (let index = 0; index < style.length; index++) {
    const property = style.item(index);
    let value = resolveCssVariables(style.getPropertyValue(property), style);
    if (!disableRendering) {
      value = convertCssMeasurements(value, element, style);
    }
    value = normalizeComputedValue(property, value, currentColor);
    style.setProperty(property, value);
  }
  if (style.font && style.fontSize) {
    style.font = normalizeComputedValue("font", replaceFontSize(style.font, style.fontSize));
  }
}

function resolveCssVariables(value: string, style: CSSStyleDeclaration): string {
  let resolved = value;
  for (let depth = 0; depth < 20; depth++) {
    const start = resolved.lastIndexOf("var(");
    if (start === -1) {
      break;
    }
    const end = findFunctionEnd(resolved, start + 3);
    if (end === -1) {
      return "";
    }
    const content = resolved.slice(start + 4, end);
    const [name, fallback = ""] = splitCssFunctionArguments(content);
    const replacement = style.getPropertyValue(name.trim()) || fallback.trim();
    if (!replacement) {
      return "";
    }
    resolved = resolved.slice(0, start) + replacement + resolved.slice(end + 1);
  }
  return resolved.trim();
}

function findFunctionEnd(source: string, openParen: number): number {
  let depth = 0;
  for (let index = openParen; index < source.length; index++) {
    if (source[index] === "(") {
      depth++;
    } else if (source[index] === ")") {
      depth--;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

function splitCssFunctionArguments(content: string): [string, string?] {
  let depth = 0;
  for (let index = 0; index < content.length; index++) {
    if (content[index] === "(") {
      depth++;
    } else if (content[index] === ")") {
      depth--;
    } else if (content[index] === "," && depth === 0) {
      return [content.slice(0, index), content.slice(index + 1)];
    }
  }
  return [content];
}

function convertCssMeasurements(
  value: string,
  element: Element,
  style: CSSStyleDeclaration
): string {
  return value.replace(
    /(-?\d*\.?\d+)(rem|em|vw|vh|vmin|vmax|cm|mm|in|pt|pc|q)\b/gi,
    (_match, raw, unit) => {
      const pixels = cssLengthToPixels(`${raw}${unit}`, element, pixelValue(style.fontSize) || 16);
      return `${trimPixelValue(pixels)}px`;
    }
  );
}

function cssLengthToPixels(value: string, element: Element, emSize: number): number {
  const match = value
    .trim()
    .match(/^(-?\d*\.?\d+)(rem|em|vw|vh|vmin|vmax|cm|mm|in|pt|pc|q|px|%)$/i);
  if (!match) {
    return Number.NaN;
  }
  const number = Number(match[1]);
  const unit = match[2].toLowerCase();
  const window = element.ownerDocument?.defaultView;
  switch (unit) {
    case "px":
      return number;
    case "%":
      return (number / 100) * emSize;
    case "rem":
      return number * rootFontSize(element);
    case "em":
      return number * emSize;
    case "vw":
      return number * ((window?.innerWidth ?? 0) / 100);
    case "vh":
      return number * ((window?.innerHeight ?? 0) / 100);
    case "vmin":
      return number * (Math.min(window?.innerWidth ?? 0, window?.innerHeight ?? 0) / 100);
    case "vmax":
      return number * (Math.max(window?.innerWidth ?? 0, window?.innerHeight ?? 0) / 100);
    case "cm":
      return number * 37.7812;
    case "mm":
      return number * 3.7781;
    case "in":
      return number * 96;
    case "pt":
      return number * 1.3281;
    case "pc":
      return number * 16;
    case "q":
      return number * 0.945;
    default:
      return Number.NaN;
  }
}

function rootFontSize(element: Element): number {
  const root = element.ownerDocument?.documentElement;
  if (!root || root === element) {
    return 16;
  }
  const fontSize = computedStyleFor(root).fontSize;
  if (fontSize.trim().endsWith("%")) {
    return cssLengthToPixels(fontSize, element, 16) || 16;
  }
  return pixelValue(fontSize) || 16;
}

function trimPixelValue(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
}

// The computed `color` of the element's parent, which `color: currentcolor`
// takes.
function parentComputedColor(element: Element): string {
  const parent = element.parentElement;
  return parent?.isConnected ? computedStyleFor(parent).color : "";
}

// Shorthands whose computed value serializes their color component
// resolved. `background` is left alone: its url() and image tokens would
// need a full parse.
const colorShorthandProperties = new Set([
  "border",
  "border-top",
  "border-right",
  "border-bottom",
  "border-left",
  "border-block",
  "border-block-start",
  "border-block-end",
  "border-inline",
  "border-inline-start",
  "border-inline-end",
  "outline",
  "column-rule",
  "text-decoration"
]);

function normalizeComputedValue(name: string, value: string, currentColor = ""): string {
  if (currentColor && colorProperties.has(name)) {
    return resolveComputedColor(value, currentColor) ?? value;
  }
  if (currentColor && colorShorthandProperties.has(name)) {
    return resolveComputedColorTokens(value, currentColor);
  }
  if (name === "font") {
    return value
      .replace(/\s*\/\s*/g, " / ")
      .replace(/,\s*/g, ", ")
      .replace(/"([A-Za-z]+)"/g, "$1");
  }
  return value;
}

function parseFontSize(font: string): string {
  return font.trim().match(/^-?\d*\.?\d+(?:px|rem|em|pt|pc|cm|mm|q|%)\b/i)?.[0] ?? "";
}

function replaceFontSize(font: string, fontSize: string): string {
  return font.replace(/^\s*-?\d*\.?\d+(?:px|rem|em|pt|pc|cm|mm|q)(?:\s*\/\s*[\d.]+)?/i, (match) => {
    const slash = match.match(/\/\s*[\d.]+/);
    return slash ? `${fontSize} ${slash[0]}` : fontSize;
  });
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

  const display = style.display || defaultDisplayFor(node.localName);
  const isBlock = !isRoot && isInnerTextBlockDisplay(display);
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

function appendCssText(target: CSSStyleDeclaration, cssText: string): void {
  target.cssText = [target.cssText, cssText].filter(Boolean).join(" ");
}

// Reads a resolved pixel length. Values that still need layout to resolve,
// such as percentages, `auto`, or `calc()`, count as 0 rather than having
// their leading number read as pixels.
function pixelValue(value: string): number {
  const match = /^\s*(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(?:px)?\s*$/i.exec(value);
  return match ? Number(match[1]) : 0;
}
