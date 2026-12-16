import type { Window } from "../index.js";
import { typeTableGet } from "../type-table.js";
import { defineToStringTags } from "../window/window-members.js";
import {
  Event,
  EventTarget,
  eventListenersFor,
  ErrorEvent,
  listenerListEmptied,
  LISTENER_OWNER
} from "./event.js";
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

// The lists someone listens to, by window, for changes other than a resize (browser
// mode's device emulation). Held only while observed, as the resize listener holds them.
const observedLists = new WeakMap<Window, Set<MediaQueryList>>();
let reevaluate: (list: MediaQueryList) => void;

/**
 * Fires `change` on the window's observed media query lists whose result changed, after
 * something other than a resize changed the device (browser mode's `cdp()` emulation).
 */
export function reportMediaQueryChanges(window: Window): void {
  const lists = observedLists.get(window);
  if (lists) {
    for (const list of [...lists]) {
      reevaluate(list);
    }
  }
}

export class MediaQueryList extends EventTarget {
  #onchange: ((event: MediaQueryListEvent) => void) | null = null;
  #media = "";
  #matches = false;
  readonly #evaluate?: () => boolean;
  readonly #window?: Window;
  #resizeListener?: EventListenerCallback;
  // A Proxy of the list shares its listener table (EVENT_LISTENERS in event.ts), so the
  // hook below, called on the Proxy, finds the list here. Defined non-enumerable in the
  // constructor, so snapshots and equality checks don't see it.
  declare readonly [LISTENER_OWNER]: MediaQueryList;

  constructor(
    media: string | { media: string; window: Window },
    matches: boolean | (() => boolean) = false,
    window?: Window
  ) {
    super();
    Object.defineProperty(this, LISTENER_OWNER, { value: this });
    if (typeof media === "object" && media.window) {
      return media.window.matchMedia(String(media.media)) as this;
    }
    this.#media = String(media);
    this.#evaluate = typeof matches === "function" ? matches : undefined;
    this.#matches = this.#evaluate ? this.#evaluate() : Boolean(matches);
    this.#window = window;
  }

  get media(): string {
    return this.#media;
  }

  get matches(): boolean {
    return this.#currentMatches();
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

  [listenerListEmptied](type: string): void {
    // `this` may be a Proxy of the list, which reads LISTENER_OWNER through to the list.
    // An object that only borrows the methods has none.
    const list = this[LISTENER_OWNER] ?? this;
    if (type === "change" && #window in list) {
      list.#watchResize();
    }
  }

  addListener(listener: EventListenerCallback | null): void {
    this.addEventListener("change", listener);
  }

  removeListener(listener: EventListenerCallback | null): void {
    this.removeEventListener("change", listener);
  }

  #currentMatches(): boolean {
    return this.#evaluate ? this.#evaluate() : this.#matches;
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
      let lists = observedLists.get(window);
      if (!lists) {
        lists = new Set();
        observedLists.set(window, lists);
      }
      lists.add(this);
    } else {
      window.removeEventListener("resize", this.#resizeListener!);
      this.#resizeListener = undefined;
      observedLists.get(window)?.delete(this);
    }
  }

  static {
    reevaluate = (list) => list.#handleResize();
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
defineToStringTags({
  Event,
  CustomEvent,
  CloseEvent,
  BlobEvent,
  BeforeUnloadEvent,
  ErrorEvent,
  HashChangeEvent,
  PageTransitionEvent,
  StorageEvent,
  AnimationEvent,
  TransitionEvent,
  PopStateEvent,
  MessageEvent,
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
  TouchEvent,
  MediaQueryListEvent
});
