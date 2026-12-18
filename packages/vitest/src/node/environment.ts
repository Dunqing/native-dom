import type { Environment } from "vitest/runtime";
import { builtinEnvironments, populateGlobal } from "vitest/runtime";
import { fileResetKey, type FileReset } from "./file-reset.js";
import {
  contextGlobal,
  disposeRealm,
  installRealmNamespaces,
  installRejectionHook,
  installRequireEsmFacade,
  loadRealmRuntime,
  restoreRejectionHook,
  type RealmRuntime
} from "./realm.js";
import { createRealmContext } from "./realm-context.js";
import { servedFileResolver } from "./served-files.js";
import { trackRealmHostHandles } from "./realm-host-handles.js";
import { trackRealmTimers } from "./realm-host-timers.js";
import { captureProcessState } from "./realm-process-state.js";
import { restoreSharedObjects } from "./realm-shared-objects.js";
import {
  nodeRealmLeaks,
  realmFile,
  realmFilePath,
  realmWarningsOff,
  type RealmLeaks
} from "./realm-leak-warning.js";
import { nodeRealmGc, userMemoryLimit, type RealmGc } from "./realm-gc.js";
import {
  leftoverCode,
  leftoverLine,
  leftoverWarning,
  RealmLeftovers,
  reportRoot
} from "./realm-leftovers.js";
import { watchRealmRetention } from "./realm-retention.js";
import { moduleCounter, modulesLine } from "./realm-modules.js";
import { Window as WorkerWindow, type WindowOptions } from "@native-dom/runtime";
import * as workerInternal from "@native-dom/runtime/internal";
import {
  checkBooleanOption,
  checkBrowserOption,
  checkOptionNames,
  type WindowPendingTasks
} from "@native-dom/runtime/internal";

type Window = WorkerWindow;
// The runtime the current setup uses: the worker's, or in realm mode (setupVM) the file
// realm's own, evaluated in its context.
let rt: RealmRuntime = { ...workerInternal, Window: WorkerWindow };
let realmSetup = false;
let realmGc: RealmGc | undefined;
// Whether this worker has seen the user's vmMemoryLimit; it then runs no memory hints.
let userLimit = false;
// Whether this vmThreads or vmForks worker has seen suppressRealmWarnings; it then prints no
// leak or leftover warnings. Kept for the worker's life, as userLimit is.
let warningsOff = false;
// One per mode: a worker is managed or not for its whole life, but realm.test.ts's fixture
// runs both kinds of realm in one fork.
let realmLeaks: RealmLeaks | null | undefined;
let managedRealmLeaks: RealmLeaks | null | undefined;
let realmLeftovers: RealmLeftovers | undefined;
// Leftover sources this worker already warned about, outside realmPool().
const leftoversWarned = new Set<string>();
// Module level: a closure made in setupVM would keep the first file's realm.
const realmRetainer = (global: object) => realmLeftovers?.retainer(global);

// The runtime's internal Window option for integer timer ids (its window-options.ts).
const integerTimerIdsOption = Symbol.for("@native-dom/runtime.integerTimerIds");
const imageLoadingOption = Symbol.for("@native-dom/runtime.imageLoading");
const servedFileOption = Symbol.for("@native-dom/runtime.servedFile");
// Taken before any test runs: the global is the window, so a page that sets `self.process`
// (n8n's TypeScript worker sets `{ env: {} }`) replaces Node's process for the rest of its file.
const hostProcess = process;
const { relative } = hostProcess.getBuiltinModule("node:path") as typeof import("node:path");
// Node's own, which a test's fake timers don't replace.
const { setImmediate: hostSetImmediate } = hostProcess.getBuiltinModule(
  "node:timers"
) as typeof import("node:timers");
// Module level, as realmRetainer is: a managed worker's leak reports, for the main process.
const sendLeak = (leak: object) => {
  if (hostProcess.connected) hostProcess.send?.({ nativeDomRealmLeak: leak });
};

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
  // Node has its own crypto global. The window's pools small getRandomValues requests
  // (runtime platform/crypto.ts) and is created on first read.
  "crypto",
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
 * hit testing and scrolling. Off by default,
 * so tests written against jsdom's zero geometry keep passing.
 */
function layoutOption(nativeDom: NativeDomOptions | undefined): boolean {
  return nativeDom?.layout === true;
}

/** `environmentOptions.nativeDom`, the user's options. */
interface NativeDomOptions {
  browser?: unknown;
  layout?: unknown;
  platform?: unknown;
  url?: unknown;
  html?: unknown;
}

const nativeDomOptionNames = ["browser", "layout", "platform", "url", "html"];

// Vitest 5 passes a file's `@vitest-environment-options` under the environment's name as
// written: the docblock's `@vitest-environment` or the config's `environment`.
const docblockKeys = ["native-dom", "@native-dom/vitest", "vitest-environment-native-dom"];

/**
 * The user's options: `environmentOptions.nativeDom`, with a file's docblock options over
 * them. Vitest's own pools pass the docblock options in place of the config's; realmPool()
 * passes both (realm-pool.ts).
 */
function nativeDomOptions(options: unknown): NativeDomOptions | undefined {
  const record = options as Record<string, unknown> | undefined;
  const config = record?.nativeDom as NativeDomOptions | undefined;
  const key = docblockKeys.find((name) => record?.[name] !== undefined);
  if (key === undefined) {
    checkNativeDomOptions(config, "environmentOptions.nativeDom");
    return config;
  }
  const docblock = record![key] as NativeDomOptions;
  if (isRecord(docblock) && isRecord(docblock.nativeDom)) {
    throw new TypeError(
      "@vitest-environment-options takes the nativeDom options themselves, without the " +
        'nativeDom key, as in {"layout": true}. ' +
        "https://github.com/Dunqing/native-dom/blob/main/docs/options.md#user-facing"
    );
  }
  checkNativeDomOptions(docblock, "@vitest-environment-options");
  checkNativeDomOptions(config, "environmentOptions.nativeDom");
  return config === undefined ? docblock : { ...config, ...docblock };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The internal `environmentOptions["@native-dom/vitest/browser"]`, which nativeDomBrowser() sets. */
function browserModeOptions(options: unknown): Record<string, unknown> | undefined {
  return (options as Record<string, Record<string, unknown> | undefined> | undefined)?.[
    "@native-dom/vitest/browser"
  ];
}

/** An internal browser-mode flag (browserModeOptions). */
function browserModeFlag(
  options: unknown,
  name: "integerTimerIds" | "images" | "inlineScripts" | "testerFrame"
): boolean {
  return browserModeOptions(options)?.[name] === true;
}

/**
 * Timers return Node's `Timeout` objects, as under Vitest's jsdom and happy-dom environments,
 * for Node code that calls `unref()` or `ref()` on them. nativeDomBrowser() sets the
 * internal `environmentOptions["@native-dom/vitest/browser"].integerTimerIds` for integer ids,
 * as Chromium returns; it isn't a user option (docs/design/environments.md, "Timer handles").
 */
function integerTimerIds(options: unknown): boolean {
  return browserModeFlag(options, "integerTimerIds");
}

/** Images load only in browser mode, which sets this internal option (image-loading.md). */
function imageLoading(options: unknown): boolean {
  return browserModeFlag(options, "images");
}

type NativeDocument = Window["document"];
type NativeElement = NonNullable<NativeDocument["documentElement"]>;

const DEFAULT_HTML = "<!DOCTYPE html>";

/**
 * `environmentOptions: { nativeDom: { browser } }`: the browser to emulate, `"chromium"` by
 * default. nativeDomBrowser() sets it from the browser-mode instance it replaces.
 */
function browserOption(nativeDom: NativeDomOptions | undefined): "chromium" | "firefox" {
  return checkBrowserOption(nativeDom?.browser, "environmentOptions.nativeDom.browser");
}

/** `environmentOptions: { nativeDom: { url, html } }`: the test document's URL and markup. */
function documentOptions(nativeDom: NativeDomOptions | undefined): { url: string; html: string } {
  return {
    url: nativeDom?.url === undefined ? "http://localhost:3000" : String(nativeDom.url),
    // A doctype keeps the test document in standards mode, as app pages are
    // (docs/design/environments.md).
    html: nativeDom?.html === undefined ? DEFAULT_HTML : String(nativeDom.html)
  };
}

// Chromium's navigator.platform values, each with the OS part of Chromium's reduced user
// agent on that OS, as the runtime's Chromium profile (profile/chromium.ts) builds it.
// index.test.ts checks the host's entry against the runtime's default user agent.
const chromiumPlatformUserAgents: Record<string, string> = {
  MacIntel: "Macintosh; Intel Mac OS X 10_15_7",
  "Linux x86_64": "X11; Linux x86_64",
  Win32: "Windows NT 10.0; Win64; x64"
};

/**
 * `environmentOptions: { nativeDom: { platform } }`: the OS to emulate, named by the
 * navigator.platform value Chromium reports on it. The runtime derives navigator.platform
 * and appVersion from the user agent, so this picks that OS's user agent; unset, both
 * follow the host.
 */
function platformUserAgent(nativeDom: NativeDomOptions | undefined): string | undefined {
  const platform = nativeDom?.platform;
  if (platform === undefined) {
    return undefined;
  }
  return `Mozilla/5.0 (${chromiumPlatformUserAgents[platform as string]}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36`;
}

/**
 * Throws for an unknown or misspelled `nativeDom` option, a `layout` that isn't a boolean
 * and an unknown `platform`. `subject` names the object, as "environmentOptions.nativeDom".
 */
function checkNativeDomOptions(nativeDom: NativeDomOptions | undefined, subject: string): void {
  checkOptionNames(nativeDom, subject, nativeDomOptionNames);
  checkBooleanOption(nativeDom?.layout, `${subject}.layout`);
  const platform = nativeDom?.platform;
  if (platform !== undefined && !Object.hasOwn(chromiumPlatformUserAgents, String(platform))) {
    throw new TypeError(
      `${subject}.platform must be "MacIntel", "Linux x86_64" or "Win32", not ` +
        `${typeof platform === "string" ? JSON.stringify(platform) : String(platform)}. ` +
        "https://github.com/Dunqing/native-dom/blob/main/docs/options.md#user-facing"
    );
  }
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

export const environment: Environment = {
  name: "native-dom",
  viteEnvironment: "client",
  // Realm mode (Vitest's vmThreads and vmForks pools; docs/design/realm-mode.md): each test
  // file gets a vm context in a kept worker, with its own native-dom runtime, evaluated from
  // the worker's compiled script, and its own Window, closed at teardown. The native core is
  // the worker's.
  async setupVM(options) {
    // First: what the file and its setup change in the process from here on goes back at
    // teardown, so the worker's next file starts as in a new process (realm-process-state.ts).
    const restoreProcess = captureProcessState();
    const managed = options?.["@native-dom/vitest/realmPool"] === true;
    // A worker is managed or not for its whole life. A managed fork leaves out the early
    // marking (docs/design/realm-mode.md#the-memory-hints).
    // With the user's vmMemoryLimit on a Vitest vm pool, no hints: they kept Lexical's workers
    // under its 512MB limit (teardown heap median 203 MB), so Vitest never replaced them, and
    // the long-lived workers ran 225 mark-compacts against happy-dom's 72. Without the hints,
    // 87.9 -> 83.1 s wall and 4,371 -> 3,565 MB peak PSS (t728, Node 26, 4 interleaved rounds).
    // Kept for the worker's life: a file with docblock options gets those in place of the
    // config's, without the marker, and mustn't start the early marking's observer again.
    if (!managed && userMemoryLimit(options)) userLimit = true;
    if (!managed && realmWarningsOff(options)) warningsOff = true;
    if (userLimit) realmGc?.stop();
    const gc = userLimit ? undefined : (realmGc ??= nodeRealmGc(!managed));
    gc?.setup();
    const nodeVm = managed
      ? createRealmContext()
      : await builtinEnvironments.node.setupVM!(options);
    const send = managed ? process.send?.bind(process) : undefined;
    const finish = (global: typeof globalThis) => {
      gc?.teardown(global);
      // The fork's RSS includes native allocations, which Vitest's heap report
      // misses. IPC preserves order with the following testfileFinished.
      if (send && process.connected) {
        send({ nativeDomRealmRss: process.memoryUsage.rss() });
      }
    };
    // realmPool() collects the files' leftovers in its main process and warns once at the end
    // of the run; under vmThreads and vmForks each worker warns once per source.
    const reportLeftovers = (file: string, found: ReturnType<RealmLeftovers["finish"]>) => {
      if (managed) {
        if (send && process.connected)
          send({ nativeDomRealmLeftovers: { file, leftovers: found } });
        return;
      }
      if (warningsOff) return;
      const fresh = found.filter((leftover) => !leftoversWarned.has(leftover.key));
      if (!fresh.length) return;
      for (const leftover of fresh) leftoversWarned.add(leftover.key);
      const lines = fresh.map((leftover) => ({
        line: leftoverLine(leftover),
        files: 1,
        example: relative(reportRoot, file)
      }));
      process.emitWarning(leftoverWarning(lines), { code: leftoverCode });
    };
    const context = nodeVm.getVmContext();
    // NATIVE_DOM_VITEST_MODULES=1 only (realm-modules.ts): before anything runs in the realm.
    const modules = moduleCounter();
    const modulesRealm = modules?.watch(context);
    installRealmNamespaces(
      process.getBuiltinModule("node:vm") as typeof import("node:vm"),
      context
    );
    const global = contextGlobal(context);
    const releaseTimers = trackRealmTimers(global);
    const workerRuntime = rt;
    let env: { teardown(global: object): unknown };
    let runtime: RealmRuntime;
    // Before the realm's code runs, so a wrapper a dependency adds (signal-exit) goes over the
    // worker's and putting that wrapper's saved emit back doesn't drop the worker's.
    installRejectionHook();
    try {
      runtime = await loadRealmRuntime(context);
      rt = runtime;
      realmSetup = true;
      env = environment.setup(global as never, options) as typeof env;
    } catch (error) {
      // Vitest doesn't tear down a setup that threw: drop the realm's pending finalization
      // cells (a callback while Node frees the worker aborts the process) and its VM, as
      // teardown does. The setup's error is the one to report.
      try {
        disposeRealm(context);
      } catch {
        // Reported below.
      }
      try {
        await nodeVm.teardown();
      } catch {
        // Reported below.
      }
      try {
        releaseTimers();
      } catch {}
      try {
        restoreRejectionHook();
      } catch {}
      try {
        restoreSharedObjects();
      } catch {}
      try {
        restoreProcess();
      } catch {}
      finish(global);
      throw error;
    } finally {
      realmSetup = false;
      // The realm's runtime stays reachable only through its context and this setup's
      // teardown, so the finished realm doesn't wait for the next file's setup to be freed.
      rt = workerRuntime;
    }
    // Vitest 5.0's node setupVM turns an accessor global with a setter (process) into a
    // read-only value once read (5.1 keeps it assignable); the realm runtime reads process,
    // and Vitest then assigns context.process.
    // Walks the worker's global, not the context's: each lookup on a context's global goes
    // through Node's interceptors, and listing all of them cost about 0.4 ms per file (t611).
    if (!managed)
      for (const key of Object.getOwnPropertyNames(globalThis)) {
        if (!Object.getOwnPropertyDescriptor(globalThis, key)?.set) continue;
        const own = Object.getOwnPropertyDescriptor(global, key);
        if (own && "value" in own && !own.writable && own.configurable) {
          Object.defineProperty(global, key, { ...own, writable: true });
        }
      }
    // After native-dom's own setup: only what the file's code adds counts.
    const detector = (realmLeftovers ??= new RealmLeftovers());
    detector.start(global);
    const handles = trackRealmHostHandles(global, runtime);
    const retention = managed && options?.["@native-dom/vitest/retention"];
    const report = retention ? watchRealmRetention(global, retention) : undefined;
    return {
      getVmContext: () => {
        queueMicrotask(() =>
          installRequireEsmFacade(
            process.getBuiltinModule("node:vm") as typeof import("node:vm"),
            context
          )
        );
        return context;
      },
      async teardown() {
        // Undo what this file changed on the reused worker, so the next file starts as in a
        // fresh forks process (docs/design/realm-mode.md, "Process state"). The leftover and
        // retention reports run before cleanup so they still see what the file left.
        // First, so a node:timers timer the file scheduled can't fire while teardown runs.
        try {
          releaseTimers();
        } catch {}
        const file = realmFile(global);
        const path = realmFilePath(global);
        try {
          await env.teardown(global);
        } finally {
          try {
            try {
              try {
                handles.release();
              } finally {
                disposeRealm(context);
              }
            } finally {
              await nodeVm.teardown();
            }
          } finally {
            // After Vitest's VM teardown, which may still report errors through the realm, and
            // before the process listeners go, so the leftovers include them.
            try {
              const found = detector.finish(global);
              if (found.length && path) reportLeftovers(path, found);
            } catch {}
            // Before the listeners and shared members go, so the diagnostic finds what the
            // file left.
            report?.();
            // Listeners owned by this realm come first: if left, they would run for later
            // files and keep the finished realm reachable.
            try {
              handles.releaseProcessListeners();
            } catch {}
            // The worker's rejection-hook wrapper, which a file may have replaced or deleted.
            try {
              restoreRejectionHook();
            } catch {}
            // Shared members first, so a file that replaced process.env gets the original
            // object back before restoreProcess() puts its variables back.
            // Shared members (including graceful-fs's patches) then the plain process state
            // recorded at the file's start; both are for isolation parity with forks.
            try {
              restoreSharedObjects();
            } catch {}
            try {
              restoreProcess();
            } catch {}
            if (modules) {
              try {
                const packages = modules.take(modulesRealm);
                if (managed) {
                  if (send && process.connected) send({ nativeDomRealmModules: packages });
                } else hostProcess.stderr.write(modulesLine(file ?? "(unknown file)", packages));
              } catch {}
            }
            // After the realm's VM teardown, so less of it is still reachable when the
            // mark-compact the notification brings starts, and even if the teardown failed.
            finish(global);
            // realmPool() sums the files up in its main process (realm-hints.ts), by path.
            if (managed) {
              managedRealmLeaks ??= nodeRealmLeaks(realmRetainer, sendLeak) ?? null;
              managedRealmLeaks?.released(global, path);
            } else if (!warningsOff) {
              realmLeaks ??= nodeRealmLeaks(realmRetainer) ?? null;
              realmLeaks?.released(global, file);
            }
          }
        }
      }
    };
  },
  setup(global, options) {
    const r = rt;
    const realm = realmSetup;
    const profile = startProfile();
    const setupStart = mark(profile);
    const runtimeStatsEnabled = isRuntimeStatsEnabled();
    if (runtimeStatsEnabled) {
      r.resetRuntimeStats(true);
    }

    const nativeDom = nativeDomOptions(options);
    const createWindowStart = mark(profile);
    const document = documentOptions(nativeDom);
    const userAgent = platformUserAgent(nativeDom);
    const window = new r.Window({
      ...document,
      browser: browserOption(nativeDom),
      layout: layoutOption(nativeDom),
      ...(userAgent === undefined ? {} : { settings: { navigator: { userAgent } } }),
      [integerTimerIdsOption]: integerTimerIds(options),
      [imageLoadingOption]: imageLoading(options),
      // Style sheets Vite serves on the tester's origin load in browser mode (served-files.ts).
      [servedFileOption]: servedFileResolver(browserModeOptions(options)?.servedFiles),
      // Uncaught errors fail the test, as under jsdom and happy-dom.
      uncaughtErrors: "host"
    } as WindowOptions);
    // The installed keys tell teardown what to delete. Only existing globals need restoring.
    const globalDescriptors = new Map<string | symbol, PropertyDescriptor | undefined>();
    let installed: ReturnType<typeof installWindowGlobals>;
    const testerFrame = browserModeFlag(options, "testerFrame");
    let tester: TesterFrame | undefined;
    try {
      profileRecord(profile, "createWindowMs", createWindowStart);
      // Tests may mock members Chromium makes read-only (docs/design/environments.md, "Test
      // assignments to read-only members").
      r.allowTestAssignments(window);
      if (browserModeFlag(options, "inlineScripts")) {
        r.enableDynamicScripts(window.document);
      }

      // VM handle tracking already reads Request during setup. Resolve the
      // window's subclass while its host constructor is still on the global.
      // Other pools keep Node's Request even once undici has loaded, so a file
      // gets the same Request and abort order whichever file ran before it.
      if (realm) {
        const original = Object.getOwnPropertyDescriptor(global, "Request");
        if (original) globalDescriptors.set("Request", original);
        Reflect.get(window, "Request");
      }
      installed = installWindowGlobals(global, window, {
        profile,
        originals: globalDescriptors,
        keysLeftOff: environmentKeysLeftOff,
        testerFrame
      });
      if (testerFrame) {
        tester = r.prepareTesterFrame(window);
        installTesterGlobals(global, tester, installed.keys, globalDescriptors);
      }
      // For `@native-dom/vitest/reset`, which setup files load in every test file.
      captureOriginal(global, fileResetKey, globalDescriptors);
      defineProperty(global, fileResetKey, {
        configurable: true,
        value: createFileReset(window, document.html, r, tester)
      });
      installed.keys.add(fileResetKey);
    } catch (error) {
      tester?.close();
      // Vitest doesn't tear down a setup that threw. A realm's window goes with its file;
      // the worker's stays until the worker exits, as after a teardown.
      if (realm) {
        try {
          window.close();
        } catch {
          // The setup's error is the one to report.
        }
      }
      throw error;
    }
    const { keys, hostCompatKeyCount, restoreNamedProperties } = installed;
    profileRecord(profile, "totalMs", setupStart);
    emitProfile("setup", profile, {
      hostCompatKeys: hostCompatKeyCount,
      globalKeys: keys.size
    });

    return {
      teardown(global) {
        const teardownProfile = startProfile();
        const teardownStart = mark(teardownProfile);
        const close = () => {
          try {
            // Vitest runs this only as the worker stops, so dropping native state now would
            // cost time and free nothing the exit doesn't.
            if (realm) {
              // A realm's window goes with its file: drop its native state now.
              window.close();
            } else {
              window._closeBeforeExit();
            }
            if (runtimeStatsEnabled) {
              emitRuntimeStats(r);
              r.setRuntimeStatsEnabled(false);
            }
          } finally {
            tester?.close();
          }
        };
        const restore = () => {
          restoreGlobals(global, keys, globalDescriptors);
          r.releaseUnforgeableLocation(global);
          restoreNamedProperties();
        };
        const finish = () => {
          profileRecord(teardownProfile, "totalMs", teardownStart);
          emitProfile("teardown", teardownProfile, {
            globalKeys: keys.size
          });
        };
        // The globals go back even when closing either window throws.
        if (realm) {
          try {
            close();
          } finally {
            restore();
          }
          finish();
          return;
        }
        try {
          close();
        } catch (error) {
          restore();
          throw error;
        }
        // Vitest sends the stop message that runs this in the same pipe as module fetch
        // results, and Node emits both messages before running any promise job. A page's
        // unawaited import() whose module arrived with the stop then finishes after this
        // teardown has started. One host turn lets it finish while the globals are
        // installed (docs/design/vitest-integration.md, "Teardown").
        return new Promise<void>((resolve) => hostSetImmediate(resolve)).then(() => {
          restore();
          finish();
        });
      }
    };
  }
};

export default environment;

type TesterFrame = ReturnType<RealmRuntime["prepareTesterFrame"]>;

function installTesterGlobals(
  global: object,
  tester: TesterFrame,
  keys: Set<string | symbol>,
  originals: Map<string | symbol, PropertyDescriptor | undefined>
): void {
  // populateWindowGlobals already saved top and parent. Like Chromium's
  // Vitest runner, the tester has a same-origin parent, created on demand.
  const parent = () => tester.frame.ownerDocument!.defaultView;
  defineProperty(global, "parent", {
    configurable: true,
    enumerable: true,
    get: parent,
    set(value: unknown) {
      defineProperty(global, "parent", {
        configurable: true,
        enumerable: true,
        writable: true,
        value
      });
    }
  });
  defineProperty(global, "top", { configurable: true, enumerable: true, get: parent });
  if (!keys.has("frameElement")) captureOriginal(global, "frameElement", originals);
  keys.add("frameElement");
  defineProperty(global, "frameElement", {
    configurable: true,
    enumerable: true,
    get: () => tester.frame
  });
}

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

function createFileReset(
  window: Window,
  html: string,
  r: RealmRuntime,
  tester?: TesterFrame
): FileReset {
  // `resetWindow` leaves a bare document; the next file starts with the `html` option's markup,
  // as a fresh window's first file does. The default markup is only the doctype, which it keeps.
  let initial: NativeDocument | undefined;
  return {
    end(file, leftovers = {}) {
      const pending = r.resetWindow(window);
      tester?.reset();
      // A file's mocks of read-only members (`document.fonts = …`) don't reach the next.
      r.clearTestAssignments(window.document);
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
        hostProcess.stderr.write(`[native-dom:leftovers] ${JSON.stringify({ file, ...left })}\n`);
      }
      const document = window.document;
      if (
        html === DEFAULT_HTML &&
        (document.body?.firstChild || document.documentElement?.attributes.length)
      ) {
        hostProcess.stderr.write(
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
    testerFrame?: boolean;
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
    if (rt.isUntouchedHostGlobal(window, key)) {
      continue;
    }
    if (rt.hostLazyGlobalNames.has(key) && !(key in window)) {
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
    // The window's own value wins below, so the host's isn't needed: reading it would load
    // its module (TransformStream loads web streams, about 0.6 ms per test file).
    if (
      rt.hostLazyGlobalNames.has(key) &&
      typeof (window as unknown as Record<string, unknown>)[key] !== "undefined"
    ) {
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
  installGlobalEventTarget(
    global as Record<string, unknown>,
    window,
    keys,
    originals,
    options.testerFrame
  );
  profileRecord(profile, "installEventTargetMs", installEventTargetStart);
  const restoreNamedProperties = window._installNamedPropertiesObject(global);
  return { keys, hostCompatKeyCount: hostCompatValues.size, restoreNamedProperties };
}

interface WindowProtoMetadata {
  readonly eventHandlerKeys: readonly string[];
  readonly accessors: ReadonlySet<string>;
}

// Assumes Window.prototype and its prototype chain keep a stable accessor shape across
// test files; own properties on each Window instance are still inspected per setup.
const windowProtoMetadataCache = new WeakMap<object, WindowProtoMetadata>();
// Every realm has its own Window.prototype, built by the same runtime script before the
// file's code runs, so realm windows share one entry. It holds only strings, so it keeps no
// finished realm alive. Walking the chain again took 0.08 ms of each realm's setup (t778,
// Node 22.23.5, 50 µs CPU profile of setupVM).
let realmWindowProtoMetadata: WindowProtoMetadata | undefined;

function windowProtoMetadata(window: object): WindowProtoMetadata {
  if (realmSetup) {
    return (realmWindowProtoMetadata ??= collectWindowProtoMetadata(window));
  }
  const rootProto = Object.getPrototypeOf(window) as object | null;
  if (rootProto === null) {
    return { eventHandlerKeys: [], accessors: noKeys };
  }
  const cached = windowProtoMetadataCache.get(rootProto);
  if (cached !== undefined) {
    return cached;
  }
  const meta = collectWindowProtoMetadata(window);
  windowProtoMetadataCache.set(rootProto, meta);
  return meta;
}

function collectWindowProtoMetadata(window: object): WindowProtoMetadata {
  const rootProto = Object.getPrototypeOf(window) as object | null;
  const eventHandlerKeys: string[] = [];
  const accessors = new Set<string>();
  const seenDescriptor = new Set<string>();
  for (let proto: object | null = rootProto; proto; proto = Object.getPrototypeOf(proto)) {
    for (const key of Object.getOwnPropertyNames(proto)) {
      if (seenDescriptor.has(key)) {
        continue;
      }
      seenDescriptor.add(key);
      const descriptor = Object.getOwnPropertyDescriptor(proto, key);
      if (!descriptor) {
        continue;
      }
      if (!("value" in descriptor)) {
        accessors.add(key);
        if (key.startsWith("on") && descriptor.get && descriptor.set) {
          eventHandlerKeys.push(key);
        }
      }
    }
  }
  return { eventHandlerKeys, accessors };
}

function installGlobalEventTarget(
  global: Record<string, unknown>,
  window: Window,
  keys: Set<string | symbol>,
  originals: Map<string | symbol, PropertyDescriptor | undefined> | undefined,
  testerFrame = false
): void {
  const target = window as unknown as Record<string, unknown>;

  for (const key of ["addEventListener", "removeEventListener", "dispatchEvent", "_invoke"]) {
    // A forwarding accessor installed above isn't the original global.
    if (!keys.has(key)) captureOriginal(global, key, originals);
    keys.add(key);
    const value = target[key];
    // Expose the tester global as target, currentTarget and listener this.
    // Registration still uses the Window's shared listener lists.
    const receiver =
      testerFrame && (key === "dispatchEvent" || key === "_invoke") ? global : window;
    Object.defineProperty(global, key, {
      configurable: true,
      writable: true,
      value: typeof value === "function" ? value.bind(receiver) : value
    });
  }

  // The window's event handler attributes live on its prototypes, which
  // Vitest's key list skips: forward them so `window.onerror = …` reaches the
  // window that dispatches the events.
  const { eventHandlerKeys } = windowProtoMetadata(window);
  for (let index = 0; index < eventHandlerKeys.length; index++) {
    const key = eventHandlerKeys[index]!;
    if (Object.hasOwn(global, key)) {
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
    keys.add(key);
  }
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
  leftToHost: ReadonlySet<string>,
  keysLeftOff: ReadonlySet<string>,
  originals: Map<string | symbol, PropertyDescriptor | undefined> | undefined
): Set<string | symbol> {
  const win = window as unknown as Record<string, unknown>;
  const listed = listedWindowKeys();
  const protoAccessors = windowProtoMetadata(window).accessors;
  const keys = new Set<string | symbol>();
  const consider = (key: string): void => {
    // location is installed below as an unforgeable accessor.
    if (windowSelfKeySet.has(key) || key === "location") {
      return;
    }
    if (keysLeftOff.has(key)) {
      return;
    }
    if (leftToHost.has(key) || rt.isUntouchedHostGlobal(window, key)) {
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
  // Each realm walks hundreds of names before V8 can optimize away iterator results.
  listed.forEach(consider);
  Object.getOwnPropertyNames(window).forEach((key) => {
    if (!listed.has(key) && !(key in global)) consider(key);
  });

  (keys as Set<string>).forEach((key) => {
    // Every accessor but document's goes on the global live, without running its getter
    // (pageXOffset and length would run a scroll read and a query in every test file):
    // only a function is captured, and the window's accessors that return functions are
    // classes (index.test.ts checks).
    const value =
      isClassLikeName(key) ||
      (!unforgeableValueKeys.has(key) && isWindowAccessor(window, key, protoAccessors))
        ? undefined
        : win[key];
    captureOriginal(global, key, originals);
    if (rt.hostLazyGlobalNames.has(key)) {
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
  });

  // The same accessor and state register uses, so the two can take turns on one global.
  rt.installUnforgeableLocation(global, window);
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

  // Outside realm mode the page gets Node's Request, with undici's abort order, and resolves
  // relative URLs through undici's global origin. Building the window's Request, with a
  // dependent signal, reads Node's Request, which loads undici (30-38 ms per file, t729 on
  // 1cef0d0). Doing that on the page's first AbortController read, which react-dom makes at
  // import, cost tldraw-ui 0.98 s and radix-ui 1.53 s (performance.md, "Don't touch Node's
  // lazy globals").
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
  if (rt.hostLazyGlobalNames.has(key)) {
    return false;
  }
  if (!Object.hasOwn(global, key) || !Object.hasOwn(window, key)) {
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
  const list = (hostProcess as unknown as { moduleLoadList?: string[] }).moduleLoadList;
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

// Guarded reads a worker pays for before it loads undici itself. A read costs about 1.8 us
// (calledFromUndici) and loading undici about 21-29 ms (Node 22.23.5), so after about as many
// reads as one load costs, loading it caps the overhead at twice the cheaper choice. A file that
// reads these globals less keeps undici unloaded, as before. Trilium's ckeditor5 browser-mode
// specs read them about 200,000 times per file (instanceof checks in es-toolkit's cloneDeepWith
// and CKEditor's listenTo), which cost 2.7 s of 53.9 s worker CPU on 8 files (t843, f97a5d5).
const undiciPreloadReads = 16_384;
let guardedReads = 0;
let preloadingUndici = false;
let undiciPreloadFailed = false;

// Loads undici through node:http's lazy WebSocket export, which requires it without touching
// any global. While it loads, the guarded accessors give undici Node's classes without looking
// at the caller: every read in that time comes from undici's own evaluation.
function preloadUndici(): void {
  if (undiciPreloadFailed) {
    return;
  }
  preloadingUndici = true;
  try {
    void (hostProcess.getBuiltinModule("node:http") as { WebSocket?: unknown }).WebSocket;
  } catch {
    // A Node without the lazy export: keep checking the caller.
  } finally {
    preloadingUndici = false;
  }
  // Still unloaded: the export is missing, or undici is part way through its own load (this
  // read came from inside it, and require handed back its partial exports).
  undiciPreloadFailed = !isUndiciLoaded();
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
    if (!isUndiciLoaded()) {
      if (preloadingUndici) {
        return host;
      }
      if (++guardedReads === undiciPreloadReads) {
        preloadUndici();
      }
      if (!isUndiciLoaded() && calledFromUndici(get)) {
        return host;
      }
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
const windowSelfKeySet = new Set(windowSelfKeys);
// Window members the environment leaves off the global, as Vitest's jsdom environment
// does: React and VueUse report errors through a global reportError when there is one,
// which would fail the test (docs/design/environments.md). Other callers of
// installWindowGlobals, such as the WPT runner, install them.
const environmentKeysLeftOff: ReadonlySet<string> = new Set(["reportError"]);
const noKeys: ReadonlySet<string> = new Set();
// The window's [LegacyUnforgeable] attributes that populateGlobal installs as captured
// values (window and location have their own): non-configurable getters whose value is
// fixed when the window is made.
const unforgeableValueKeys = new Set(["document"]);

let listedKeys: ReadonlySet<string> | undefined;

/**
 * The names that can override host globals, in installation order. Only the names
 * are shared across realms. Vitest doesn't export its list: populateGlobal on an
 * empty window and a global that has nothing installs exactly those (and the
 * self keys). The global is a Proxy that drops what populateGlobal defines.
 */
function listedWindowKeys(): ReadonlySet<string> {
  if (!listedKeys) {
    const sink = new Proxy(
      {},
      { defineProperty: () => true, get: () => undefined, has: () => false, set: () => true }
    );
    const { keys } = populateGlobal(sink, {});
    const names = new Set(additionalKeys);
    for (const key of keys) {
      if (typeof key === "string") names.add(key);
    }
    listedKeys = names;
  }
  return listedKeys;
}

function isClassLikeName(name: string): boolean {
  const code = name.charCodeAt(0);
  if (code < 128) {
    // Matches `name[0] === name[0].toUpperCase()` for ASCII without allocating a 1-char string.
    return code < 97 || code > 122;
  }
  return name[0] === name[0].toUpperCase();
}

// Whether `key` is an accessor on `window` itself or on its cached prototype chain.
function isWindowAccessor(
  window: object,
  key: string,
  protoAccessors: ReadonlySet<string>
): boolean {
  if (Object.hasOwn(window, key)) {
    const descriptor = Object.getOwnPropertyDescriptor(window, key);
    return descriptor !== undefined && !("value" in descriptor);
  }
  return protoAccessors.has(key);
}

/**
 * Records an existing descriptor before setup first replaces a global. Node's
 * lazy globals are not read, as that loads their module: teardown, which Vitest runs
 * only as the worker stops, deletes them instead.
 */
function captureOriginal(
  global: object,
  key: string | symbol,
  originals: Map<string | symbol, PropertyDescriptor | undefined> | undefined
): void {
  if (!originals || originals.has(key) || rt.hostLazyGlobalNames.has(key as string)) {
    return;
  }
  const descriptor = Object.getOwnPropertyDescriptor(global, key);
  if (descriptor) originals.set(key, descriptor);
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
      pid: hostProcess.pid,
      ...profile,
      ...extra
    })}`
  );
}

/** Whether an environment variable is set to 1, true or yes. */
function envFlag(name: string): boolean {
  return /^(1|true|yes)$/i.test(hostProcess.env[name] ?? "");
}

function isProfileEnabled(): boolean {
  return envFlag("NATIVE_DOM_VITEST_PROFILE");
}

/**
 * The leftover report is opt-in (`NATIVE_DOM_VITEST_LEFTOVERS=1`): on by default it printed a
 * line for most files of real suites (t117: 83-110 of VueUse's 131 on reused workers).
 */
function isLeftoverReportEnabled(): boolean {
  return envFlag("NATIVE_DOM_VITEST_LEFTOVERS");
}

function isRuntimeStatsEnabled(): boolean {
  return envFlag("NATIVE_DOM_RUNTIME_STATS");
}

function emitRuntimeStats(r: RealmRuntime): void {
  hostProcess.stderr.write(`[native-dom:runtime-profile] ${JSON.stringify(r.getRuntimeStats())}\n`);
}

function now(): number {
  return performance.now();
}
