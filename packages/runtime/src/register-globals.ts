import {
  CanvasRenderingContext2D,
  Document,
  Element,
  FormData,
  InputEvent,
  Location,
  Node,
  Window
} from "./index.js";
import { Blob, File } from "./platform/file.js";
import { checkLayoutBinding } from "./layout/layout.js";
import { noteWindowInstalled } from "./character-data-utils.js";
import { checkBooleanOption, checkBrowserOption, checkOptionNames } from "./errors.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "./internal-symbols.js";

const additionalWindowGlobalNames = [
  "Audio",
  "AudioProcessingEvent",
  "BroadcastChannel",
  "CanvasCaptureMediaStreamTrack",
  "DOMPoint",
  "DOMPointReadOnly",
  "DOMQuad",
  "WebKitCSSMatrix",
  "HTMLBRElement",
  "HTMLAnchorElement",
  "HTMLAreaElement",
  "HTMLAudioElement",
  "HTMLBaseElement",
  "HTMLDListElement",
  "HTMLDataElement",
  "HTMLDataListElement",
  "HTMLDetailsElement",
  "HTMLDialogElement",
  "HTMLDivElement",
  "HTMLDocument",
  "HTMLEmbedElement",
  "HTMLFieldSetElement",
  "HTMLFormControlCollection",
  "HTMLHRElement",
  "HTMLHeadElement",
  "HTMLHeadingElement",
  "HTMLImageElement",
  "HTMLLIElement",
  "HTMLLabelElement",
  "HTMLLegendElement",
  "HTMLLinkElement",
  "HTMLMapElement",
  "HTMLMenuElement",
  "HTMLMediaElement",
  "HTMLMetaElement",
  "HTMLMeterElement",
  "HTMLModElement",
  "HTMLOListElement",
  "HTMLObjectElement",
  "HTMLOptGroupElement",
  "HTMLOptionsCollection",
  "HTMLOutputElement",
  "HTMLParagraphElement",
  "HTMLParamElement",
  "HTMLPictureElement",
  "HTMLPreElement",
  "HTMLProgressElement",
  "HTMLQuoteElement",
  "HTMLScriptElement",
  "HTMLSlotElement",
  "HTMLSourceElement",
  "HTMLSpanElement",
  "HTMLStyleElement",
  "HTMLTableCaptionElement",
  "HTMLTableCellElement",
  "HTMLTableColElement",
  "HTMLTableElement",
  "HTMLTableRowElement",
  "HTMLTableSectionElement",
  "HTMLTimeElement",
  "HTMLTitleElement",
  "HTMLTrackElement",
  "HTMLUListElement",
  "HTMLUnknownElement",
  "HTMLVideoElement",
  "Image",
  "ImageBitmap",
  "CSSFontFaceLoadEvent",
  "DeviceLightEvent",
  "DeviceMotionEvent",
  "DeviceOrientationEvent",
  "DeviceProximityEvent",
  "DOMTransactionEvent",
  "EditingBeforeInputEvent",
  "FetchEvent",
  "GamepadEvent",
  "IDBVersionChangeEvent",
  "MediaStream",
  "MediaStreamEvent",
  "MediaStreamTrack",
  "MessageChannel",
  "MessagePort",
  "OffscreenCanvas",
  "OfflineAudioCompletionEvent",
  "OverconstrainedError",
  "PaymentRequestUpdateEvent",
  "PerformanceEntry",
  "PerformanceObserver",
  "PerformanceObserverEntryList",
  "ProcessingInstruction",
  "RemotePlayback",
  "RelatedEvent",
  "RTCDataChannelEvent",
  "RTCIdentityErrorEvent",
  "RTCIdentityEvent",
  "RTCPeerConnectionIceEvent",
  "SensorEvent",
  "SVGAngle",
  "SVGAnimatedAngle",
  "SVGAnimatedBoolean",
  "SVGAnimatedEnumeration",
  "SVGAnimatedInteger",
  "SVGAnimatedLength",
  "SVGAnimatedLengthList",
  "SVGAnimatedNumber",
  "SVGAnimatedNumberList",
  "SVGAnimatedPreserveAspectRatio",
  "SVGAnimatedRect",
  "SVGAnimatedString",
  "SVGAnimatedTransformList",
  "SVGEvent",
  "SVGAnimateElement",
  "SVGAnimateMotionElement",
  "SVGAnimateTransformElement",
  "SVGAnimationElement",
  "SVGCircleElement",
  "SVGClipPathElement",
  "SVGComponentTransferFunctionElement",
  "SVGDefsElement",
  "SVGDescElement",
  "SVGEllipseElement",
  "SVGFEBlendElement",
  "SVGFEColorMatrixElement",
  "SVGFEComponentTransferElement",
  "SVGFECompositeElement",
  "SVGFEConvolveMatrixElement",
  "SVGFEDiffuseLightingElement",
  "SVGFEDisplacementMapElement",
  "SVGFEDistantLightElement",
  "SVGFEDropShadowElement",
  "SVGFEFloodElement",
  "SVGFEFuncAElement",
  "SVGFEFuncBElement",
  "SVGFEFuncGElement",
  "SVGFEFuncRElement",
  "SVGFEGaussianBlurElement",
  "SVGFEImageElement",
  "SVGFEMergeElement",
  "SVGFEMergeNodeElement",
  "SVGFEMorphologyElement",
  "SVGFEOffsetElement",
  "SVGFEPointLightElement",
  "SVGFESpecularLightingElement",
  "SVGFESpotLightElement",
  "SVGFETileElement",
  "SVGFETurbulenceElement",
  "SVGFilterElement",
  "SVGForeignObjectElement",
  "SVGGElement",
  "SVGGeometryElement",
  "SVGGradientElement",
  "SVGGraphicsElement",
  "SVGImageElement",
  "SVGLineElement",
  "SVGLinearGradientElement",
  "SVGLength",
  "SVGLengthList",
  "SVGMPathElement",
  "SVGMarkerElement",
  "SVGMaskElement",
  "SVGMetadataElement",
  "SVGMatrix",
  "SVGNumber",
  "SVGNumberList",
  "SVGPatternElement",
  "SVGPoint",
  "SVGPointList",
  "SVGPolygonElement",
  "SVGPolylineElement",
  "SVGPreserveAspectRatio",
  "SVGRadialGradientElement",
  "SVGRect",
  "SVGRectElement",
  "SVGScriptElement",
  "SVGSetElement",
  "SVGStringList",
  "SVGStopElement",
  "SVGStyleElement",
  "SVGSwitchElement",
  "SVGSymbolElement",
  "SVGTextElement",
  "SVGTextPathElement",
  "SVGTextPositioningElement",
  "SVGTitleElement",
  "SVGTransform",
  "SVGTransformList",
  "SVGZoomEvent",
  "SVGTSpanElement",
  "SVGUseElement",
  "SVGViewElement",
  "TextTrack",
  "TextTrackCue",
  "TextTrackCueList",
  "TextTrackList",
  "TimeRanges",
  "UserProximityEvent",
  "VTTCue",
  "WebSocket",
  "XMLDocument",
  "XMLHttpRequest",
  "XMLHttpRequestEventTarget",
  "XMLHttpRequestUpload"
] as const;

export const nativeDomGlobalNames = [
  "window",
  "GLOBAL",
  "root",
  "document",
  "Node",
  "CharacterData",
  "Element",
  "Attr",
  "DocumentType",
  "Event",
  "EventTarget",
  "AnimationEvent",
  "BeforeUnloadEvent",
  "BlobEvent",
  "Clipboard",
  "ClipboardEvent",
  "ClipboardItem",
  "CloseEvent",
  "CompositionEvent",
  "CustomElementRegistry",
  "CustomStateSet",
  "CustomEvent",
  "CanvasGradient",
  "CanvasPattern",
  "CanvasRenderingContext2D",
  "DataTransfer",
  "DataTransferItem",
  "DataTransferItemList",
  "FileReader",
  "FileList",
  "UIEvent",
  "WheelEvent",
  "DragEvent",
  "KeyboardEvent",
  "InputEvent",
  "ImageData",
  "BeforeInputEvent",
  "MutationEvent",
  "FocusEvent",
  "SubmitEvent",
  "ErrorEvent",
  "PromiseRejectionEvent",
  "HashChangeEvent",
  "MessageEvent",
  "PointerEvent",
  "PopStateEvent",
  "ProgressEvent",
  "PageTransitionEvent",
  "StorageEvent",
  "TextMetrics",
  "TextEvent",
  "TimeEvent",
  "Touch",
  "TouchEvent",
  "TrackEvent",
  "TransitionEvent",
  "WebGLContextEvent",
  "ResizeObserver",
  "ResizeObserverEntry",
  "ResizeObserverSize",
  "IntersectionObserver",
  "IntersectionObserverEntry",
  "Selection",
  "ShadowRoot",
  "DOMException",
  "DOMMatrix",
  "DOMMatrixReadOnly",
  "DOMRect",
  "DOMRectList",
  "DOMRectReadOnly",
  "MutationObserver",
  "MutationRecord",
  "DOMStringMap",
  "DOMTokenList",
  "CSS",
  "CSSConditionRule",
  "CSSContainerRule",
  "CSSFontFaceRule",
  "CSSGroupingRule",
  "CSSKeyframeRule",
  "CSSKeyframesRule",
  "CSSKeywordValue",
  "CSSMediaRule",
  "CSSRule",
  "CSSStyleDeclaration",
  "CSSStyleRule",
  "CSSStyleSheet",
  "CSSStyleValue",
  "CSSSupportsRule",
  "CSSUnitValue",
  "CSSScopeRule",
  "CSSNamespaceRule",
  "CSSNestedDeclarations",
  "CSSPropertyRule",
  "CSSRuleList",
  "CSSStartingStyleRule",
  "MediaList",
  "StyleSheet",
  "StyleSheetList",
  "StylePropertyMap",
  "StylePropertyMapReadOnly",
  "ElementInternals",
  "getComputedStyle",
  "getSelection",
  "matchMedia",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "IdleDeadline",
  "visualViewport",
  "VisualViewport",
  "CDATASection",
  "Animation",
  "AnimationEffect",
  "AnimationPlaybackEvent",
  "AnimationTimeline",
  "DocumentTimeline",
  "KeyframeEffect",
  "ToggleEvent",
  "CommandEvent",
  "self",
  "location",
  "history",
  "navigator",
  "screen",
  "localStorage",
  "sessionStorage",
  "innerWidth",
  "innerHeight",
  "outerWidth",
  "outerHeight",
  "devicePixelRatio",
  // The window's, which Node's count as (platform/file.ts): Node's own Blob and File
  // globals would leave FormData and input.files a separate class.
  "Blob",
  "File",
  "FormData",
  "Storage",
  "Location",
  "History",
  "Navigator",
  "Screen",
  "ScreenDetailed",
  "ScreenDetails",
  "ScreenOrientation",
  "Permissions",
  "PermissionStatus",
  "Plugin",
  "PluginArray",
  "MimeType",
  "MimeTypeArray",
  "MediaQueryList",
  "MediaQueryListEvent",
  "NamedNodeMap",
  "NodeFilter",
  "NodeIterator",
  "Range",
  "StaticRange",
  "TreeWalker",
  "ValidityState",
  "HTMLElement",
  "HTMLHtmlElement",
  "HTMLBodyElement",
  "SVGElement",
  "SVGSVGElement",
  "SVGPathElement",
  "MathMLElement",
  "HTMLCollection",
  "NodeList",
  "RadioNodeList",
  "DocumentFragment",
  "HTMLButtonElement",
  "HTMLCanvasElement",
  "HTMLFormElement",
  "HTMLIFrameElement",
  "HTMLInputElement",
  "HTMLOptionElement",
  "HTMLSelectElement",
  "HTMLTemplateElement",
  "HTMLTextAreaElement",
  "MouseEvent",
  "Document",
  "DOMParser",
  "Text",
  "Comment",
  ...additionalWindowGlobalNames,
  "XMLSerializer"
] as const;

// The window's operations a global calls with the window as `this`.
const boundWindowOperations = new Set<string>([
  "getComputedStyle",
  "getSelection",
  "matchMedia",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback"
]);

export interface RegisterOptions {
  /**
   * The browser to emulate: `"chromium"` (the default); `"firefox"` throws until the
   * Firefox profile exists. Fixed per process (docs/design/browser-profiles.md).
   */
  browser?: "chromium" | "firefox";
  /**
   * Lay documents out with the native layout engine (a binding built with the `layout`
   * feature): real geometry, hit testing and scrolling. Off by default.
   */
  layout?: boolean;
  /** The document's markup. Defaults to `<!DOCTYPE html>`, a standards-mode document. */
  html?: string;
  /** The document's URL. Defaults to `http://localhost:3000`. */
  url?: string;
}

/**
 * Creates a window and the globals `register` installs for it, by name, without
 * installing them. Test environments with their own global object (Jest's) install
 * these on it, and name their own layout setting in `layoutSetting`, for the error
 * thrown when layout is on and the binding was built without it.
 */
export function createWindowGlobals(
  options: RegisterOptions = {},
  layoutSetting: LayoutSetting = registerLayoutSetting
): {
  window: Window;
  globals: Map<string, unknown>;
} {
  return windowGlobals(
    options,
    checkRegisterOptions(options, "createWindowGlobals"),
    layoutSetting
  );
}

interface LayoutSetting {
  subject: string;
  option: string;
}

const registerLayoutSetting: LayoutSetting = {
  subject: "@native-dom/runtime/register: the layout option",
  option: "layout"
};

/** Checks `options` under `method`'s name; returns the browser to emulate. */
function checkRegisterOptions(options: RegisterOptions, method: string) {
  checkOptionNames(options, `${method}(options)`, ["browser", "layout", "url", "html"], ["timers"]);
  checkBooleanOption(options?.layout, `${method}(options).layout`);
  return checkBrowserOption(options?.browser, `${method}(options).browser`);
}

function windowGlobals(
  options: RegisterOptions,
  browser: ReturnType<typeof checkBrowserOption>,
  layoutSetting: LayoutSetting
): { window: Window; globals: Map<string, unknown> } {
  // A doctype keeps the test document in standards mode, as app pages are
  // (docs/design/defaults.md).
  const window = new Window({
    browser,
    html: options.html ?? "<!DOCTYPE html>",
    url: options.url ?? "http://localhost:3000",
    layout: options.layout === true,
    // Throws for the removed `timers: "window"`, naming the replacement.
    timers: (options as { timers?: "node" }).timers,
    // Uncaught errors fail the test, as under jsdom and happy-dom.
    uncaughtErrors: "host"
  });
  checkLayoutBinding(window, layoutSetting.subject, layoutSetting.option);
  noteWindowInstalled(window);
  const globals = new Map<string, unknown>();
  const windowRecord = window as unknown as Record<string, unknown>;
  for (const name of nativeDomGlobalNames) {
    const value = windowRecord[name];
    globals.set(
      name,
      boundWindowOperations.has(name)
        ? (value as (...args: unknown[]) => unknown).bind(window)
        : value
    );
  }
  return { window, globals };
}

/**
 * Members a test may assign to under the Vitest and Jest environments, though they are
 * getter-only in Chromium, where the assignment throws in strict code. Test setups mock them
 * by assignment, as jsdom and happy-dom allow: tldraw's `document.fonts = {…}`, Element Web's
 * `document.fullscreenElement = el` and `Object.assign(new InputEvent(…), { dataTransfer })`.
 * The assignment defines the test's value as an own data property of the object assigned to;
 * reads of objects nothing assigned to are unchanged. See docs/design/defaults.md, "Test
 * assignments to read-only members".
 */
const testAssignableMembers: readonly (readonly [object, string])[] = [
  [Document.prototype, "fonts"],
  [Document.prototype, "fullscreenElement"],
  [InputEvent.prototype, "dataTransfer"]
];

let testAssignmentsAllowed = false;

/**
 * Lets `new CanvasRenderingContext2D(canvas)` make a context for `canvas` under the test
 * environments, where Chromium throws Illegal constructor: canvas mocks that patch
 * `getContext` (vitest-canvas-mock, jest-canvas-mock) construct the global
 * `CanvasRenderingContext2D`, which is theirs under jsdom and happy-dom. One function for
 * every window, sharing the runtime's prototype: contexts from `getContext` are instances.
 */
const RuntimeCanvasRenderingContext2D = CanvasRenderingContext2D;
const TestCanvasRenderingContext2D = function CanvasRenderingContext2D(
  this: unknown,
  ...args: unknown[]
): CanvasRenderingContext2D {
  if (new.target === undefined) {
    throw new TypeError(
      "Failed to construct 'CanvasRenderingContext2D': Please use the 'new' operator, this DOM object constructor cannot be called as a function."
    );
  }
  // The function's own name shadows the runtime's class in here.
  return Reflect.construct(
    RuntimeCanvasRenderingContext2D,
    [ILLEGAL_CONSTRUCTOR_SYMBOL, args[0]],
    (new.target as unknown) === TestCanvasRenderingContext2D
      ? RuntimeCanvasRenderingContext2D
      : new.target
  ) as CanvasRenderingContext2D;
} as unknown as typeof CanvasRenderingContext2D;
// As an interface object's: a fixed prototype, which every window's function shares.
Object.defineProperty(TestCanvasRenderingContext2D, "prototype", {
  value: RuntimeCanvasRenderingContext2D.prototype,
  writable: false
});

function testAssignmentSetter(prototype: object, key: string): (value: unknown) => void {
  const name = (prototype as { constructor: { name: string } }).constructor.name;
  return {
    [`set ${key}`](this: unknown, value: unknown) {
      if (this === prototype) {
        // As Chromium: the interface's own prototype isn't an instance.
        throw new TypeError(`Cannot set property ${key} of #<${name}> which has only a getter`);
      }
      if ((typeof this === "object" && this !== null) || typeof this === "function") {
        Object.defineProperty(this, key, {
          value,
          writable: true,
          enumerable: true,
          configurable: true
        });
      }
    }
  }[`set ${key}`];
}

/**
 * For the Vitest and Jest environments only: lets tests assign to the members in
 * {@link testAssignableMembers} and construct `CanvasRenderingContext2D`, as they can under
 * jsdom and happy-dom; `register` and the runtime itself never call it. The setters go on the
 * runtime's shared prototypes, once per process, so every window in the worker takes the
 * assignments from then on. `window` (and `globals`, for an environment that installs those)
 * get the constructible `CanvasRenderingContext2D`, which contexts' `constructor` names too;
 * windows the runtime makes for frames keep the runtime's class.
 */
export function allowTestAssignments(window: Window, globals?: Map<string, unknown>): void {
  if (!testAssignmentsAllowed) {
    const descriptors = testAssignableMembers.map(([prototype, key]) => {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
      if (!descriptor?.get || descriptor.set) {
        throw new Error(`allowTestAssignments: ${key} is not a getter-only accessor`);
      }
      return descriptor;
    });
    testAssignableMembers.forEach(([prototype, key], index) => {
      Object.defineProperty(prototype, key, {
        ...descriptors[index],
        set: testAssignmentSetter(prototype, key)
      });
    });
    Object.defineProperty(RuntimeCanvasRenderingContext2D.prototype, "constructor", {
      value: TestCanvasRenderingContext2D
    });
    testAssignmentsAllowed = true;
  }
  Object.defineProperty(window, "CanvasRenderingContext2D", {
    ...Object.getOwnPropertyDescriptor(window, "CanvasRenderingContext2D"),
    value: TestCanvasRenderingContext2D
  });
  if (globals?.has("CanvasRenderingContext2D")) {
    globals.set("CanvasRenderingContext2D", TestCanvasRenderingContext2D);
  }
}

/**
 * Removes the values tests assigned to {@link testAssignableMembers} on `document`, for a
 * window the next test file reuses, so it reads the runtime's values again.
 */
export function clearTestAssignments(document: object): void {
  for (const [prototype, key] of testAssignableMembers) {
    if (prototype.isPrototypeOf(document) && Object.hasOwn(document, key)) {
      delete (document as Record<string, unknown>)[key];
    }
  }
}

/** What `register` changed on the global, for `unregister` to undo. */
interface RegisterState {
  /** Each global it defined, with whether the global had it before and its value. */
  originals: Map<string, { exists: boolean; value: unknown }>;
  /** The window members `installRemainingWindowMembers` gave the global. */
  windowMemberNames: Set<string>;
  /** Undoes the named properties object the last `register` gave the global. */
  restoreNamedProperties: (() => void) | null;
}

// On the global, not in this module: an `unregister` from another copy of the runtime
// (after vi.resetModules(), say) undoes this copy's `register`, as for `location`.
const registerStateKey = Symbol.for("@native-dom/runtime:register");

function registerStateOf(global: object): RegisterState | undefined {
  return Object.getOwnPropertyDescriptor(global, registerStateKey)?.value as
    | RegisterState
    | undefined;
}

export function register(options: RegisterOptions = {}): Window {
  const { window, globals } = windowGlobals(
    options,
    checkRegisterOptions(options, "register"),
    registerLayoutSetting
  );
  let state = registerStateOf(globalThis);
  if (!state) {
    state = { originals: new Map(), windowMemberNames: new Set(), restoreNamedProperties: null };
    Object.defineProperty(globalThis, registerStateKey, { configurable: true, value: state });
  }
  const target = window as unknown as Record<string, unknown>;
  for (const [name, value] of globals) {
    if (name === "location") {
      installUnforgeableLocation(globalThis, window);
    } else if (value === null || (typeof value !== "object" && typeof value !== "function")) {
      // Window state such as innerWidth stays live, following setViewport and
      // resetWindow, as under the Jest environment.
      recordOriginalGlobal(state, name);
      forwardGlobal(target, name);
    } else {
      recordOriginalGlobal(state, name);
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
  }
  installRemainingWindowMembers(state, window, globals);
  // Elements by id or name, as bare identifiers, looked up live through the global's
  // prototype chain.
  state.restoreNamedProperties?.();
  state.restoreNamedProperties = window._installNamedPropertiesObject(globalThis);
  return window;
}

export function unregister(): void {
  releaseUnforgeableLocation(globalThis);
  // Only what register() installed: without a live register(), this leaves Node's own
  // globals (setTimeout, Event, Blob, ...) in place.
  const state = registerStateOf(globalThis);
  if (!state) {
    return;
  }
  for (const [name, original] of state.originals) {
    if (original.exists) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        writable: true,
        value: original.value
      });
    } else {
      Reflect.deleteProperty(globalThis, name);
    }
  }
  state.restoreNamedProperties?.();
  Reflect.deleteProperty(globalThis, registerStateKey);
}

/**
 * Gives the global the rest of the window's members, as a browser's global has them
 * (customElements, addEventListener, postMessage, the event handlers, every interface):
 * methods bound to the window, other members forwarded to it. Node's own globals (fetch,
 * URL, console, ...) stay; `in` doesn't run a lazy global's getter, so this loads none.
 */
function installRemainingWindowMembers(
  state: RegisterState,
  window: Window,
  globals: ReadonlyMap<string, unknown>
): void {
  const target = window as unknown as Record<string, unknown>;
  for (
    let proto: object | null = window;
    proto !== null && proto !== Object.prototype;
    proto = Object.getPrototypeOf(proto) as object | null
  ) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (
        globals.has(name) ||
        name === "constructor" ||
        name.startsWith("_") ||
        (name in globalThis && !state.windowMemberNames.has(name))
      ) {
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(proto, name)!;
      if (typeof descriptor.value === "function") {
        // Interfaces as themselves, operations bound: a bare call has no window `this`.
        const value = descriptor.value as (...args: unknown[]) => unknown;
        recordOriginalGlobal(state, name);
        Object.defineProperty(globalThis, name, {
          configurable: true,
          writable: true,
          value: /^[A-Z]/.test(name) ? value : value.bind(window)
        });
      } else {
        recordOriginalGlobal(state, name);
        forwardGlobal(target, name);
      }
      state.windowMemberNames.add(name);
    }
  }
}

/** Records the global's own `name` before the first register() replaces it. */
function recordOriginalGlobal(state: RegisterState, name: string): void {
  if (!state.originals.has(name)) {
    state.originals.set(name, {
      exists: name in globalThis,
      value: (globalThis as Record<string, unknown>)[name]
    });
  }
}

/** Defines `name` on the global as an accessor reading and writing the window's. */
function forwardGlobal(target: Record<string, unknown>, name: string): void {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    get: () => target[name],
    set(value: unknown) {
      // A read-only member is replaced on the global, as a [Replaceable] one is.
      if (!Reflect.set(target, name, value)) {
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
      }
    }
  });
}

// See docs/design/defaults.md, "Unforgeable location".
interface UnforgeableLocationState {
  window: { location: { href: string } } | null;
}

const unforgeableLocationKey = Symbol.for("@native-dom/runtime:unforgeable-location");

/**
 * Defines `location` on `global` as an own, non-configurable accessor that reads the
 * window's Location, as Chromium's [LegacyUnforgeable] window.location: redefining or
 * deleting it throws in strict code, and assigning it navigates ([PutForwards=href]).
 * A non-configurable property can't be redefined, so a later call on the same global
 * points the existing accessor at its window instead.
 */
export function installUnforgeableLocation(
  global: object,
  window: { location: { href: string } }
): void {
  const existing = unforgeableLocationState(global);
  if (existing) {
    existing.window = window;
    return;
  }
  const state: UnforgeableLocationState = { window };
  Object.defineProperty(global, unforgeableLocationKey, { configurable: true, value: state });
  Object.defineProperty(global, "location", {
    enumerable: true,
    configurable: false,
    get: () => state.window?.location,
    set(value: unknown) {
      if (state.window) {
        state.window.location.href = value as string;
      }
    }
  });
}

/** Detaches the accessor from its window; the global keeps it, reading undefined. */
export function releaseUnforgeableLocation(global: object): void {
  const state = unforgeableLocationState(global);
  if (state) {
    state.window = null;
  }
}

// Own only: a global made with Object.create(globalThis) inherits the realm global's state.
function unforgeableLocationState(global: object): UnforgeableLocationState | undefined {
  return Object.getOwnPropertyDescriptor(global, unforgeableLocationKey)?.value as
    | UnforgeableLocationState
    | undefined;
}
