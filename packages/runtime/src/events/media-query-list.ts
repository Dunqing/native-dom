import type { Window } from "../index.js";
import { typeTableGet } from "../type-table.js";
import { Event, EventTarget, eventListenersFor, ErrorEvent } from "./event.js";
import type { EventListenerCallback, EventListenerOptions } from "./event.js";
import {
  CustomEvent,
  CloseEvent,
  BlobEvent,
  BeforeUnloadEvent,
  HashChangeEvent,
  PageTransitionEvent,
  StorageEvent,
  AnimationEvent,
  TransitionEvent,
  PopStateEvent,
  MessageEvent
} from "./event-types.js";
import {
  UIEvent,
  CompositionEvent,
  MouseEvent,
  DragEvent,
  WheelEvent,
  PointerEvent,
  KeyboardEvent,
  InputEvent,
  BeforeInputEvent,
  FocusEvent,
  ProgressEvent,
  SubmitEvent,
  FormDataEvent,
  ClipboardEvent,
  MutationEvent,
  TextEvent,
  TimeEvent,
  TrackEvent,
  WebGLContextEvent,
  TouchEvent
} from "./ui-events.js";

export class MediaQueryListEvent extends Event {
  #matches: boolean;
  #media: string;

  constructor(type: string, init: { matches?: boolean; media?: string } = {}) {
    super(type);
    this.#matches = Boolean(init.matches);
    this.#media = String(init.media ?? "");
  }

  get matches(): boolean {
    return this.#matches;
  }

  get media(): string {
    return this.#media;
  }
}

export class MediaQueryList extends EventTarget {
  #onchange: ((event: MediaQueryListEvent) => void) | null = null;
  #media = "";
  #matches = false;
  readonly #evaluate?: () => boolean;
  readonly #window?: Window;
  #resizeListener?: EventListenerCallback;

  constructor(
    media: string | { media: string; window: Window },
    matches: boolean | (() => boolean) = false,
    window?: Window
  ) {
    super();
    if (typeof media === "object" && media.window) {
      return media.window.matchMedia(String(media.media)) as this;
    }
    this.#media = String(media);
    this.#evaluate = typeof matches === "function" ? matches : undefined;
    this.#matches = this.#currentMatches(matches);
    this.#window = window;
  }

  get media(): string {
    return this.#media;
  }

  get matches(): boolean {
    return this.#evaluate ? this.#evaluate() : this.#matches;
  }

  get onchange(): ((event: MediaQueryListEvent) => void) | null {
    return this.#onchange;
  }

  set onchange(handler: ((event: MediaQueryListEvent) => void) | null) {
    this.#onchange = typeof handler === "function" ? handler : null;
    this.#watchResize();
  }

  addEventListener(
    type: string,
    listener: EventListenerCallback | null,
    options?: EventListenerOptions
  ): void {
    super.addEventListener(type, listener, options);
    if (type === "change") {
      this.#watchResize();
    }
  }

  removeEventListener(
    type: string,
    listener: EventListenerCallback | null,
    options?: EventListenerOptions
  ): void {
    super.removeEventListener(type, listener, options);
    if (type === "change") {
      this.#watchResize();
    }
  }

  addListener(listener: EventListenerCallback | null): void {
    this.addEventListener("change", listener);
  }

  removeListener(listener: EventListenerCallback | null): void {
    this.removeEventListener("change", listener);
  }

  #currentMatches(fallback: boolean | (() => boolean) = this.#matches): boolean {
    if (this.#evaluate) {
      return this.#evaluate();
    }
    return typeof fallback === "function" ? fallback() : Boolean(fallback);
  }

  /**
   * Re-evaluate on resize only while someone can observe a change. A list
   * nobody listens to answers `matches` live, so it needs no resize listener,
   * and leaving one on the window kept every list a page ever created alive
   * and re-evaluated it on each resize. Taking the current value when the
   * first listener arrives keeps `change` relative to the last media change,
   * as in Chromium, which updates every list's value on each change.
   */
  #watchResize(): void {
    const window = this.#window;
    if (!window) {
      return;
    }
    const observed =
      this.#onchange !== null || (typeTableGet(eventListenersFor(this), "change")?.length ?? 0) > 0;
    if (observed === (this.#resizeListener !== undefined)) {
      return;
    }
    if (observed) {
      this.#matches = this.#currentMatches();
      this.#resizeListener = () => this.#handleResize();
      window.addEventListener("resize", this.#resizeListener);
    } else {
      window.removeEventListener("resize", this.#resizeListener!);
      this.#resizeListener = undefined;
    }
  }

  #handleResize(): void {
    const nextMatches = this.#currentMatches();
    if (nextMatches === this.#matches) {
      return;
    }
    this.#matches = nextMatches;
    this.dispatchEvent(
      new MediaQueryListEvent("change", {
        matches: nextMatches,
        media: this.media
      })
    );
  }
}

// WebIDL puts each interface's name on its prototype as Symbol.toStringTag, so
// Object.prototype.toString reports "[object MouseEvent]". Libraries rely on
// it: Vue only wraps plain objects in reactive proxies, telling them apart by
// that string.
for (const [name, eventInterface] of [
  ["Event", Event],
  ["CustomEvent", CustomEvent],
  ["CloseEvent", CloseEvent],
  ["BlobEvent", BlobEvent],
  ["BeforeUnloadEvent", BeforeUnloadEvent],
  ["ErrorEvent", ErrorEvent],
  ["HashChangeEvent", HashChangeEvent],
  ["PageTransitionEvent", PageTransitionEvent],
  ["StorageEvent", StorageEvent],
  ["AnimationEvent", AnimationEvent],
  ["TransitionEvent", TransitionEvent],
  ["PopStateEvent", PopStateEvent],
  ["MessageEvent", MessageEvent],
  ["UIEvent", UIEvent],
  ["CompositionEvent", CompositionEvent],
  ["MouseEvent", MouseEvent],
  ["DragEvent", DragEvent],
  ["WheelEvent", WheelEvent],
  ["PointerEvent", PointerEvent],
  ["KeyboardEvent", KeyboardEvent],
  ["InputEvent", InputEvent],
  ["BeforeInputEvent", BeforeInputEvent],
  ["FocusEvent", FocusEvent],
  ["ProgressEvent", ProgressEvent],
  ["SubmitEvent", SubmitEvent],
  ["FormDataEvent", FormDataEvent],
  ["ClipboardEvent", ClipboardEvent],
  ["MutationEvent", MutationEvent],
  ["TextEvent", TextEvent],
  ["TimeEvent", TimeEvent],
  ["TrackEvent", TrackEvent],
  ["WebGLContextEvent", WebGLContextEvent],
  ["TouchEvent", TouchEvent],
  ["MediaQueryListEvent", MediaQueryListEvent]
] as const) {
  Object.defineProperty(eventInterface.prototype, Symbol.toStringTag, {
    configurable: true,
    value: name
  });
}
