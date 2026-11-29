import { notifyIntersectionObservers } from "./observers.js";
import { VirtualConsole, VirtualConsolePrinter } from "./virtual-console.js";

export interface WindowOptions {
  console?: typeof globalThis.console;
  height?: number;
  /** The document's markup. Without a doctype the document is in quirks mode, as in Chromium. */
  html?: string;
  innerHeight?: number;
  innerWidth?: number;
  /**
   * Lay documents out with the native layout engine (bindings built with the `layout`
   * feature): real geometry, hit testing and scrolling. Off by default, so geometry stays
   * zero-sized as in jsdom. `NATIVE_DOM_LAYOUT=1` or `0` overrides it.
   */
  layout?: boolean;
  settings?: {
    [key: string]: unknown;
    device?: {
      mediaType?: string;
      prefersColorScheme?: string;
      prefersReducedMotion?: string;
    };
    navigator?: {
      userAgent?: string;
    };
    viewport?: {
      height?: number;
      width?: number;
    };
  };
  url?: string;
  width?: number;
}

export interface NormalizedWindowOptions {
  console: typeof globalThis.console;
  consoleProvided: boolean;
  height: number;
  html: string;
  layout: boolean;
  navigatorUserAgent?: string;
  settings?: WindowOptions["settings"];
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
  if (isWindowOptions(htmlOrOptions)) {
    const viewport = htmlOrOptions.settings?.viewport;
    const width = numberOption(
      htmlOrOptions.width ?? htmlOrOptions.innerWidth ?? viewport?.width,
      1024
    );
    const height = numberOption(
      htmlOrOptions.height ?? htmlOrOptions.innerHeight ?? viewport?.height,
      768
    );
    return {
      console: htmlOrOptions.console ?? globalThis.console,
      consoleProvided: "console" in htmlOrOptions && htmlOrOptions.console !== undefined,
      height,
      html: htmlOrOptions.html ?? "",
      layout: htmlOrOptions.layout === true,
      navigatorUserAgent: htmlOrOptions.settings?.navigator?.userAgent,
      settings: htmlOrOptions.settings,
      url: htmlOrOptions.url ?? url,
      width
    };
  }

  return {
    console: globalThis.console,
    consoleProvided: false,
    height: 768,
    html: htmlOrOptions ?? "",
    layout: false,
    settings: undefined,
    url,
    width: 1024
  };
}

function isWindowOptions(value: unknown): value is WindowOptions {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
  closeWindow: () => void = () => window.close(),
  waitForAsync: () => Promise<void> = () =>
    new Promise<void>((resolve) => {
      globalThis.setTimeout(resolve, 0);
    })
): HappyDOMDetachedWindowAPI {
  const virtualConsolePrinter = new VirtualConsolePrinter();
  const settings = normalizeHappyDOMSettings(window, options);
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
      applyWindowSize(window, { height });
      syncViewportSetting(settings, window);
      dispatchResize(window);
    },
    setInnerWidth(width: number) {
      applyWindowSize(window, { width });
      syncViewportSetting(settings, window);
      dispatchResize(window);
    },
    setURL(url: string) {
      window.location.href = String(url);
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
      applyWindowSize(window, size);
      syncViewportSetting(settings, window);
      dispatchResize(window);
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
  window.dispatchEvent(new window.Event("resize"));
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

export function createRequestConstructor(location: { href: string }): typeof globalThis.Request {
  const NativeDOMRequest = class extends globalThis.Request {
    constructor(
      input: ConstructorParameters<typeof globalThis.Request>[0],
      init?: ConstructorParameters<typeof globalThis.Request>[1]
    ) {
      super(resolveRequestInput(input, location.href), init);
    }
  };

  return NativeDOMRequest as typeof globalThis.Request;
}

export function createFetchFunction(location: { href: string }): typeof globalThis.fetch {
  // Test environments can install this wrapper as globalThis.fetch after setup.
  const hostFetch = globalThis.fetch;
  return (input, init) =>
    hostFetch.call(globalThis, resolveRequestInput(input, location.href), init);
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
