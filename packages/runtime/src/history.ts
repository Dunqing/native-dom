import { type EventTarget, trustedEvent } from "./events/event.js";
import { PopStateEvent } from "./events/event-types.js";
import { DOMException } from "./errors.js";
import {
  fireLocationEvent,
  historyStateUrl,
  Location,
  locationHref,
  queueHashChange,
  queueLocationTask,
  replacesInitialAboutBlank,
  setLocationHistory,
  setLocationHref,
  URL
} from "./platform/platform.js";

interface HistoryEntry {
  state: unknown;
  url: string;
}

/** Makes `history` the session history of its Location's fragment navigations. */
export let bindLocationHistory: (history: History) => void;

/** The window a History belongs to (window.ts), or a plain EventTarget. */
type HistoryEventTarget = EventTarget & {
  /** Whether the window's browsing context is gone, as a removed iframe's window's is. */
  _isDetached?: () => boolean;
  /** The document's origin, which an about:blank frame inherits from its parent. */
  readonly origin?: string;
  /** Whether its document is its frame's initial about:blank document. */
  _hasInitialAboutBlank?: () => boolean;
};

export class History {
  #index = 0;
  #length = 1;
  #pendingIndex: number | null = null;
  #scrollRestoration: "auto" | "manual" = "auto";
  readonly #location: Location;
  readonly #eventTarget: HistoryEventTarget | null;
  /** The document's base URL, which pushState() and replaceState() parse a URL against. */
  readonly #baseUrl: (() => string) | null;
  #entries: HistoryEntry[];

  constructor(
    location: Location,
    eventTarget: HistoryEventTarget | null = null,
    baseUrl: (() => string) | null = null
  ) {
    this.#location = location;
    this.#eventTarget = eventTarget;
    this.#baseUrl = baseUrl;
    this.#entries = [{ state: null, url: locationHref(location) }];
  }

  static {
    // Window's constructor, not History's: `new History(location)` from script would
    // otherwise take the window's fragment navigations away from window.history.
    bindLocationHistory = (history) => {
      setLocationHistory(history.#location, (url, replace) =>
        history.#navigateToFragment(url, replace)
      );
    };
  }

  /** Drops every entry and starts over at the location's current URL (window-reset.ts). */
  _reset(): void {
    this.#entries = [{ state: null, url: locationHref(this.#location) }];
    this.#index = 0;
    this.#length = 1;
    this.#pendingIndex = null;
    this.#scrollRestoration = "auto";
  }

  get length(): number {
    this.#checkFullyActive("Failed to read the 'length' property from 'History'");
    return this.#length;
  }

  get state(): unknown {
    this.#checkFullyActive("Failed to read the 'state' property from 'History'");
    return this.#entries[this.#index]?.state ?? null;
  }

  get scrollRestoration(): "auto" | "manual" {
    this.#checkFullyActive("Failed to read the 'scrollRestoration' property from 'History'");
    return this.#scrollRestoration;
  }

  set scrollRestoration(value: string) {
    this.#checkFullyActive("Failed to set the 'scrollRestoration' property on 'History'");
    if (value === "auto" || value === "manual") {
      this.#scrollRestoration = value;
    }
  }

  pushState(data: unknown, _unused: string, url?: string | URL | null): void {
    this.#checkFullyActive("Failed to execute 'pushState' on 'History'");
    // Chromium 158 replaces the initial about:blank document's entry instead.
    if (replacesInitialAboutBlank(this.#eventTarget, locationHref(this.#location))) {
      const nextUrl = this.#applyUrl(url, "pushState");
      this.#entries[this.#index] = { state: data, url: nextUrl };
      return;
    }
    const nextUrl = this.#applyUrl(url, "pushState");
    // A push starts a new sequence of requests. Already queued traversals
    // still run if their entries survive the splice.
    this.#pendingIndex = null;
    this.#entries.splice(this.#index + 1);
    this.#length = this.#entries.push({ state: data, url: nextUrl });
    this.#index = this.#length - 1;
  }

  replaceState(data: unknown, _unused: string, url?: string | URL | null): void {
    this.#checkFullyActive("Failed to execute 'replaceState' on 'History'");
    const nextUrl = this.#applyUrl(url, "replaceState");
    this.#entries[this.#index] = { state: data, url: nextUrl };
  }

  back(): void {
    this.#checkFullyActive("Failed to execute 'back' on 'History'");
    this.#traverse(-1);
  }

  forward(): void {
    this.#checkFullyActive("Failed to execute 'forward' on 'History'");
    this.#traverse(1);
  }

  go(delta = 0): void {
    this.#checkFullyActive("Failed to execute 'go' on 'History'");
    this.#traverse(delta);
  }

  /**
   * A fragment navigation's entry (Location's #navigate and hash setter): a new entry after
   * the current one, which drops the entries forward of it, or for `replace` the current
   * entry with the new URL. Its state is null either way (HTML, "navigate to a fragment").
   */
  #navigateToFragment(url: string, replace: boolean): void {
    if (replace) {
      this.#entries[this.#index] = { state: null, url };
      return;
    }
    this.#pendingIndex = null;
    this.#entries.splice(this.#index + 1);
    this.#length = this.#entries.push({ state: null, url });
    this.#index = this.#length - 1;
  }

  /**
   * Every History member throws SecurityError when the window's document isn't fully
   * active, as a removed iframe's isn't, with Chromium's message (Blink's History throws
   * when it has no window).
   */
  #checkFullyActive(context: string): void {
    const target = this.#eventTarget;
    if (target !== null && target._isDetached !== undefined && target._isDetached()) {
      throw new DOMException(
        `${context}: May not use a History object associated with a Document that is not fully active`,
        "SecurityError"
      );
    }
  }

  #traverse(delta: number): void {
    // Web IDL long. Zero requests a reload, which isn't a same-document traversal.
    const offset = delta | 0;
    if (offset === 0) {
      return;
    }
    // Chromium checks the delta against the active entry first. Only a valid
    // request can continue a sequence of traversals from a pending destination.
    const requestedIndex = this.#index + offset;
    if (requestedIndex < 0 || requestedIndex >= this.#length) return;
    const nextIndex = (this.#pendingIndex ?? this.#index) + offset;
    const entries = this.#entries;
    const entry = entries[nextIndex];
    if (!entry || nextIndex === this.#index) {
      return;
    }
    this.#pendingIndex = nextIndex;
    // Chromium reports the length at the time of the request. A later push
    // stays in the history and becomes visible again on the next traversal.
    const length = entries.length;
    queueLocationTask(this.#eventTarget, (onFakeClock) => {
      // A frame removed since doesn't traverse. Chromium 158's frame leaves its URL and
      // fires no popstate; its joint session history traverses the top page instead,
      // which native-dom doesn't model.
      if (this.#entries !== entries || this.#eventTarget?._isDetached?.() === true) return;
      this.#length = length;
      if (this.#pendingIndex === nextIndex) this.#pendingIndex = null;
      // A push can discard the destination or another traversal can reach it first.
      if (entries[nextIndex] !== entry || nextIndex === this.#index) return;
      this.#index = nextIndex;
      const oldURL = locationHref(this.#location);
      setLocationHref(this.#location, entry.url);
      queueHashChange(this.#eventTarget, oldURL, entry.url);
      if (this.#eventTarget !== null) {
        fireLocationEvent(
          this.#eventTarget,
          trustedEvent(new PopStateEvent("popstate", { state: entry.state })),
          onFakeClock
        );
      }
    });
  }

  #applyUrl(url: string | URL | null | undefined, method: "pushState" | "replaceState"): string {
    if (url !== undefined && url !== null) {
      const location = this.#location;
      const base = this.#baseUrl === null ? locationHref(location) : this.#baseUrl();
      const origin = () => this.#eventTarget?.origin ?? location.origin;
      setLocationHref(location, historyStateUrl(location, String(url), base, origin, method));
    }
    return locationHref(this.#location);
  }
}
