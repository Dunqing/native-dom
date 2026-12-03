import type { HappyDOMDetachedWindowAPI } from "./window-options.js";

export const ILLEGAL_CONSTRUCTOR_SYMBOL = Symbol.for("illegalConstructor");
export const ID_SYMBOL = Symbol.for("id");
export const KIND_SYMBOL = Symbol.for("kind");
export const LABEL_SYMBOL = Symbol.for("label");
export const LANGUAGE_SYMBOL = Symbol.for("language");
export const TRACK_SYMBOL = Symbol.for("track");
export const CAPABILITIES_SYMBOL = Symbol.for("capabilities");
export const SETTINGS_SYMBOL = Symbol.for("settings");
/** Wheel input from automation such as the browser-mode shim (see Window). */
export const USER_WHEEL_SYMBOL = Symbol.for("nativeDom.userWheel");
/** Key and pointer-press input from automation such as the browser-mode shim (see Window). */
export const USER_INPUT_SYMBOL = Symbol.for("nativeDom.userInput");
/** Dispatches automation's input events as trusted (see Window). */
export const USER_EVENT_SYMBOL = Symbol.for("nativeDom.userEvent");

/**
 * Where a Window keeps its happy-dom-style API (settings, virtual console, viewport and
 * URL helpers). Chromium has no `window.happyDOM`, and libraries that find one assume
 * happy-dom and work around its bugs, so only the happy-dom compatibility shim exposes it.
 */
export const HAPPY_DOM_API: unique symbol = Symbol.for("nativeDom.happyDOM");

/**
 * A window's happy-dom-style API. The window may be a global the Vitest environment
 * copied the window's string-keyed properties onto (its document's defaultView), which
 * lacks the symbol, so this falls back to the document's own window.
 */
export function happyDOMApiOf(window: unknown): HappyDOMDetachedWindowAPI | undefined {
  const view = window as {
    [HAPPY_DOM_API]?: HappyDOMDetachedWindowAPI;
    document?: { _associatedWindow?: { [HAPPY_DOM_API]?: HappyDOMDetachedWindowAPI } };
  } | null;
  return view?.[HAPPY_DOM_API] ?? view?.document?._associatedWindow?.[HAPPY_DOM_API];
}

export function assertIllegalConstructor(symbol: symbol | undefined): void {
  if (symbol !== ILLEGAL_CONSTRUCTOR_SYMBOL) {
    throw new TypeError("Illegal constructor");
  }
}
