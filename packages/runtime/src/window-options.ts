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
  height: number;
  html: string;
  navigatorUserAgent?: string;
  settings?: WindowOptions["settings"];
  url: string;
  width: number;
}

export interface HappyDOMDetachedWindowAPI {
  close(): void;
  setURL(url: string): void;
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
  location: { href: string };
  navigator: { userAgent: string };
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
  closeWindow: () => void = () => window.close()
): HappyDOMDetachedWindowAPI {
  const virtualConsoleMessages: string[] = [];
  return {
    close() {
      closeWindow();
    },
    setURL(url: string) {
      window.location.href = String(url);
    },
    waitUntilComplete() {
      return new Promise<void>((resolve) => {
        globalThis.setTimeout(resolve, 0);
      });
    },
    settings: normalizeHappyDOMSettings(window, options),
    virtualConsolePrinter: {
      readAsString() {
        return virtualConsoleMessages.join("\n");
      },
      _write(value: unknown) {
        virtualConsoleMessages.push(formatVirtualConsoleValue(value));
      },
      _clear() {
        virtualConsoleMessages.length = 0;
      }
    }
  };
}

function formatVirtualConsoleValue(value: unknown): string {
  if (value instanceof Error) {
    return value.stack ?? `${value.name}: ${value.message}`;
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
      userAgent: window.navigator.userAgent,
      ...navigator
    },
    viewport: {
      height: options.height,
      width: options.width
    }
  };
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
