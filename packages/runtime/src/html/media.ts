// Media elements, their sources and text tracks, and media streams.
import {
  getAttributeOf,
  hasAttributeOf,
  removeAttributeOf,
  setAttributeOf
} from "../attribute-access.js";
import { arrayIndex } from "../attribute-nodes.js";
import { DOMTokenList } from "../attributes.js";
import { Window } from "../window/window.js";
import { HTMLElement } from "./html-element.js";
import type { Document } from "../dom/document.js";
import { NODE_DOCUMENT } from "../internal-symbols.js";
import type { DocumentFragment } from "../dom/document-fragment.js";
import {
  parseNonNegativeInteger,
  resolveElementUrl,
  serializeNonNegativeNumber
} from "../dom-utils.js";
import { DOMException } from "../errors.js";
import { defineEventHandlerAttributes, type Event, EventTarget } from "../events/event.js";
import { toggleBooleanAttribute } from "../html-helpers.js";
import { requireArguments } from "../dom/node-helpers.js";
import { getHTMLElementState } from "../html-state.js";
import {
  CAPABILITIES_SYMBOL,
  assertIllegalConstructor,
  ID_SYMBOL,
  ILLEGAL_CONSTRUCTOR_SYMBOL,
  KIND_SYMBOL,
  LABEL_SYMBOL,
  LANGUAGE_SYMBOL,
  SETTINGS_SYMBOL,
  TRACK_SYMBOL
} from "../internal-symbols.js";
import {
  clonePlainValue,
  defaultMediaCapabilities,
  defaultMediaSettings,
  defineSymbolValue,
  isValidTrackKind,
  mediaEvent,
  mediaNumber,
  mediaTimeRange,
  mergePlainObject,
  normalizeTrackKind,
  symbolString
} from "../media-helpers.js";
import { RemotePlayback, type TimeRanges } from "../media-primitives.js";
import { HTMLCanvasElement } from "../index.js";
import { hostScheduleTask } from "../window/host-timers.js";
import { pcmDuration } from "./wave.js";

interface BlobResource {
  currentSrc: string;
  duration: number;
  readyState: number;
  networkState: number;
  seeking: boolean;
}

export class HTMLMediaElement extends HTMLElement {
  static readonly NETWORK_EMPTY = 0;
  static readonly NETWORK_IDLE = 1;
  static readonly NETWORK_LOADING = 2;
  static readonly NETWORK_NO_SOURCE = 3;
  static readonly HAVE_NOTHING = 0;
  static readonly HAVE_METADATA = 1;
  static readonly HAVE_CURRENT_DATA = 2;
  static readonly HAVE_FUTURE_DATA = 3;
  static readonly HAVE_ENOUGH_DATA = 4;

  declare readonly NETWORK_EMPTY: typeof HTMLMediaElement.NETWORK_EMPTY;
  declare readonly NETWORK_IDLE: typeof HTMLMediaElement.NETWORK_IDLE;
  declare readonly NETWORK_LOADING: typeof HTMLMediaElement.NETWORK_LOADING;
  declare readonly NETWORK_NO_SOURCE: typeof HTMLMediaElement.NETWORK_NO_SOURCE;
  declare readonly HAVE_NOTHING: typeof HTMLMediaElement.HAVE_NOTHING;
  declare readonly HAVE_METADATA: typeof HTMLMediaElement.HAVE_METADATA;
  declare readonly HAVE_CURRENT_DATA: typeof HTMLMediaElement.HAVE_CURRENT_DATA;
  declare readonly HAVE_FUTURE_DATA: typeof HTMLMediaElement.HAVE_FUTURE_DATA;
  declare readonly HAVE_ENOUGH_DATA: typeof HTMLMediaElement.HAVE_ENOUGH_DATA;

  #controlsList: DOMTokenList | null = null;
  #currentTime = 0;
  #defaultPlaybackRate = 1;
  #mediaKeys: unknown = null;
  #muted = hasAttributeOf(this, "muted");
  #paused = true;
  #playbackRate = 1;
  #preservesPitch = true;
  #remote: RemotePlayback | null = null;
  #resource: BlobResource | null = null;
  #sinkId = "";
  #srcObject: MediaStream | null = null;
  #textTracks: TextTrack[] = [];
  #textTrackList: TextTrackList | null = null;
  #trackCache: readonly TextTrack[] | null = null;
  #trackCacheDocument: Document | null = null;
  #trackCacheVersion = 0;
  #volume = 1;

  get buffered(): TimeRanges {
    return mediaTimeRange(this.#resource?.duration || 0);
  }

  get duration(): number {
    return this.#resource?.duration ?? NaN;
  }

  get error(): null {
    return null;
  }

  get ended(): boolean {
    return false;
  }

  get networkState(): number {
    return this.#resource?.networkState ?? HTMLMediaElement.NETWORK_EMPTY;
  }

  get readyState(): number {
    return this.#resource?.readyState ?? HTMLMediaElement.HAVE_NOTHING;
  }

  get remote(): RemotePlayback {
    this.#remote ??= new RemotePlayback();
    return this.#remote;
  }

  get seeking(): boolean {
    return this.#resource?.seeking ?? false;
  }

  get seekable(): TimeRanges {
    return mediaTimeRange(this.#resource?.duration || 0);
  }

  get played(): TimeRanges {
    return mediaTimeRange();
  }

  get sinkId(): string {
    return this.#sinkId;
  }

  get autoplay(): boolean {
    return hasAttributeOf(this, "autoplay");
  }

  set autoplay(value: boolean) {
    toggleBooleanAttribute(this, "autoplay", value);
  }

  get controls(): boolean {
    return hasAttributeOf(this, "controls");
  }

  set controls(value: boolean) {
    toggleBooleanAttribute(this, "controls", value);
  }

  get loop(): boolean {
    return hasAttributeOf(this, "loop");
  }

  set loop(value: boolean) {
    toggleBooleanAttribute(this, "loop", value);
  }

  get preload(): string {
    return getAttributeOf(this, "preload") ?? "";
  }

  set preload(value: string) {
    setAttributeOf(this, "preload", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src"));
  }

  set src(value: string) {
    const serialized = String(value);
    setAttributeOf(this, "src", serialized);
    if (serialized && !serialized.trimStart().startsWith("blob:")) {
      this.dispatchEvent(mediaEvent("canplay"));
    }
  }

  get controlsList(): DOMTokenList {
    this.#controlsList ??= new DOMTokenList(this, "controlslist");
    return this.#controlsList;
  }

  set controlsList(value: string | DOMTokenList) {
    setAttributeOf(this, "controlslist", String(value));
  }

  get mediaKeys(): unknown {
    return this.#mediaKeys;
  }

  // `muted` is IDL state; the muted content attribute is `defaultMuted`. As in Chromium 158
  // (MediaElementMutedDefaultState is experimental there), the state starts from the
  // attribute only for an element the parser or cloning creates, then neither changes the
  // other. Such an element has its attributes before its wrapper is made; createElement()'s
  // has none yet, so it starts unmuted and a later setAttribute("muted") leaves it so.
  get muted(): boolean {
    return this.#muted;
  }

  set muted(value: boolean) {
    this.#muted = Boolean(value);
  }

  get defaultMuted(): boolean {
    return hasAttributeOf(this, "muted");
  }

  set defaultMuted(value: boolean) {
    toggleBooleanAttribute(this, "muted", Boolean(value));
  }

  get disableRemotePlayback(): boolean {
    return hasAttributeOf(this, "disableremoteplayback");
  }

  set disableRemotePlayback(value: boolean) {
    toggleBooleanAttribute(this, "disableremoteplayback", value);
  }

  get srcObject(): MediaStream | null {
    return this.#srcObject;
  }

  set srcObject(value: MediaStream | null) {
    if (value !== null && !(value instanceof MediaStream)) {
      throw new TypeError(
        "Failed to set the 'srcObject' property on 'HTMLMediaElement': The provided value is not of type 'MediaStream'."
      );
    }
    if (value !== this.#srcObject) {
      this.#srcObject = value;
      this._mediaSourceChanged();
    }
  }

  // One list per element, as Chromium's [SameObject] attribute, so handlers
  // set on it stay; it reads the current tracks on each access.
  get textTracks(): TextTrackList {
    return (this.#textTrackList ??= new TextTrackList(ILLEGAL_CONSTRUCTOR_SYMBOL, () =>
      this.#currentTextTracks()
    ));
  }

  // The list reads this on every index and length access, so the
  // querySelectorAll runs again only after the tree or addTextTrack() changed
  // it (docs/design/performance.md, "Keep one live object per node").
  #currentTextTracks(): readonly TextTrack[] {
    const document = this[NODE_DOCUMENT];
    const version = document._treeVersion();
    if (
      this.#trackCache !== null &&
      this.#trackCacheDocument === document &&
      this.#trackCacheVersion === version
    ) {
      return this.#trackCache;
    }
    const tracks = this.#textTracks.slice();
    for (const element of this.querySelectorAll("track")) {
      const track = element instanceof HTMLTrackElement ? element.track : null;
      if (track !== null) {
        tracks.push(track);
      }
    }
    this.#trackCache = tracks;
    this.#trackCacheDocument = document;
    this.#trackCacheVersion = version;
    return tracks;
  }

  get currentSrc(): string {
    if (this.#resource) return this.#resource.currentSrc;
    // An empty src selects no resource: "", where `src` reflects the base URL.
    if (getAttributeOf(this, "src")) {
      return this.src;
    }
    const source = this.querySelector("source");
    return source instanceof HTMLSourceElement && getAttributeOf(source, "src") ? source.src : "";
  }

  get volume(): number {
    return this.#volume;
  }

  set volume(value: number) {
    const volume = mediaNumber(value, "volume");
    if (volume < 0 || volume > 1) {
      throw new DOMException(
        `Failed to set the 'volume' property on 'HTMLMediaElement': The volume provided (${volume}) is outside the range [0, 1].`,
        "IndexSizeError"
      );
    }
    this.#volume = volume;
  }

  get crossOrigin(): string | null {
    if (!hasAttributeOf(this, "crossorigin")) {
      return null;
    }
    return getAttributeOf(this, "crossorigin") === "use-credentials"
      ? "use-credentials"
      : "anonymous";
  }

  set crossOrigin(value: string | null) {
    if (value === null) {
      removeAttributeOf(this, "crossorigin");
    } else {
      setAttributeOf(this, "crossorigin", String(value));
    }
  }

  get currentTime(): number {
    return this.#currentTime;
  }

  set currentTime(value: number) {
    const time = mediaNumber(value, "currentTime");
    const resource = this.#resource;
    if (!resource || !Number.isFinite(resource.duration)) {
      this.#currentTime = time;
      return;
    }
    this.#currentTime = Math.max(0, Math.min(time, resource.duration));
    resource.seeking = true;
    resource.readyState = HTMLMediaElement.HAVE_METADATA;
    hostScheduleTask(() => {
      if (
        this.#notify(resource, "seeking") &&
        resource.networkState === HTMLMediaElement.NETWORK_IDLE
      ) {
        hostScheduleTask(() => this.#finishSeek(resource));
      }
    });
  }

  #finishSeek(resource: BlobResource): void {
    if (this.#resource !== resource || !resource.seeking) return;
    resource.seeking = false;
    resource.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
    this.#notify(resource, "timeupdate", "seeked");
  }

  get playbackRate(): number {
    return this.#playbackRate;
  }

  set playbackRate(value: number) {
    this.#playbackRate = mediaNumber(value, "playbackRate");
  }

  get defaultPlaybackRate(): number {
    return this.#defaultPlaybackRate;
  }

  set defaultPlaybackRate(value: number) {
    this.#defaultPlaybackRate = mediaNumber(value, "defaultPlaybackRate");
  }

  get preservesPitch(): boolean {
    return this.#preservesPitch;
  }

  set preservesPitch(value: boolean) {
    this.#preservesPitch = Boolean(value);
  }

  get paused(): boolean {
    return this.#paused;
  }

  addTextTrack(kind?: string, label = "", language = ""): TextTrack {
    requireArguments(arguments.length, 1, "addTextTrack", "HTMLMediaElement");
    const normalizedKind = String(kind);
    if (!isValidTrackKind(normalizedKind)) {
      throw new TypeError(
        `Failed to execute 'addTextTrack' on 'HTMLMediaElement': The provided value '${normalizedKind}' is not a valid enum value of type TextTrackKind.`
      );
    }
    const track = new TextTrack(ILLEGAL_CONSTRUCTOR_SYMBOL);
    defineSymbolValue(track, KIND_SYMBOL, normalizedKind);
    defineSymbolValue(track, LABEL_SYMBOL, String(label));
    defineSymbolValue(track, LANGUAGE_SYMBOL, String(language));
    this.#textTracks.push(track);
    this.#trackCache = null;
    return track;
  }

  pause(): void {
    if (this.#paused) {
      return;
    }
    this.#paused = true;
    getHTMLElementState(this).playing = false;
    this.dispatchEvent(mediaEvent("pause"));
  }

  play(): Promise<void> {
    if (!this.#paused) {
      return Promise.resolve();
    }
    this.#paused = false;
    getHTMLElementState(this).playing = true;
    this.dispatchEvent(mediaEvent("play"));
    this.dispatchEvent(mediaEvent("playing"));
    return Promise.resolve();
  }

  canPlayType(_type: string): string {
    return "";
  }

  fastSeek(time: number): void {
    this.currentTime = time;
  }

  load(): void {
    if (!this._mediaSourceChanged()) this.dispatchEvent(mediaEvent("emptied"));
  }

  /**
   * Insertion steps (Document's `_runInsertionSteps`): a media element that innerHTML, a
   * fragment or a clone inserted with its src or source already set has not loaded yet.
   * A document without a browsing context loads nothing.
   */
  _insertionSteps(moved: boolean): void {
    if (moved || this.#resource !== null || this.#srcObject || !this.ownerDocument?.defaultView) {
      return;
    }
    this._mediaSourceChanged();
  }

  _mediaSourceChanged(inserted?: HTMLSourceElement): boolean {
    const previous = this.#resource;
    const direct = getAttributeOf(this, "src");
    if (inserted && (previous || direct !== null || this.#srcObject)) return false;
    let src = direct;
    if (src === null && !this.#srcObject) {
      for (let child = this.firstElementChild; child; child = child.nextElementSibling) {
        if (child instanceof HTMLSourceElement) {
          src = getAttributeOf(child, "src");
          break;
        }
      }
    }
    if (previous) {
      this.#resource = null;
      this.#currentTime = 0;
      this.#paused = true;
      this.#playbackRate = this.#defaultPlaybackRate;
      getHTMLElementState(this).playing = false;
    }
    if (this.#srcObject || !src?.trimStart().startsWith("blob:")) return false;
    const url = resolveElementUrl(this, src);
    const resource: BlobResource = {
      currentSrc: previous?.currentSrc ?? "",
      duration: NaN,
      readyState: HTMLMediaElement.HAVE_NOTHING,
      networkState: HTMLMediaElement.NETWORK_NO_SOURCE,
      seeking: false
    };
    this.#resource = resource;
    hostScheduleTask(() => {
      if (this.#resource !== resource) return;
      if (previous && !this.#notify(resource, "emptied")) return;
      resource.currentSrc = url;
      resource.networkState = HTMLMediaElement.NETWORK_LOADING;
      if (!this.#notify(resource, "loadstart")) return;
      void this.#readBlob(resource);
    });
    return true;
  }

  async #readBlob(resource: BlobResource): Promise<void> {
    const duration = await pcmDuration(resource.currentSrc).catch(() => NaN);
    if (this.#resource !== resource) return;
    if (!Number.isFinite(duration)) {
      resource.networkState = HTMLMediaElement.NETWORK_NO_SOURCE;
      return;
    }
    resource.duration = duration;
    this.#currentTime = Math.max(0, Math.min(this.#currentTime, duration));
    resource.readyState = HTMLMediaElement.HAVE_METADATA;
    if (!this.#notify(resource, "durationchange", "loadedmetadata")) return;
    hostScheduleTask(() => {
      if (this.#resource !== resource) return;
      resource.networkState = HTMLMediaElement.NETWORK_IDLE;
      resource.readyState = HTMLMediaElement.HAVE_ENOUGH_DATA;
      if (!this.#notify(resource, "progress", "suspend")) return;
      this.#finishSeek(resource);
      this.#notify(resource, "loadeddata", "canplay", "canplaythrough");
    });
  }

  #notify(resource: BlobResource, ...names: string[]): boolean {
    for (const name of names) {
      const document = this.ownerDocument;
      if (
        this.#resource !== resource ||
        !document ||
        document._withoutBrowsingContext ||
        document._associatedWindow.closed
      )
        return false;
      this.dispatchEvent(mediaEvent(name));
    }
    return this.#resource === resource;
  }

  setMediaKeys(mediaKeys: unknown): Promise<void> {
    this.#mediaKeys = mediaKeys;
    return Promise.resolve();
  }

  setSinkId(sinkId: string): Promise<void> {
    this.#sinkId = String(sinkId);
    return Promise.resolve();
  }

  captureStream(): MediaStream {
    return new MediaStream();
  }
}

Object.defineProperties(HTMLMediaElement.prototype, {
  NETWORK_EMPTY: { value: HTMLMediaElement.NETWORK_EMPTY },
  NETWORK_IDLE: { value: HTMLMediaElement.NETWORK_IDLE },
  NETWORK_LOADING: { value: HTMLMediaElement.NETWORK_LOADING },
  NETWORK_NO_SOURCE: { value: HTMLMediaElement.NETWORK_NO_SOURCE },
  HAVE_NOTHING: { value: HTMLMediaElement.HAVE_NOTHING },
  HAVE_METADATA: { value: HTMLMediaElement.HAVE_METADATA },
  HAVE_CURRENT_DATA: { value: HTMLMediaElement.HAVE_CURRENT_DATA },
  HAVE_FUTURE_DATA: { value: HTMLMediaElement.HAVE_FUTURE_DATA },
  HAVE_ENOUGH_DATA: { value: HTMLMediaElement.HAVE_ENOUGH_DATA }
});

export class HTMLAudioElement extends HTMLMediaElement {}

export class HTMLVideoElement extends HTMLMediaElement {
  get height(): number {
    return parseNonNegativeInteger(getAttributeOf(this, "height"), 0);
  }

  set height(value: number) {
    setAttributeOf(this, "height", serializeNonNegativeNumber(value));
  }

  get width(): number {
    return parseNonNegativeInteger(getAttributeOf(this, "width"), 0);
  }

  set width(value: number) {
    setAttributeOf(this, "width", serializeNonNegativeNumber(value));
  }

  get videoHeight(): number {
    return 0;
  }

  get videoWidth(): number {
    return 0;
  }

  get poster(): string {
    return resolveElementUrl(this, getAttributeOf(this, "poster"));
  }

  set poster(value: string) {
    setAttributeOf(this, "poster", String(value));
  }

  get playsInline(): boolean {
    return hasAttributeOf(this, "playsinline");
  }

  set playsInline(value: boolean) {
    toggleBooleanAttribute(this, "playsinline", value);
  }
}

export class HTMLSourceElement extends HTMLElement {
  /** Insertion steps (Document's `_runInsertionSteps`): a new source can start its parent's load. */
  _insertionSteps(moved: boolean): void {
    const parent = this.parentElement;
    if (!moved && parent instanceof HTMLMediaElement && this.ownerDocument?.defaultView) {
      parent._mediaSourceChanged(this);
    }
  }

  get height(): number {
    return parseNonNegativeInteger(getAttributeOf(this, "height"), 0);
  }

  set height(value: number) {
    setAttributeOf(this, "height", serializeNonNegativeNumber(value));
  }

  get media(): string {
    return getAttributeOf(this, "media") ?? "";
  }

  set media(value: string) {
    setAttributeOf(this, "media", String(value));
  }

  get sizes(): string {
    return getAttributeOf(this, "sizes") ?? "";
  }

  set sizes(value: string) {
    setAttributeOf(this, "sizes", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src"));
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get srcset(): string {
    return getAttributeOf(this, "srcset") ?? "";
  }

  set srcset(value: string) {
    setAttributeOf(this, "srcset", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get width(): number {
    return parseNonNegativeInteger(getAttributeOf(this, "width"), 0);
  }

  set width(value: number) {
    setAttributeOf(this, "width", serializeNonNegativeNumber(value));
  }
}

export class TextTrack extends EventTarget {
  readonly #trackElement: HTMLTrackElement | null;
  readonly #kind: string;
  readonly #label: string;
  readonly #language: string;
  #mode: string | null = null;
  readonly #cues: TextTrackCue[] = [];

  constructor(kindOrElement?: HTMLTrackElement | string | symbol, label = "", language = "") {
    super();
    if (kindOrElement === undefined) {
      throw new TypeError("Illegal constructor");
    }
    const element = kindOrElement instanceof HTMLTrackElement ? kindOrElement : null;
    if (element !== null || typeof kindOrElement === "symbol") {
      if (typeof kindOrElement === "symbol") {
        assertIllegalConstructor(kindOrElement);
      }
      this.#trackElement = element;
      this.#kind = "subtitles";
      this.#label = "";
      this.#language = "";
      return;
    }
    this.#trackElement = null;
    this.#kind = normalizeTrackKind(String(kindOrElement));
    this.#label = String(label);
    this.#language = String(language);
  }

  get kind(): string {
    return (
      this.#trackElement?.kind ?? normalizeTrackKind(symbolString(this, KIND_SYMBOL) ?? this.#kind)
    );
  }

  get label(): string {
    return this.#trackElement?.label ?? symbolString(this, LABEL_SYMBOL) ?? this.#label;
  }

  get language(): string {
    return this.#trackElement?.srclang ?? symbolString(this, LANGUAGE_SYMBOL) ?? this.#language;
  }

  get id(): string {
    return this.#trackElement?.id ?? symbolString(this, ID_SYMBOL) ?? "";
  }

  get mode(): string {
    return this.#mode ?? (this.#trackElement?.default ? "showing" : "disabled");
  }

  set mode(value: string) {
    const mode = String(value);
    if (mode === "disabled" || mode === "hidden" || mode === "showing") {
      this.#mode = mode;
    }
  }

  get cues(): TextTrackCueList | null {
    return this.#shownCues();
  }

  get activeCues(): TextTrackCueList | null {
    return this.#shownCues();
  }

  // Both lists hold every cue while the track is showing; no cue times are tracked.
  #shownCues(): TextTrackCueList | null {
    return this.mode === "showing"
      ? new TextTrackCueList(ILLEGAL_CONSTRUCTOR_SYMBOL, this.#cues)
      : null;
  }

  addCue(cue: TextTrackCue): void {
    if (!this.#cues.includes(cue)) {
      this.#cues.push(cue);
    }
    defineSymbolValue(cue, TRACK_SYMBOL, this);
  }

  removeCue(cue: TextTrackCue): void {
    const index = this.#cues.indexOf(cue);
    if (index !== -1) {
      this.#cues.splice(index, 1);
    }
    if (cue.track === this) {
      defineSymbolValue(cue, TRACK_SYMBOL, null);
    }
  }
}

// The list's index for an array-index key (below 2^32 - 1), else null;
// "4294967295" is an ordinary property name, as in WebIDL.
function trackListIndex(property: string | symbol): number | null {
  const index = typeof property === "string" ? arrayIndex(property) : -1;
  return index >= 0 ? index : null;
}

// Each list's target, by its proxy, for the methods that read private fields.
const textTrackListTargets = new WeakMap<object, TextTrackList>();

export class TextTrackList extends EventTarget {
  [index: number]: TextTrack | undefined;
  readonly #source: () => readonly TextTrack[];

  get #items(): readonly TextTrack[] {
    return this.#source();
  }

  // One handler for every list: its traps reach the list through `target`.
  // Methods and accessors run with the proxy as `this`, the object scripts
  // hold, so event.target, a handler's `this` and the on* handlers, which
  // EventTarget keeps by `this`, all name the proxy, as in Chromium 158.
  static readonly #handler: ProxyHandler<TextTrackList> = {
    get(target, property, receiver) {
      const index = trackListIndex(property);
      return index !== null ? target.#items[index] : Reflect.get(target, property, receiver);
    },
    // The list has no indexed setter: index writes fail, a TypeError in strict
    // mode, as in Chromium 158. Without this trap they defined an expando.
    set(target, property, value, receiver) {
      return trackListIndex(property) === null && Reflect.set(target, property, value, receiver);
    },
    // Object.defineProperty() with an index fails too (WebIDL's [[DefineOwnProperty]]);
    // an index expando would also make ownKeys list that index twice and throw.
    defineProperty(target, property, descriptor) {
      return (
        trackListIndex(property) === null && Reflect.defineProperty(target, property, descriptor)
      );
    },
    // A track at an index can't be deleted (WebIDL's [[Delete]]).
    deleteProperty(target, property) {
      const index = trackListIndex(property);
      return index !== null
        ? index >= target.#items.length
        : Reflect.deleteProperty(target, property);
    },
    has(target, property) {
      const index = trackListIndex(property);
      return index !== null ? index < target.#items.length : Reflect.has(target, property);
    },
    ownKeys(target) {
      return [...target.#items.map((_, index) => String(index)), ...Reflect.ownKeys(target)];
    },
    getOwnPropertyDescriptor(target, property) {
      const index = trackListIndex(property);
      const items = target.#items;
      if (index !== null && index < items.length) {
        return {
          configurable: true,
          enumerable: true,
          value: items[index]
        };
      }
      return Reflect.getOwnPropertyDescriptor(target, property);
    }
  };

  // `tracks` is a media element's live track source, or an array of tracks: happy-dom's
  // TextTrackList takes (illegalConstructor, items), and its tests construct one so.
  constructor(symbol?: symbol, tracks: (() => readonly TextTrack[]) | readonly TextTrack[] = []) {
    super();
    assertIllegalConstructor(symbol);
    this.#source = typeof tracks === "function" ? tracks : () => tracks;
    const proxy = new Proxy(this, TextTrackList.#handler);
    textTrackListTargets.set(proxy, this);
    return proxy;
  }

  static #itemsOf(list: TextTrackList): readonly TextTrack[] {
    return (textTrackListTargets.get(list) ?? list).#items;
  }

  get length(): number {
    return TextTrackList.#itemsOf(this).length;
  }

  get [Symbol.toStringTag](): string {
    return "TextTrackList";
  }

  getTrackById(id: string): TextTrack | null {
    return TextTrackList.#itemsOf(this).find((track) => track.id === String(id)) ?? null;
  }

  [Symbol.iterator](): IterableIterator<TextTrack> {
    return TextTrackList.#itemsOf(this)[Symbol.iterator]();
  }

  toString(): string {
    return "[object TextTrackList]";
  }

  toLocaleString(): string {
    return "[object TextTrackList]";
  }
}

export class TextTrackCue extends EventTarget {
  id = "";
  startTime = 0;
  endTime = 0;
  pauseOnExit = false;

  constructor(symbol?: symbol) {
    super();
    assertIllegalConstructor(symbol);
  }

  get track(): unknown {
    const track = (this as Record<symbol, unknown>)[TRACK_SYMBOL];
    return track ?? null;
  }
}

export class TextTrackCueList extends Array<TextTrackCue> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  constructor(symbol?: symbol, items: TextTrackCue[] = []) {
    assertIllegalConstructor(symbol);
    super(...items);
  }

  getCueById(id: string): TextTrackCue | null {
    return this.find((cue) => cue.id === String(id)) ?? null;
  }
}

export class VTTCue extends TextTrackCue {
  region = null;
  vertical = "";
  snapToLines = true;
  line = 0;
  lineAlign = "";
  position: number | "auto" = "auto";
  positionAlign = "auto";
  size = 100;
  align = "";
  text: string;

  constructor(startTime?: number, endTime?: number, text?: string) {
    if (arguments.length < 3) {
      throw new TypeError(
        `Failed to construct 'VTTCue': 3 arguments required, but only ${arguments.length} present.`
      );
    }
    const start = Number(startTime);
    const end = Number(endTime);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      throw new TypeError("Failed to construct 'VTTCue': The provided double value is non-finite.");
    }
    super(ILLEGAL_CONSTRUCTOR_SYMBOL);
    this.startTime = start;
    this.endTime = end;
    this.text = String(text);
  }

  getCueAsHTML(): DocumentFragment {
    const document = new Window().document;
    const fragment = document.createDocumentFragment();
    fragment._appendChild(document.createTextNode(this.text));
    return fragment;
  }
}

let mediaStreamTrackId = 0;

export class MediaStreamTrack extends EventTarget {
  readonly id = `native-dom-track-${++mediaStreamTrackId}`;
  label = "";
  muted = false;
  enabled = true;
  #constraints: Record<string, unknown> = {};
  #readyState = "live";

  constructor(symbol?: symbol) {
    super();
    assertIllegalConstructor(symbol);
    defineSymbolValue(this, KIND_SYMBOL, "");
    defineSymbolValue(this, CAPABILITIES_SYMBOL, defaultMediaCapabilities());
    defineSymbolValue(this, SETTINGS_SYMBOL, defaultMediaSettings());
  }

  get kind(): string {
    return symbolString(this, KIND_SYMBOL) ?? "";
  }

  get readyState(): string {
    return this.#readyState;
  }

  applyConstraints(constraints: Record<string, unknown> = {}): Promise<void> {
    mergePlainObject(this.#constraints, constraints);
    return Promise.resolve();
  }

  getConstraints(): Record<string, unknown> {
    return this.#constraints;
  }

  getCapabilities(): Record<string, unknown> {
    return (this as unknown as Record<symbol, Record<string, unknown>>)[CAPABILITIES_SYMBOL];
  }

  getSettings(): Record<string, unknown> {
    return (this as unknown as Record<symbol, Record<string, unknown>>)[SETTINGS_SYMBOL];
  }

  clone(): MediaStreamTrack {
    const clone = new MediaStreamTrack(ILLEGAL_CONSTRUCTOR_SYMBOL);
    defineSymbolValue(clone, KIND_SYMBOL, this.kind);
    defineSymbolValue(clone, CAPABILITIES_SYMBOL, clonePlainValue(this.getCapabilities()));
    defineSymbolValue(clone, SETTINGS_SYMBOL, clonePlainValue(this.getSettings()));
    clone.#constraints = clonePlainValue(this.#constraints);
    clone.label = this.label;
    clone.muted = this.muted;
    clone.enabled = this.enabled;
    clone.#readyState = this.#readyState;
    return clone;
  }

  stop(): void {
    this.#readyState = "ended";
  }
}

const CANVAS_CAPTURE_DEVICE_ID =
  "S3F/aBCdEfGHIjKlMnOpQRStUvWxYz1234567890+1AbC2DEf2GHi3jK34le+ab12C3+1aBCdEf==";

export class CanvasCaptureMediaStreamTrack extends MediaStreamTrack {
  readonly #canvas: HTMLCanvasElement | null;

  constructor(
    symbolOrWidth?: symbol | number,
    canvasOrHeight?: HTMLCanvasElement | number,
    frameRate = 60
  ) {
    if (typeof symbolOrWidth === "symbol") {
      super(symbolOrWidth);
      this.#canvas = canvasOrHeight instanceof HTMLCanvasElement ? canvasOrHeight : null;
    } else {
      super(ILLEGAL_CONSTRUCTOR_SYMBOL);
      if (symbolOrWidth === undefined) {
        throw new TypeError("Illegal constructor");
      }
      this.#canvas = null;
    }
    const width =
      this.#canvas?.width ?? (typeof symbolOrWidth === "number" ? Number(symbolOrWidth) : 300);
    const height =
      this.#canvas?.height ?? (typeof canvasOrHeight === "number" ? Number(canvasOrHeight) : 150);
    defineSymbolValue(this, KIND_SYMBOL, "video");
    defineSymbolValue(this, CAPABILITIES_SYMBOL, {
      aspectRatio: {
        max: width,
        min: 0.006666666666666667
      },
      deviceId: CANVAS_CAPTURE_DEVICE_ID,
      facingMode: [],
      frameRate: {
        max: Number(frameRate),
        min: 0
      },
      height: {
        max: height,
        min: 1
      },
      resizeMode: ["none", "crop-and-scale"],
      width: {
        max: width,
        min: 1
      }
    });
    defineSymbolValue(this, SETTINGS_SYMBOL, {
      deviceId: CANVAS_CAPTURE_DEVICE_ID,
      frameRate: Number(frameRate),
      resizeMode: "none"
    });
  }

  get canvas(): HTMLCanvasElement | null {
    return this.#canvas;
  }

  requestFrame(): void {}

  clone(): CanvasCaptureMediaStreamTrack {
    const clone = new CanvasCaptureMediaStreamTrack(
      ILLEGAL_CONSTRUCTOR_SYMBOL,
      this.#canvas ?? undefined
    );
    clone.label = this.label;
    clone.muted = this.muted;
    clone.enabled = this.enabled;
    if (this.readyState === "ended") {
      clone.stop();
    }
    return clone;
  }
}

export class MediaStream extends EventTarget {
  readonly #tracks: MediaStreamTrack[] = [];

  constructor(streamOrTracks?: MediaStream | MediaStreamTrack[]) {
    super();
    const tracks =
      streamOrTracks instanceof MediaStream
        ? streamOrTracks.getTracks()
        : Array.isArray(streamOrTracks)
          ? streamOrTracks
          : [];
    for (const track of tracks) {
      this.addTrack(track);
    }
  }

  addTrack(track: MediaStreamTrack): void {
    if (track instanceof MediaStreamTrack && !this.#tracks.includes(track)) {
      this.#tracks.push(track);
    }
  }

  removeTrack(track: MediaStreamTrack): void {
    const index = this.#tracks.indexOf(track);
    if (index !== -1) {
      this.#tracks.splice(index, 1);
    }
  }

  getTracks(): MediaStreamTrack[] {
    return [...this.#tracks];
  }

  getAudioTracks(): MediaStreamTrack[] {
    return this.#tracks.filter((track) => track.kind === "audio");
  }

  getVideoTracks(): MediaStreamTrack[] {
    return this.#tracks.filter((track) => track.kind === "video");
  }

  getTrackById(id: string): MediaStreamTrack | null {
    return this.#tracks.find((track) => track.id === String(id)) ?? null;
  }

  clone(): MediaStream {
    return new MediaStream(this);
  }
}

export class HTMLTrackElement extends HTMLElement {
  static readonly NONE = 0;
  static readonly LOADING = 1;
  static readonly LOADED = 2;
  static readonly ERROR = 3;

  declare oncuechange: ((event: Event) => unknown) | null;

  declare readonly NONE: typeof HTMLTrackElement.NONE;
  declare readonly LOADING: typeof HTMLTrackElement.LOADING;
  declare readonly LOADED: typeof HTMLTrackElement.LOADED;
  declare readonly ERROR: typeof HTMLTrackElement.ERROR;
  #track: TextTrack | null = null;

  get kind(): string {
    return normalizeTrackKind(getAttributeOf(this, "kind"));
  }

  set kind(value: string) {
    setAttributeOf(this, "kind", normalizeTrackKind(String(value)));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src"));
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get srclang(): string {
    return getAttributeOf(this, "srclang") ?? "";
  }

  set srclang(value: string) {
    setAttributeOf(this, "srclang", String(value));
  }

  get label(): string {
    return getAttributeOf(this, "label") ?? "";
  }

  set label(value: string) {
    setAttributeOf(this, "label", String(value));
  }

  get default(): boolean {
    return hasAttributeOf(this, "default");
  }

  set default(value: boolean) {
    toggleBooleanAttribute(this, "default", value);
  }

  get readyState(): number {
    return HTMLTrackElement.NONE;
  }

  get track(): TextTrack {
    this.#track ??= new TextTrack(this);
    return this.#track;
  }
}

Object.defineProperties(HTMLTrackElement.prototype, {
  NONE: { value: HTMLTrackElement.NONE },
  LOADING: { value: HTMLTrackElement.LOADING },
  LOADED: { value: HTMLTrackElement.LOADED },
  ERROR: { value: HTMLTrackElement.ERROR }
});

defineEventHandlerAttributes(HTMLTrackElement.prototype, ["cuechange"]);
// Chromium 158's handlers on these interfaces. Nothing here fires them yet.
defineEventHandlerAttributes(TextTrack.prototype, ["cuechange"]);
defineEventHandlerAttributes(TextTrackList.prototype, ["addtrack", "change", "removetrack"]);
defineEventHandlerAttributes(TextTrackCue.prototype, ["enter", "exit"]);
defineEventHandlerAttributes(MediaStreamTrack.prototype, [
  "capturehandlechange",
  "ended",
  "mute",
  "unmute"
]);
defineEventHandlerAttributes(MediaStream.prototype, [
  "active",
  "addtrack",
  "inactive",
  "removetrack"
]);
