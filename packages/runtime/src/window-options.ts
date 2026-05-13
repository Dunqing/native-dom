export interface WindowOptions {
  console?: typeof globalThis.console;
  height?: number;
  innerHeight?: number;
  innerWidth?: number;
  settings?: {
    [key: string]: unknown;
    device?: {
      mediaType?: string;
      prefersColorScheme?: string;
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
  virtualConsolePrinter: {
    readAsString(): string;
    _write(value: unknown): void;
    _clear(): void;
  };
}

interface HappyDOMWindowLike {
  close(): void;
  devicePixelRatio: number;
  innerHeight: number;
  innerWidth: number;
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
      html: "",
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
  const virtualConsoleMessages: string[] = [];
  const virtualConsolePrinter = new NativeVirtualConsolePrinter(virtualConsoleMessages);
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
    },
    setInnerWidth(width: number) {
      applyWindowSize(window, { width });
      syncViewportSetting(settings, window);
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
    },
    setWindowSize(size: { height?: number; width?: number }) {
      applyWindowSize(window, size);
      syncViewportSetting(settings, window);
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
  const virtualConsole = Object.create(globalThis.console) as typeof globalThis.console;
  const methods = ["debug", "error", "info", "log", "trace", "warn"] as const;
  for (const method of methods) {
    Object.defineProperty(virtualConsole, method, {
      configurable: true,
      enumerable: true,
      value: (...args: unknown[]) => {
        virtualConsolePrinter._write(args);
      },
      writable: true
    });
  }
  return virtualConsole;
}

class NativeVirtualConsolePrinter {
  readonly #messages: string[];

  constructor(messages: string[]) {
    this.#messages = messages;
  }

  readAsString(): string {
    return this.#messages.join("");
  }

  _write(value: unknown): void {
    this.#messages.push(`${formatVirtualConsoleValue(value)}\n`);
  }

  _clear(): void {
    this.#messages.length = 0;
  }
}

function applyWindowSize(
  window: HappyDOMWindowLike,
  size: { height?: number; width?: number }
): void {
  const width = numberOption(size.width, Number.NaN);
  const height = numberOption(size.height, Number.NaN);
  if (Number.isFinite(width)) {
    window.innerWidth = width;
    window.outerWidth = width;
  }
  if (Number.isFinite(height)) {
    window.innerHeight = height;
    window.outerHeight = height;
  }
}

function syncViewportSetting(
  settings: Record<string, unknown>,
  window: HappyDOMWindowLike
): void {
  settings.viewport = {
    height: window.innerHeight,
    width: window.innerWidth
  };
}

function formatVirtualConsoleValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map(formatVirtualConsoleArgument).join(" ");
  }
  return formatVirtualConsoleArgument(value);
}

function formatVirtualConsoleArgument(value: unknown): string {
  if (value instanceof Error) {
    return value.stack ?? `${value.name}: ${value.message}`;
  }
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "object" && value !== null) {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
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
