import { DOMException } from "../errors.js";
import type { Element } from "../index.js";
import { bumpCssMutationVersion } from "./css-namespace.js";
import type { CSSRule, StyloRuleBlock } from "./cssom.js";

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

export function throwStyloMutateError(code: number, ruleText: string): void {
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
