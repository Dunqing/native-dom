// Reflected content attributes (HTML Standard, "Reflecting content attributes
// in IDL attributes") that interfaces expose without other behavior: mostly
// the obsolete presentational attributes of the "Obsolete features" section,
// which Chromium still exposes. Each one is an accessor on its interface's
// prototype, enumerable as Web IDL attributes are.
import { beginPrototypeSetup } from "./prototype-setup.js";
import { getAttributeOf, hasAttributeOf, setAttributeOf } from "./attribute-access.js";
import { HTML_NAMESPACE } from "./dom/node-helpers.js";
import { resolveUrlAgainst } from "./dom-utils.js";
import { toggleBooleanAttribute } from "./html-helpers.js";
import { DOMException } from "./errors.js";
import type { CharacterData, Document, DocumentFragment, Element, Node } from "./index.js";

export type Reflection =
  | "string"
  /** [LegacyNullToEmptyString] DOMString. */
  | "string?"
  | "boolean"
  | "url"
  | "long"
  | { unsigned: number; min?: number; max?: number }
  | { keywords: readonly string[]; missing?: string; invalid?: string };

export interface ReflectedAttribute {
  type: Reflection;
  /** The content attribute, when it isn't the lowercase IDL name. */
  attribute?: string;
}

type ReflectionTable = Record<string, Reflection | ReflectedAttribute>;

const MAX_LONG = 2147483647;

/** The HTML Standard's rules for parsing integers, or null on failure. */
export function parseHTMLInteger(value: string): number | null {
  let index = 0;
  while (index < value.length && isAsciiWhitespace(value.charCodeAt(index))) {
    index++;
  }
  let sign = 1;
  if (value[index] === "-") {
    sign = -1;
    index++;
  } else if (value[index] === "+") {
    index++;
  }
  const start = index;
  while (index < value.length && value.charCodeAt(index) >= 48 && value.charCodeAt(index) <= 57) {
    index++;
  }
  if (index === start) {
    return null;
  }
  // `+ 0` turns -0 into 0.
  return sign * Number(value.slice(start, index)) + 0;
}

function isAsciiWhitespace(code: number): boolean {
  return code === 9 || code === 10 || code === 12 || code === 13 || code === 32;
}

/** A reflected `long`: the attribute's integer, or `fallback` outside the long range. */
export function reflectedLong(value: string | null, fallback: number): number {
  const parsed = value === null ? null : parseHTMLInteger(value);
  return parsed === null || parsed < -MAX_LONG - 1 || parsed > MAX_LONG ? fallback : parsed;
}

/** Web IDL's conversion to `long`. */
export function toIDLLong(value: unknown): number {
  return Number(value) | 0;
}

/**
 * A reflected `unsigned long`, clamped to [min, max] when they are given.
 * Chromium clamps a clamped attribute's values above the long range to max
 * too, where the HTML Standard returns the default.
 */
export function reflectedUnsignedLong(
  value: string | null,
  fallback: number,
  min?: number,
  max?: number
): number {
  const parsed = value === null ? null : parseHTMLInteger(value);
  if (parsed === null || parsed < 0 || (max === undefined && parsed > MAX_LONG)) {
    return fallback;
  }
  return Math.min(Math.max(parsed, min ?? 0), max ?? MAX_LONG);
}

/** The content attribute value an `unsigned long` setter writes. */
export function unsignedLongAttributeValue(value: unknown, fallback: number): string {
  const number = Number(value) >>> 0;
  return String(number > MAX_LONG ? fallback : number);
}

/**
 * A reflected `unsigned long` limited to only positive numbers with fallback (textarea cols
 * and rows, input size): `fallback` for a missing, invalid or zero value.
 */
export function reflectedPositiveWithFallback(value: string | null, fallback: number): number {
  const parsed = value === null ? null : parseHTMLInteger(value);
  return parsed === null || parsed <= 0 || parsed > MAX_LONG ? fallback : parsed;
}

/** The content attribute value that setting a positive-with-fallback attribute writes. */
export function positiveWithFallbackAttributeValue(value: unknown, fallback: number): string {
  const number = Number(value) >>> 0;
  return String(number === 0 || number > MAX_LONG ? fallback : number);
}

/**
 * A reflected `long` limited to only non-negative numbers (maxLength, minLength): -1 for a
 * missing, invalid or negative value.
 */
export function reflectedNonNegativeLong(value: string | null): number {
  const parsed = value === null ? null : parseHTMLInteger(value);
  return parsed === null || parsed < 0 || parsed > MAX_LONG ? -1 : parsed;
}

/** Setting a non-negative `long`: a negative value throws IndexSizeError. */
export function nonNegativeLongAttributeValue(
  value: unknown,
  member: string,
  interfaceName: string
): string {
  const number = toIDLLong(value);
  if (number < 0) {
    throw new DOMException(
      `Failed to set the '${member}' property on '${interfaceName}': The value provided (${number}) is negative.`,
      "IndexSizeError"
    );
  }
  return String(number);
}

/** A reflected enumerated attribute's state: its canonical keyword, or the missing or invalid default. */
export function reflectedKeyword(
  value: string | null,
  keywords: readonly string[],
  missing = "",
  invalid = missing
): string {
  if (value === null) {
    return missing;
  }
  const lower = value.toLowerCase();
  return keywords.includes(lower) ? lower : invalid;
}

function descriptorFor(name: string, entry: Reflection | ReflectedAttribute): PropertyDescriptor {
  const { type, attribute: content = name.toLowerCase() } =
    typeof entry === "object" && "type" in entry ? entry : { type: entry, attribute: undefined };
  let get: (this: Element) => unknown;
  let set: (this: Element, value: unknown) => void = function (value) {
    setAttributeOf(this, content, String(value));
  };
  if (type === "string" || type === "string?") {
    get = function () {
      return getAttributeOf(this, content) ?? "";
    };
    if (type === "string?") {
      set = function (value) {
        setAttributeOf(this, content, value === null ? "" : String(value));
      };
    }
  } else if (type === "boolean") {
    get = function () {
      return hasAttributeOf(this, content);
    };
    set = function (value) {
      toggleBooleanAttribute(this, content, Boolean(value));
    };
  } else if (type === "url") {
    get = function () {
      const value = getAttributeOf(this, content);
      // An empty value resolves to the document's base URL.
      return value === null
        ? ""
        : resolveUrlAgainst(value, this.ownerDocument?.baseURI ?? "about:blank");
    };
  } else if (type === "long") {
    get = function () {
      return reflectedLong(getAttributeOf(this, content), 0);
    };
    set = function (value) {
      setAttributeOf(this, content, String(toIDLLong(value)));
    };
  } else if ("unsigned" in type) {
    const { unsigned: fallback, min, max } = type;
    get = function () {
      return reflectedUnsignedLong(getAttributeOf(this, content), fallback, min, max);
    };
    set = function (value) {
      setAttributeOf(this, content, unsignedLongAttributeValue(value, fallback));
    };
  } else {
    const { keywords, missing, invalid } = type;
    get = function () {
      return reflectedKeyword(getAttributeOf(this, content), keywords, missing, invalid);
    };
  }
  return { configurable: true, enumerable: true, ...accessorNames(name, get, set) };
}

/** Names the accessor functions "get x" and "set x", as Web IDL does. */
function accessorNames<
  G extends (...args: never[]) => unknown,
  S extends (...args: never[]) => unknown
>(name: string, get: G, set?: S): { get: G; set?: S } {
  Object.defineProperty(get, "name", { value: `get ${name}` });
  if (set) {
    Object.defineProperty(set, "name", { value: `set ${name}` });
  }
  return set ? { get, set } : { get };
}

/** Defines the table's reflected attributes on `prototype`, keeping members it already has. */
export function defineReflectedAttributes(prototype: object, table: ReflectionTable): void {
  beginPrototypeSetup(prototype);
  for (const [name, entry] of Object.entries(table)) {
    if (!Object.prototype.hasOwnProperty.call(prototype, name)) {
      Object.defineProperty(prototype, name, descriptorFor(name, entry));
    }
  }
}

/** Defines constants on an interface object and its prototype, as Web IDL does. */
export function defineIDLConstants(
  constructor: { prototype: object },
  constants: Record<string, number>
): void {
  for (const target of [constructor, constructor.prototype]) {
    for (const [name, value] of Object.entries(constants)) {
      if (!Object.prototype.hasOwnProperty.call(target, name)) {
        Object.defineProperty(target, name, { value, enumerable: true });
      }
    }
  }
}

// Obsolete but conforming-to-implement attributes ("Obsolete features" in the
// HTML Standard), by interface.
const align = "string";
const sectionAttributes: ReflectionTable = {
  align,
  ch: { type: "string", attribute: "char" },
  chOff: { type: "string", attribute: "charoff" },
  vAlign: "string"
};

export const LEGACY_REFLECTED_ATTRIBUTES: Record<string, ReflectionTable> = {
  HTMLAnchorElement: { coords: "string", charset: "string", rev: "string", shape: "string" },
  HTMLAreaElement: { noHref: "boolean" },
  HTMLBodyElement: {
    link: "string?",
    vLink: "string?",
    aLink: "string?",
    bgColor: "string?",
    background: "string"
  },
  HTMLBRElement: { clear: "string" },
  HTMLTableCaptionElement: { align },
  HTMLTableColElement: {
    span: { unsigned: 1, min: 1, max: 1000 },
    ...sectionAttributes,
    width: "string"
  },
  HTMLDirectoryElement: { compact: "boolean" },
  HTMLDivElement: { align },
  HTMLDListElement: { compact: "boolean" },
  HTMLEmbedElement: { align },
  HTMLFontElement: { color: "string?", face: "string", size: "string" },
  HTMLFormElement: { rel: "string" },
  HTMLFrameElement: {
    name: "string",
    scrolling: "string",
    src: "url",
    frameBorder: "string",
    longDesc: "url",
    noResize: "boolean",
    marginHeight: "string?",
    marginWidth: "string?"
  },
  HTMLFrameSetElement: { cols: "string", rows: "string" },
  HTMLHeadingElement: { align },
  HTMLHRElement: {
    align,
    color: "string",
    noShade: "boolean",
    size: "string",
    width: "string"
  },
  HTMLHtmlElement: { version: "string" },
  HTMLIFrameElement: {
    allowFullscreen: "boolean",
    align,
    scrolling: "string",
    frameBorder: "string",
    longDesc: "url",
    marginHeight: "string?",
    marginWidth: "string?",
    // Chromium: "auto" is a keyword, and the default (the standard has eager).
    loading: { keywords: ["lazy", "eager", "auto"], missing: "auto" }
  },
  HTMLImageElement: {
    lowsrc: "url",
    align,
    hspace: { unsigned: 0 },
    vspace: { unsigned: 0 },
    longDesc: "url",
    border: "string?",
    fetchPriority: { keywords: ["high", "low", "auto"], missing: "auto" }
  },
  HTMLInputElement: { align, useMap: "string", dirName: "string" },
  HTMLLegendElement: { align },
  HTMLLinkElement: {
    charset: "string",
    rev: "string",
    target: "string",
    integrity: "string",
    imageSrcset: { type: "string", attribute: "imagesrcset" },
    imageSizes: { type: "string", attribute: "imagesizes" }
  },
  HTMLMarqueeElement: {
    behavior: { keywords: ["scroll", "slide", "alternate"], missing: "scroll" },
    bgColor: "string",
    direction: { keywords: ["up", "right", "down", "left"], missing: "left" },
    height: "string",
    hspace: { unsigned: 0 },
    scrollAmount: { unsigned: 6 },
    scrollDelay: { unsigned: 85 },
    trueSpeed: "boolean",
    vspace: { unsigned: 0 },
    width: "string"
  },
  HTMLMenuElement: { compact: "boolean" },
  HTMLMetaElement: { media: "string" },
  HTMLObjectElement: {
    align,
    archive: "string",
    code: "string",
    declare: "boolean",
    hspace: { unsigned: 0 },
    standby: "string",
    vspace: { unsigned: 0 },
    codeBase: "url",
    codeType: "string",
    useMap: "string",
    border: "string?"
  },
  HTMLOListElement: { compact: "boolean" },
  HTMLOptionElement: { defaultSelected: { type: "boolean", attribute: "selected" } },
  HTMLParagraphElement: { align },
  HTMLParamElement: { valueType: "string" },
  HTMLPreElement: { width: "long" },
  HTMLScriptElement: { event: "string" },
  HTMLTableElement: {
    align,
    border: "string",
    frame: "string",
    rules: "string",
    summary: "string",
    width: "string",
    bgColor: "string?",
    cellPadding: "string?",
    cellSpacing: "string?"
  },
  HTMLTableSectionElement: sectionAttributes,
  HTMLTableRowElement: { ...sectionAttributes, bgColor: "string?" },
  HTMLTableCellElement: {
    ...sectionAttributes,
    axis: "string",
    height: "string",
    width: "string",
    noWrap: "boolean",
    bgColor: "string?"
  },
  HTMLTemplateElement: {
    shadowRootMode: { keywords: ["open", "closed"] },
    shadowRootDelegatesFocus: "boolean",
    shadowRootClonable: "boolean",
    shadowRootSerializable: "boolean"
  },
  HTMLTextAreaElement: { dirName: "string", wrap: "string" },
  HTMLUListElement: { compact: "boolean" }
};

type HTMLElementLike = Element & { parentElement: Element | null; localName: string };

/** An inherited boolean-like state: the nearest element whose attribute has a known keyword. */
function inheritedKeyword(
  element: Element,
  attribute: string,
  keywords: Record<string, boolean>,
  fallback: boolean
): boolean {
  for (let current: Element | null = element; current; current = current.parentElement) {
    const value = getAttributeOf(current, attribute);
    if (value !== null) {
      const state = keywords[value.toLowerCase()];
      if (state !== undefined) {
        return state;
      }
    }
  }
  return fallback;
}

const TEXT_CONTROL_AUTOCORRECT_OFF = new Set(["email", "password", "url"]);
const YES_NO_KEYWORDS: Record<string, boolean> = { "": true, yes: true, no: false };
const TRUE_FALSE_KEYWORDS: Record<string, boolean> = { "": true, true: true, false: false };
const ON_OFF_KEYWORDS: Record<string, boolean> = { "": true, on: true, off: false };

/**
 * HTMLElement attributes with their own getter rules: translate, draggable,
 * spellcheck, autocorrect, writingSuggestions, and the enumerated dir,
 * enterKeyHint, inputMode and virtualKeyboardPolicy.
 */
export function installHTMLElementIDLAttributes(
  prototype: object,
  formOwner: (element: HTMLElementLike) => Element | null
): void {
  beginPrototypeSetup(prototype);
  const define = (name: string, { get, set }: PropertyDescriptor) =>
    Object.defineProperty(prototype, name, {
      configurable: true,
      enumerable: true,
      ...accessorNames(name, get!, set)
    });
  define("translate", {
    get(this: HTMLElementLike) {
      return inheritedKeyword(this, "translate", YES_NO_KEYWORDS, true);
    },
    set(this: HTMLElementLike, value: unknown) {
      setAttributeOf(this, "translate", value ? "yes" : "no");
    }
  });
  define("draggable", {
    get(this: HTMLElementLike) {
      const value = getAttributeOf(this, "draggable")?.toLowerCase();
      if (value === "true" || value === "false") {
        return value === "true";
      }
      return this.localName === "img" || (this.localName === "a" && hasAttributeOf(this, "href"));
    },
    set(this: HTMLElementLike, value: unknown) {
      setAttributeOf(this, "draggable", value ? "true" : "false");
    }
  });
  define("spellcheck", {
    get(this: HTMLElementLike) {
      return inheritedKeyword(this, "spellcheck", TRUE_FALSE_KEYWORDS, true);
    },
    set(this: HTMLElementLike, value: unknown) {
      setAttributeOf(this, "spellcheck", value ? "true" : "false");
    }
  });
  define("autocorrect", {
    get(this: HTMLElementLike) {
      if (
        this.localName === "input" &&
        TEXT_CONTROL_AUTOCORRECT_OFF.has((getAttributeOf(this, "type") ?? "").toLowerCase())
      ) {
        return false;
      }
      for (const element of [this, formOwner(this)]) {
        const state = element
          ? ON_OFF_KEYWORDS[getAttributeOf(element, "autocorrect")?.toLowerCase() ?? "-"]
          : undefined;
        if (state !== undefined) {
          return state;
        }
      }
      return true;
    },
    set(this: HTMLElementLike, value: unknown) {
      setAttributeOf(this, "autocorrect", value ? "on" : "off");
    }
  });
  define("writingSuggestions", {
    get(this: HTMLElementLike) {
      const enabled = inheritedKeyword(this, "writingsuggestions", TRUE_FALSE_KEYWORDS, true);
      return enabled ? "true" : "false";
    },
    set(this: HTMLElementLike, value: unknown) {
      setAttributeOf(this, "writingsuggestions", String(value));
    }
  });
  define("outerText", {
    get(this: HTMLElementLike & { innerText: string }) {
      return this.innerText;
    },
    set(this: HTMLElementLike, value: unknown) {
      replaceWithRenderedText(this, String(value));
    }
  });
  const enumerated: Record<string, [string, readonly string[]]> = {
    dir: ["dir", ["ltr", "rtl", "auto"]],
    enterKeyHint: ["enterkeyhint", ["enter", "done", "go", "next", "previous", "search", "send"]],
    inputMode: [
      "inputmode",
      ["none", "text", "tel", "url", "email", "numeric", "decimal", "search"]
    ],
    virtualKeyboardPolicy: ["virtualkeyboardpolicy", ["auto", "manual"]]
  };
  for (const [name, [attribute, keywords]] of Object.entries(enumerated)) {
    define(name, {
      get(this: HTMLElementLike) {
        return reflectedKeyword(getAttributeOf(this, attribute), keywords);
      },
      set(this: HTMLElementLike, value: unknown) {
        setAttributeOf(this, attribute, String(value));
      }
    });
  }
}

/** The outerText setter: replaces the element with its value's rendered text fragment. */
function replaceWithRenderedText(element: Element, value: string): void {
  const parent = element.parentNode;
  if (parent === null) {
    throw new DOMException(
      "Failed to set the 'outerText' property on 'HTMLElement': The element has no parent.",
      "NoModificationAllowedError"
    );
  }
  const document = element.ownerDocument!;
  const previous = element.previousSibling;
  const next = element.nextSibling;
  const fragment = renderedTextFragment(document, value);
  if (!fragment.hasChildNodes()) {
    fragment.appendChild(document.createTextNode(""));
  }
  parent.replaceChild(fragment, element);
  if (next?.nodeType === TEXT_NODE) {
    mergeWithNextText(next.previousSibling);
  }
  if (previous?.nodeType === TEXT_NODE) {
    mergeWithNextText(previous);
  }
}

/**
 * HTML's rendered text fragment: text nodes for the runs between line breaks and a br for
 * each CRLF, CR or LF (Chromium does the same). The innerText and outerText setters use it.
 */
export function renderedTextFragment(document: Document, value: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const lines = value.split(/\r\n|\r|\n/);
  for (let index = 0; index < lines.length; index++) {
    if (index > 0) {
      // An HTML br in any document (an XML one's createElement makes a null-namespace
      // element), made without the page-visible createElement, as Chromium does.
      fragment.appendChild(document._createElementNSUnchecked(HTML_NAMESPACE, null, "br"));
    }
    if (lines[index] !== "") {
      fragment.appendChild(document.createTextNode(lines[index]));
    }
  }
  return fragment;
}

const TEXT_NODE = 3;

function mergeWithNextText(node: Node | null): void {
  const next = node?.nextSibling;
  if (node?.nodeType !== TEXT_NODE || next?.nodeType !== TEXT_NODE) {
    return;
  }
  (node as CharacterData).appendData((next as CharacterData).data);
  next.parentNode!.removeChild(next);
}
