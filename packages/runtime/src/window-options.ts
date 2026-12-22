import { Event, trustedEvent } from "./events/event.js";
import { notifyIntersectionObservers } from "./layout/observers.js";
import { type Location, setLocationHref } from "./platform/platform.js";
import { hostFetchBody, linkGlobalHostFormData } from "./platform/form-data.js";
import { VirtualConsole, VirtualConsolePrinter } from "./virtual-console.js";
import { checkBrowserOption } from "./errors.js";

export interface WindowOptions {
  /**
   * The browser to emulate: `"chromium"` (the default). `"firefox"` is accepted but throws
   * until the Firefox profile exists. Fixed per process: the first window sets it, and a
   * window asking for another throws (docs/design/browser-profiles.md).
   */
  browser?: "chromium" | "firefox";
  console?: typeof globalThis.console;
  height?: number;
  /** The document's markup. Without a doctype the document is in quirks mode, as in Chromium. */
  html?: string;
  /**
   * Lay documents out with the native layout engine: real geometry, hit testing and
   * scrolling. Off by default, so geometry stays zero-sized as in jsdom. `NATIVE_DOM_LAYOUT=1` or `0` overrides it.
   */
  layout?: boolean;
  settings?: {
    [key: string]: unknown;
    device?: {
      mediaType?: string;
      prefersColorScheme?: string;
      prefersReducedMotion?: string;
      forcedColors?: string;
    };
    navigator?: {
      userAgent?: string;
    };
    viewport?: {
      height?: number;
      width?: number;
    };
  };
  /**
   * Where errors nothing handled go: an exception a callback or listener throws, once its
   * `error` event isn't canceled, and a rejection nothing handles, once its
   * `unhandledrejection` event isn't. `"console"` (the default) writes them to the window's
   * virtual console only; `"host"` also reports them to Node as an uncaught exception or an
   * unhandled rejection, so a test runner fails the test, as under jsdom and happy-dom. The
   * test environments use `"host"`.
   */
  uncaughtErrors?: "console" | "host";
  url?: string;
  width?: number;
}

/**
 * The internal switch to integer timer ids, as Chromium returns. Not a user option:
 * @native-dom/vitest selects it for its browser mode (@native-dom/vitest/browser)
 * (docs/design/environments.md, "Timer handles").
 */
export const integerTimerIdsOption = Symbol.for("@native-dom/runtime.integerTimerIds");

/**
 * The internal switch that loads img elements' sources (html/image-loading.ts), as
 * Chromium does. Off by default, as in jsdom and happy-dom, whose users' tests expect
 * images not to load: @native-dom/vitest selects it for its browser mode
 * (docs/design/image-loading.md).
 */
export const imageLoadingOption = Symbol.for("@native-dom/runtime.imageLoading");

/**
 * The internal resolver from a URL on the document's origin to the file a dev server serves
 * for it, or null. @native-dom/vitest's browser mode passes one built from Vite's root,
 * public directory and `server.fs.allow`, so `<link>` and `@import` load style sheets Vite
 * would serve (docs/design/resources.md, "Files Vite serves").
 */
export const servedFileOption = Symbol.for("@native-dom/runtime.servedFile");

export type ServedFileResolver = (url: string) => string | null;

export interface NormalizedWindowOptions {
  browser: "chromium" | "firefox";
  console: typeof globalThis.console;
  consoleProvided: boolean;
  height: number;
  html: string;
  layout: boolean;
  navigatorUserAgent?: string;
  settings?: WindowOptions["settings"];
  timers: "window" | "node";
  images: boolean;
  servedFile: ServedFileResolver | null;
  uncaughtErrors: "console" | "host";
  url: string;
  width: number;
}

export interface HappyDOMDetachedWindowAPI {
  abort(): Promise<void>;
  cancelAsync(): Promise<void>;
  close(): void;
  setInnerHeight(height: number): void;
  setInnerWidth(width: number): void;
  setURL(url: string): void;
  setViewport(viewport: { devicePixelRatio?: number; height?: number; width?: number }): void;
  setWindowSize(size: { height?: number; width?: number }): void;
  whenAsyncComplete(): Promise<void>;
  waitUntilComplete(): Promise<void>;
  settings: Record<string, unknown>;
  virtualConsolePrinter: VirtualConsolePrinter;
}

interface HappyDOMWindowLike {
  close(): void;
  devicePixelRatio: number;
  dispatchEvent?(event: unknown): boolean;
  Event?: new (type: string) => unknown;
  _viewportHeight: number;
  _viewportWidth: number;
  location: { href: string };
  navigator: { userAgent: string };
  outerHeight: number;
  outerWidth: number;
}

export function normalizeWindowOptions(
  htmlOrOptions: string | WindowOptions | undefined,
  url: string
): NormalizedWindowOptions {
  // Markup alone takes every default.
  const options: WindowOptions = isRecord(htmlOrOptions) ? htmlOrOptions : { html: htmlOrOptions };
  const viewport = options.settings?.viewport;
  const width = numberOption(options.width ?? viewport?.width, 1024);
  const height = numberOption(options.height ?? viewport?.height, 768);
  return {
    browser: checkBrowserOption(options.browser, "Window option `browser`"),
    console: options.console ?? globalThis.console,
    consoleProvided: options.console !== undefined,
    height,
    html: options.html ?? "",
    layout: options.layout === true,
    navigatorUserAgent: options.settings?.navigator?.userAgent,
    settings: options.settings,
    timers:
      (options as Record<symbol, unknown>)[integerTimerIdsOption] === true ? "window" : "node",
    images: (options as Record<symbol, unknown>)[imageLoadingOption] === true,
    servedFile: servedFileResolverOf((options as Record<symbol, unknown>)[servedFileOption]),
    uncaughtErrors: options.uncaughtErrors === "host" ? "host" : "console",
    url: options.url ?? url,
    width
  };
}

function servedFileResolverOf(value: unknown): ServedFileResolver | null {
  return typeof value === "function" ? (value as ServedFileResolver) : null;
}

function numberOption(value: unknown, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function createHappyDOMApi(
  window: HappyDOMWindowLike,
  options: NormalizedWindowOptions,
  closeWindow: () => void,
  waitForAsync: () => Promise<void>
): HappyDOMDetachedWindowAPI {
  const virtualConsolePrinter = new VirtualConsolePrinter();
  const settings = normalizeHappyDOMSettings(window, options);
  const resize = (size: { height?: number; width?: number }) => {
    applyWindowSize(window, size);
    syncViewportSetting(settings, window);
    dispatchResize(window);
  };
  return {
    async abort() {
      closeWindow();
    },
    cancelAsync() {
      return this.abort();
    },
    close() {
      closeWindow();
    },
    setInnerHeight(height: number) {
      resize({ height });
    },
    setInnerWidth(width: number) {
      resize({ width });
    },
    setURL(url: string) {
      setLocationHref(window.location as Location, String(url));
    },
    setViewport(viewport: { devicePixelRatio?: number; height?: number; width?: number }) {
      applyWindowSize(window, viewport);
      if (viewport.devicePixelRatio !== undefined) {
        const devicePixelRatio = Number(viewport.devicePixelRatio);
        if (Number.isFinite(devicePixelRatio)) {
          window.devicePixelRatio = devicePixelRatio;
        }
      }
      syncViewportSetting(settings, window);
      dispatchResize(window);
    },
    setWindowSize(size: { height?: number; width?: number }) {
      resize(size);
    },
    whenAsyncComplete() {
      return this.waitUntilComplete();
    },
    waitUntilComplete() {
      return waitForAsync();
    },
    settings,
    virtualConsolePrinter
  };
}

export function createVirtualConsole(
  virtualConsolePrinter: HappyDOMDetachedWindowAPI["virtualConsolePrinter"]
): typeof globalThis.console {
  return new VirtualConsole(virtualConsolePrinter) as unknown as typeof globalThis.console;
}

function applyWindowSize(
  window: HappyDOMWindowLike,
  size: { height?: number; width?: number }
): void {
  const width = numberOption(size.width, Number.NaN);
  const height = numberOption(size.height, Number.NaN);
  if (Number.isFinite(width)) {
    window._viewportWidth = width;
    window.outerWidth = width;
  }
  if (Number.isFinite(height)) {
    window._viewportHeight = height;
    window.outerHeight = height;
  }
}

function syncViewportSetting(settings: Record<string, unknown>, window: HappyDOMWindowLike): void {
  settings.viewport = {
    height: window._viewportHeight,
    width: window._viewportWidth
  };
}

function dispatchResize(window: HappyDOMWindowLike): void {
  // A new viewport can resize and move every box: re-check layout-driven observers.
  notifyIntersectionObservers();
  if (typeof window.dispatchEvent !== "function" || typeof window.Event !== "function") {
    return;
  }
  // The browser's own resize event is trusted; the visual viewport follows only that one.
  const event = new window.Event("resize");
  window.dispatchEvent(event instanceof Event ? trustedEvent(event) : event);
}

function normalizeHappyDOMSettings(
  window: HappyDOMWindowLike,
  options: NormalizedWindowOptions
): Record<string, unknown> {
  const settings = options.settings ?? {};
  const device = isRecord(settings.device) ? settings.device : {};
  const navigator = isRecord(settings.navigator) ? settings.navigator : {};
  return {
    disableCSSFileLoading: false,
    disableErrorCapturing: false,
    disableIframePageLoading: false,
    disableJavaScriptEvaluation: false,
    disableJavaScriptFileLoading: false,
    enableFileSystemHttpRequests: false,
    enableJavaScriptEvaluation: false,
    errorCapture: "tryAndCatch",
    ...settings,
    device: {
      mediaType: "screen",
      prefersColorScheme: "light",
      ...device
    },
    navigator: {
      userAgent: defaultHappyDOMUserAgent(),
      ...navigator
    },
    viewport: {
      height: options.height,
      width: options.width
    }
  };
}

function defaultHappyDOMUserAgent(): string {
  const processLike = (globalThis as { process?: { arch?: string; platform?: string } }).process;
  const platform = processLike?.platform ?? "unknown";
  const arch = processLike?.arch ?? "unknown";
  const formattedPlatform = platform.charAt(0).toUpperCase() + platform.slice(1);
  return `Mozilla/5.0 (X11; ${formattedPlatform} ${arch}) AppleWebKit/537.36 (KHTML, like Gecko) HappyDOM/0.0.0`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Undici aborts its internal request controller synchronously from a
// listener on the source. A browser Request instead has a dependent signal:
// its state changes before source listeners run and its event comes after.
// Keep Undici's private signal for network cancellation.
const requestSignals = new WeakMap<Request, AbortSignal>();
const HostSignal = globalThis.AbortSignal;

// Node 22 and 24 store a dependent signal on its source, so any() throws for a
// source that can't be extended. Such a Request keeps Undici's own signal.
function linkDependentSignal(request: Request, source: AbortSignal): void {
  let dependent: AbortSignal;
  try {
    dependent = HostSignal.any([source]);
  } catch {
    return;
  }
  requestSignals.set(request, dependent);
}

export function createRequestConstructor(location: { href: string }): typeof globalThis.Request {
  const NativeDOMRequest = class extends globalThis.Request {
    constructor(
      input: ConstructorParameters<typeof globalThis.Request>[0],
      init?: ConstructorParameters<typeof globalThis.Request>[1]
    ) {
      let source = requestSignals.get(input as Request);
      // Observe the signal during Web IDL conversion without evaluating a
      // getter twice, changing its receiver or changing dictionary read order.
      // A FormData made before the link (form-data.ts) is converted by withHostBody.
      const hostInit = withHostBody(init);
      const options =
        hostInit && typeof hostInit === "object"
          ? new Proxy(hostInit, {
              get(target, key) {
                const value = Reflect.get(target, key, target);
                if (key === "signal" && value !== undefined) source = value;
                return value;
              }
            })
          : hostInit;
      super(resolveRequestInput(input, location.href), options);
      if (source instanceof HostSignal) linkDependentSignal(this, source);
    }

    override get signal(): AbortSignal {
      return requestSignals.get(this) ?? super.signal;
    }

    // Undici's clone() makes a plain Undici Request; Chromium's is the window's Request.
    override clone(): Request {
      const source = requestSignals.get(this);
      if (!source) return Object.setPrototypeOf(super.clone(), NativeDOMRequest.prototype);
      // Undici 6/7 use this.signal to link the clone's internal controller.
      // Keep that link on the private signal as for new Request(request).
      requestSignals.delete(this);
      try {
        const copy = super.clone();
        Object.setPrototypeOf(copy, NativeDOMRequest.prototype);
        linkDependentSignal(copy, source);
        return copy;
      } finally {
        requestSignals.set(this, source);
      }
    }
  };

  // Chromium's interface object is named Request.
  Object.defineProperty(NativeDOMRequest, "name", { value: "Request" });
  return NativeDOMRequest as typeof globalThis.Request;
}

// Node's own fetch, before test code or libraries replace the global.
const nodeFetch = globalThis.fetch;

export function createFetchFunction(
  location: { href: string },
  timers: "window" | "node" = "node"
): typeof globalThis.fetch {
  // Test environments can install this wrapper as globalThis.fetch after setup.
  const hostFetch = globalThis.fetch;
  // A replaced fetch (a mock) gets the caller's init unless its body is a FormData made
  // before the link: then it gets the init with the multipart Blob as body (withHostBody).
  // A mock and a wrapper that calls Node's fetch look the same from here, and the wrapper
  // must send multipart, so a mock can't get the FormData itself (9b60e45).
  if (hostFetch !== nodeFetch) {
    return (input, init) =>
      inRealm(
        hostFetch.call(globalThis, resolveRequestInput(input, location.href), withHostBody(init))
      );
  }
  // With Node's Timeout objects, undici gets timers it can unref(), so requests keep its
  // connect, headers and body timeouts and kept-alive sockets.
  if (timers === "node") {
    return (input, init) =>
      inRealm(
        hostFetch.call(globalThis, resolveRequestInput(input, location.href), withHostBody(init))
      );
  }
  return (input, init) =>
    inRealm(
      hostFetch.call(
        globalThis,
        resolveRequestInput(input, location.href),
        withHostDispatcher(withHostBody(init))
      )
    );
}

/** A replaced fetch (a mock) can return anything; only a thenable's rejection is rethrown. */
function inRealm(result: Promise<Response>): Promise<Response> {
  return typeof (result as { then?: unknown } | null)?.then === "function"
    ? result.then(undefined, rethrowInRealm)
    : result;
}

// In realm mode (a vm context per file) the runtime's TypeError is the realm's, but Node's
// fetch, which the realm's global shares, rejects with the worker's: `error instanceof Error`
// fails in page code (n8n's streamRequest asserts it). Chromium rejects with the page's
// TypeError, so fetch's own errors are rethrown as this realm's, keeping message, cause, stack
// and enumerable own properties (a `code`). Other values, such as an abort signal's reason,
// keep their identity. The ordinary check, since a realm's Error also counts the worker's
// errors as instances (packages/vitest's realm.ts).
const ordinaryInstanceOf = Function.prototype[Symbol.hasInstance];
function rethrowInRealm(error: unknown): never {
  if (
    !ordinaryInstanceOf.call(Error, error) &&
    typeof error === "object" &&
    error !== null &&
    Object.prototype.toString.call(error) === "[object Error]" &&
    (error as Error).name === "TypeError"
  ) {
    const host = error as Error;
    const realmError = new TypeError(host.message, "cause" in host ? { cause: host.cause } : {});
    if (typeof host.stack === "string") realmError.stack = host.stack;
    throw Object.assign(realmError, host);
  }
  throw error;
}

/**
 * The caller's init, with a FormData body undici takes (form-data.ts). Node's fetch loads
 * undici, so linking the window's FormData to Node's adds no load here. A FormData that
 * Node's constructor didn't make, because it was made before the link, or because a test
 * environment installed the window's FormData on the global and left nothing to link, is
 * replaced by its multipart encoding. An init whose own data body needs no conversion comes
 * back as it is, so a replaced fetch (a mock) gets the caller's object, as in v0.0.13. A
 * getter or inherited body is left for undici to read once, so its init comes in a Proxy.
 */
function withHostBody(init: RequestInit | undefined): RequestInit | undefined {
  linkGlobalHostFormData();
  if (init === null || typeof init !== "object") {
    return init;
  }
  const own = Object.getOwnPropertyDescriptor(init, "body");
  if (own === undefined || !("value" in own)) {
    if (own === undefined && !("body" in init)) {
      return init;
    }
    // A getter or an inherited body is read once, during undici's dictionary conversion.
    // A Proxy's get may return another value here: the target has no read-only own body.
    return new Proxy(init, {
      get(target, key) {
        const value = Reflect.get(target, key, target);
        return key === "body" ? hostFetchBody(value) : value;
      }
    });
  }
  const body = hostFetchBody(own.value);
  if (body === own.value) {
    return init;
  }
  if (own.writable || own.configurable) {
    // The init's own getters keep it as their receiver. A wrapper that copies the init by
    // its descriptors gets the Blob too, and one that sets another body gets that body,
    // encoded if it is such a FormData too.
    const hostBody = (value: unknown) => (value === own.value ? body : hostFetchBody(value));
    return new Proxy(init, {
      get(target, key) {
        const value = Reflect.get(target, key, target);
        return key === "body" ? hostBody(value) : value;
      },
      getOwnPropertyDescriptor(target, key) {
        const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
        return key === "body" && descriptor !== undefined && "value" in descriptor
          ? { ...descriptor, value: hostBody(descriptor.value) }
          : descriptor;
      }
    });
  }
  // A Proxy over a frozen init must return its FormData, so this one's target is a copy
  // with the Blob and every property configurable, which binds the Proxy to nothing. Reads
  // see what a wrapper writes to the copy (its body and new members: the others stay
  // read-only, as on the init), and getters run with the init as receiver, which they
  // expect (private fields, for one).
  const descriptors: PropertyDescriptorMap = Object.getOwnPropertyDescriptors(init);
  for (const key of Reflect.ownKeys(descriptors)) {
    descriptors[key]!.configurable = true;
  }
  descriptors.body = {
    value: body,
    writable: true,
    enumerable: own.enumerable,
    configurable: true
  };
  const copy = Object.create(Object.getPrototypeOf(init) as object | null, descriptors) as object;
  return new Proxy(copy, {
    get(target, key) {
      const value = Reflect.get(target, key, init);
      return key === "body" ? hostFetchBody(value) : value;
    }
  }) as RequestInit;
}

/** The caller's init, read through, with the host dispatcher unless it names one. */
function withHostDispatcher(init: RequestInit | undefined): RequestInit {
  if (init == null) {
    return { dispatcher: hostDispatcher } as RequestInit;
  }
  if ((init as { dispatcher?: unknown }).dispatcher !== undefined) {
    return init;
  }
  const hostInit = Object.create(init) as RequestInit & { dispatcher?: unknown };
  hostInit.dispatcher = hostDispatcher;
  return hostInit;
}

interface UndiciDispatcher {
  constructor: new (options?: object) => UndiciDispatcher;
  dispatch(options: object, handler: object): boolean;
}

// With integer timer ids (browser mode's internal mode), host networking runs off the page's timers. Node's bundled
// undici, behind fetch and so behind the window's fetch and XMLHttpRequest, calls the
// global setTimeout, which test environments make the window's (integer ids) and
// fake-timer libraries replace (with integer ids too, once the global returns them), and
// calls unref() and refresh() on what it gets back. In place of
// Node's default Agent, requests go through an Agent of the same class that sets no
// timers: no connect, headers or body timeouts, no kept-alive sockets, whose idle
// timer is the one undici arms after every response, and no HTTP/2, whose sessions arm
// idle and ping timers (Node 26's undici 8 negotiates it by default). A dispatcher the
// caller or the suite installed (a MockAgent, a proxy, an Agent of its own) is used as it is.
// The global dispatcher is the one Node's fetch reads: undici 8 (Node 26) reads
// globalDispatcher.2 and keeps an HTTP/1.1-only wrapper for older undici copies under
// .1; undici 7 and earlier (Node 22 and 24) read .1.
const globalDispatcherKey = Symbol.for(
  Number.parseInt(
    (globalThis as { process?: { versions?: { undici?: string } } }).process?.versions?.undici ??
      "",
    10
  ) >= 8
    ? "undici.globalDispatcher.2"
    : "undici.globalDispatcher.1"
);
// The Agent undici installs as the global dispatcher when it loads: the one global when
// this module loads, or, as Node loads its undici on first use, the first one a request
// sees. Only this one is replaced; a suite's own Agent, even with default options, isn't.
let undiciDefaultDispatcher = (globalThis as unknown as Record<symbol, UndiciDispatcher>)[
  globalDispatcherKey
];
let timerFreeAgent: UndiciDispatcher | null | undefined;

const hostDispatcher = {
  dispatch(options: object, handler: object): boolean {
    const current = (globalThis as unknown as Record<symbol, UndiciDispatcher>)[
      globalDispatcherKey
    ];
    undiciDefaultDispatcher ??= current;
    if (current === undiciDefaultDispatcher && timerFreeAgent === undefined) {
      timerFreeAgent = isDefaultAgent(current)
        ? new current.constructor({
            headersTimeout: 0,
            bodyTimeout: 0,
            connect: { timeout: 0 },
            allowH2: false
          })
        : null;
    }
    return current === undiciDefaultDispatcher && timerFreeAgent
      ? timerFreeAgent.dispatch({ ...options, reset: true }, handler)
      : current.dispatch(options, handler);
  }
};

/** Whether undici's Agent has the options a new Agent of its class has. */
function isDefaultAgent(dispatcher: UndiciDispatcher | undefined): dispatcher is UndiciDispatcher {
  if (dispatcher?.constructor?.name !== "Agent") {
    return false;
  }
  const options = agentOptions(dispatcher);
  const defaults = agentOptions(new dispatcher.constructor());
  if (options === null || defaults === null) {
    return false;
  }
  const keys = Object.keys(options);
  return (
    keys.length === Object.keys(defaults).length &&
    keys.every((key) => Object.is(options[key], defaults[key]))
  );
}

function agentOptions(agent: object): Record<string, unknown> | null {
  const key = Object.getOwnPropertySymbols(agent).find(
    (symbol) => symbol.description === "options"
  );
  const options = key === undefined ? undefined : (agent as Record<symbol, unknown>)[key];
  return typeof options === "object" && options !== null
    ? (options as Record<string, unknown>)
    : null;
}

function resolveRequestInput(
  input: ConstructorParameters<typeof globalThis.Request>[0],
  baseUrl: string
): ConstructorParameters<typeof globalThis.Request>[0] {
  if (typeof input !== "string") {
    return input;
  }

  try {
    return new globalThis.URL(input).href;
  } catch {
    // Resolve relative URLs below.
  }

  for (const base of [baseUrl, "http://localhost/"]) {
    try {
      return new globalThis.URL(input, base).href;
    } catch {
      // Keep trying fallbacks.
    }
  }

  return input;
}
