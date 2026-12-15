import { type EventTarget, trustedEvent } from "./events/event.js";
import { PopStateEvent } from "./events/event-types.js";
import {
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
  #pendingIndex: number | null = null;
  #scrollRestoration: "auto" | "manual" = "auto";
  readonly #location: Location;
  readonly #eventTarget: EventTarget | null;
  readonly #entries: HistoryEntry[];

  constructor(location: Location, eventTarget: EventTarget | null = null) {
    this.#location = location;
    this.#eventTarget = eventTarget;
    this.#entries = [{ state: null, url: location.href }];
  }

  /** Drops every entry and starts over at the location's current URL (window-reset.ts). */
  _reset(): void {
    this.#entries.length = 0;
    this.#entries.push({ state: null, url: this.#location.href });
    this.#index = 0;
    this.#pendingIndex = null;
    this.#scrollRestoration = "auto";
  }

  get length(): number {
    return this.#entries.length;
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
    const nextUrl = this.#applyUrl(url);
    if (this.#pendingIndex !== null && this.#pendingIndex > this.#index) {
      this.#pendingIndex = null;
    }
    this.#entries.splice(this.#index + 1);
    this.#entries.push({ state: data, url: nextUrl });
    this.#index = this.#entries.length - 1;
  }

  replaceState(data: unknown, _unused: string, url?: string | URL | null): void {
    const nextUrl = this.#applyUrl(url);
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
    // Chromium resolves consecutive back() calls from the pending destination,
    // but keeps the active URL and state visible until each traversal's task.
    const nextIndex = (this.#pendingIndex ?? this.#index) + offset;
    const entry = this.#entries[nextIndex];
    if (!entry || nextIndex === this.#index) {
      return;
    }
    this.#pendingIndex = nextIndex;
    queueLocationTask(this.#eventTarget, () => {
      // A reset or a new push can discard the destination before the task runs.
      if (this.#entries[nextIndex] !== entry) return;
      if (this.#pendingIndex === nextIndex) this.#pendingIndex = null;
      this.#index = nextIndex;
      const oldURL = this.#location.href;
      setLocationHref(this.#location, entry.url);
      queueHashChange(this.#eventTarget, oldURL, entry.url);
      this.#eventTarget?.dispatchEvent(
        trustedEvent(new PopStateEvent("popstate", { state: entry.state }))
      );
    });
  }

  #applyUrl(url: string | URL | null | undefined): string {
    if (url !== undefined && url !== null && String(url) !== "") {
      setLocationHref(this.#location, String(url));
    }
    return this.#location.href;
  }
}
