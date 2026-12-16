import { type EventTarget, trustedEvent } from "./events/event.js";
import { PopStateEvent } from "./events/event-types.js";
import {
  fireLocationEvent,
  historyStateUrl,
  Location,
  queueHashChange,
  queueLocationTask,
  setLocationHref,
  URL
} from "./platform/platform.js";

interface HistoryEntry {
  state: unknown;
  url: string;
}

export class History {
  #index = 0;
  #length = 1;
  #pendingIndex: number | null = null;
  #scrollRestoration: "auto" | "manual" = "auto";
  readonly #location: Location;
  readonly #eventTarget: EventTarget | null;
  /** The document's base URL, which pushState() and replaceState() parse a URL against. */
  readonly #baseUrl: (() => string) | null;
  #entries: HistoryEntry[];

  constructor(
    location: Location,
    eventTarget: EventTarget | null = null,
    baseUrl: (() => string) | null = null
  ) {
    this.#location = location;
    this.#eventTarget = eventTarget;
    this.#baseUrl = baseUrl;
    this.#entries = [{ state: null, url: location.href }];
  }

  /** Drops every entry and starts over at the location's current URL (window-reset.ts). */
  _reset(): void {
    this.#entries = [{ state: null, url: this.#location.href }];
    this.#index = 0;
    this.#length = 1;
    this.#pendingIndex = null;
    this.#scrollRestoration = "auto";
  }

  get length(): number {
    return this.#length;
  }

  get state(): unknown {
    return this.#entries[this.#index]?.state ?? null;
  }

  get scrollRestoration(): "auto" | "manual" {
    return this.#scrollRestoration;
  }

  set scrollRestoration(value: string) {
    if (value === "auto" || value === "manual") {
      this.#scrollRestoration = value;
    }
  }

  pushState(data: unknown, _unused: string, url?: string | URL | null): void {
    const nextUrl = this.#applyUrl(url, "pushState");
    // A push starts a new sequence of requests. Already queued traversals
    // still run if their entries survive the splice.
    this.#pendingIndex = null;
    this.#entries.splice(this.#index + 1);
    this.#length = this.#entries.push({ state: data, url: nextUrl });
    this.#index = this.#length - 1;
  }

  replaceState(data: unknown, _unused: string, url?: string | URL | null): void {
    const nextUrl = this.#applyUrl(url, "replaceState");
    this.#entries[this.#index] = { state: data, url: nextUrl };
  }

  back(): void {
    this.go(-1);
  }

  forward(): void {
    this.go(1);
  }

  go(delta = 0): void {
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
      if (this.#entries !== entries) return;
      this.#length = length;
      if (this.#pendingIndex === nextIndex) this.#pendingIndex = null;
      // A push can discard the destination or another traversal can reach it first.
      if (entries[nextIndex] !== entry || nextIndex === this.#index) return;
      this.#index = nextIndex;
      const oldURL = this.#location.href;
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
      const base = this.#baseUrl === null ? location.href : this.#baseUrl();
      setLocationHref(location, historyStateUrl(location, String(url), base, method));
    }
    return this.#location.href;
  }
}
