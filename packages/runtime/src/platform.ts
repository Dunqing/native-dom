import type { Element } from "./index.js";
import { EventTarget, HashChangeEvent, type Event } from "./events.js";
import { Blob, File as NativeDOMFile } from "./file.js";
import { DOMException, navigationError } from "./errors.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "./internal-symbols.js";

type PlatformFile = NativeDOMFile | InstanceType<typeof globalThis.File>;
type LocationEventTarget = EventTarget & {
  setTimeout?: (handler: () => void, timeout?: number) => unknown;
};

/**
 * Sets a location's URL without navigating: for the window's own setup and reset, history
 * traversal and pushState(), and form submissions, which update the URL as before.
 */
export let setLocationHref: (location: Location, href: string) => void;

/**
 * Navigates `location` to `url` (already resolved) for script. native-dom has one document
 * per window and loads nothing (docs/migration.md, "Navigation"): a navigation to another
 * URL updates the URL in place, as happy-dom's Window does, and a fragment navigation also
 * fires hashchange; a `javascript:` URL, which would run script in place of loading a URL,
 * throws NotSupportedError. `context` is the message's prefix, as "Failed to execute
 * 'assign' on 'Location'".
 */
export let navigateLocation: (location: Location, url: string, context: string) => void;

export class Location {
  #href: string;
  readonly #eventTarget: LocationEventTarget | null;

  static {
    setLocationHref = (location, href) => {
      location.#href = location.#resolveHref(href);
    };
    navigateLocation = (location, url, context) => location.#navigate(url, context);
  }

  constructor(href = "about:blank", eventTarget: LocationEventTarget | null = null) {
    Object.defineProperties(this, locationUnforgeables);
    this.#eventTarget = eventTarget;
    this.#href = "about:blank";
    this.#href = this.#resolveHref(href);
  }

  get href(): string {
    return this.#href;
  }

  set href(value: string) {
    this.#navigate(this.#resolveHref(value), "Failed to set the 'href' property on 'Location'");
  }

  get origin(): string {
    return this.#url().origin;
  }

  get protocol(): string {
    return this.#url().protocol;
  }

  set protocol(value: string) {
    const url = this.#url();
    url.protocol = String(value);
    this.#navigate(url.href, "Failed to set the 'protocol' property on 'Location'");
  }

  get host(): string {
    return this.#url().host;
  }

  set host(value: string) {
    const url = this.#url();
    url.host = String(value);
    this.#navigate(url.href, "Failed to set the 'host' property on 'Location'");
  }

  get hostname(): string {
    return this.#url().hostname;
  }

  set hostname(value: string) {
    const url = this.#url();
    url.hostname = String(value);
    this.#navigate(url.href, "Failed to set the 'hostname' property on 'Location'");
  }

  get port(): string {
    return this.#url().port;
  }

  set port(value: string) {
    const url = this.#url();
    url.port = String(value);
    this.#navigate(url.href, "Failed to set the 'port' property on 'Location'");
  }

  get pathname(): string {
    return this.#url().pathname;
  }

  set pathname(value: string) {
    const url = this.#url();
    url.pathname = String(value);
    this.#navigate(url.href, "Failed to set the 'pathname' property on 'Location'");
  }

  get search(): string {
    return this.#url().search;
  }

  set search(value: string) {
    const url = this.#url();
    url.search = String(value);
    this.#navigate(url.href, "Failed to set the 'search' property on 'Location'");
  }

  get hash(): string {
    return this.#url().hash;
  }

  set hash(value: string) {
    const oldURL = this.href;
    const url = this.#url();
    url.hash = String(value);
    this.#href = url.href;
    this.#dispatchHashChange(oldURL, this.#href);
  }

  assign(value: string): void {
    this.#navigate(this.#resolveHref(value), "Failed to execute 'assign' on 'Location'");
  }

  replace(value: string): void {
    this.#navigate(this.#resolveHref(value), "Failed to execute 'replace' on 'Location'");
  }

  /** Reloading loads the document again, which native-dom can't do: NotSupportedError. */
  reload(): void {
    throw navigationError("Failed to execute 'reload' on 'Location'", this.#href, "reload");
  }

  /**
   * The HTML Standard's "navigate" for script, without the load: a URL equal to the current
   * one but for a fragment it has is a fragment navigation, which fires hashchange; any other
   * URL would load another document in a browser, and here only becomes the URL, keeping
   * the document (happy-dom's Window does the same). A `javascript:` URL runs script
   * instead, which native-dom doesn't do.
   */
  #navigate(url: string, context: string): void {
    if (url.slice(0, 11).toLowerCase() === "javascript:") {
      throw navigationError(context, url, "javascript");
    }
    const oldURL = this.#href;
    this.#href = url;
    const fragment = url.indexOf("#");
    if (fragment !== -1 && url.slice(0, fragment) === withoutFragment(oldURL)) {
      this.#dispatchHashChange(oldURL, url);
    }
  }

  toString(): string {
    return this.href;
  }

  #url(): URL {
    try {
      return new URL(this.#href);
    } catch {
      return new URL(this.#href, locationFallbackBase(this.#href));
    }
  }

  #resolveHref(value: string): string {
    const next = String(value);
    try {
      return new URL(next, locationFallbackBase(this.#href)).href;
    } catch {
      return next;
    }
  }

  #dispatchHashChange(oldURL: string, newURL: string): void {
    if (!this.#eventTarget || oldURL === newURL) {
      return;
    }
    const oldHash = new globalThis.URL(oldURL, locationFallbackBase(oldURL)).hash;
    const newHash = new globalThis.URL(newURL, locationFallbackBase(newURL)).hash;
    if (oldHash === newHash) {
      return;
    }
    const dispatch = (): void => {
      this.#eventTarget?.dispatchEvent(new HashChangeEvent("hashchange", { oldURL, newURL }));
    };
    if (typeof this.#eventTarget.setTimeout === "function") {
      this.#eventTarget.setTimeout(dispatch, 0);
    } else {
      globalThis.setTimeout(dispatch, 0);
    }
  }
}

function withoutFragment(url: string): string {
  const fragment = url.indexOf("#");
  return fragment === -1 ? url : url.slice(0, fragment);
}

// Location's members are [LegacyUnforgeable] (HTML, "The Location interface"): own,
// non-configurable properties of each Location object rather than of Location.prototype,
// so code can't redefine, delete or spy on them, as in Chromium. Each Location also has
// its own valueOf and @@toPrimitive, which the spec defines the same way.
const locationUnforgeables: Record<PropertyKey, PropertyDescriptor> = {
  valueOf: {
    value: Object.prototype.valueOf,
    writable: false,
    enumerable: false,
    configurable: false
  },
  [Symbol.toPrimitive]: {
    value: undefined,
    writable: false,
    enumerable: false,
    configurable: false
  }
};
for (const key of [
  "href",
  "origin",
  "protocol",
  "host",
  "hostname",
  "port",
  "pathname",
  "search",
  "hash",
  "assign",
  "replace",
  "reload",
  "toString"
] as const) {
  const descriptor = Object.getOwnPropertyDescriptor(Location.prototype, key)!;
  delete (Location.prototype as unknown as Record<string, unknown>)[key];
  locationUnforgeables[key as string] =
    "value" in descriptor
      ? { value: descriptor.value, writable: false, enumerable: true, configurable: false }
      : { get: descriptor.get, set: descriptor.set, enumerable: true, configurable: false };
}

const objectUrlRegistry = new Map<string, Blob>();
let objectUrlCounter = 0;
// Captured before an environment installs this class as the global URL;
// reading globalThis.URL later would find this class and recurse.
const HostURL = globalThis.URL;

export class URL extends HostURL {
  constructor(url: string | globalThis.URL, base?: string | globalThis.URL) {
    try {
      super(url, base);
    } catch {
      throw new TypeError("Invalid URL");
    }
  }

  static createObjectURL(object: Blob): string {
    const createObjectURL = HostURL.createObjectURL;
    if (typeof createObjectURL === "function") {
      return createObjectURL.call(HostURL, object);
    }
    const random =
      typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : String(++objectUrlCounter);
    const objectUrl = `blob:native-dom:${random}`;
    objectUrlRegistry.set(objectUrl, object);
    return objectUrl;
  }

  static revokeObjectURL(url: string): void {
    const revokeObjectURL = HostURL.revokeObjectURL;
    if (typeof revokeObjectURL === "function") {
      revokeObjectURL.call(HostURL, String(url));
      return;
    }
    objectUrlRegistry.delete(String(url));
  }
}

function locationFallbackBase(href: string): string {
  try {
    const current = new URL(href);
    if (current.protocol !== "about:" && current.protocol !== "data:") {
      return current.href;
    }
  } catch {
    // Fall back below.
  }
  return "http://localhost/";
}

export class PermissionStatus extends EventTarget {
  name: string;
  state: PermissionState = "granted";
  onchange: ((event: Event) => void) | null = null;

  constructor(name: string) {
    super();
    this.name = name;
  }
}

export const PermissionNameEnum = {
  geolocation: "geolocation",
  notifications: "notifications",
  push: "push",
  midi: "midi",
  camera: "camera",
  microphone: "microphone",
  backgroundFetch: "background-fetch",
  backgroundSync: "background-sync",
  persistentStorage: "persistent-storage",
  ambientLightSensor: "ambient-light-sensor",
  accelerometer: "accelerometer",
  gyroscope: "gyroscope",
  magnetometer: "magnetometer",
  screenWakeLock: "screen-wake-lock",
  nfc: "nfc",
  displayCapture: "display-capture",
  accessibilityEvents: "accessibility-events",
  clipboardRead: "clipboard-read",
  clipboardWrite: "clipboard-write",
  paymentHandler: "payment-handler",
  idleDetection: "idle-detection",
  periodicBackgroundSync: "periodic-background-sync",
  systemWakeLock: "system-wake-lock",
  storageAccess: "storage-access",
  windowManagement: "window-management",
  windowPlacement: "window-placement",
  localFonts: "local-fonts",
  topLevelStorageAccess: "top-level-storage-access"
} as const;

const permissionNames = new Set<string>(Object.values(PermissionNameEnum));

export class Permissions {
  readonly #statuses = new Map<string, PermissionStatus>();

  constructor(_window?: unknown) {}

  query(descriptor: { name?: string }): Promise<PermissionStatus> {
    const name = String(descriptor?.name ?? "");
    if (!permissionNames.has(name)) {
      throw new TypeError(
        "Failed to execute 'query' on 'Permissions': Failed to read the 'name' property from " +
          "'PermissionDescriptor': The provided value '" +
          name +
          "' is not a valid enum value of type PermissionName."
      );
    }
    let status = this.#statuses.get(name);
    if (!status) {
      status = new PermissionStatus(name);
      this.#statuses.set(name, status);
    }
    return Promise.resolve(status);
  }
}

type ClipboardItemData = Blob | Promise<Blob | string> | string;

export class ClipboardItem {
  readonly #items = new Map<string, ClipboardItemData>();

  constructor(items: Record<string, ClipboardItemData>) {
    for (const [type, value] of Object.entries(items)) {
      this.#items.set(type, value);
    }
  }

  get types(): string[] {
    return [...this.#items.keys()];
  }

  async getType(type: string): Promise<Blob> {
    const mimeType = String(type);
    if (!this.#items.has(mimeType)) {
      throw new DOMException("The type was not found", "NotFoundError");
    }
    const value = await this.#items.get(mimeType);
    return value instanceof Blob ? value : new Blob([String(value)], { type: mimeType });
  }
}

/** The clipboard's text entries (type, text), read without a permission check: a paste. */
export let clipboardEntries: (clipboard: Clipboard) => Promise<[string, string][]>;
/** Replaces the clipboard's contents without a permission check: a copy or cut. */
export let setClipboardEntries: (clipboard: Clipboard, entries: [string, string][]) => void;

// The window's own clipboard, which the user's copy, cut and paste use even when script
// replaces navigator.clipboard (it stands for the system clipboard).
const navigatorClipboards = new WeakMap<Navigator, Clipboard>();

export function navigatorClipboard(navigator: Navigator): Clipboard {
  return navigatorClipboards.get(navigator)!;
}

export class Clipboard {
  readonly #permissions: Permissions;
  #items: ClipboardItem[] = [];

  static {
    clipboardEntries = async (clipboard) => {
      const entries: [string, string][] = [];
      for (const item of clipboard.#items) {
        for (const type of item.types) {
          const value = await item.getType(type);
          if (type.startsWith("text/")) {
            entries.push([type, await value.text()]);
          }
        }
      }
      return entries;
    };
    setClipboardEntries = (clipboard, entries) => {
      clipboard.#items = [new ClipboardItem(Object.fromEntries(entries))];
    };
  }

  constructor(_windowOrPermissions?: unknown) {
    this.#permissions =
      _windowOrPermissions instanceof Permissions ? _windowOrPermissions : new Permissions();
  }

  async read(): Promise<ClipboardItem[]> {
    await this.#assertAllowed("clipboard-read", "read");
    return this.#items;
  }

  async readText(): Promise<string> {
    await this.#assertAllowed("clipboard-read", "readText");
    const parts: string[] = [];
    for (const item of this.#items) {
      if (!item.types.includes("text/plain")) {
        continue;
      }
      parts.push(await (await item.getType("text/plain")).text());
    }
    return parts.join("");
  }

  async write(items: ClipboardItem[]): Promise<void> {
    await this.#assertAllowed("clipboard-write", "write");
    this.#items = Array.from(items);
  }

  async writeText(text: string): Promise<void> {
    await this.#assertAllowed("clipboard-write", "writeText");
    this.#items = [new ClipboardItem({ "text/plain": String(text) })];
  }

  async #assertAllowed(permissionName: string, method: string): Promise<void> {
    const status = await this.#permissions.query({ name: permissionName });
    if (status.state === "denied") {
      throw new DOMException(
        `Failed to execute '${method}' on 'Clipboard': The request is not allowed`,
        "NotAllowedError"
      );
    }
  }
}

function navigatorAppVersion(userAgent: string): string {
  return userAgent.startsWith("Mozilla/") ? userAgent.slice("Mozilla/".length) : userAgent;
}

// Chromium: the reduced user agent and navigator.platform Chrome reports on the host's
// OS (Chrome 158, the version Playwright's Chromium was at when this was set). The OS
// part is frozen as in Chrome's reduced user agent ("Intel Mac OS X 10_15_7" on every
// Mac), and there is no engine-specific token, so user-agent checks for jsdom or
// happy-dom don't match and sniffers see Chrome.
const chromiumMajorVersion = 158;

function hostOS(): string | undefined {
  return (globalThis as { process?: { platform?: string } }).process?.platform;
}

function chromiumUserAgentOS(os = hostOS()): string {
  switch (os) {
    case "darwin":
      return "Macintosh; Intel Mac OS X 10_15_7";
    case "win32":
      return "Windows NT 10.0; Win64; x64";
    default:
      return "X11; Linux x86_64";
  }
}

const defaultUserAgent = `Mozilla/5.0 (${chromiumUserAgentOS()}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromiumMajorVersion}.0.0.0 Safari/537.36`;

// Chromium's navigator.platform for the OS the user agent names, or for the host OS
// when it names none of Chrome's desktop ones.
function navigatorPlatform(userAgent: string): string {
  if (userAgent.includes("Windows")) {
    return "Win32";
  }
  if (userAgent.includes("Macintosh")) {
    return "MacIntel";
  }
  if (userAgent.includes("Linux")) {
    return "Linux x86_64";
  }
  return navigatorPlatform(chromiumUserAgentOS());
}

export class MimeType {
  readonly description: string;
  readonly enabledPlugin: Plugin | null;
  readonly suffixes: string;
  readonly type: string;

  constructor(description = "", enabledPlugin: Plugin | null = null, suffixes = "", type = "") {
    this.description = description;
    this.enabledPlugin = enabledPlugin;
    this.suffixes = suffixes;
    this.type = type;
  }

  toString(): string {
    return "[object MimeType]";
  }
}

export class MimeTypeArray {
  readonly length: number;

  constructor(mimeTypes: MimeType[] = []) {
    for (let index = 0; index < mimeTypes.length; index++) {
      const mimeType = mimeTypes[index];
      Object.defineProperty(this, index, {
        configurable: true,
        enumerable: true,
        value: mimeType
      });
      if (mimeType.type) {
        Object.defineProperty(this, mimeType.type, {
          configurable: true,
          enumerable: false,
          value: mimeType
        });
      }
    }
    this.length = mimeTypes.length;
  }

  item(index: number): MimeType | null {
    return (this as unknown as Record<number, MimeType>)[Number(index)] ?? null;
  }

  namedItem(name: string): MimeType | null {
    return (this as unknown as Record<string, MimeType>)[String(name)] ?? null;
  }

  toString(): string {
    return "[object MimeTypeArray]";
  }
}

export class Plugin {
  readonly description: string;
  readonly filename: string;
  readonly length: number;
  readonly name: string;

  constructor(mimeTypes: MimeType[] = [], description = "", filename = "", name = "") {
    this.description = description;
    this.filename = filename;
    this.name = name;
    for (let index = 0; index < mimeTypes.length; index++) {
      const mimeType = mimeTypes[index];
      Object.defineProperty(this, index, {
        configurable: true,
        enumerable: true,
        value: mimeType
      });
      if (mimeType.type) {
        Object.defineProperty(this, mimeType.type, {
          configurable: true,
          enumerable: false,
          value: mimeType
        });
      }
    }
    this.length = mimeTypes.length;
  }

  item(index: number): MimeType | null {
    return (this as unknown as Record<number, MimeType>)[Number(index)] ?? null;
  }

  namedItem(name: string): MimeType | null {
    return (this as unknown as Record<string, MimeType>)[String(name)] ?? null;
  }

  toString(): string {
    return "[object Plugin]";
  }
}

export class PluginArray {
  readonly length: number;

  constructor(plugins: Plugin[] = []) {
    for (let index = 0; index < plugins.length; index++) {
      const plugin = plugins[index];
      Object.defineProperty(this, index, {
        configurable: true,
        enumerable: true,
        value: plugin
      });
      if (plugin.name) {
        Object.defineProperty(this, plugin.name, {
          configurable: true,
          enumerable: false,
          value: plugin
        });
      }
    }
    this.length = plugins.length;
  }

  item(index: number): Plugin | null {
    return (this as unknown as Record<number, Plugin>)[Number(index)] ?? null;
  }

  namedItem(name: string): Plugin | null {
    return (this as unknown as Record<string, Plugin>)[String(name)] ?? null;
  }

  refresh(): void {}

  toString(): string {
    return "[object PluginArray]";
  }
}

export class Navigator {
  readonly appCodeName = "Mozilla";
  readonly appName = "Netscape";
  readonly appVersion: string;
  readonly userAgent: string;
  readonly cookieEnabled = true;
  readonly credentials = null;
  readonly doNotTrack = "unspecified";
  readonly geolocation = null;
  readonly hardwareConcurrency = 8;
  readonly language = "en-US";
  readonly languages = ["en-US", "en"];
  readonly locks = null;
  readonly maxTouchPoints = 0;
  readonly mimeTypes = new MimeTypeArray();
  readonly onLine = true;
  readonly permissions: Permissions;
  readonly clipboard: Clipboard;
  readonly platform: string;
  readonly plugins = new PluginArray();
  readonly product = "Gecko";
  // Chromium's productSub and vendor (Firefox: "20100101" and "").
  readonly productSub = "20030107";
  readonly vendor = "Google Inc.";
  readonly vendorSub = "";
  readonly webdriver = true;
  readonly #sendBeacon: (url: string, data?: BodyInit | null) => boolean;

  constructor(
    init: { userAgent?: string; sendBeacon?: (url: string, data?: BodyInit | null) => boolean } = {}
  ) {
    this.userAgent = init.userAgent ?? defaultUserAgent;
    this.appVersion = navigatorAppVersion(this.userAgent);
    this.platform = navigatorPlatform(this.userAgent);
    this.permissions = new Permissions();
    this.clipboard = new Clipboard(this.permissions);
    navigatorClipboards.set(this, this.clipboard);
    this.#sendBeacon =
      init.sendBeacon ??
      ((url, data) => {
        void globalThis.fetch(String(url), {
          body: data ?? undefined,
          keepalive: true,
          method: "POST"
        });
        return true;
      });
  }

  sendBeacon(url: string, data?: BodyInit | null): boolean {
    return this.#sendBeacon(String(url), data ?? null);
  }
}

function navigatorOwnValue<T>(navigator: Navigator, name: keyof Navigator, fallback: T): T {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, name);
  return (descriptor?.value as T | undefined) ?? fallback;
}

Object.defineProperties(Navigator.prototype, {
  appCodeName: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "appCodeName", "Mozilla");
    }
  },
  appName: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "appName", "Netscape");
    }
  },
  appVersion: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "appVersion", navigatorAppVersion(this.userAgent));
    }
  },
  clipboard: {
    configurable: true,
    get(this: Navigator): Clipboard | null {
      return navigatorOwnValue<Clipboard | null>(this, "clipboard", null);
    }
  },
  cookieEnabled: {
    configurable: true,
    get(this: Navigator): boolean {
      return navigatorOwnValue(this, "cookieEnabled", true);
    }
  },
  credentials: {
    configurable: true,
    get(this: Navigator): null {
      return null;
    }
  },
  doNotTrack: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "doNotTrack", "unspecified");
    }
  },
  geolocation: {
    configurable: true,
    get(this: Navigator): null {
      return null;
    }
  },
  hardwareConcurrency: {
    configurable: true,
    get(this: Navigator): number {
      return navigatorOwnValue(this, "hardwareConcurrency", 8);
    }
  },
  language: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "language", "en-US");
    }
  },
  languages: {
    configurable: true,
    get(this: Navigator): readonly string[] {
      return navigatorOwnValue<readonly string[]>(this, "languages", ["en-US", "en"]);
    }
  },
  locks: {
    configurable: true,
    get(this: Navigator): null {
      return null;
    }
  },
  maxTouchPoints: {
    configurable: true,
    get(this: Navigator): number {
      return navigatorOwnValue(this, "maxTouchPoints", 0);
    }
  },
  mimeTypes: {
    configurable: true,
    get(this: Navigator): MimeTypeArray {
      return navigatorOwnValue(this, "mimeTypes", new MimeTypeArray());
    }
  },
  onLine: {
    configurable: true,
    get(this: Navigator): boolean {
      return navigatorOwnValue(this, "onLine", true);
    }
  },
  permissions: {
    configurable: true,
    get(this: Navigator): Permissions {
      return navigatorOwnValue(this, "permissions", new Permissions());
    }
  },
  platform: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "platform", navigatorPlatform(this.userAgent));
    }
  },
  plugins: {
    configurable: true,
    get(this: Navigator): PluginArray {
      return navigatorOwnValue(this, "plugins", new PluginArray());
    }
  },
  product: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "product", "Gecko");
    }
  },
  // Chromium's productSub and vendor (Firefox: "20100101" and "").
  productSub: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "productSub", "20030107");
    }
  },
  toString: {
    configurable: true,
    value(): string {
      return "[object Navigator]";
    }
  },
  userAgent: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "userAgent", defaultUserAgent);
    }
  },
  vendor: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "vendor", "Google Inc.");
    }
  },
  vendorSub: {
    configurable: true,
    get(this: Navigator): string {
      return navigatorOwnValue(this, "vendorSub", "");
    }
  },
  webdriver: {
    configurable: true,
    get(this: Navigator): boolean {
      return navigatorOwnValue(this, "webdriver", true);
    }
  }
});

const ORIENTATION_LOCK_TYPES = new Set([
  "any",
  "natural",
  "landscape",
  "portrait",
  "portrait-primary",
  "portrait-secondary",
  "landscape-primary",
  "landscape-secondary"
]);

/**
 * `screen.orientation`. Like Chromium on a desktop, it is a fixed landscape
 * screen: `lock()` rejects with NotSupportedError, `unlock()` does nothing,
 * and `change` never fires on its own.
 */
export class ScreenOrientation extends EventTarget {
  // The accessor comes from EventTarget's event handler attributes.
  declare onchange: ((event: Event) => void) | null;

  constructor(symbol?: symbol) {
    if (symbol !== ILLEGAL_CONSTRUCTOR_SYMBOL) {
      throw new TypeError("Illegal constructor");
    }
    super();
  }

  get angle(): number {
    return 0;
  }

  get type(): string {
    return "landscape-primary";
  }

  lock(orientation: string): Promise<void> {
    if (arguments.length === 0) {
      return Promise.reject(
        new TypeError(
          "Failed to execute 'lock' on 'ScreenOrientation': 1 argument required, but only 0 present."
        )
      );
    }
    if (!ORIENTATION_LOCK_TYPES.has(String(orientation))) {
      return Promise.reject(
        new TypeError(
          `Failed to execute 'lock' on 'ScreenOrientation': The provided value '${String(orientation)}' is not a valid enum value of type OrientationLockType.`
        )
      );
    }
    return Promise.reject(
      new DOMException(
        "screen.orientation.lock() is not available on this device.",
        "NotSupportedError"
      )
    );
  }

  unlock(): void {}
}

export class Screen extends EventTarget {
  readonly width: number;
  readonly height: number;
  readonly availWidth: number;
  readonly availHeight: number;
  readonly colorDepth = 24;
  readonly pixelDepth = 24;
  readonly orientation = new ScreenOrientation(ILLEGAL_CONSTRUCTOR_SYMBOL);
  onchange: ((event: Event) => void) | null = null;

  constructor(width = 1024, height = 768) {
    super();
    this.width = width;
    this.height = height;
    this.availWidth = width;
    this.availHeight = height;
  }
}

export class ScreenDetailed extends Screen {
  readonly availLeft = 0;
  readonly availTop = 0;
  readonly isPrimary = true;
  readonly isInternal = true;
  readonly devicePixelRatio: number;
  readonly label = "";

  constructor(width = 1024, height = 768, devicePixelRatio = 1) {
    super(width, height);
    this.devicePixelRatio = devicePixelRatio;
  }
}

export class ScreenDetails extends EventTarget {
  readonly currentScreen: ScreenDetailed;
  readonly screens: readonly ScreenDetailed[];
  onchange: ((event: Event) => void) | null = null;

  constructor(width = 1024, height = 768, devicePixelRatio = 1) {
    super();
    this.currentScreen = new ScreenDetailed(width, height, devicePixelRatio);
    this.screens = [this.currentScreen];
  }
}

const storageData = new WeakMap<Storage, Record<string, string>>();

/** Shared by every Storage proxy; the entries are found through `storageData`. */
const storageProxyHandler: ProxyHandler<Storage> = {
  get(target, property, receiver) {
    if (property in target || typeof property === "symbol") {
      return Reflect.get(target, property, receiver);
    }
    return storageEntries(target)[String(property)];
  },
  set(target, property, value, receiver): boolean {
    if (property in target || typeof property === "symbol") {
      if (Reflect.getOwnPropertyDescriptor(target, property)?.writable) {
        return Reflect.set(target, property, value, receiver);
      }
      return true;
    }
    storageEntries(target)[String(property)] = String(value);
    return true;
  },
  deleteProperty(target, property): boolean {
    const data = storageEntries(target);
    if (property in data) {
      delete data[String(property)];
      return true;
    }
    return Reflect.deleteProperty(target, property);
  },
  defineProperty(target, property, descriptor): boolean {
    if (property in target || typeof property === "symbol") {
      return Reflect.defineProperty(target, property, descriptor);
    }
    if ("value" in descriptor) {
      storageEntries(target)[String(property)] = String(descriptor.value);
      return true;
    }
    return false;
  },
  getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
    const targetDescriptor = Reflect.getOwnPropertyDescriptor(target, property);
    if (targetDescriptor) {
      return targetDescriptor;
    }
    if (property in target || typeof property === "symbol") {
      return undefined;
    }
    const value = storageEntries(target)[String(property)];
    if (value === undefined) {
      return undefined;
    }
    return {
      value,
      writable: true,
      enumerable: true,
      configurable: true
    };
  },
  has(target, property): boolean {
    return property in target || property in storageEntries(target);
  },
  ownKeys(target): ArrayLike<string | symbol> {
    const fixedTargetKeys = Reflect.ownKeys(target).filter((key) => {
      const descriptor = Reflect.getOwnPropertyDescriptor(target, key);
      return descriptor && !descriptor.configurable;
    });
    return [...fixedTargetKeys, ...Object.keys(storageEntries(target))];
  }
};

export class Storage {
  constructor() {
    const data: Record<string, string> = Object.create(null);
    storageData.set(this, data);
    const proxy = new Proxy(this, storageProxyHandler);
    storageData.set(proxy, data);
    return proxy;
  }

  get length(): number {
    return Object.keys(storageEntries(this)).length;
  }

  key(index: number): string | null {
    return Object.keys(storageEntries(this))[index] ?? null;
  }

  getItem(key: string): string | null {
    return storageEntries(this)[String(key)] ?? null;
  }

  setItem(key: string, value: string): void {
    storageEntries(this)[String(key)] = String(value);
  }

  removeItem(key: string): void {
    delete storageEntries(this)[String(key)];
  }

  clear(): void {
    const data = storageEntries(this);
    for (const key of Object.keys(data)) {
      delete data[key];
    }
  }
}

function storageEntries(storage: Storage): Record<string, string> {
  const data = storageData.get(storage);
  if (!data) {
    throw new TypeError("Illegal invocation");
  }
  return data;
}

export class DataTransfer {
  readonly items = new DataTransferItemList();
  #dropEffect = "none";
  #effectAllowed = "all";

  get dropEffect(): string {
    return this.#dropEffect;
  }

  set dropEffect(value: string) {
    const normalized = String(value);
    if (validDropEffects.has(normalized)) {
      this.#dropEffect = normalized;
    }
  }

  get effectAllowed(): string {
    return this.#effectAllowed;
  }

  set effectAllowed(value: string) {
    const normalized = String(value);
    if (validEffectsAllowed.has(normalized)) {
      this.#effectAllowed = normalized;
    }
  }

  // The FileList `files` returns, kept while the files it holds stay the same: browsers
  // return one object, so `input.files = transfer.files` leaves them identical.
  #files: FileList | null = null;

  get files(): FileList {
    const files = this.items
      .map((item) => item.getAsFile())
      .filter(
        (file): file is PlatformFile =>
          file instanceof NativeDOMFile || file instanceof globalThis.File
      );
    const cached = this.#files;
    if (cached && cached.length === files.length && files.every((file, i) => cached[i] === file)) {
      return cached;
    }
    this.#files = new FileList(...files);
    return this.#files;
  }

  get types(): string[] {
    const types = new Set<string>();
    let hasFiles = false;
    for (const item of this.items) {
      if (item.kind === "string") {
        types.add(item.type);
      } else if (item.kind === "file") {
        hasFiles = true;
      }
    }
    if (hasFiles) {
      types.add("Files");
    }
    return [...types];
  }

  clearData(format?: string): void {
    if (format === undefined) {
      for (let index = this.items.length - 1; index >= 0; index -= 1) {
        if (this.items[index].kind === "string") {
          this.items.remove(index);
        }
      }
      return;
    }
    const normalized = normalizeDataTransferFormat(format);
    for (let index = this.items.length - 1; index >= 0; index -= 1) {
      const item = this.items[index];
      if (item.kind === "string" && item.type === normalized) {
        this.items.remove(index);
      }
    }
  }

  getData(format: string): string {
    const normalized = normalizeDataTransferFormat(format);
    const item = this.items.find((entry) => entry.kind === "string" && entry.type === normalized);
    return item?._stringData ?? "";
  }

  setData(format: string, data: string): void {
    const normalized = normalizeDataTransferFormat(format);
    const existing = this.items.findIndex(
      (item) => item.kind === "string" && item.type === normalized
    );
    const item = new DataTransferItem(String(data), normalized);
    if (existing === -1) {
      this.items.push(item);
    } else {
      this.items.splice(existing, 1, item);
    }
  }

  /**
   * Does nothing beyond Chromium's argument check: the drag image is drag feedback that no
   * DOM API reads, so Chromium's observable behavior is the same. Fewer than 3 arguments
   * or a non-element image throw Chromium's TypeErrors (checked in Chromium 158).
   */
  setDragImage(_image: Element, _x: number, _y: number): void {
    if (arguments.length < 3) {
      throw new TypeError(
        `Failed to execute 'setDragImage' on 'DataTransfer': 3 arguments required, but only ${arguments.length} present.`
      );
    }
    if (typeof _image !== "object" || _image === null || _image.nodeType !== 1) {
      throw new TypeError(
        "Failed to execute 'setDragImage' on 'DataTransfer': parameter 1 is not of type 'Element'."
      );
    }
  }
}

export class DataTransferItem {
  readonly kind: "file" | "string";
  readonly type: string;
  readonly #data: PlatformFile | string;

  constructor(data: PlatformFile | string, type?: string) {
    if (data instanceof NativeDOMFile || data instanceof globalThis.File) {
      this.kind = "file";
      this.type = data.type;
      this.#data = data;
      return;
    }
    this.kind = "string";
    this.type = normalizeDataTransferFormat(type ?? "");
    this.#data = String(data);
  }

  get _stringData(): string | null {
    return this.kind === "string" ? (this.#data as string) : null;
  }

  getAsFile(): PlatformFile | null {
    return this.kind === "file" ? (this.#data as PlatformFile) : null;
  }

  getAsString(callback: ((data: string) => void) | null): void {
    if (this.kind === "string" && typeof callback === "function") {
      callback(this.#data as string);
    }
  }

  /**
   * Chromium's file system entry for a dropped file or folder. Only a real drag from the
   * operating system carries one, so items made by script, as all of native-dom's are,
   * return null.
   */
  webkitGetAsEntry(): null {
    return null;
  }
}

export class DataTransferItemList extends Array<DataTransferItem> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  add(data: PlatformFile): DataTransferItem;
  add(data: string, type: string): DataTransferItem;
  add(data: PlatformFile | string, type?: string): DataTransferItem {
    if (data instanceof NativeDOMFile || data instanceof globalThis.File) {
      const item = new DataTransferItem(data);
      this.push(item);
      return item;
    }
    if (typeof type !== "string") {
      throw new TypeError(
        "Failed to execute 'add' on 'DataTransferItemList': parameter 1 is not of type 'File'."
      );
    }
    const normalizedType = normalizeDataTransferFormat(type);
    if (this.some((item) => item.kind === "string" && item.type === normalizedType)) {
      throw new DOMException(
        "Failed to execute 'add' on 'DataTransferItemList': an item with the same type already exists.",
        "NotSupportedError"
      );
    }
    const item = new DataTransferItem(String(data), normalizedType);
    this.push(item);
    return item;
  }

  item(index: number): DataTransferItem | null {
    const normalizedIndex = Number(index);
    if (!Number.isInteger(normalizedIndex) || normalizedIndex < 0) {
      return null;
    }
    return this[normalizedIndex] ?? null;
  }

  remove(index: number): void {
    const normalizedIndex = Number(index);
    if (
      Number.isInteger(normalizedIndex) &&
      normalizedIndex >= 0 &&
      normalizedIndex < this.length
    ) {
      this.splice(normalizedIndex, 1);
    }
  }

  clear(): void {
    this.length = 0;
  }
}

export class FileList extends Array<unknown> {
  item(index: number): unknown | null {
    return this[index] ?? null;
  }
}

function normalizeDataTransferFormat(format: string): string {
  const normalized = String(format).toLowerCase();
  if (normalized === "text") {
    return "text/plain";
  }
  if (normalized === "url") {
    return "text/uri-list";
  }
  return normalized;
}

const validDropEffects = new Set(["none", "copy", "link", "move"]);
const validEffectsAllowed = new Set([
  "none",
  "copy",
  "copyLink",
  "copyMove",
  "link",
  "linkMove",
  "move",
  "all",
  "uninitialized"
]);
