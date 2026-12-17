import type { Element } from "../index.js";
import {
  defineEventHandlerAttributes,
  dispatchAtWindowWithDocumentTarget,
  dispatchFromTask,
  EventTarget,
  eventTargetDispatchEvent,
  type Event,
  trustedEvent
} from "../events/event.js";
import { BeforeUnloadEvent, HashChangeEvent } from "../events/event-types.js";
import { Blob, File as NativeDOMFile } from "./file.js";
import { DOMException, navigationError } from "../errors.js";
import { assertIllegalConstructor, ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";
import { chromiumNavigator } from "../profile/chromium.js";
import { isFakeTimer } from "../window/host-timers.js";
import { setNavigatorBrand, type NavigatorProfile } from "../profile/navigator.js";

type PlatformFile = NativeDOMFile | InstanceType<typeof globalThis.File>;
type LocationEventTarget = EventTarget & {
  setTimeout?: (handler: () => void, timeout?: number) => unknown;
  /** Window: its document, which beforeunload's target is. */
  document?: EventTarget;
  /** Window: whether its browsing context is gone, as a removed iframe's window's is. */
  _isDetached?: () => boolean;
  /** Window: the origins of the windows its frame is nested in, innermost first. */
  _ancestorOrigins?: () => string[];
  /** Window: whether its document is its frame's initial about:blank document. */
  _hasInitialAboutBlank?: () => boolean;
  /** Window: a navigation to another document ends that state. */
  _endInitialAboutBlank?: () => void;
};

/**
 * Whether a frame's document at `href` takes its creator's origin rather than its URL's:
 * about:blank and about:srcdoc (HTML, "determining the origin"), and a blob: URL from the
 * host's registry. A blob: document has the origin of the document that created the URL;
 * Chromium's URL carries it (blob:http://...), but Node's (blob:nodedata:) and the fallback's
 * have an opaque origin and record no creator, so native-dom uses the frame's parent's.
 */
export function inheritsCreatorOrigin(href: string): boolean {
  return (
    href.startsWith("about:") ||
    href.startsWith("blob:nodedata:") ||
    href.startsWith("blob:native-dom:")
  );
}

/**
 * Whether a session history change at `href` replaces the current entry because the
 * document is its frame's initial about:blank one (HTML's "is initial about:blank"). Chromium
 * 158 replaces for fragment navigations and pushState() alike. native-dom keeps the document
 * on other navigations and only changes its URL, so Location's #navigate ends the state then
 * (`_endInitialAboutBlank`). The URL check is the cheap test first: pushState() and fragment
 * navigations can't take the document off about:blank.
 */
export function replacesInitialAboutBlank(
  target: LocationEventTarget | null,
  href: string
): boolean {
  return (
    target?._hasInitialAboutBlank !== undefined &&
    withoutFragment(href) === "about:blank" &&
    target._hasInitialAboutBlank()
  );
}

// Window timers participate in waitUntilComplete() and are cancelled on close().
// Standalone Location and History instances can also take a plain EventTarget. The task
// learns whether it was queued on a fake clock (one @sinonjs/fake-timers installed, as
// Vitest's and Jest's default fake timers are), for fireLocationEvent.
export function queueLocationTask(
  target: LocationEventTarget | null,
  task: (onFakeClock: boolean) => void
): void {
  const timers: Pick<LocationEventTarget, "setTimeout"> =
    typeof target?.setTimeout === "function" ? target : globalThis;
  const onFakeClock = isFakeTimer(timers.setTimeout);
  timers.setTimeout!(() => task(onFakeClock), 0);
}

/**
 * Fires a location task's event (popstate, hashchange) with a microtask checkpoint after
 * each listener (dispatchFromTask). A task on a fake clock runs inside the test's call that
 * advances it, with script on the stack, so its listeners run back to back as in a dispatch
 * from script. A clock that advances itself (shouldAdvanceTime) counts as fake too.
 */
export function fireLocationEvent(
  target: LocationEventTarget,
  event: Event,
  onFakeClock: boolean
): void {
  if (onFakeClock) {
    eventTargetDispatchEvent.call(target, event);
  } else {
    dispatchFromTask(target, event);
  }
}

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

/** The location's URL as is, without the Proxy's dispatch: for Document's URL and base URL. */
export let locationHref: (location: Location) => string;

/**
 * Gives `location` the session history its fragment navigations add to or replace
 * (History's constructor). `replace` is true for location.replace() and for a navigation
 * to the current URL.
 */
export let setLocationHistory: (
  location: Location,
  onFragmentNavigation: (url: string, replace: boolean) => void
) => void;

/**
 * Location's [[SetPrototypeOf]] and [[PreventExtensions]] (HTML, "The Location interface"):
 * the prototype can't change, and Object.preventExtensions() throws, as in Chromium. A Proxy
 * is the only way to give an object other internal methods. Its target holds Location's own
 * properties, and LocationImpl's constructor installs its private fields on the Proxy itself
 * (LocationProxy returns the Proxy to the derived class), so the members find them with
 * `this` being the Proxy. A Proxy is also no ordinary object, so a prototype chain through
 * `location` ends the cycle check of Object.setPrototypeOf, as Location's own
 * [[GetPrototypeOf]] does.
 * A read through the Proxy costs about 30 ns more than a plain getter (Node 22, 1e7 reads of
 * `href`: 302 ms against 9 ms), so internal reads use `locationHref` instead.
 */
const locationProxyHandler: ProxyHandler<object> = {
  setPrototypeOf(target, prototype) {
    return prototype === Reflect.getPrototypeOf(target);
  },
  preventExtensions() {
    return false;
  }
};

class LocationProxy {
  constructor() {
    return new Proxy(Object.create(Location.prototype) as object, locationProxyHandler);
  }
}

/**
 * The Location interface object. `new Location()` returns a LocationImpl, a Proxy whose
 * prototype is Location.prototype. LocationImpl's members are each instance's own properties
 * ([LegacyUnforgeable]), so Location and Location.prototype keep WebIDL's shape, with
 * Function.prototype and Object.prototype as their prototypes, which a Location that extended
 * LocationProxy wouldn't.
 */
export type Location = LocationImpl;
export const Location = class Location {
  constructor(href = "about:blank", eventTarget: LocationEventTarget | null = null) {
    return new LocationImpl(href, eventTarget);
  }
} as unknown as {
  new (href?: string, eventTarget?: LocationEventTarget | null): Location;
  readonly prototype: Location;
};

class LocationImpl extends LocationProxy {
  #href: string;
  #canonical: boolean;
  #parsedUrl: globalThis.URL | null = null;
  readonly #eventTarget: LocationEventTarget | null;
  /** Whether reload() is firing beforeunload, so a reload() from a listener does nothing. */
  #unloading = false;
  #onFragmentNavigation: ((url: string, replace: boolean) => void) | null = null;
  #ancestorOrigins: DOMStringList | null = null;
  #ancestorOriginsKey = "";

  static {
    setLocationHref = (location, href) => {
      location.#setResolvedHref(href);
    };
    navigateLocation = (location, url, context) => location.#navigate(url, context, false);
    locationHref = (location) => location.#href;
    setLocationHistory = (location, onFragmentNavigation) => {
      location.#onFragmentNavigation = onFragmentNavigation;
    };
  }

  constructor(href = "about:blank", eventTarget: LocationEventTarget | null = null) {
    super();
    Object.defineProperties(this, locationUnforgeables);
    this.#eventTarget = eventTarget;
    this.#href = "about:blank";
    this.#canonical = true;
    if (href !== "about:blank") {
      const fast = canonicalLocalhostRoot(href);
      if (fast !== null) {
        this.#href = fast;
      } else {
        this.#setResolvedHref(href);
      }
    }
  }

  get href(): string {
    return this.#href;
  }

  set href(value: string) {
    if (this.#detached()) return;
    const context = "Failed to set the 'href' property on 'Location'";
    this.#navigate(this.#parseUrl(value, context), context, false);
  }

  get origin(): string {
    if (this.#href === "about:blank") {
      return "null";
    }
    return hostUrlOrigin.call(this.#readUrl());
  }

  get protocol(): string {
    const href = this.#href;
    if (this.#canonical) {
      if (href.startsWith("http://")) {
        return "http:";
      }
      if (href.startsWith("https://")) {
        return "https:";
      }
      if (href === "about:blank") {
        return "about:";
      }
    }
    return hostUrlProtocol.call(this.#readUrl());
  }

  set protocol(value: string) {
    // The URL parser's scheme state with a state override: the value up to its first ":",
    // without tabs and newlines, must be a scheme, else SyntaxError. The URL setter would
    // ignore it instead.
    const protocol = String(value);
    const scheme = protocol.replace(/[\t\n\r]/g, "").split(":", 1)[0];
    if (!/^[a-z][a-z\d+.-]*$/i.test(scheme)) {
      throw new DOMException(
        `Failed to set the 'protocol' property on 'Location': '${protocol}' is an invalid protocol.`,
        "SyntaxError"
      );
    }
    // The HTML Standard's setter, as Chromium 158 does: a URL whose scheme isn't HTTP(S)
    // after the change (ftp:, file:, or a scheme the URL can't switch to) navigates nowhere.
    const url = this.#mutableUrl();
    hostUrlPartSetters.protocol.call(url, protocol);
    const result = hostUrlProtocol.call(url);
    if (result !== "http:" && result !== "https:") return;
    this.#navigate(
      hostUrlHref.call(url),
      "Failed to set the 'protocol' property on 'Location'",
      false
    );
  }

  get host(): string {
    if (this.#href === "about:blank") {
      return "";
    }
    return hostUrlHost.call(this.#readUrl());
  }

  set host(value: string) {
    this.#setPart("host", value);
  }

  get hostname(): string {
    if (this.#href === "about:blank") {
      return "";
    }
    return hostUrlHostname.call(this.#readUrl());
  }

  set hostname(value: string) {
    this.#setPart("hostname", value);
  }

  get port(): string {
    if (this.#href === "about:blank") {
      return "";
    }
    return hostUrlPort.call(this.#readUrl());
  }

  set port(value: string) {
    this.#setPart("port", value);
  }

  get pathname(): string {
    if (this.#href === "about:blank") {
      return "blank";
    }
    return hostUrlPathname.call(this.#readUrl());
  }

  set pathname(value: string) {
    this.#setPart("pathname", value);
  }

  get search(): string {
    if (this.#href === "about:blank") {
      return "";
    }
    return hostUrlSearch.call(this.#readUrl());
  }

  set search(value: string) {
    this.#setPart("search", value);
  }

  get hash(): string {
    if (this.#href === "about:blank") {
      return "";
    }
    return hostUrlHash.call(this.#readUrl());
  }

  set hash(value: string) {
    // Chromium's hash setter treats absent and empty fragments as equal.
    // assign("#") and history traversal still distinguish the two URLs.
    const hash = String(value);
    if (this.#detached() || ((hash === "" || hash === "#") && this.hash === "")) return;
    const oldURL = this.#href;
    const url = this.#mutableUrl();
    hostUrlSetHash.call(url, hash || "#");
    this.#href = hostUrlHref.call(url);
    this.#canonical = true;
    this.#parsedUrl = url;
    if (this.#href !== oldURL) {
      this.#onFragmentNavigation?.(
        this.#href,
        replacesInitialAboutBlank(this.#eventTarget, oldURL)
      );
      queueHashChange(this.#eventTarget, oldURL, this.#href);
    }
  }

  /**
   * The ancestor origins of the window's frame, innermost first, as a DOMStringList: empty for
   * a top-level window and for a window whose frame was removed. The same object while the
   * origins stay the same, as in Chromium (Location::ancestorOrigins keeps its list).
   */
  get ancestorOrigins(): DOMStringList {
    const target = this.#eventTarget;
    const origins = target === null || this.#detached() ? [] : (target._ancestorOrigins?.() ?? []);
    const key = origins.join("\n");
    if (this.#ancestorOrigins === null || key !== this.#ancestorOriginsKey) {
      this.#ancestorOrigins = createDOMStringList(origins);
      this.#ancestorOriginsKey = key;
    }
    return this.#ancestorOrigins;
  }

  assign(value: string): void {
    if (this.#detached()) return;
    const context = "Failed to execute 'assign' on 'Location'";
    this.#navigate(this.#parseUrl(value, context), context, false);
  }

  replace(value: string): void {
    if (this.#detached()) return;
    const context = "Failed to execute 'replace' on 'Location'";
    this.#navigate(this.#parseUrl(value, context), context, true);
  }

  /**
   * Reloading loads the document again, which native-dom can't do. It fires beforeunload at
   * the window first, as Chromium 158 does before reload() returns, so a test can see the
   * reload, then throws NotSupportedError whether or not a listener canceled the event:
   * headless Chromium accepts the confirmation prompt a canceled event asks for and reloads.
   * A reload() from a beforeunload listener does nothing, as in Chromium. A window without a
   * browsing context does nothing either (Location::reload). See docs/design/environments.md.
   */
  reload(): void {
    if (this.#detached() || this.#unloading) return;
    const target = this.#eventTarget;
    if (target !== null) {
      this.#unloading = true;
      try {
        // BeforeUnloadEvent's returnValue is a string, so TypeScript doesn't take it as an Event.
        const event = trustedEvent(
          new BeforeUnloadEvent("beforeunload", { cancelable: true }) as unknown as Event
        );
        dispatchAtWindowWithDocumentTarget(target, event, target.document ?? target);
      } finally {
        this.#unloading = false;
      }
    }
    throw navigationError("Failed to execute 'reload' on 'Location'", this.#href, "reload");
  }

  /**
   * Whether the window's browsing context is gone (a removed iframe's window): Location's
   * setters and methods then do nothing, and its getters keep reading the document's URL,
   * as in Chromium (Location::SetLocation returns when !IsAttached()).
   */
  #detached(): boolean {
    const target = this.#eventTarget;
    return target !== null && target._isDetached !== undefined && target._isDetached();
  }

  /**
   * The HTML Standard's "navigate" for script, without the load: a URL equal to the current
   * one but for a fragment it has is a fragment navigation, which fires hashchange; any other
   * URL would load another document in a browser, and here only becomes the URL, keeping
   * the document (happy-dom's Window does the same). A `javascript:` URL runs script
   * instead, which native-dom doesn't do.
   */
  #navigate(url: string, context: string, replace: boolean): void {
    if (this.#detached()) return;
    if (url.slice(0, 11).toLowerCase() === "javascript:") {
      throw navigationError(context, url, "javascript");
    }
    const oldURL = this.#href;
    this.#href = url;
    this.#canonical = false;
    this.#parsedUrl = null;
    if (url.includes("#") && withoutFragment(oldURL) === withoutFragment(url)) {
      // A fragment navigation adds a session history entry, or replaces the current one for
      // replace() and in the initial about:blank document, with null state. Chromium 158
      // leaves the entry and its state alone for the URL the document already has, where
      // the HTML Standard would replace it.
      if (url === oldURL) return;
      this.#onFragmentNavigation?.(
        url,
        replace || replacesInitialAboutBlank(this.#eventTarget, oldURL)
      );
      queueHashChange(this.#eventTarget, oldURL, url);
    } else {
      // Any other navigation loads a new document, even to about:blank, which ends the
      // initial about:blank one, as in Chromium 158.
      this.#eventTarget?._endInitialAboutBlank?.();
    }
  }

  // [LegacyUnforgeable] stringifier: `#href in this` is the brand check, so toString() of
  // another object throws TypeError ("Illegal invocation" in Chromium).
  toString(): string {
    if (!(#href in this)) {
      throw new TypeError("Illegal invocation");
    }
    return this.#href;
  }

  /** A URL part's setter: navigates to the URL with that part replaced. */
  #setPart(
    part: "protocol" | "host" | "hostname" | "port" | "pathname" | "search",
    value: string
  ): void {
    const url = this.#mutableUrl();
    hostUrlPartSetters[part].call(url, String(value));
    this.#navigate(
      hostUrlHref.call(url),
      `Failed to set the '${part}' property on 'Location'`,
      false
    );
  }

  #readUrl(): globalThis.URL {
    let parsed = this.#parsedUrl;
    if (parsed === null) {
      parsed = this.#mutableUrl();
      this.#parsedUrl = parsed;
    }
    return parsed;
  }

  #mutableUrl(): globalThis.URL {
    try {
      return new HostURL(this.#href);
    } catch {
      return new HostURL(this.#href, locationFallbackBase(this.#href));
    }
  }

  #setResolvedHref(value: string): void {
    const next = String(value);
    const fast = canonicalLocalhostRoot(next);
    if (fast !== null) {
      this.#href = fast;
      this.#canonical = true;
      this.#parsedUrl = null;
      return;
    }
    try {
      const parsed = new HostURL(next, locationFallbackBase(this.#href));
      this.#href = hostUrlHref.call(parsed);
      this.#canonical = true;
      this.#parsedUrl = parsed;
    } catch {
      this.#href = next;
      this.#canonical = false;
      this.#parsedUrl = null;
    }
  }

  /**
   * `value` parsed against the location's URL: a URL that doesn't parse throws SyntaxError,
   * with Chromium's message (Location::SetLocation).
   */
  #parseUrl(value: string, context: string): string {
    const next = String(value);
    try {
      return hostUrlHref.call(new HostURL(next, locationFallbackBase(this.#href)));
    } catch {
      throw new DOMException(`${context}: '${next}' is not a valid URL.`, "SyntaxError");
    }
  }
}

/**
 * DOMStringList (HTML, "The DOMStringList interface"), which only location.ancestorOrigins
 * returns: a read-only list with its strings at their indices.
 */
export class DOMStringList {
  declare [Symbol.iterator]: () => ArrayIterator<string>;
  readonly #strings: readonly string[];

  constructor(key?: symbol, strings: readonly string[] = []) {
    assertIllegalConstructor(key);
    this.#strings = strings;
    for (let index = 0; index < strings.length; index++) {
      Object.defineProperty(this, index, {
        configurable: true,
        enumerable: true,
        writable: false,
        value: strings[index]
      });
    }
  }

  get length(): number {
    return this.#strings.length;
  }

  item(index: number): string | null {
    return this.#strings[Number(index) >>> 0] ?? null;
  }

  contains(string: string): boolean {
    return this.#strings.includes(String(string));
  }
}

function createDOMStringList(strings: readonly string[]): DOMStringList {
  return new DOMStringList(ILLEGAL_CONSTRUCTOR_SYMBOL, Object.freeze(strings.slice()));
}

/**
 * The URL that pushState() or replaceState() gives the new entry: `url` parsed against the
 * document's base URL, or the document's URL when `url` is empty. Throws a SecurityError
 * when the document, whose origin `documentOrigin` returns, can't have its URL rewritten
 * to it, with Chromium's message (Blink's History::StateObjectAdded).
 */
export function historyStateUrl(
  location: Location,
  url: string,
  baseUrl: string,
  documentOrigin: () => string,
  method: "pushState" | "replaceState"
): string {
  const documentUrl = locationHref(location);
  if (url === "") {
    return documentUrl;
  }
  let documentParsed: globalThis.URL | null = null;
  try {
    documentParsed = new HostURL(documentUrl);
  } catch {
    // Location keeps a URL it couldn't parse as is. A browser has no such document, so
    // resolve against Location's fallback base and allow any URL, as before.
  }
  let target: globalThis.URL | null = null;
  try {
    target = new HostURL(
      url,
      documentParsed === null ? locationFallbackBase(documentUrl) : baseUrl
    );
  } catch {
    // Not a URL: throws below.
  }
  if (
    target !== null &&
    (documentParsed === null || canRewriteUrl(documentParsed, documentOrigin(), target))
  ) {
    return hostUrlHref.call(target);
  }
  // Chromium shows the URL it failed to parse as its partial result, which is empty for
  // a relative URL ('/x' on about:blank).
  const shown =
    target !== null ? hostUrlHref.call(target) : /^[a-z][a-z\d+.-]*:/i.test(url) ? url : "";
  throw new DOMException(
    `Failed to execute '${method}' on 'History': A history state object with URL '${elideUrl(shown)}' cannot be created in a document with origin '${documentOrigin()}' and URL '${elideUrl(documentUrl)}'.`,
    "SecurityError"
  );
}

/**
 * The HTML Standard's "can have its URL rewritten", as Chromium 158 implements it (Blink's
 * CanChangeToUrlForHistoryApi in history_util.cc). Chromium relaxes the standard twice: an
 * opaque-origin document (about:blank, data:, a sandboxed document) may also change its
 * query, and a document at another standard scheme (ftp:, ws:, wss:) may also change its
 * path and query.
 */
function canRewriteUrl(
  documentUrl: globalThis.URL,
  origin: string,
  target: globalThis.URL
): boolean {
  if (
    target.protocol !== documentUrl.protocol ||
    target.username !== documentUrl.username ||
    target.password !== documentUrl.password ||
    target.hostname !== documentUrl.hostname ||
    target.port !== documentUrl.port
  ) {
    return false;
  }
  const scheme = target.protocol;
  if (scheme === "http:" || scheme === "https:") {
    return true;
  }
  const samePath = target.pathname === documentUrl.pathname;
  if (scheme === "file:" && !samePath) {
    return false;
  }
  if (origin === "null") {
    return samePath;
  }
  if (scheme === "ftp:" || scheme === "ws:" || scheme === "wss:") {
    return true;
  }
  return samePath && target.search === documentUrl.search;
}

/** Blink's KURL::ElidedString: a URL over 1,024 characters keeps its first 511 and last 510. */
function elideUrl(url: string): string {
  return url.length <= 1024 ? url : url.slice(0, 511) + "..." + url.slice(-510);
}

// resetWindow preserves application timers, but a queued hashchange belongs
// to the previous file. Only reused windows need a reset counter.
let hashChangeResets: WeakMap<EventTarget, number> | undefined;

export function invalidateHashChanges(target: EventTarget): void {
  hashChangeResets ??= new WeakMap();
  hashChangeResets.set(target, (hashChangeResets.get(target) ?? 0) + 1);
}

export function queueHashChange(
  target: LocationEventTarget | null,
  oldURL: string,
  newURL: string
): void {
  if (!target || oldURL === newURL || withoutFragment(oldURL) !== withoutFragment(newURL)) {
    return;
  }
  const resets = hashChangeResets?.get(target);
  queueLocationTask(target, (onFakeClock) => {
    // A frame removed since doesn't fire it, as in Chromium 158.
    if (hashChangeResets?.get(target) !== resets || target._isDetached?.() === true) return;
    fireLocationEvent(
      target,
      trustedEvent(new HashChangeEvent("hashchange", { oldURL, newURL })),
      onFakeClock
    );
  });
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
  "ancestorOrigins",
  "assign",
  "replace",
  "reload",
  "toString"
] as const) {
  const descriptor = Object.getOwnPropertyDescriptor(LocationImpl.prototype, key)!;
  locationUnforgeables[key as string] =
    "value" in descriptor
      ? { value: descriptor.value, writable: false, enumerable: true, configurable: false }
      : { get: descriptor.get, set: descriptor.set, enumerable: true, configurable: false };
}

let objectUrlCounter = 0;
// Captured before an environment installs this class as the global URL;
// reading globalThis.URL later would find this class and recurse.
const HostURL = globalThis.URL;
// Captured native URL accessors keep Location's cached #parsedUrl from escaping through
// a monkey-patched URL.prototype getter or setter.
const hostUrlHref = Object.getOwnPropertyDescriptor(HostURL.prototype, "href")!.get as (
  this: globalThis.URL
) => string;
const hostUrlOrigin = Object.getOwnPropertyDescriptor(HostURL.prototype, "origin")!.get as (
  this: globalThis.URL
) => string;
const hostUrlProtocol = Object.getOwnPropertyDescriptor(HostURL.prototype, "protocol")!.get as (
  this: globalThis.URL
) => string;
const hostUrlHost = Object.getOwnPropertyDescriptor(HostURL.prototype, "host")!.get as (
  this: globalThis.URL
) => string;
const hostUrlHostname = Object.getOwnPropertyDescriptor(HostURL.prototype, "hostname")!.get as (
  this: globalThis.URL
) => string;
const hostUrlPort = Object.getOwnPropertyDescriptor(HostURL.prototype, "port")!.get as (
  this: globalThis.URL
) => string;
const hostUrlPathname = Object.getOwnPropertyDescriptor(HostURL.prototype, "pathname")!.get as (
  this: globalThis.URL
) => string;
const hostUrlSearch = Object.getOwnPropertyDescriptor(HostURL.prototype, "search")!.get as (
  this: globalThis.URL
) => string;
const hostUrlHash = Object.getOwnPropertyDescriptor(HostURL.prototype, "hash")!.get as (
  this: globalThis.URL
) => string;
const hostUrlSetHash = Object.getOwnPropertyDescriptor(HostURL.prototype, "hash")!.set as (
  this: globalThis.URL,
  value: string
) => void;
const hostUrlPartSetters: Record<
  "protocol" | "host" | "hostname" | "port" | "pathname" | "search",
  (this: globalThis.URL, value: string) => void
> = {
  protocol: Object.getOwnPropertyDescriptor(HostURL.prototype, "protocol")!.set as (
    this: globalThis.URL,
    value: string
  ) => void,
  host: Object.getOwnPropertyDescriptor(HostURL.prototype, "host")!.set as (
    this: globalThis.URL,
    value: string
  ) => void,
  hostname: Object.getOwnPropertyDescriptor(HostURL.prototype, "hostname")!.set as (
    this: globalThis.URL,
    value: string
  ) => void,
  port: Object.getOwnPropertyDescriptor(HostURL.prototype, "port")!.set as (
    this: globalThis.URL,
    value: string
  ) => void,
  pathname: Object.getOwnPropertyDescriptor(HostURL.prototype, "pathname")!.set as (
    this: globalThis.URL,
    value: string
  ) => void,
  search: Object.getOwnPropertyDescriptor(HostURL.prototype, "search")!.set as (
    this: globalThis.URL,
    value: string
  ) => void
};

// Outside Vitest realm mode, reuse Node's own URL directly when it provides
// createObjectURL and revokeObjectURL (matching URLSearchParams, Blob, Headers, and
// other shared host classes; Jest restores patches on teardown, and Vitest isolates
// workers per file in default mode). Window.URL === globalThis.URL lets
// populateWindowGlobals leave globalThis.URL as a fast native data property,
// avoiding both global getter dispatch and JS subclass Reflect.construct overhead
// on every `new URL(...)` (Vitest's module runner calls it on every import).
// Realm mode keeps a per-realm subclass so TypeError and static/prototype
// mutations stay isolated between files in a shared worker.
const inRealm = Symbol.for("native-dom.realm") in globalThis;

function createFallbackURL(): typeof globalThis.URL {
  return class URL extends HostURL {
    constructor(url: string | globalThis.URL, base?: string | globalThis.URL) {
      try {
        super(url, base);
      } catch {
        throw new TypeError("Invalid URL");
      }
    }

    static override createObjectURL(object: Blob): string {
      const createObjectURL = HostURL.createObjectURL;
      if (typeof createObjectURL === "function") {
        return createObjectURL.call(HostURL, object);
      }
      const random =
        typeof globalThis.crypto?.randomUUID === "function"
          ? globalThis.crypto.randomUUID()
          : String(++objectUrlCounter);
      return `blob:native-dom:${random}`;
    }

    static override revokeObjectURL(url: string): void {
      const revokeObjectURL = HostURL.revokeObjectURL;
      // String() runs either way; the fallback's URLs hold nothing to revoke.
      const href = String(url);
      if (typeof revokeObjectURL === "function") {
        revokeObjectURL.call(HostURL, href);
      }
    }
  } as unknown as typeof globalThis.URL;
}

export type URL = globalThis.URL;
export const URL: typeof globalThis.URL =
  !inRealm &&
  typeof HostURL.createObjectURL === "function" &&
  typeof HostURL.revokeObjectURL === "function"
    ? HostURL
    : createFallbackURL();

/**
 * Canonicalizes `"http(s)://localhost"` and `"http(s)://localhost:<port>"` (with or without
 * trailing `"/"`, non-default port) without invoking `new URL()`, or returns null otherwise.
 */
function canonicalLocalhostRoot(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  if (value === "http://localhost" || value === "http://localhost/") {
    return "http://localhost/";
  }
  if (value === "https://localhost" || value === "https://localhost/") {
    return "https://localhost/";
  }
  let portStart = 0;
  let defaultPort = 0;
  if (value.startsWith("http://localhost:")) {
    portStart = 17;
    defaultPort = 80;
  } else if (value.startsWith("https://localhost:")) {
    portStart = 18;
    defaultPort = 443;
  } else {
    return null;
  }
  const hasSlash = value.charCodeAt(value.length - 1) === 47; /* '/' */
  const portEnd = hasSlash ? value.length - 1 : value.length;
  const digits = portEnd - portStart;
  if (digits < 1 || digits > 5 || value.charCodeAt(portStart) === 48 /* '0' */) {
    return null;
  }
  let port = 0;
  for (let i = portStart; i < portEnd; i++) {
    const code = value.charCodeAt(i);
    if (code < 48 || code > 57) {
      return null;
    }
    port = port * 10 + (code - 48);
  }
  if (port <= 0 || port > 65535 || port === defaultPort) {
    return null;
  }
  return hasSlash ? value : `${value}/`;
}

function locationFallbackBase(href: string): string {
  if (href === "about:blank") {
    return "http://localhost/";
  }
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

/**
 * The window's own clipboard, which the user's copy, cut and paste use even when script
 * replaces navigator.clipboard (it stands for the system clipboard). Undefined for anything
 * but a Navigator, as when script replaces window.navigator.
 */
export let navigatorClipboard: (navigator: Navigator) => Clipboard;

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

// The process's navigator profile (docs/design/browser-profiles.md): Chromium's until a
// window installs another. The profile is fixed per process (profile/browser.ts), so it is
// installed once, and Navigator's members read it without a branch per call.
let navigatorProfile: NavigatorProfile = chromiumNavigator;

/** Installs the profile's navigator values and its own Navigator.prototype members. */
export function installNavigatorProfile(profile: NavigatorProfile): void {
  if (profile === navigatorProfile) {
    return;
  }
  for (const name of Object.keys(navigatorProfile.members)) {
    delete (Navigator.prototype as unknown as Record<string, unknown>)[name];
  }
  Object.defineProperties(Navigator.prototype, profile.members);
  navigatorProfile = profile;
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
  declare [Symbol.iterator]: () => ArrayIterator<MimeType>;
  readonly length: number;

  constructor(mimeTypes: MimeType[] = []) {
    defineCollectionItems(this, mimeTypes, "type");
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
  declare [Symbol.iterator]: () => ArrayIterator<MimeType>;
  readonly description: string;
  readonly filename: string;
  readonly length: number;
  readonly name: string;

  constructor(mimeTypes: MimeType[] = [], description = "", filename = "", name = "") {
    this.description = description;
    this.filename = filename;
    this.name = name;
    defineCollectionItems(this, mimeTypes, "type");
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
  declare [Symbol.iterator]: () => ArrayIterator<Plugin>;
  readonly length: number;

  constructor(plugins: Plugin[] = []) {
    defineCollectionItems(this, plugins, "name");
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

/**
 * Defines a MimeTypeArray's, Plugin's or PluginArray's items: each at its index
 * (enumerable) and, when its `key` property is non-empty, under that name (not enumerable).
 */
function defineCollectionItems<T, K extends keyof T>(
  collection: object,
  items: readonly T[],
  key: K
): void {
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    Object.defineProperty(collection, index, {
      configurable: true,
      enumerable: true,
      value: item
    });
    if (item[key]) {
      Object.defineProperty(collection, item[key] as PropertyKey, {
        configurable: true,
        enumerable: false,
        value: item
      });
    }
  }
}

// Interfaces with an indexed getter and a length iterate with Array's values() (WebIDL).
for (const collection of [DOMStringList, MimeTypeArray, Plugin, PluginArray]) {
  Object.defineProperty(collection.prototype, Symbol.iterator, {
    configurable: true,
    writable: true,
    value: Array.prototype.values
  });
}

interface NavigatorState {
  readonly userAgent: string;
  readonly permissions: Permissions;
  readonly clipboard: Clipboard;
  readonly mimeTypes: MimeTypeArray;
  readonly plugins: PluginArray;
}

// The state behind a navigator's prototype accessors (Navigator's static block sets it).
// oxlint-disable-next-line prefer-const
let navigatorState: (navigator: Navigator) => NavigatorState;

/**
 * Every Navigator attribute is an accessor on Navigator.prototype, as in Chromium: a
 * navigator has no own properties, so `{ ...navigator }` is empty. A test that defines an
 * own property (Object.defineProperty(navigator, "userAgent", ...)) still overrides it.
 */
export class Navigator {
  declare readonly appCodeName: string;
  declare readonly appName: string;
  declare readonly appVersion: string;
  declare readonly userAgent: string;
  declare readonly cookieEnabled: boolean;
  declare readonly credentials: null;
  declare readonly doNotTrack: string;
  declare readonly geolocation: null;
  declare readonly hardwareConcurrency: number;
  declare readonly language: string;
  declare readonly languages: readonly string[];
  declare readonly locks: null;
  declare readonly maxTouchPoints: number;
  declare readonly mimeTypes: MimeTypeArray;
  declare readonly onLine: boolean;
  declare readonly permissions: Permissions;
  declare readonly clipboard: Clipboard;
  declare readonly platform: string;
  declare readonly plugins: PluginArray;
  declare readonly product: string;
  declare readonly productSub: string;
  declare readonly vendor: string;
  declare readonly vendorSub: string;
  declare readonly webdriver: boolean;
  readonly #state: NavigatorState;
  readonly #sendBeacon: (url: string, data?: BodyInit | null) => boolean;

  constructor(
    init: { userAgent?: string; sendBeacon?: (url: string, data?: BodyInit | null) => boolean } = {}
  ) {
    const permissions = new Permissions();
    const clipboard = new Clipboard(permissions);
    this.#state = {
      userAgent: init.userAgent ?? navigatorProfile.userAgent,
      permissions,
      clipboard,
      mimeTypes: new MimeTypeArray(),
      plugins: new PluginArray()
    };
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

  static {
    navigatorState = (navigator) => navigator.#state;
    setNavigatorBrand((value) => #state in Object(value));
    navigatorClipboard = (navigator) =>
      (#state in Object(navigator) ? navigator.#state.clipboard : undefined) as Clipboard;
  }
}

function navigatorOwnValue<T>(navigator: Navigator, name: keyof Navigator, fallback: T): T {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, name);
  return (descriptor?.value as T | undefined) ?? fallback;
}

/**
 * A Navigator attribute's accessors. The getter returns the navigator's own value for
 * `name` when it has one, else `fallback(navigator)`, which it computes first either way;
 * a null `fallback` makes an attribute that is always null.
 *
 * The setter is a leniency (docs/migration.md, "Assigning navigator properties"): assigning
 * an attribute gives the navigator an own data property with the value, which the getter
 * returns, where Chromium throws in strict code. Until then the navigator has no own
 * properties.
 */
function navigatorAttribute(
  name: keyof Navigator,
  fallback: ((navigator: Navigator) => unknown) | null
): PropertyDescriptor {
  return {
    configurable: true,
    ...(fallback === null
      ? {
          get(): null {
            return null;
          }
        }
      : {
          get(this: Navigator): unknown {
            return navigatorOwnValue(this, name, fallback(this));
          }
        }),
    set(this: Navigator, value: unknown) {
      Object.defineProperty(this, name, {
        configurable: true,
        enumerable: true,
        writable: true,
        value
      });
    }
  };
}

Object.defineProperties(Navigator.prototype, {
  appCodeName: navigatorAttribute("appCodeName", () => "Mozilla"),
  appName: navigatorAttribute("appName", () => "Netscape"),
  appVersion: navigatorAttribute("appVersion", (navigator) =>
    navigatorProfile.appVersion(navigator.userAgent)
  ),
  clipboard: navigatorAttribute("clipboard", (navigator) => navigatorState(navigator).clipboard),
  cookieEnabled: navigatorAttribute("cookieEnabled", () => true),
  credentials: navigatorAttribute("credentials", null),
  doNotTrack: navigatorAttribute("doNotTrack", () => "unspecified"),
  geolocation: navigatorAttribute("geolocation", null),
  hardwareConcurrency: navigatorAttribute("hardwareConcurrency", () => 8),
  language: navigatorAttribute("language", () => "en-US"),
  // A new array per read.
  languages: navigatorAttribute("languages", () => ["en-US", "en"]),
  locks: navigatorAttribute("locks", null),
  maxTouchPoints: navigatorAttribute("maxTouchPoints", () => 0),
  mimeTypes: navigatorAttribute("mimeTypes", (navigator) => navigatorState(navigator).mimeTypes),
  onLine: navigatorAttribute("onLine", () => true),
  permissions: navigatorAttribute(
    "permissions",
    (navigator) => navigatorState(navigator).permissions
  ),
  platform: navigatorAttribute("platform", (navigator) =>
    navigatorProfile.platform(navigator.userAgent)
  ),
  plugins: navigatorAttribute("plugins", (navigator) => navigatorState(navigator).plugins),
  product: navigatorAttribute("product", () => "Gecko"),
  productSub: navigatorAttribute("productSub", () => navigatorProfile.productSub),
  toString: {
    configurable: true,
    value(): string {
      return "[object Navigator]";
    }
  },
  userAgent: navigatorAttribute("userAgent", (navigator) => navigatorState(navigator).userAgent),
  vendor: navigatorAttribute("vendor", () => navigatorProfile.vendor),
  vendorSub: navigatorAttribute("vendorSub", () => ""),
  webdriver: navigatorAttribute("webdriver", () => true)
});
// The starting profile's own members; installNavigatorProfile swaps them.
Object.defineProperties(Navigator.prototype, navigatorProfile.members);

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
  // The accessor is the shared event handler one (defineEventHandlerAttributes below).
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

defineEventHandlerAttributes(ScreenOrientation.prototype, ["change"]);

// The attributes are accessors on the prototype, as WebIDL attributes are, so
// `jest.spyOn(screen, "width", "get")` finds a getter to replace.
export class Screen extends EventTarget {
  readonly #width: number;
  readonly #height: number;
  // Made on first read.
  #orientation: ScreenOrientation | undefined;
  onchange: ((event: Event) => void) | null = null;

  constructor(width = 1024, height = 768) {
    super();
    this.#width = width;
    this.#height = height;
  }

  get width(): number {
    return this.#width;
  }

  get height(): number {
    return this.#height;
  }

  get availWidth(): number {
    return this.#width;
  }

  get availHeight(): number {
    return this.#height;
  }

  get colorDepth(): number {
    return 24;
  }

  get pixelDepth(): number {
    return 24;
  }

  get orientation(): ScreenOrientation {
    return (this.#orientation ??= new ScreenOrientation(ILLEGAL_CONSTRUCTOR_SYMBOL));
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
    const files = this.items.map((item) => item.getAsFile()).filter(isPlatformFile);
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
    // Without a format, every string item goes.
    const normalized = format === undefined ? undefined : normalizeDataTransferFormat(format);
    for (let index = this.items.length - 1; index >= 0; index -= 1) {
      const item = this.items[index];
      if (item.kind === "string" && (normalized === undefined || item.type === normalized)) {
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
    if (isPlatformFile(data)) {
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
    if (isPlatformFile(data)) {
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

/** Whether `value` is a File: the window's or Node's (file.ts), or the global File's. */
function isPlatformFile(value: unknown): value is PlatformFile {
  return value instanceof NativeDOMFile || value instanceof globalThis.File;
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
