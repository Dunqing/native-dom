import { EventTarget } from "./events/event.js";
import { PopStateEvent } from "./events/event-types.js";
import { Location, setLocationHref, URL } from "./platform/platform.js";

interface HistoryEntry {
  state: unknown;
  url: string;
}

export class History {
  #index = 0;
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
    const numericDelta = Number(delta);
    if (!Number.isFinite(numericDelta) || numericDelta === 0) {
      return;
    }
    const nextIndex = this.#index + Math.trunc(numericDelta);
    if (nextIndex < 0 || nextIndex >= this.#entries.length) {
      return;
    }
    this.#index = nextIndex;
    const entry = this.#entries[this.#index];
    setLocationHref(this.#location, entry.url);
    this.#eventTarget?.dispatchEvent(new PopStateEvent("popstate", { state: entry.state }));
  }

  #applyUrl(url: string | URL | null | undefined): string {
    if (url !== undefined && url !== null && String(url) !== "") {
      setLocationHref(this.#location, String(url));
    }
    return this.#location.href;
  }
}
