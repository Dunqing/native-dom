import type { Document, Node } from "./index.js";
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
/** Sets the device the browser-mode shim's CDP Emulation methods emulate (see Window). */
export const EMULATE_DEVICE_SYMBOL = Symbol.for("nativeDom.emulateDevice");

// A node's internal fields. Chromium's nodes have no own enumerable members (a document
// has only `location`), and code walks nodes with `Object.keys`, for-in and
// `JSON.stringify`, which skip symbol keys. A symbol key costs what a string key does: the
// same in-object field, read through the same inline cache, so node shapes don't change.
// The fields stay enumerable, so `{ ...node }`, `Object.assign` and
// `Object.getOwnPropertySymbols` still see them, where Chromium's node has none: making
// them non-enumerable takes a defineProperty per field and node.
/** The node's document (`Node`); a document's own. */
export const NODE_DOCUMENT: unique symbol = Symbol.for("nativeDom.nodeDocument");
/** The node's native id (`Node`). */
export const NODE_ID: unique symbol = Symbol.for("nativeDom.nodeId");
/** Attributes and text an element without a parent hasn't sent to native-core yet (`Node`). */
export const PENDING_INIT: unique symbol = Symbol.for("nativeDom.pendingInit");
/** The group the document holds the wrapper's detached tree in (`Node`, wrapper-groups.ts). */
export const LIFETIME_GROUP: unique symbol = Symbol.for("nativeDom.lifetimeGroup");
/** The namespace `createElement` or `createElementNS` recorded (`Element`). */
export const RECORDED_NAMESPACE: unique symbol = Symbol.for("nativeDom.recordedNamespace");
/** The order style sheet owners were created in (`<style>`, `<link>`, SVG `<style>`). */
export const CREATION_ORDER: unique symbol = Symbol.for("nativeDom.creationOrder");
/** A shadow root the parser attached that `attachShadow()` hasn't claimed yet (`ShadowRoot`). */
export const SHADOW_DECLARATIVE: unique symbol = Symbol.for("nativeDom.shadowDeclarative");
/** A declarative shadow root, which ElementInternals.shadowRoot returns when closed (`ShadowRoot`). */
export const SHADOW_AVAILABLE_TO_INTERNALS: unique symbol = Symbol.for(
  "nativeDom.shadowAvailableToInternals"
);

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

/** The document whose store holds `node` (a document's own is itself). */
export function documentOf(node: Node): Document {
  return (node as unknown as { [NODE_DOCUMENT]: Document })[NODE_DOCUMENT];
}
