import type { Environment } from "vitest/runtime";
import { populateGlobal } from "vitest/runtime";
import { fileResetKey, type FileReset } from "./file-reset.js";
import { Window, type WindowOptions } from "@native-dom/runtime";
import {
  allowTestAssignments,
  clearTestAssignments,
  checkBooleanOption,
  checkBrowserOption,
  checkLayoutBinding,
  checkOptionNames,
  getRuntimeStats,
  hostLazyGlobalNames,
  installUnforgeableLocation,
  isUntouchedHostGlobal,
  releaseUnforgeableLocation,
  resetRuntimeStats,
  resetWindow,
  setRuntimeStatsEnabled,
  type WindowPendingTasks
} from "@native-dom/runtime/internal";

// The runtime's internal Window option for integer timer ids (its window-options.ts).
const integerTimerIdsOption = Symbol.for("@native-dom/runtime.integerTimerIds");
const imageLoadingOption = Symbol.for("@native-dom/runtime.imageLoading");

const hostCompatKeys = [
  "AbortController",
  "AbortSignal",
  "ArrayBuffer",
  "BigInt64Array",
  "BigUint64Array",
  "Blob",
  "BroadcastChannel",
  "Buffer",
  "DataView",
  "fetch",
  "File",
  "Float32Array",
  "Float64Array",
  "Headers",
  "Int8Array",
  "Int16Array",
  "Int32Array",
  "MessageChannel",
  "MessagePort",
  "Request",
  "Response",
  "ReadableStream",
  "SharedArrayBuffer",
  "structuredClone",
  "TextDecoderStream",
  "TextDecoder",
  "TextEncoderStream",
  "TextEncoder",
  "TransformStream",
  "Uint8Array",
  "Uint8ClampedArray",
  "Uint16Array",
  "Uint32Array",
  "URL",
  "URLSearchParams",
  "Window",
  "WritableStream",
  "WebSocket"
];

const additionalKeys = [
  ...hostCompatKeys,
  "GLOBAL",
  "root",
  "Audio",
  "AudioProcessingEvent",
  "BeforeInputEvent",
  "BeforeUnloadEvent",
  "BigInt",
  "Boolean",
  "BlobEvent",
  "CanvasGradient",
  "CanvasPattern",
  "CanvasCaptureMediaStreamTrack",
  "CanvasRenderingContext2D",
  "CharacterData",
  "DataTransfer",
  "DataTransferItem",
  "DataTransferItemList",
  "Attr",
  "Clipboard",
  "ClipboardItem",
  "CSS",
  "CSSFontFaceLoadEvent",
  "CSSConditionRule",
  "CSSContainerRule",
  "CSSFontFaceRule",
  "CSSGroupingRule",
  "CSSKeyframeRule",
  "CSSKeyframesRule",
  "CSSKeywordValue",
  "CSSMediaRule",
  "CSSRule",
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
  "CustomElementRegistry",
  "CustomStateSet",
  "DocumentType",
  "DOMPoint",
  "DOMPointReadOnly",
  "DOMTokenList",
  "DOMTransactionEvent",
  "Date",
  "DeviceLightEvent",
  "DeviceMotionEvent",
  "DeviceOrientationEvent",
  "DeviceProximityEvent",
  "EditingBeforeInputEvent",
  "ElementInternals",
  "EventTarget",
  "FetchEvent",
  "FileList",
  "GamepadEvent",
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
  "IDBVersionChangeEvent",
  "Image",
  "ImageBitmap",
  "ImageData",
  "Intl",
  "JSON",
  "Map",
  "Math",
  "IntersectionObserver",
  "IntersectionObserverEntry",
  "MathMLElement",
  "MediaStream",
  "MediaStreamEvent",
  "MediaStreamTrack",
  "MediaList",
  "StyleSheet",
  "StyleSheetList",
  "MediaQueryList",
  "MediaQueryListEvent",
  "MimeType",
  "MimeTypeArray",
  "MutationEvent",
  "MutationRecord",
  "NamedNodeMap",
  "NodeFilter",
  "NodeIterator",
  "Number",
  "OffscreenCanvas",
  "OfflineAudioCompletionEvent",
  "OverconstrainedError",
  "PageTransitionEvent",
  "PaymentRequestUpdateEvent",
  "PerformanceEntry",
  "PerformanceObserver",
  "PerformanceObserverEntryList",
  "Permissions",
  "PermissionStatus",
  "Plugin",
  "PluginArray",
  "Promise",
  "ProcessingInstruction",
  "Reflect",
  "RegExp",
  "RelatedEvent",
  "RemotePlayback",
  "ResizeObserver",
  "ResizeObserverEntry",
  "ResizeObserverSize",
  "RTCDataChannelEvent",
  "RTCIdentityErrorEvent",
  "RTCIdentityEvent",
  "RTCPeerConnectionIceEvent",
  "ScreenDetailed",
  "ScreenDetails",
  "ScreenOrientation",
  "SensorEvent",
  "Set",
  "ShadowRoot",
  "String",
  "StylePropertyMap",
  "StylePropertyMapReadOnly",
  "StorageEvent",
  "Symbol",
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
  "Storage",
  "TextTrack",
  "TextTrackCue",
  "TextTrackCueList",
  "TextTrackList",
  "TextEvent",
  "TextMetrics",
  "TimeRanges",
  "TimeEvent",
  "TrackEvent",
  "UserProximityEvent",
  "ValidityState",
  "VTTCue",
  "WeakMap",
  "WeakSet",
  "WebGLContextEvent",
  "CSSStyleDeclaration",
  "XMLDocument",
  "XMLHttpRequest",
  "XMLHttpRequestEventTarget",
  "XMLHttpRequestUpload",
  "localStorage",
  "sessionStorage",
  "queueMicrotask",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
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
  "getSelection",
  "matchMedia"
];

/**
 * `environmentOptions: { nativeDom: { layout: true } }` turns native layout on: real geometry,
 * hit testing and scrolling, with a binding built with the `layout` feature. Off by default,
 * so tests written against jsdom's zero geometry keep passing.
 */
function layoutOption(options: unknown): boolean {
  const nativeDom = (options as { nativeDom?: { layout?: unknown } } | undefined)?.nativeDom;
  return nativeDom?.layout === true;
}

/**
 * Timers return Node's `Timeout` objects, as under Vitest's jsdom and happy-dom environments,
 * for Node code that calls `unref()` or `ref()` on them. nativeDomBrowser() sets the
 * internal `environmentOptions["@native-dom/vitest/browser"].integerTimerIds` for integer ids,
 * as Chromium returns; it isn't a user option (docs/design/defaults.md, "Timer handles").
 */
function integerTimerIds(options: unknown): boolean {
  const browser = (
    options as Record<string, { integerTimerIds?: unknown } | undefined> | undefined
  )?.["@native-dom/vitest/browser"];
  return browser?.integerTimerIds === true;
}

/** Images load only in browser mode, which sets this internal option (image-loading.md). */
function imageLoading(options: unknown): boolean {
  const browser = (options as Record<string, { images?: unknown } | undefined> | undefined)?.[
    "@native-dom/vitest/browser"
  ];
  return browser?.images === true;
}

type NativeDocument = Window["document"];
type NativeElement = NonNullable<NativeDocument["documentElement"]>;

const DEFAULT_HTML = "<!DOCTYPE html>";

/**
 * `environmentOptions: { nativeDom: { browser } }`: the browser to emulate, `"chromium"` by
 * default. nativeDomBrowser() sets it from the browser-mode instance it replaces.
 */
function browserOption(options: unknown): "chromium" | "firefox" {
  const nativeDom = (options as { nativeDom?: { browser?: unknown } } | undefined)?.nativeDom;
  return checkBrowserOption(nativeDom?.browser, "environmentOptions.nativeDom.browser");
}

/** `environmentOptions: { nativeDom: { url, html } }`: the test document's URL and markup. */
function documentOptions(options: unknown): { url: string; html: string } {
  const nativeDom = (options as { nativeDom?: { url?: unknown; html?: unknown } } | undefined)
    ?.nativeDom;
  return {
    url: nativeDom?.url === undefined ? "http://localhost:3000" : String(nativeDom.url),
    // A doctype keeps the test document in standards mode, as app pages are
    // (docs/design/defaults.md).
    html: nativeDom?.html === undefined ? DEFAULT_HTML : String(nativeDom.html)
  };
}

/**
 * Throws for an unknown or misspelled `nativeDom` option, a `layout` that isn't a boolean, and an
 * option or environment variable that was removed, naming its replacement (docs/migration.md,
 * "Removed options").
 */
function checkRemovedOptions(options: unknown): void {
  const nativeDom = (options as { nativeDom?: { timers?: unknown } } | undefined)?.nativeDom;
  checkOptionNames(
    nativeDom,
    "environmentOptions.nativeDom",
    ["browser", "layout", "url", "html"],
    ["timers"]
  );
  checkBooleanOption(
    (nativeDom as { layout?: unknown } | undefined)?.layout,
    "environmentOptions.nativeDom.layout"
  );
  if (nativeDom?.timers !== undefined && nativeDom.timers !== "node") {
    throw new Error(
      `@native-dom/vitest: environmentOptions.nativeDom.timers ${JSON.stringify(nativeDom.timers)} ` +
        "was removed; timers return Node's Timeout objects. Remove the option; browser mode " +
        "(@native-dom/vitest/browser) returns integer timer ids."
    );
  }
  if (typeof process === "undefined") {
    return;
  }
  // Only the values that turned the old switches on (0.0.10 read them as /^(1|true|yes)$/i), so a
  // CI config that sets them to 0 or leaves them empty keeps working.
  for (const [name, replacement] of removedEnvironmentVariables) {
    if (/^(1|true|yes)$/i.test(process.env[name] ?? "")) {
      throw new Error(`@native-dom/vitest: ${name} was removed; ${replacement}`);
    }
  }
}

const removedEnvironmentVariables: [string, string][] = [
  [
    "NATIVE_DOM_VITEST_DISABLE_MATCH_MEDIA",
    'remove matchMedia in a setup file instead: vi.stubGlobal("matchMedia", undefined).'
  ],
  [
    "NATIVE_DOM_VITEST_DISABLE_RESIZE_OBSERVER",
    "remove ResizeObserver in a setup file instead: delete globalThis.ResizeObserver."
  ]
];

const timerKeys = [
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "queueMicrotask"
];

export const environment: Environment = {
  name: "native-dom",
  viteEnvironment: "client",
  setup(global, options) {
    const profile = startProfile();
    const setupStart = mark(profile);
    const runtimeStatsEnabled = isRuntimeStatsEnabled();
    if (runtimeStatsEnabled) {
      resetRuntimeStats(true);
    }

    checkRemovedOptions(options);
    const createWindowStart = mark(profile);
    const document = documentOptions(options);
    const window = new Window({
      ...document,
      browser: browserOption(options),
      layout: layoutOption(options),
      [integerTimerIdsOption]: integerTimerIds(options),
      [imageLoadingOption]: imageLoading(options),
      // Uncaught errors fail the test, as under jsdom and happy-dom.
      uncaughtErrors: "host"
    } as WindowOptions);
    checkLayoutBinding(
      window,
      "@native-dom/vitest: environmentOptions.nativeDom.layout",
      "nativeDom.layout"
    );
    profileRecord(profile, "createWindowMs", createWindowStart);
    // Tests may mock members Chromium makes read-only (docs/design/defaults.md, "Test
    // assignments to read-only members").
    allowTestAssignments(window);

    // The descriptors of the globals setup replaces, which teardown restores.
    const globalDescriptors = new Map<string | symbol, PropertyDescriptor | undefined>();
    const installed = installWindowGlobals(global, window, {
      profile,
      originals: globalDescriptors,
      keysLeftOff: environmentKeysLeftOff
    });
    const { hostCompatKeyCount, restoreNamedProperties } = installed;
    const keys: Set<string | symbol> = installed.keys;
    // For `@native-dom/vitest/reset`, which setup files load in every test file.
    captureOriginal(global, fileResetKey, globalDescriptors);
    defineProperty(global, fileResetKey, {
      configurable: true,
      value: createFileReset(window, document.html)
    });
    keys.add(fileResetKey);
    profileRecord(profile, "totalMs", setupStart);
    emitProfile("setup", profile, {
      hostCompatKeys: hostCompatKeyCount,
      globalKeys: keys.size
    });

    return {
      teardown(global) {
        const teardownProfile = startProfile();
        const teardownStart = mark(teardownProfile);
        try {
          // Vitest runs this only as the worker stops, so dropping native state now would
          // cost time and free nothing the exit doesn't.
          window._closeBeforeExit();
          if (runtimeStatsEnabled) {
            emitRuntimeStats();
            setRuntimeStatsEnabled(false);
          }
        } finally {
          // The globals go back even when closing the window throws.
          restoreGlobals(global, keys, globalDescriptors);
          releaseUnforgeableLocation(global);
          restoreNamedProperties();
        }
        profileRecord(teardownProfile, "totalMs", teardownStart);
        emitProfile("teardown", teardownProfile, {
          globalKeys: keys.size
        });
      }
    };
  }
};

export default environment;

// The restored keys include `Reflect`, so teardown must not look up these
// builtins on the global object while it deletes and redefines its properties.
const { defineProperty } = Object;
const { deleteProperty } = Reflect;

function restoreGlobals(
  global: object,
  keys: Iterable<string | symbol>,
  descriptors: ReadonlyMap<string | symbol, PropertyDescriptor | undefined>
): void {
  for (const key of keys) {
    deleteProperty(global, key);
    const descriptor = descriptors.get(key);
    if (descriptor) {
      defineProperty(global, key, descriptor);
    }
  }
}

function createFileReset(window: Window, html: string): FileReset {
  // `resetWindow` leaves a bare document; the next file starts with the `html` option's markup,
  // as a fresh window's first file does. The default markup is only the doctype, which it keeps.
  let initial: NativeDocument | undefined;
  return {
    end(file, leftovers = {}, { modulesReset = false } = {}) {
      if (modulesReset) {
        removeModuleStyles(window.document);
      }
      const pending = resetWindow(window);
      // A file's mocks of read-only members (`document.fonts = …`) don't reach the next.
      clearTestAssignments(window.document);
      if (html !== DEFAULT_HTML) {
        initial ??= new window.DOMParser().parseFromString(html, "text/html");
        applyInitialMarkup(window.document, initial);
      }
      const left: Record<string, number | boolean> = {};
      for (const key of Object.keys(pending) as (keyof WindowPendingTasks)[]) {
        if (pending[key] > 0) {
          left[key] = pending[key];
        }
      }
      if (leftovers.fakeTimers) {
        left.fakeTimers = true;
      }
      if (Object.keys(left).length > 0 && isLeftoverReportEnabled()) {
        process.stderr.write(`[native-dom:leftovers] ${JSON.stringify({ file, ...left })}\n`);
      }
      const document = window.document;
      if (
        html === DEFAULT_HTML &&
        (document.body?.firstChild || document.documentElement?.attributes.length)
      ) {
        process.stderr.write(
          `[native-dom:leftovers] ${JSON.stringify({ file, notReset: true })}\n`
        );
      }
    }
  };
}

/**
 * Puts the `html` option's markup back into a document `resetWindow` left bare: the doctype (or
 * none), the attributes of `<html>`, `<head>` and `<body>`, and their children. Style sheets in
 * `<head>` that `resetWindow` kept are not added again; the initial ones stay first.
 */
function applyInitialMarkup(document: NativeDocument, initial: NativeDocument): void {
  if (!initial.doctype) document.doctype?.remove();
  const pairs: [NativeElement | null, NativeElement | null][] = [
    [document.documentElement, initial.documentElement],
    [document.head, initial.head],
    [document.body, initial.body]
  ];
  for (const [element, from] of pairs) {
    if (!element || !from) continue;
    for (const name of from.getAttributeNames()) {
      element.setAttribute(name, from.getAttribute(name) ?? "");
    }
  }
  const head = document.head;
  let kept = head?.firstChild ?? null;
  for (const child of initial.head?.childNodes ?? []) {
    if (kept?.isEqualNode(child)) {
      kept = kept.nextSibling;
    } else {
      head?.insertBefore(document.importNode(child, true), kept);
    }
  }
  document.body?.replaceChildren(
    ...[...(initial.body?.childNodes ?? [])].map((child) => document.importNode(child, true))
  );
}

/**
 * Removes the `<style>` elements Vite's module evaluator inserted for the file's CSS imports.
 * `resetWindow` keeps style sheets, for libraries that record what they inserted in module
 * state a reused worker keeps. When the worker evaluates the modules again for the next file,
 * a CSS module inserts its element again where a file imports it (Vitest's `updateStyle` looks
 * the element up by `data-vite-dev-id`, keeping no state), and one left in place applies to
 * files that never imported it: bits-ui's Tailwind sheet broke alert-dialog's focus tests in
 * the files after one that imported it. See docs/design/defaults.md, "Reused workers".
 */
function removeModuleStyles(document: Window["document"]): void {
  for (const style of [...document.querySelectorAll("style[data-vite-dev-id]")]) {
    style.remove();
  }
}

/**
 * Installs `window` on `global` as this environment does: host built-ins the window
 * lacks, the window's properties (with the keys Vitest's list misses), and its
 * EventTarget methods. Other harnesses, such as the web-platform-tests runner, use it
 * to get the same globals for a window they create. With `originals`, it records the
 * descriptor each replaced global had, for a teardown to restore. The window's named
 * properties (elements by id or name) come from a named properties object in the
 * global's prototype chain, which `restoreNamedProperties` removes.
 */
export function installWindowGlobals(
  global: object,
  window: Window,
  options: {
    profile?: EnvironmentProfile | null;
    originals?: Map<string | symbol, PropertyDescriptor | undefined>;
    /** Window members to leave off the global. */
    keysLeftOff?: ReadonlySet<string>;
  } = {}
): {
  keys: Set<string | symbol>;
  hostCompatKeyCount: number;
  restoreNamedProperties: () => void;
} {
  const { profile = null, originals, keysLeftOff = noKeys } = options;
  const captureHostStart = mark(profile);
  const hostCompatValues = new Map<string, unknown>();
  // Host built-ins that stay the global's own: reading one would load its module.
  const leftToHost = new Set<string>();

  for (const key of hostCompatKeys) {
    // The window reads these from the host itself, on first use.
    if (isUntouchedHostGlobal(window, key)) {
      continue;
    }
    if (hostLazyGlobalNames.has(key) && !(key in window)) {
      leftToHost.add(key);
      Object.defineProperty(window, key, {
        configurable: true,
        enumerable: true,
        get: () => (global as Record<string, unknown>)[key],
        set(this: object, value: unknown) {
          Object.defineProperty(this, key, {
            configurable: true,
            enumerable: true,
            value,
            writable: true
          });
        }
      });
      continue;
    }
    const value = (global as Record<string, unknown>)[key];
    if (typeof value !== "undefined") {
      hostCompatValues.set(key, value);
    }
  }
  profileRecord(profile, "captureHostCompatMs", captureHostStart);

  const installHostStart = mark(profile);
  for (const [key, value] of hostCompatValues) {
    const target = window as unknown as Record<string, unknown>;
    if (typeof target[key] === "undefined") {
      target[key] = value;
    }
  }
  profileRecord(profile, "installHostCompatMs", installHostStart);

  const populateStart = mark(profile);
  const keys = populateWindowGlobals(
    global as Record<string | symbol, unknown>,
    window,
    additionalKeys,
    leftToHost,
    keysLeftOff,
    originals
  );
  profileRecord(profile, "populateGlobalMs", populateStart);

  // populateGlobal installs accessors; the timers are data properties, as Node's own
  // are, so sinon.spy(globalThis, "clearTimeout") and similar spies can wrap them.
  const target = window as unknown as Record<string, unknown>;
  for (const key of timerKeys) {
    if (keys.has(key) && typeof target[key] === "function") {
      Object.defineProperty(global, key, {
        configurable: true,
        enumerable: true,
        writable: true,
        value: (target[key] as (...args: unknown[]) => unknown).bind(window)
      });
    }
  }

  const installEventTargetStart = mark(profile);
  for (const key of installGlobalEventTarget(
    global as Record<string, unknown>,
    window,
    originals
  )) {
    keys.add(key);
  }
  profileRecord(profile, "installEventTargetMs", installEventTargetStart);
  const restoreNamedProperties = window._installNamedPropertiesObject(global);
  return { keys, hostCompatKeyCount: hostCompatValues.size, restoreNamedProperties };
}

function installGlobalEventTarget(
  global: Record<string, unknown>,
  window: Window,
  originals: Map<string | symbol, PropertyDescriptor | undefined> | undefined
): readonly string[] {
  const target = window as unknown as Record<string, unknown>;
  const keys = ["addEventListener", "removeEventListener", "dispatchEvent", "_invoke"];

  for (const key of keys) {
    captureOriginal(global, key, originals);
    const value = target[key];
    Object.defineProperty(global, key, {
      configurable: true,
      writable: true,
      value: typeof value === "function" ? value.bind(window) : value
    });
  }

  // The window's event handler attributes live on its prototypes, which
  // Vitest's key list skips: forward them so `window.onerror = …` reaches the
  // window that dispatches the events.
  for (let proto = Object.getPrototypeOf(window); proto; proto = Object.getPrototypeOf(proto)) {
    for (const key of Object.getOwnPropertyNames(proto)) {
      if (!key.startsWith("on") || keys.includes(key) || Object.hasOwn(global, key)) {
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(proto, key);
      if (!descriptor?.get || !descriptor.set) {
        continue;
      }
      captureOriginal(global, key, originals);
      Object.defineProperty(global, key, {
        configurable: true,
        enumerable: true,
        get: () => target[key],
        set: (value: unknown) => {
          target[key] = value;
        }
      });
      keys.push(key);
    }
  }

  return keys;
}

// Vitest's populateGlobal, without its reads of the globals it replaces: reading
// one of Node's lazy globals (hostLazyGlobalNames) loads its module, and
// populateGlobal reads Headers, WebSocket and FormData among them, which loads
// undici in every test file. Installs the same keys, with the same accessors:
// Vitest's key list, the extra keys and the window's own names, where a key the
// global already has is replaced only when listed. A host class the window has
// not read yet stays the global's own (isUntouchedHostGlobal); for Request,
// Node's Request then resolves relative URLs against the page, through undici's
// global origin.
function populateWindowGlobals(
  global: Record<string | symbol, unknown>,
  window: Window,
  additionalKeys: readonly string[],
  leftToHost: ReadonlySet<string>,
  keysLeftOff: ReadonlySet<string>,
  originals: Map<string | symbol, PropertyDescriptor | undefined> | undefined
): Set<string | symbol> {
  const win = window as unknown as Record<string, unknown>;
  const listed = vitestWindowKeys();
  const extra = new Set(additionalKeys);
  const keys = new Set<string | symbol>();
  const consider = (key: string): void => {
    // location is installed below as an unforgeable accessor.
    if (keys.has(key) || windowSelfKeys.includes(key) || key === "location") {
      return;
    }
    if (key in global && !extra.has(key) && !listed.has(key)) {
      return;
    }
    if (keysLeftOff.has(key)) {
      return;
    }
    if (leftToHost.has(key) || isUntouchedHostGlobal(window, key)) {
      return;
    }
    // The named properties object serves the window's named properties live.
    if (window._isNamedProperty(key)) {
      return;
    }
    // The window's ECMAScript built-ins and the host classes it shares are the
    // global's own values: an accessor would only add a call to every read of
    // Math, Promise or Uint8Array.
    if (hasSameOwnValue(window, global, key)) {
      return;
    }
    keys.add(key);
  };
  for (const key of additionalKeys) {
    consider(key);
  }
  for (const key of listed) {
    consider(key);
  }
  for (const key of Object.getOwnPropertyNames(window)) {
    consider(key);
  }

  for (const key of keys as Set<string>) {
    const value = isClassLikeName(key) ? undefined : win[key];
    captureOriginal(global, key, originals);
    if (hostLazyGlobalNames.has(key)) {
      // Redefining one of Node's lazy globals loads its module; deleting it doesn't.
      deleteProperty(global, key);
    }
    defineProperty(
      global,
      key,
      typeof value === "function"
        ? capturedValueAccessor(win, key, (value as () => unknown).bind(window))
        : undiciLoadTimeGlobals.has(key) && !isUndiciLoaded()
          ? undiciGuardedAccessor(win, key, global[key])
          : unforgeableValueKeys.has(key)
            ? capturedValueAccessor(win, key, value)
            : windowValueAccessor(win, key)
    );
  }

  // The same accessor and state register uses, so the two can take turns on one global.
  installUnforgeableLocation(global, window);
  for (const key of windowSelfKeys) {
    captureOriginal(global, key, originals);
    global[key] = global;
    keys.add(key);
  }
  if (global.global) {
    global.global = global;
  }
  const document = global.document as { defaultView?: unknown } | undefined;
  if (document?.defaultView) {
    // Code reads the window as document.defaultView; give it the global.
    defineProperty(document, "defaultView", {
      get: () => global,
      // Not enumerable, as Chromium's document has no own members but `location`.
      enumerable: false,
      configurable: true
    });
  }

  if (!keys.has("Request")) {
    captureOriginal(global, undiciGlobalOrigin, originals);
    defineProperty(global, undiciGlobalOrigin, {
      configurable: true,
      get() {
        const href = window.location.href;
        return /^https?:/i.test(href) ? new URL(href) : undefined;
      }
    });
    keys.add(undiciGlobalOrigin);
  }
  return keys;
}

// Whether `key` is a data property of both objects with the same value. Node's lazy
// globals are left out: reading their descriptor loads their module.
function hasSameOwnValue(window: object, global: object, key: string): boolean {
  if (hostLazyGlobalNames.has(key)) {
    return false;
  }
  const own = Object.getOwnPropertyDescriptor(window, key);
  if (!own || !("value" in own)) {
    return false;
  }
  const host = Object.getOwnPropertyDescriptor(global, key);
  return host !== undefined && "value" in host && host.value === own.value;
}

// The accessors populateGlobal installs: a value written to the global wins over the
// window's from then on, and also reaches the window, whose own behavior can depend
// on it (innerWidth and matchMedia). The override lives in the closure, not in a
// shared Map: tests read globals such as `document` and `HTMLElement` millions of
// times per suite.
function windowValueAccessor(win: Record<string, unknown>, key: string): PropertyDescriptor {
  let overridden = false;
  let override: unknown;
  return {
    get: () => (overridden ? override : win[key]),
    set(value: unknown) {
      // The window first: an assignment it rejects (a read-only attribute in strict code)
      // throws before the global takes the value, so it changes nothing.
      win[key] = value;
      overridden = true;
      override = value;
    },
    configurable: true
  };
}

// Globals undici reads while it loads (its MessageEvent extends Event, its WebSocket
// extends EventTarget) that the window replaces. Setup leaves undici unloaded, so it
// loads on first use, after setup: for instance, when a BroadcastChannel delivers a
// message, Node creates undici's MessageEvent and dispatches it with Node's own
// EventTarget, which rejects an event that extends the window's Event. Until undici
// has loaded, these accessors look at their caller and give undici Node's classes.
const undiciLoadTimeGlobals = new Set(["Event", "EventTarget", "File"]);
const undiciModuleName = "NativeModule internal/deps/undici/undici";
let undiciLoaded = false;
let moduleLoadListLength = -1;

// Node adds a builtin to moduleLoadList once it has evaluated.
function isUndiciLoaded(): boolean {
  if (undiciLoaded) {
    return true;
  }
  const list = (process as unknown as { moduleLoadList?: string[] }).moduleLoadList;
  if (!list) {
    // Not Node's moduleLoadList: assume undici is loaded, as before.
    undiciLoaded = true;
    return true;
  }
  if (list.length !== moduleLoadListLength) {
    moduleLoadListLength = list.length;
    undiciLoaded = list.includes(undiciModuleName);
  }
  return undiciLoaded;
}

const structuredStack = (_error: Error, sites: NodeJS.CallSite[]) => sites;

// Whether undici read the global: the frame above `accessor`, the getter that asks. Reads the
// caller's file name from V8's call sites rather than formatting a stack, which took about
// 19 us per read of Event and ran any Error.prepareStackTrace installed for source maps; the
// call site takes 1-2 us.
function calledFromUndici(accessor: () => unknown): boolean {
  const limit = Error.stackTraceLimit;
  const prepare = Error.prepareStackTrace;
  const holder: { stack?: unknown } = {};
  try {
    Error.stackTraceLimit = 1;
    Error.prepareStackTrace = structuredStack;
    Error.captureStackTrace(holder, accessor);
    // V8 formats the stack when it is first read, with the hook installed at that time.
    const sites = holder.stack;
    return (
      Array.isArray(sites) &&
      sites.length > 0 &&
      (sites[0] as NodeJS.CallSite).getFileName()?.startsWith("node:internal/deps/undici/") === true
    );
  } finally {
    Error.prepareStackTrace = prepare;
    Error.stackTraceLimit = limit;
  }
}

function undiciGuardedAccessor(
  win: Record<string, unknown>,
  key: string,
  host: unknown
): PropertyDescriptor {
  let overridden = false;
  let override: unknown;
  const get = (): unknown => {
    if (overridden) {
      return override;
    }
    if (!isUndiciLoaded() && calledFromUndici(get)) {
      return host;
    }
    return win[key];
  };
  return {
    get,
    set(value: unknown) {
      // The window first: an assignment it rejects (a read-only attribute in strict code)
      // throws before the global takes the value, so it changes nothing.
      win[key] = value;
      overridden = true;
      override = value;
    },
    configurable: true
  };
}

// For a value read once at setup: a window method bound to the window, or an unforgeable
// attribute, whose value can't change, read without a lookup on the dictionary-mode window.
// A value written to the global replaces it, as in windowValueAccessor.
function capturedValueAccessor(
  win: Record<string, unknown>,
  key: string,
  captured: unknown
): PropertyDescriptor {
  let current = captured;
  return {
    get: () => current,
    set(value: unknown) {
      win[key] = value;
      current = value;
    },
    configurable: true
  };
}

// undici reads the base URL of Request and fetch from this global property.
const undiciGlobalOrigin = Symbol.for("undici.globalOrigin.1");

const windowSelfKeys = ["window", "self", "top", "parent"];
// Window members the environment leaves off the global, as Vitest's jsdom environment
// does: React and VueUse report errors through a global reportError when there is one,
// which would fail the test (docs/design/defaults.md). Other callers of
// installWindowGlobals, such as the WPT runner, install them.
const environmentKeysLeftOff: ReadonlySet<string> = new Set(["reportError"]);
const noKeys: ReadonlySet<string> = new Set();
// The window's [LegacyUnforgeable] attributes that populateGlobal installs as captured
// values (window and location have their own): non-configurable getters whose value is
// fixed when the window is made.
const unforgeableValueKeys = new Set(["document"]);

let vitestWindowKeyList: ReadonlySet<string> | undefined;

/**
 * Vitest's list of window keys, which it doesn't export: populateGlobal on an
 * empty window and a global that has nothing installs exactly those (and the
 * self keys). The global is a Proxy that drops what populateGlobal defines.
 */
function vitestWindowKeys(): ReadonlySet<string> {
  if (!vitestWindowKeyList) {
    const sink = new Proxy(
      {},
      { defineProperty: () => true, get: () => undefined, has: () => false, set: () => true }
    );
    const { keys } = populateGlobal(sink, {});
    vitestWindowKeyList = new Set(
      [...keys].filter((key) => typeof key === "string" && !windowSelfKeys.includes(key))
    );
  }
  return vitestWindowKeyList;
}

function isClassLikeName(name: string): boolean {
  return name[0] === name[0].toUpperCase();
}

/**
 * Records `key`'s descriptor on `global`, or that it had none, the first time setup
 * replaces it. Node's
 * lazy globals are not read, as that loads their module: teardown, which Vitest runs
 * only as the worker stops, deletes them instead.
 */
function captureOriginal(
  global: object,
  key: string | symbol,
  originals: Map<string | symbol, PropertyDescriptor | undefined> | undefined
): void {
  if (!originals || originals.has(key) || hostLazyGlobalNames.has(key as string)) {
    return;
  }
  originals.set(key, Object.getOwnPropertyDescriptor(global, key));
}

type ProfileTiming =
  | "createWindowMs"
  | "captureHostCompatMs"
  | "installHostCompatMs"
  | "populateGlobalMs"
  | "installEventTargetMs"
  | "totalMs";

type EnvironmentProfile = Partial<Record<ProfileTiming, number>>;

function startProfile(): EnvironmentProfile | null {
  return isProfileEnabled() ? {} : null;
}

function mark(profile: EnvironmentProfile | null): number {
  return profile ? now() : 0;
}

function profileRecord(
  profile: EnvironmentProfile | null,
  field: ProfileTiming,
  start: number
): void {
  if (profile) {
    profile[field] = now() - start;
  }
}

function emitProfile(
  phase: "setup" | "teardown",
  profile: EnvironmentProfile | null,
  extra: Record<string, number>
): void {
  if (!profile) {
    return;
  }
  console.error(
    `[native-dom:vitest-profile] ${JSON.stringify({
      phase,
      pid: typeof process === "undefined" ? undefined : process.pid,
      ...profile,
      ...extra
    })}`
  );
}

function isProfileEnabled(): boolean {
  return (
    typeof process !== "undefined" &&
    /^(1|true|yes)$/i.test(process.env.NATIVE_DOM_VITEST_PROFILE ?? "")
  );
}

/**
 * The leftover report is opt-in (`NATIVE_DOM_VITEST_LEFTOVERS=1`): on by default it printed a
 * line for most files of real suites (t117: 83-110 of VueUse's 131 under reuseWorkers).
 */
function isLeftoverReportEnabled(): boolean {
  return (
    typeof process !== "undefined" &&
    /^(1|true|yes)$/i.test(process.env.NATIVE_DOM_VITEST_LEFTOVERS ?? "")
  );
}

function isRuntimeStatsEnabled(): boolean {
  return (
    typeof process !== "undefined" &&
    /^(1|true|yes)$/i.test(process.env.NATIVE_DOM_RUNTIME_STATS ?? "")
  );
}

function emitRuntimeStats(): void {
  process.stderr.write(`[native-dom:runtime-profile] ${JSON.stringify(getRuntimeStats())}\n`);
}

function now(): number {
  return performance.now();
}
