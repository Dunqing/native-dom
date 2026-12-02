// Window helpers: window.open features, atob and btoa, idle callbacks, editing commands
// and the descriptors Window installs.
import { DOMException } from "../errors.js";
import { windowEvent } from "../events/event.js";
import { HTML_NAMESPACE } from "../dom/node-helpers.js";
import type { Window } from "./window.js";
import type { Document } from "../dom/document.js";
import type { Element } from "../dom/element.js";
import { DocumentFragment } from "../index.js";

interface WindowOpenFeatures {
  height?: number;
  noopener: boolean;
  width?: number;
}
/**
 * Whether the window's named properties include the element's `name` (the HTML
 * Standard's named objects): HTML embed, form, img and object elements, and frames,
 * whose name is their browsing context's.
 */
export function exposesWindowName(element: Element): boolean {
  switch (element.localName) {
    case "embed":
    case "form":
    case "img":
    case "object":
    case "iframe":
    case "frame":
      return element.namespaceURI === HTML_NAMESPACE;
    default:
      return false;
  }
}

/** For each window, the document that installed each of its named-element properties. */
export const windowNamedPropertyOwners = new WeakMap<object, Map<string, Document>>();

export function parseWindowOpenFeatures(features: unknown): WindowOpenFeatures {
  const parsed: WindowOpenFeatures = { noopener: false };
  for (const part of String(features ?? "").split(",")) {
    const [rawName, rawValue = "yes"] = part.split("=");
    const name = rawName.trim().toLowerCase();
    const value = rawValue.trim().toLowerCase();
    if (!name) {
      continue;
    }
    if (name === "noopener" || name === "noreferrer") {
      parsed.noopener = isEnabledWindowFeature(value);
      continue;
    }
    if (name === "width" || name === "height") {
      const number = Number(value);
      if (Number.isFinite(number)) {
        parsed[name] = number;
      }
    }
  }
  return parsed;
}

function isEnabledWindowFeature(value: string): boolean {
  return value !== "no" && value !== "0" && value !== "false";
}

export function resolveWindowOpenUrl(url: unknown, baseUrl: string): string {
  const input = String(url ?? "");
  if (!input) {
    return "about:blank";
  }
  for (const base of [baseUrl, "http://localhost/"]) {
    try {
      return new globalThis.URL(input, base).href;
    } catch {
      // Try the next fallback.
    }
  }
  return input;
}

function throwInvalidBase64(message: string): never {
  throw new DOMException(message, "InvalidCharacterError");
}

export function windowAtob(data: unknown): string {
  const value = String(data);
  for (let index = 0; index < value.length; index++) {
    if (value.charCodeAt(index) > 0xff) {
      throwInvalidBase64(
        "Failed to execute 'atob' on 'Window': The string to be decoded contains characters outside of the Latin1 range."
      );
    }
  }
  const normalized = value.replace(/[\t\n\f\r ]/g, "");
  const padding = normalized.match(/=+$/)?.[0].length ?? 0;
  const unpadded = padding > 0 ? normalized.slice(0, -padding) : normalized;
  if (
    normalized.length % 4 === 1 ||
    padding > 2 ||
    unpadded.includes("=") ||
    !/^[A-Za-z0-9+/]*$/.test(unpadded) ||
    (padding > 0 && normalized.length % 4 !== 0)
  ) {
    throwInvalidBase64(
      "Failed to execute 'atob' on 'Window': The string to be decoded is not correctly encoded."
    );
  }
  return globalThis.Buffer.from(normalized, "base64").toString("latin1");
}

export function windowBtoa(data: unknown): string {
  const value = String(data);
  for (let index = 0; index < value.length; index++) {
    if (value.charCodeAt(index) > 0xff) {
      throwInvalidBase64(
        "Failed to execute 'btoa' on 'Window': The string to be encoded contains characters outside of the Latin1 range."
      );
    }
  }
  return globalThis.Buffer.from(value, "latin1").toString("base64");
}

export class PerformanceObserverEntryList {
  constructor() {
    throw new TypeError("Illegal constructor");
  }
}

export function createDocumentFragmentConstructor(window: Window): typeof DocumentFragment {
  return class WindowDocumentFragment extends DocumentFragment {
    static [Symbol.hasInstance](value: unknown): boolean {
      return value instanceof DocumentFragment && value.ownerDocument === window.document;
    }

    constructor() {
      const id = window.document._native.createDocumentFragment();
      super(window.document, id);
      window.document._storeWrapper(id, this);
    }
  } as typeof DocumentFragment;
}

export type IdleRequestCallback = (deadline: IdleDeadline) => void;
export interface IdleRequestOptions {
  timeout?: number;
}

/** The deadline object passed to requestIdleCallback() callbacks. */
export class IdleDeadline {
  readonly #deadline: number;
  readonly #didTimeout: boolean;
  readonly #performance: { now(): number };

  constructor(deadline: number, didTimeout: boolean, performance: { now(): number }) {
    if (arguments.length < 3) {
      throw new TypeError("Illegal constructor");
    }
    this.#deadline = deadline;
    this.#didTimeout = didTimeout;
    this.#performance = performance;
  }

  get didTimeout(): boolean {
    return this.#didTimeout;
  }

  timeRemaining(): number {
    return Math.max(0, this.#deadline - this.#performance.now());
  }

  get [Symbol.toStringTag](): string {
    return "IdleDeadline";
  }
}

export const windowEventDescriptor: PropertyDescriptor = {
  configurable: true,
  enumerable: true,
  get: windowEvent,
  set(this: object, value: unknown) {
    Object.defineProperty(this, "event", {
      configurable: true,
      enumerable: true,
      value,
      writable: true
    });
  }
};

// Chromium: the editing commands document.queryCommandSupported() reports (Chrome 158).
export const chromiumEditingCommands = new Set(
  [
    "backColor",
    "bold",
    "copy",
    "createLink",
    "cut",
    "defaultParagraphSeparator",
    "delete",
    "findString",
    "fontName",
    "fontSize",
    "fontSizeDelta",
    "foreColor",
    "formatBlock",
    "forwardDelete",
    "hiliteColor",
    "indent",
    "insertHorizontalRule",
    "insertHTML",
    "insertImage",
    "insertLineBreak",
    "insertNewlineInQuotedContent",
    "insertOrderedList",
    "insertParagraph",
    "insertText",
    "insertUnorderedList",
    "italic",
    "justifyCenter",
    "justifyFull",
    "justifyLeft",
    "justifyNone",
    "justifyRight",
    "outdent",
    "pasteAndMatchStyle",
    "print",
    "redo",
    "removeFormat",
    "selectAll",
    "strikethrough",
    "styleWithCSS",
    "subscript",
    "superscript",
    "transpose",
    "underline",
    "undo",
    "unlink",
    "unselect",
    "useCSS"
  ].map((command) => command.toLowerCase())
);

export function requireCommandArgument(method: string, argumentCount: number): void {
  if (argumentCount === 0) {
    throw new TypeError(
      `Failed to execute '${method}' on 'Document': 1 argument required, but only 0 present.`
    );
  }
}

// innerWidth and innerHeight report the viewport, which the window keeps in
// _viewportWidth and _viewportHeight. Layout, media queries and the root element's
// client size read those, never the script-visible properties: a test may redefine
// innerWidth with a getter that reads documentElement.clientWidth, which in Chromium
// doesn't call back into the property. Both are [Replaceable]: assigning one replaces
// it with a data property holding the value and leaves the viewport as it is, as in
// Chromium. resizeTo() or the width and height options resize it.
function replaceableViewportDescriptor(
  name: "innerHeight" | "innerWidth",
  read: (window: Window) => number
): PropertyDescriptor {
  return {
    configurable: true,
    enumerable: true,
    get(this: Window) {
      return read(this);
    },
    set(this: Window, value: unknown) {
      Object.defineProperty(this, name, {
        configurable: true,
        enumerable: true,
        value,
        writable: true
      });
    }
  };
}

// Chromium (not the CSSOM spec or WPT): getComputedStyle's pseudoElt without a leading
// colon. One CSS ident, escapes decoded and comments skipped, that names a legacy
// pseudo-element (before, after, first-letter, first-line; ASCII case-insensitive) is
// that pseudo-element. Another ASCII ident, or an argument whose first token isn't an
// ident, means the element itself. A non-ASCII ident, or an ident followed by anything,
// names nothing. Returns the pseudoElt for native-core: "" for the element, "::name"
// for a legacy pseudo-element, and the argument itself (no colon, so native-core reads
// it as naming nothing) otherwise.
export function chromiumPseudoEltWithoutColon(text: string): string {
  const length = text.length;
  let i = 0;
  const skipComments = (): void => {
    while (text.charCodeAt(i) === 47 /* / */ && text.charCodeAt(i + 1) === 42 /* * */) {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? length : end + 2;
    }
  };
  const isNameStart = (code: number): boolean =>
    (code >= 97 && code <= 122) ||
    (code >= 65 && code <= 90) ||
    code === 95 ||
    code >= 128 ||
    code === 0;
  const isName = (code: number): boolean =>
    isNameStart(code) || (code >= 48 && code <= 57) || code === 45;
  const isNewline = (code: number): boolean => code === 10 || code === 12 || code === 13;
  // A backslash starts an escape unless a newline follows it (at the end it's U+FFFD).
  const isEscape = (at: number): boolean =>
    text.charCodeAt(at) === 92 /* \ */ && !isNewline(text.charCodeAt(at + 1));
  skipComments();
  const first = text.charCodeAt(i);
  const second = text.charCodeAt(i + 1);
  const startsIdent =
    first === 45 /* - */
      ? isNameStart(second) || second === 45 || isEscape(i + 1)
      : isNameStart(first) || isEscape(i);
  if (!startsIdent) {
    return "";
  }
  let name = "";
  while (i < length) {
    const code = text.charCodeAt(i);
    if (isName(code)) {
      name += code === 0 ? "�" : text[i];
      i++;
    } else if (isEscape(i)) {
      i++;
      let hex = "";
      while (hex.length < 6 && /[0-9a-fA-F]/.test(text[i] ?? "")) {
        hex += text[i++];
      }
      if (hex !== "") {
        const point = Number.parseInt(hex, 16);
        name +=
          point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)
            ? "�"
            : String.fromCodePoint(point);
        // One whitespace after a hex escape belongs to it (\r\n counts as one).
        const next = text.charCodeAt(i);
        if (next === 13 && text.charCodeAt(i + 1) === 10) {
          i += 2;
        } else if (next === 32 || next === 9 || isNewline(next)) {
          i++;
        }
      } else {
        name += i < length ? String.fromCodePoint(text.codePointAt(i)!) : "�";
        i += i < length && text.codePointAt(i)! > 0xffff ? 2 : 1;
      }
    } else {
      break;
    }
  }
  // An ident followed by "(" is a function token, not an ident.
  if (text.charCodeAt(i) === 40 /* ( */) {
    return "";
  }
  skipComments();
  if (i < length || /[^\0-\x7f]/.test(name)) {
    return text;
  }
  const lower = name.toLowerCase();
  return lower === "before" ||
    lower === "after" ||
    lower === "first-letter" ||
    lower === "first-line"
    ? `::${lower}`
    : "";
}

export const windowViewportDescriptors: PropertyDescriptorMap = {
  innerWidth: replaceableViewportDescriptor("innerWidth", (window) => window._viewportWidth),
  innerHeight: replaceableViewportDescriptor("innerHeight", (window) => window._viewportHeight)
};
