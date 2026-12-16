import { beginPrototypeSetup } from "../prototype-setup.js";
import { setAttributeOf } from "../attribute-access.js";
import { DOMException } from "../errors.js";
import type { Element } from "../index.js";
import { type TypeTable, typeTableGet, typeTableWith } from "../type-table.js";
import { bumpCssMutationVersion, noteCssomText } from "./css-namespace.js";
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
  /** Fused setProperty directly onto an element's style attribute: 0=no-op, 1=written, 2=written+mayAnimate. */
  setPropertyOnElement?(
    document: unknown,
    elementId: number,
    name: string,
    value: string,
    important: boolean
  ): number;
  /** Deferred setProperty: marks element's style attribute dirty without serializing cssText. */
  setPropertyDeferred?(
    document: unknown,
    elementId: number,
    name: string,
    value: string,
    important: boolean
  ): number;
  /** Deferred removeProperty: returns null if absent, else previous value with style marked dirty. */
  removePropertyDeferred?(document: unknown, elementId: number, name: string): string | null;
  /** removeProperty without cssText serialization: null if absent, else previous value. */
  removePropertyIfPresent?(name: string): string | null;
  /** Flushes serialized cssText directly into an element's style attribute in Rust. */
  syncStyleAttribute?(document: unknown, elementId: number): void;
  /** setAttribute("style", cssText) with cssText serialized in Rust (see the method's doc). */
  writeStyleAttribute?(document: unknown, elementId: number): void;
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

// The declaration behind each Proxy that CSSStyleDeclaration's constructor returns, except
// getComputedStyle's (see ComputedDeclarationProxy).
const declarationTargets = new WeakMap<object, CSSStyleDeclaration>();

// A base class whose constructor returns its argument, so that a subclass adds its private
// field to that object (here, a Proxy) instead of a new one.
class ReturnArgument {
  constructor(value: object) {
    return value;
  }
}

// getComputedStyle's declaration behind its Proxy, as a private field of the Proxy itself:
// one is created per call, and a WeakMap entry was most of the call's cost (about 0.4 us of
// 0.6 us, plus an ephemeron for every GC to trace). The field costs about 160 bytes on the
// Proxy, against about 40 for the entry, which only a script holding the declaration keeps.
// A private brand check runs no trap, so a Proxy around the Proxy or an object inheriting
// from it still isn't a declaration.
class ComputedDeclarationProxy extends ReturnArgument {
  readonly #declaration: CSSStyleDeclaration;

  constructor(proxy: object, declaration: CSSStyleDeclaration) {
    super(proxy);
    this.#declaration = declaration;
  }

  static declarationOf(value: object): CSSStyleDeclaration | undefined {
    return #declaration in value ? (value as ComputedDeclarationProxy).#declaration : undefined;
  }
}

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
let computedDeclarationFor: (
  element: Element,
  pseudo: string,
  initialProperty?: string
) => CSSStyleDeclaration = () => new CSSStyleDeclaration();
let usedValueFor: (element: Element, property: string) => string | null = () => null;

export function enableComputedDeclarations(
  computed: (element: Element, pseudo: string, initialProperty?: string) => CSSStyleDeclaration,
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

// The attribute setters' path into CSSStyleDeclaration (set in its static block).
let setStyleAttribute: (declaration: CSSStyleDeclaration, property: string, value: unknown) => void;

// Types for the attributes the runtime and its tests use; every property has its
// accessors on the prototype (see the end of this file).
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
export interface CSSStyleDeclaration {
  [Symbol.iterator](): ArrayIterator<string>;
  display: string;
  flexDirection: string;
  background: string;
  backgroundColor: string;
  color: string;
  cursor: string;
  direction: string;
  font: string;
  fontSize: string;
  visibility: string;
  pointerEvents: string;
  opacity: string;
  outlineColor: string;
  outlineStyle: string;
  outlineWidth: string;
  outline: string;
  animation: string;
  content: string;
  width: string;
  inlineSize: string;
  minWidth: string;
  height: string;
  blockSize: string;
  border: string;
  borderColor: string;
  borderRadius: string;
  clip: string;
  clipPath: string;
  caretColor: string;
  margin: string;
  overflow: string;
  padding: string;
  whiteSpace: string;
  wordWrap: string;
  transitionDuration: string;
  animationDuration: string;
  animationName: string;
  top: string;
  right: string;
  bottom: string;
  left: string;
  position: string;
  transform: string;
  transformOrigin: string;
  WebkitTransform: string;
  boxSizing: string;
  zIndex: string;
  touchAction: string;
  userSelect: string;
}

// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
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
  #nativeReads: TypeTable<string> | null = null;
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
      if (computedElement === null) {
        declarationTargets.set(proxy, this);
      } else {
        new ComputedDeclarationProxy(proxy, this);
      }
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
    const target = declarationTargets.get(value) ?? ComputedDeclarationProxy.declarationOf(value);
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
        this.#storeNativeRead("", text);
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
   * or undefined; the caller reads it and stores it with #storeNativeRead.
   */
  #nativeRead(key: string): string | undefined {
    return this.#nativeReadVersion === this.#version
      ? typeTableGet(this.#nativeReads, key)
      : undefined;
  }

  #storeNativeRead(key: string, value: string): void {
    if (this.#nativeReadVersion !== this.#version) {
      this.#nativeReads = null;
      this.#nativeReadVersion = this.#version;
    }
    this.#nativeReads = typeTableWith(this.#nativeReads, key, value);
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
    if (sync && this.#element) {
      // If the element has a deferred inline style and an observer was attached since the
      // last write, flush before overwriting #pendingText so oldValue sees the prior cssText.
      this.#element._flushDirtyStyleIfNeeded();
    }
    if (this.parentRule) {
      noteCssomText(String(value));
    }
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
        const name = propertyNameArgument(declaration.slice(0, colon).trim());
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

  item(index: number): string {
    const self = CSSStyleDeclaration.#target(this);
    if (arguments.length === 0) {
      throw missingArguments("item", 1, 0);
    }
    // WebIDL's unsigned long: "1" is 1, -1 is 2^32 - 1, NaN is 0.
    const position = Number(index) >>> 0;
    const computed = self.#computed();
    if (computed) {
      return computed.item(position);
    }
    const stylo = self.#stylo();
    if (stylo) {
      return stylo.item(position);
    }
    return self.#descriptors ? ([...self.#descriptors.keys()][position] ?? "") : "";
  }

  getPropertyValue(name: string): string {
    const self = CSSStyleDeclaration.#target(this);
    if (arguments.length === 0) {
      throw missingArguments("getPropertyValue", 1, 0);
    }
    return self._propertyValue(propertyNameArgument(name));
  }

  /**
   * Internal: getPropertyValue with a CSS property name, which the attribute getters
   * pass; StyloComputedStyle overrides it.
   */
  _propertyValue(property: string): string {
    const self = CSSStyleDeclaration.#target(this);
    const element = self.#computedElement;
    if (element) {
      if (self.#computedPseudo === "") {
        const used = usedValueFor(element, property);
        if (used != null) {
          return used;
        }
      }
      return computedDeclarationFor(element, self.#computedPseudo, property)._propertyValue(
        property
      );
    }
    const stylo = self.#stylo();
    if (stylo) {
      let value = self.#nativeRead(property);
      if (value === undefined) {
        value = stylo.getPropertyValue(property);
        self.#storeNativeRead(property, value);
      }
      return value;
    }
    return self.#descriptors?.get(property)?.value ?? "";
  }

  getPropertyPriority(name: string): string {
    const self = CSSStyleDeclaration.#target(this);
    if (arguments.length === 0) {
      throw missingArguments("getPropertyPriority", 1, 0);
    }
    const property = propertyNameArgument(name);
    const computed = self.#computed();
    if (computed) {
      return computed.getPropertyPriority(property);
    }
    const stylo = self.#stylo();
    if (stylo) {
      return stylo.getPropertyPriority(property);
    }
    return self.#descriptors?.get(property)?.priority ?? "";
  }

  // CSSOM's setProperty: `value` and `priority` are [LegacyNullToEmptyString], so null is
  // "" (which removes the property) and undefined is "undefined" (an invalid value).
  setProperty(name: string, value: string | number | null, priority: string | null = ""): void {
    const self = CSSStyleDeclaration.#target(this);
    if (arguments.length < 2) {
      throw missingArguments("setProperty", 2, arguments.length);
    }
    self.#setProperty(
      propertyNameArgument(name),
      value === null ? "" : String(value),
      priority === null ? "" : String(priority),
      false
    );
  }

  static {
    setStyleAttribute = (declaration, property, value) => {
      CSSStyleDeclaration.#target(declaration).#setProperty(
        property,
        value === null ? "" : String(value),
        "",
        true
      );
    };
  }

  // setProperty's steps, which the attribute setters take with a CSS property name.
  #setProperty(property: string, text: string, priority: string, attribute: boolean): void {
    if (this.#computedElement) {
      throw readonlyComputedStyle(
        attribute
          ? `Failed to set a named property '${property}'`
          : "Failed to execute 'setProperty'",
        `the '${property}' property is read-only`
      );
    }
    if (text === "") {
      this.#removeProperty(property);
      return;
    }
    const lowerPriority = priority === "" ? "" : asciiLowercase(priority);
    if (lowerPriority !== "" && lowerPriority !== "important") {
      return;
    }
    const stylo = this.#stylo();
    if (stylo) {
      // An inline style writes its attribute back, so it takes the new text in the same
      // call; a rule's block isn't serialized on every write. A blank value doesn't parse,
      // except as a custom property's.
      if (this.#element) {
        const important = lowerPriority === "important";
        const direct = this.#element._setInlineStyleProperty(stylo, property, text, important);
        if (direct !== -1) {
          if (direct === 1) {
            this.#changed();
          }
          return;
        }
        const cssText = stylo.setPropertyCssText(property, text, important);
        if (cssText !== null) {
          this.#changed();
          this.#syncText(cssText);
        }
      } else if (stylo.setProperty(property, text, lowerPriority === "important") === 1) {
        // A rule's transition or animation may apply to any document.
        noteCssomText(property);
        this.#changed();
      }
      return;
    }
    const trimmed = text.trim();
    if (trimmed === "") {
      return;
    }
    (this.#descriptors ??= new Map()).set(property, { value: trimmed, priority: lowerPriority });
    this.#changed();
  }

  removeProperty(name: string): string {
    const self = CSSStyleDeclaration.#target(this);
    if (arguments.length === 0) {
      throw missingArguments("removeProperty", 1, 0);
    }
    return self.#removeProperty(propertyNameArgument(name));
  }

  /** Internal: flushes this declaration block's cssText directly into native-core. */
  _syncDirtyStyleToElement(nativeDocument: unknown, elementId: number): void {
    const self = CSSStyleDeclaration.#target(this);
    const stylo = self.#stylo();
    if (stylo && typeof stylo.syncStyleAttribute === "function") {
      stylo.syncStyleAttribute(nativeDocument, elementId);
    } else if (self.#element) {
      self.#element._setStyleAttributeFromDeclaration(self.cssText);
    }
  }

  /**
   * Internal: sets the `style` attribute of the element being inserted to this block's
   * text, written in native-core without a JS string; the style engine then takes the
   * parsed block instead of parsing the text again. False when the binding can't, and
   * the caller sets the attribute from `_materializePendingCssText()`.
   */
  _writeStyleAttribute(nativeDocument: unknown, elementId: number): boolean {
    const stylo = CSSStyleDeclaration.#target(this).#stylo();
    if (stylo && typeof stylo.writeStyleAttribute === "function") {
      stylo.writeStyleAttribute(nativeDocument, elementId);
      return true;
    }
    return false;
  }

  /** Internal: serializes this declaration block once for a deferred pending-init element. */
  _materializePendingCssText(): string {
    const self = CSSStyleDeclaration.#target(this);
    return self.cssText;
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
      if (this.#element) {
        const direct = this.#element._removeInlineStyleProperty(stylo, normalized);
        if (direct !== undefined) {
          if (direct !== null) {
            this.#changed();
            return direct;
          }
          return "";
        }
      }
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
      bumpCssMutationVersion(this.parentRule.parentStyleSheet);
    }
  }

  /**
   * Writes the declarations back to the style attribute after a change. Emptying them
   * leaves `style=""`, as in Chromium.
   */
  #sync(): void {
    const element = this.#element;
    if (element) {
      const created = !element._hasStyleAttributeUnobserved();
      setAttributeOf(element, "style", this.cssText);
      if (created) {
        element._noteStyleAttributeCreatedByDeclaration();
      }
    }
  }

  /** #sync with the declarations' new text, already serialized, which cssText then reads. */
  #syncText(cssText: string): void {
    this.#storeNativeRead("", cssText);
    if (this.#element) {
      this.#element._setStyleAttributeFromDeclaration(cssText);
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
`;

/**
 * In realm mode (@native-dom/vitest's vmThreads and vmForks pools) each test file's vm
 * context runs the runtime again; the worker gives every realm one cache, under this symbol
 * on the realm's global, for data that comes out the same in each realm (vitest's
 * node/realm.ts). The symbol is there only while the runtime script runs, so it is read here,
 * at the top level.
 */
const realmSharedData = (globalThis as Record<symbol, unknown>)[
  Symbol.for("native-dom.realm-shared-data")
] as { data<T>(key: string, compute: () => T): T } | undefined;

/**
 * `compute()`, or in a realm the value the worker's first realm computed for `key`. The
 * value must be JSON: the worker keeps a copy made in its own realm, so the cache holds no
 * realm's objects, and every realm gets that copy, so callers must not mutate or expose it.
 */
function realmSharedValue<T>(key: string, compute: () => T): T {
  return realmSharedData === undefined ? compute() : realmSharedData.data(key, compute);
}

// Each property's attributes: the camelCase name, the CSS name (`margin-top`,
// `-webkit-box-shadow`) and, for a -webkit- property, the capital-W name
// (`WebkitBoxShadow`, React's spelling). Chromium has these and no Moz, ms or O ones.
// They share one getter and setter, which take getPropertyValue's and setProperty's
// steps with the CSS name, so null removes the property and undefined is an invalid
// value.
defineStyleAttributes(CSSStyleDeclaration.prototype as unknown as Record<string, unknown>);

// A function of its own, not top-level code: its loop is long enough for V8 to compile
// the function it runs in with Sparkplug, which for the bundle's top level is about
// 540 KB of machine code kept for the process.
function defineStyleAttributes(prototype: Record<string, unknown>): void {
  // Adding ~1,600 accessors to a fast-mode prototype one by one costs tens of ms.
  beginPrototypeSetup(prototype);
  // Pre-flattened table avoids per-property tuple/array allocations and regex work on cold load.
  // The cached array belongs to the worker in realm mode; index it directly to avoid creating
  // cross-realm iterators in each file (t611).
  const flat = realmSharedValue("styleAttributesFlat", buildStyleAttributeFlatTable);
  for (let i = 0; i < flat.length;) {
    const property = flat[i++]!;
    const attribute = flat[i++]!;
    const descriptor: PropertyDescriptor = {
      configurable: true,
      enumerable: true,
      get(this: CSSStyleDeclaration): string {
        return this._propertyValue(property);
      },
      set(this: CSSStyleDeclaration, value: unknown): void {
        setStyleAttribute(this, property, value);
      }
    };
    Object.defineProperty(prototype, attribute, descriptor);
    if (property !== attribute) {
      Object.defineProperty(prototype, property, descriptor);
      if (property.charCodeAt(0) === 45 /* "-" */) {
        Object.defineProperty(prototype, `W${attribute.slice(1)}`, descriptor);
      }
    }
  }
}

/** Flat `[property, attribute, ...]` pairs built in one C++ RegExp pass without per-item tuples. */
function buildStyleAttributeFlatTable(): string[] {
  const trimmed = cssStyleDeclarationPropertyNames.trim();
  const attrs = trimmed.split(/\s+/);
  const props = trimmed
    .replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`)
    .split(/\s+/);
  const out: string[] = [];
  for (let i = 0; i < attrs.length; i++) {
    const attribute = attrs[i]!;
    // `cssFloat` already aliases `float` with the same shared getter/setter descriptor.
    if (attribute === "float") {
      continue;
    }
    let property = props[i]!;
    if (attribute === "cssFloat") {
      property = "float";
    } else if (property.startsWith("webkit-")) {
      property = `-${property}`;
    }
    out.push(property, attribute);
  }
  return out;
}

// Declarations iterate their property names, as interfaces with an indexed getter do.
Object.defineProperty(CSSStyleDeclaration.prototype, Symbol.iterator, {
  configurable: true,
  enumerable: false,
  writable: true,
  value: Array.prototype.values
});

/**
 * A property name passed to getPropertyValue, setProperty and the like: a custom
 * property's as is, any other ASCII-lowercased (CSSOM); not trimmed or camel-cased.
 */
function propertyNameArgument(name: unknown): string {
  const text = typeof name === "string" ? name : String(name);
  return text.startsWith("--") ? text : asciiLowercase(text);
}

function asciiLowercase(text: string): string {
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code >= 65 && code <= 90) {
      return text.replace(/[A-Z]+/g, (upper) => upper.toLowerCase());
    }
  }
  return text;
}

function missingArguments(method: string, required: number, present: number): TypeError {
  return new TypeError(
    `Failed to execute '${method}' on 'CSSStyleDeclaration': ${required} argument${
      required === 1 ? "" : "s"
    } required, but only ${present} present.`
  );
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
