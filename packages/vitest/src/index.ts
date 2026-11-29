import type { Environment } from "vitest/runtime";
import { populateGlobal } from "vitest/runtime";
import { fileResetKey, type FileReset } from "./file-reset.js";
import {
  Window,
  getRuntimeStats,
  resetRuntimeStats,
  resetWindow,
  setRuntimeStatsEnabled,
  type WindowPendingTasks
} from "@native-dom/runtime";

export {
  fileResetKey,
  registerFileReset,
  type FileReset,
  type FileResetHooks
} from "./file-reset.js";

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

const resizeObserverKeys = ["ResizeObserver", "ResizeObserverEntry", "ResizeObserverSize"];
const additionalKeysWithoutResizeObserver = additionalKeys.filter(
  (key) => !resizeObserverKeys.includes(key)
);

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

    const createWindowStart = mark(profile);
    // A doctype keeps the test document in standards mode, as app pages are
    // (docs/design/defaults.md).
    const window = new Window({
      html: "<!DOCTYPE html>",
      url: "http://localhost:3000",
      layout: layoutOption(options)
    });
    if (isMatchMediaDisabled()) {
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: undefined
      });
    }
    const resizeObserverDisabled = isResizeObserverDisabled();
    if (resizeObserverDisabled) {
      // Remove the constructors outright: suites written for jsdom feature-test
      // with `"ResizeObserver" in window`, which an undefined value still passes.
      for (const key of resizeObserverKeys) {
        delete (window as unknown as Record<string, unknown>)[key];
      }
    }
    profileRecord(profile, "createWindowMs", createWindowStart);

    // Teardown restores from this snapshot rather than from `originals`: Vitest 4
    // reports replaced globals as bare values (losing their attributes) and
    // Vitest 5 as property descriptors.
    const globalDescriptors = new Map<string | symbol, PropertyDescriptor>(
      Object.entries(Object.getOwnPropertyDescriptors(global))
    );
    const installed = installWindowGlobals(global, window, { resizeObserverDisabled, profile });
    const { hostCompatKeyCount } = installed;
    const keys: Set<string | symbol> = installed.keys;
    // For `@native-dom/vitest/reset`, which setup files load in every test file.
    defineProperty(global, fileResetKey, {
      configurable: true,
      value: createFileReset(window)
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
        window.close();
        if (runtimeStatsEnabled) {
          emitRuntimeStats();
          setRuntimeStatsEnabled(false);
        }
        restoreGlobals(global, keys, globalDescriptors);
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
  descriptors: ReadonlyMap<string | symbol, PropertyDescriptor>
): void {
  for (const key of keys) {
    deleteProperty(global, key);
    const descriptor = descriptors.get(key);
    if (descriptor) {
      defineProperty(global, key, descriptor);
    }
  }
}

function createFileReset(window: Window): FileReset {
  return {
    end(file, leftovers = {}) {
      const pending = resetWindow(window);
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
      if (document.body?.firstChild || document.documentElement?.attributes.length) {
        process.stderr.write(
          `[native-dom:leftovers] ${JSON.stringify({ file, notReset: true })}\n`
        );
      }
    }
  };
}

/**
 * Installs `window` on `global` as this environment does: host built-ins the window
 * lacks, the window's properties (with the keys Vitest's list misses), and its
 * EventTarget methods. Other harnesses, such as the web-platform-tests runner, use it
 * to get the same globals for a window they create.
 */
export function installWindowGlobals(
  global: object,
  window: Window,
  options: { resizeObserverDisabled?: boolean; profile?: EnvironmentProfile | null } = {}
): { keys: Set<string>; hostCompatKeyCount: number } {
  const { profile = null } = options;
  const captureHostStart = mark(profile);
  const hostCompatValues = new Map<string, unknown>();

  for (const key of hostCompatKeys) {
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
  const { keys } = populateGlobal(global, window, {
    bindFunctions: true,
    additionalKeys: options.resizeObserverDisabled
      ? additionalKeysWithoutResizeObserver
      : additionalKeys
  });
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
  for (const key of installGlobalEventTarget(global as Record<string, unknown>, window)) {
    keys.add(key);
  }
  profileRecord(profile, "installEventTargetMs", installEventTargetStart);
  return { keys, hostCompatKeyCount: hostCompatValues.size };
}

function installGlobalEventTarget(
  global: Record<string, unknown>,
  window: Window
): readonly string[] {
  const target = window as unknown as Record<string, unknown>;
  const keys = ["addEventListener", "removeEventListener", "dispatchEvent", "_invoke"];

  for (const key of keys) {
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

function isMatchMediaDisabled(): boolean {
  return (
    typeof process !== "undefined" &&
    /^(1|true|yes)$/i.test(process.env.NATIVE_DOM_VITEST_DISABLE_MATCH_MEDIA ?? "")
  );
}

function isResizeObserverDisabled(): boolean {
  return (
    typeof process !== "undefined" &&
    /^(1|true|yes)$/i.test(process.env.NATIVE_DOM_VITEST_DISABLE_RESIZE_OBSERVER ?? "")
  );
}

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
