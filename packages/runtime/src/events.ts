import { DOMException } from "./errors.js";
import type { Blob } from "./file.js";
import { FormData } from "./form-data.js";
import type { DataTransfer, Storage } from "./platform.js";
import { happyDOMApiOf } from "./internal-symbols.js";
import type { HTMLElement, Window } from "./index.js";
import type {
  AddEventListenerOptions,
  AnimationEventInit,
  BeforeInputEventInit,
  BeforeUnloadEventInit,
  BlobEventInit,
  ClipboardEventInit,
  CloseEventInit,
  CompositionEventInit,
  CustomEventInit,
  DragEventInit,
  ErrorEventInit,
  EventInit,
  EventModifierInit,
  FocusEventInit,
  HashChangeEventInit,
  InputEventInit,
  KeyboardEventInit,
  MessageEventInit,
  MouseEventInit,
  MutationEventInit,
  PageTransitionEventInit,
  PointerEventInit,
  PopStateEventInit,
  ProgressEventInit,
  StorageEventInit,
  SubmitEventInit,
  TextEventInit,
  TimeEventInit,
  TouchEventInit,
  TouchInit,
  TrackEventInit,
  TransitionEventInit,
  UIEventInit,
  WebGLContextEventInit,
  WheelEventInit
} from "./event-init.js";

export type {
  AddEventListenerOptions,
  AnimationEventInit,
  BeforeInputEventInit,
  BeforeUnloadEventInit,
  BlobEventInit,
  ClipboardEventInit,
  CloseEventInit,
  CompositionEventInit,
  CustomEventInit,
  DragEventInit,
  ErrorEventInit,
  EventInit,
  EventModifierInit,
  FocusEventInit,
  HashChangeEventInit,
  InputEventInit,
  KeyboardEventInit,
  MessageEventInit,
  MouseEventInit,
  MutationEventInit,
  PageTransitionEventInit,
  PointerEventInit,
  PopStateEventInit,
  ProgressEventInit,
  StorageEventInit,
  SubmitEventInit,
  TextEventInit,
  TimeEventInit,
  TouchEventInit,
  TouchInit,
  TrackEventInit,
  TransitionEventInit,
  UIEventInit,
  WebGLContextEventInit,
  WheelEventInit
} from "./event-init.js";

export type EventListenerCallback = ((event: Event) => void) | { handleEvent(event: Event): void };
export type EventListenerOptions = boolean | AddEventListenerOptions;

const eventDispatchingSymbol: unique symbol = Symbol.for("dispatching");
const eventPropagationStoppedSymbol: unique symbol = Symbol.for("propagationStopped");
const eventImmediatePropagationStoppedSymbol: unique symbol = Symbol.for(
  "immediatePropagationStopped"
);
const eventTargetDestroySymbol = Symbol.for("destroy");

const markTrustedSymbol = Symbol("markTrusted");

/** Marks an event the runtime dispatches on its own as trusted. */
export function trustedEvent<T extends Event>(event: T): T {
  return event[markTrustedSymbol]();
}

const emptyEventPath: EventPath = [];

// The clock as it was when the runtime loaded: a page's fake timers replace
// performance.now(), but, as in browsers and jsdom, events keep the real one.
const eventClock: () => number =
  typeof globalThis.performance?.now === "function"
    ? globalThis.performance.now.bind(globalThis.performance)
    : Date.now;

// Node's classes as they were when the runtime loaded, before a test environment put the
// window's on the global. Node's bundled undici extends these (test environments give
// undici Node's classes while it loads), but its WebSocket and EventSource construct their
// "open" and "error" events with the global Event, the window's here, and Node's
// dispatchEvent rejects those ("The \"event\" argument must be an instance of Event").
// The window's Event gives that caller one of Node's instead. Not browser behavior:
// interop with the host, as for undici's timers in index.ts.
const hostEvent = globalThis.Event as unknown as
  | (new (type: string, init?: EventInit) => object)
  | undefined;
const hostEventTarget = globalThis.EventTarget as unknown as { prototype: object } | undefined;
const hostEventCallerPrefix = "node:internal/deps/undici/";
const hostEventStackHolder: { stack?: unknown } = {};

function isHostEventCall(): boolean {
  const errorConstructor = Error as ErrorConstructor & {
    prepareStackTrace?: (error: Error, frames: NodeJS.CallSite[]) => unknown;
  };
  const prepare = errorConstructor.prepareStackTrace;
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 1;
  // The frame below the Event constructor: undici's event factory or its dispatch.
  errorConstructor.prepareStackTrace = (_, frames) =>
    frames[0]?.getFileName()?.startsWith(hostEventCallerPrefix) === true;
  try {
    Error.captureStackTrace(hostEventStackHolder, Event);
    if (hostEventStackHolder.stack !== true) {
      return false;
    }
  } finally {
    hostEventStackHolder.stack = undefined;
    errorConstructor.prepareStackTrace = prepare;
    Error.stackTraceLimit = limit;
  }
  // undici has loaded, so reading WebSocket costs nothing. If undici loaded with the
  // window's classes on the global (no test environment guarded it), its targets take
  // the window's events.
  const webSocket = (globalThis as { WebSocket?: { prototype?: unknown } }).WebSocket;
  return (
    hostEventTarget !== undefined &&
    typeof webSocket?.prototype === "object" &&
    webSocket.prototype !== null &&
    Object.prototype.isPrototypeOf.call(hostEventTarget.prototype, webSocket.prototype)
  );
}

// EventModifierInit's modifiers beyond the four with their own attributes, as bits,
// kept only for the events that set one.
const extraModifierBits = new WeakMap<object, number>();
const extraModifierNames = [
  "AltGraph",
  "CapsLock",
  "Fn",
  "FnLock",
  "NumLock",
  "ScrollLock",
  "Symbol",
  "SymbolLock"
] as const;
const extraModifierInitKeys = extraModifierNames.map((name) => `modifier${name}`);

function recordExtraModifiers(event: object, options: Record<string, unknown>): void {
  let bits = 0;
  for (let index = 0; index < extraModifierInitKeys.length; index++) {
    if (options[extraModifierInitKeys[index]!]) {
      bits |= 1 << index;
    }
  }
  if (bits !== 0) {
    extraModifierBits.set(event, bits);
  }
}

interface ModifierFields {
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}

/** UI Events' getModifierState(): key names are case-sensitive, as in Chromium. */
function modifierState(event: ModifierFields, key: string): boolean {
  switch (key) {
    case "Alt":
      return event.altKey;
    case "Control":
      return event.ctrlKey;
    case "Meta":
      return event.metaKey;
    case "Shift":
      return event.shiftKey;
    default: {
      const index = extraModifierNames.indexOf(key as (typeof extraModifierNames)[number]);
      return index !== -1 && ((extraModifierBits.get(event) ?? 0) & (1 << index)) !== 0;
    }
  }
}

function requireModifierKey(count: number, interfaceName: string): void {
  if (count === 0) {
    throw new TypeError(
      `Failed to execute 'getModifierState' on '${interfaceName}': 1 argument required, but only 0 present.`
    );
  }
}

function isHTMLFormElement(target: EventTarget): boolean {
  const element = target as { localName?: unknown; namespaceURI?: unknown };
  return element.localName === "form" && element.namespaceURI === "http://www.w3.org/1999/xhtml";
}

export class Event {
  // Constants, defined on the constructor and the prototype below as in WebIDL.
  declare static readonly NONE: 0;
  declare static readonly CAPTURING_PHASE: 1;
  declare static readonly AT_TARGET: 2;
  declare static readonly BUBBLING_PHASE: 3;

  declare readonly NONE: 0;
  declare readonly CAPTURING_PHASE: 1;
  declare readonly AT_TARGET: 2;
  declare readonly BUBBLING_PHASE: 3;

  // As in the DOM standard, the attributes are accessors on the prototype.
  // Assigned in the constructor, unless it returns one of Node's events (isHostEventCall).
  #type!: string;
  #bubbles!: boolean;
  #cancelable!: boolean;
  #composed!: boolean;
  // Coarsened to 5 microseconds, the finest resolution browsers expose.
  #timeStamp = Math.round(eventClock() * 200) / 200;
  #target: EventTarget | null = null;
  #currentTarget: EventTarget | null = null;
  #eventPhase = 0;
  #defaultPrevented = false;
  #dispatching = false;
  #stopped = false;
  #immediateStopped = false;
  #passiveListener = false;
  #trusted = false;
  #initialized = true;
  #path: EventPath = emptyEventPath;
  #pathOwner: EventTargetWithPath | null = null;
  // State mirrored for code written against happy-dom, which declares the same fields.
  [eventDispatchingSymbol] = false;
  [eventImmediatePropagationStoppedSymbol] = false;
  [eventPropagationStoppedSymbol] = false;

  constructor(type: string, init?: EventInit | null) {
    // A subclass called with no arguments passes an undefined type and init.
    if (
      arguments.length === 0 ||
      (new.target !== Event && type === undefined && init === undefined)
    ) {
      throw new TypeError(
        `Failed to construct '${new.target.name}': 1 argument required, but only 0 present.`
      );
    }
    // undici only constructs these two types with the global Event (see isHostEventCall).
    if (
      new.target === Event &&
      (type === "open" || type === "error") &&
      hostEvent !== undefined &&
      (hostEvent as unknown) !== Event &&
      isHostEventCall()
    ) {
      return new hostEvent(type, init ?? undefined) as Event;
    }
    // A null or undefined dictionary takes the defaults.
    const options: EventInit = init ?? {};
    this.#type = String(type);
    this.#bubbles = Boolean(options.bubbles);
    this.#cancelable = Boolean(options.cancelable);
    this.#composed = Boolean(options.composed);
  }

  get type(): string {
    return this.#type;
  }

  /** True only for events the runtime itself fires, as a user agent would. */
  get isTrusted(): boolean {
    return this.#trusted;
  }

  [markTrustedSymbol](): this {
    this.#trusted = true;
    return this;
  }

  get bubbles(): boolean {
    return this.#bubbles;
  }

  get cancelable(): boolean {
    return this.#cancelable;
  }

  get composed(): boolean {
    return this.#composed;
  }

  get timeStamp(): number {
    return this.#timeStamp;
  }

  get target(): EventTarget | null {
    return this.#target;
  }

  get srcElement(): EventTarget | null {
    return this.#target;
  }

  get currentTarget(): EventTarget | null {
    return this.#currentTarget;
  }

  get eventPhase(): number {
    return this.#eventPhase;
  }

  get defaultPrevented(): boolean {
    return this.#defaultPrevented;
  }

  get returnValue(): boolean {
    return !this.#defaultPrevented;
  }

  set returnValue(value: boolean) {
    if (!value) {
      this.preventDefault();
    }
  }

  get cancelBubble(): boolean {
    return this.#stopped;
  }

  set cancelBubble(value: boolean) {
    if (value) {
      this.stopPropagation();
    }
  }

  initEvent(type: string, bubbles = false, cancelable = false): void {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'initEvent' on 'Event': 1 argument required, but only 0 present."
      );
    }
    if (this.#dispatching) {
      return;
    }
    this.#initialized = true;
    this.#trusted = false;
    this.#type = String(type);
    this.#bubbles = Boolean(bubbles);
    this.#cancelable = Boolean(cancelable);
    this.#defaultPrevented = false;
    this.#target = null;
    this.#stopped = false;
    this.#immediateStopped = false;
    this.#syncHappyDomStateSymbols();
  }

  stopPropagation(): void {
    this.#stopped = true;
    this.#syncHappyDomStateSymbols();
  }

  stopImmediatePropagation(): void {
    this.#stopped = true;
    this.#immediateStopped = true;
    this.#syncHappyDomStateSymbols();
  }

  preventDefault(): void {
    if (this.#cancelable && !this.#passiveListener) {
      this.#defaultPrevented = true;
    }
  }

  composedPath(): EventTarget[] {
    const owner = this.#pathOwner;
    let path = this.#path.map(
      (entry, index) => entry ?? owner?._resolveEventPathEntry?.(this.#path, index, true) ?? null
    ) as EventTarget[];
    if (this.type === "load" && isWindowLike(path[path.length - 1])) {
      path.pop();
    }
    const currentTarget = this.currentTarget;
    if (currentTarget && path.some(isClosedShadowRoot)) {
      path = visibleComposedPath(path, currentTarget);
    }
    return path;
  }

  get _dispatching(): boolean {
    return this.#dispatching;
  }

  get _initialized(): boolean {
    return this.#initialized;
  }

  /** What document.createEvent() returns: an event whose initialized flag is unset. */
  _clearInitialized(): this {
    this.#initialized = false;
    return this;
  }

  get _propagationStopped(): boolean {
    return this.#stopped;
  }

  get _immediatePropagationStopped(): boolean {
    return this.#immediateStopped;
  }

  _startDispatch(target: EventTarget, path: EventPath): void {
    this.#dispatching = true;
    this.#target = target;
    this.#path = path;
    this.#pathOwner = target;
    this.#syncHappyDomStateSymbols(true);
  }

  _setTarget(target: EventTarget | null): void {
    this.#target = target;
  }

  _setCurrentTarget(target: EventTarget | null): void {
    this.#currentTarget = target;
  }

  _setEventPhase(phase: number): void {
    this.#eventPhase = phase;
  }

  _setPassiveListener(passive: boolean): void {
    this.#passiveListener = passive;
  }

  /** Renames the event while the DOM Standard's invoke runs listeners of its legacy type. */
  _setType(type: string): void {
    this.#type = type;
  }

  _finishDispatch(): void {
    // As in the DOM standard and Chromium, composedPath() is empty after dispatch, and a
    // stopPropagation() call only lasts for the dispatch it was made in.
    this.#path = emptyEventPath;
    this.#pathOwner = null;
    this.#currentTarget = null;
    this.#eventPhase = Event.NONE;
    this.#dispatching = false;
    this.#passiveListener = false;
    this.#stopped = false;
    this.#immediateStopped = false;
    this.#syncHappyDomStateSymbols(false);
  }

  #syncHappyDomStateSymbols(dispatching?: boolean): void {
    this[eventPropagationStoppedSymbol] = this.#stopped;
    this[eventImmediatePropagationStoppedSymbol] = this.#immediateStopped;
    if (dispatching !== undefined) {
      this[eventDispatchingSymbol] = dispatching;
    }
  }
}

for (const [name, value] of [
  ["NONE", 0],
  ["CAPTURING_PHASE", 1],
  ["AT_TARGET", 2],
  ["BUBBLING_PHASE", 3]
] as const) {
  Object.defineProperty(Event, name, { enumerable: true, value });
  Object.defineProperty(Event.prototype, name, { enumerable: true, value });
}

export class CustomEvent<T = unknown> extends Event {
  readonly detail: T | null;

  constructor(type: string, init?: CustomEventInit<T> | null) {
    super(type, init);
    const options = init ?? ({} as CustomEventInit<T>);
    this.detail = options.detail ?? null;
  }

  initCustomEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    detail: T | null = null
  ): void {
    requireArgument(arguments.length, "initCustomEvent", "CustomEvent");
    if (this._dispatching) {
      return;
    }
    this.initEvent(type, bubbles, cancelable);
    defineReadonlyValue(this, "detail", detail);
  }
}

export class CloseEvent extends Event {
  readonly code: number;
  readonly reason: string;
  readonly wasClean: boolean;

  constructor(type: string, init?: CloseEventInit | null) {
    super(type, init);
    const options = init ?? ({} as CloseEventInit);
    this.wasClean = options.wasClean ?? false;
    this.code = options.code ?? 0;
    this.reason = options.reason ?? "";
  }
}

export class BlobEvent extends Event {
  readonly data: Blob;
  readonly timecode: number;

  constructor(type: string, init?: BlobEventInit | null) {
    super(type, init);
    const options = init ?? ({} as BlobEventInit);
    this.data = options.data;
    this.timecode = options.timecode ?? 0;
  }
}

export class BeforeUnloadEvent extends Event {
  #returnValue: string;

  constructor(type: string, init?: BeforeUnloadEventInit | null) {
    super(type, init);
    const options = init ?? ({} as BeforeUnloadEventInit);
    this.#returnValue = options.returnValue ?? "";
  }

  // The HTML standard's legacy returnValue is a string here, not Event's boolean.
  // @ts-expect-error A string accessor overrides Event's boolean one.
  override get returnValue(): string {
    return this.#returnValue;
  }

  // @ts-expect-error A string accessor overrides Event's boolean one.
  override set returnValue(value: string) {
    this.#returnValue = String(value);
  }
}

function defineReadonlyValue(target: object, property: string, value: unknown): void {
  Object.defineProperty(target, property, {
    configurable: true,
    enumerable: true,
    value
  });
}

export class ErrorEvent extends Event {
  readonly colno: number;
  readonly error: unknown;
  readonly filename: string;
  readonly lineno: number;
  readonly message: string;

  constructor(type: string, init?: ErrorEventInit | null) {
    super(type, init);
    const options = init ?? ({} as ErrorEventInit);
    this.message = options.message ?? "";
    this.filename = options.filename ?? "";
    this.lineno = options.lineno ?? 0;
    this.colno = options.colno ?? 0;
    this.error = options.error ?? null;
  }
}

export interface PromiseRejectionEventInit extends EventInit {
  promise: Promise<unknown>;
  reason?: unknown;
}

export class PromiseRejectionEvent extends Event {
  readonly promise: Promise<unknown>;
  readonly reason: unknown;

  constructor(type: string, init: PromiseRejectionEventInit) {
    super(type, init);
    if (init === null || typeof init !== "object" || !("promise" in init)) {
      throw new TypeError(
        "Failed to construct 'PromiseRejectionEvent': required member promise is undefined."
      );
    }
    this.promise = init.promise;
    this.reason = init.reason;
  }
}

export class HashChangeEvent extends Event {
  readonly newURL: string;
  readonly oldURL: string;

  constructor(type: string, init?: HashChangeEventInit | null) {
    super(type, init);
    const options = init ?? ({} as HashChangeEventInit);
    this.oldURL = options.oldURL ?? "";
    this.newURL = options.newURL ?? "";
  }
}

export class PageTransitionEvent extends Event {
  readonly persisted: boolean;

  constructor(type: string, init?: PageTransitionEventInit | null) {
    super(type, init);
    const options = init ?? ({} as PageTransitionEventInit);
    this.persisted = options.persisted ?? false;
  }
}

export class StorageEvent extends Event {
  readonly key: string | null;
  readonly newValue: string | null;
  readonly oldValue: string | null;
  readonly storageArea: Storage | null;
  readonly url: string;

  constructor(type: string, init?: StorageEventInit | null) {
    super(type, init);
    const options = init ?? ({} as StorageEventInit);
    this.key = options.key ?? null;
    this.oldValue = options.oldValue ?? null;
    this.newValue = options.newValue ?? null;
    this.url = options.url ?? "";
    this.storageArea = options.storageArea ?? null;
  }

  initStorageEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    key: string | null = null,
    oldValue: string | null = null,
    newValue: string | null = null,
    url = "",
    storageArea: Storage | null = null
  ): void {
    this.initEvent(type, bubbles, cancelable);
    defineReadonlyValue(this, "key", key);
    defineReadonlyValue(this, "oldValue", oldValue);
    defineReadonlyValue(this, "newValue", newValue);
    defineReadonlyValue(this, "url", String(url));
    defineReadonlyValue(this, "storageArea", storageArea);
  }
}

export class AnimationEvent extends Event {
  readonly animationName: string;
  readonly elapsedTime: number;
  readonly pseudoElement: string;

  constructor(type: string, init?: AnimationEventInit | null) {
    super(type, init);
    const options = init ?? ({} as AnimationEventInit);
    this.animationName = options.animationName ?? "";
    this.elapsedTime = options.elapsedTime ?? 0;
    this.pseudoElement = options.pseudoElement ?? "";
  }
}

export class TransitionEvent extends Event {
  readonly elapsedTime: number;
  readonly propertyName: string;
  readonly pseudoElement: string;

  constructor(type: string, init?: TransitionEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TransitionEventInit);
    this.propertyName = options.propertyName ?? "";
    this.elapsedTime = options.elapsedTime ?? 0;
    this.pseudoElement = options.pseudoElement ?? "";
  }
}

function isWindowLike(value: unknown): boolean {
  return (
    typeof value === "object" && value !== null && (value as { window?: unknown }).window === value
  );
}

export class PopStateEvent extends Event {
  readonly state: unknown;

  constructor(type: string, init?: PopStateEventInit | null) {
    super(type, init);
    const options = init ?? ({} as PopStateEventInit);
    this.state = options.state ?? null;
  }
}

export class MessageEvent<T = unknown> extends Event {
  readonly data: T | null;
  readonly lastEventId: string;
  readonly origin: string;
  readonly ports: readonly unknown[];
  readonly source: Window | null;

  constructor(type: string, init?: MessageEventInit<T> | null) {
    super(type, init);
    const options = init ?? ({} as MessageEventInit<T>);
    this.data = Object.prototype.hasOwnProperty.call(options, "data")
      ? (options as { data: T }).data
      : null;
    this.origin = options.origin ?? "";
    this.lastEventId = options.lastEventId ?? "";
    this.source = options.source ?? null;
    this.ports = options.ports ? [...options.ports] : [];
  }

  initMessageEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    data: T | null = null,
    origin = "",
    lastEventId = "",
    source: Window | null = null,
    ports: readonly unknown[] = []
  ): void {
    this.initEvent(type, bubbles, cancelable);
    defineReadonlyValue(this, "data", data);
    defineReadonlyValue(this, "origin", String(origin));
    defineReadonlyValue(this, "lastEventId", String(lastEventId));
    defineReadonlyValue(this, "source", source);
    defineReadonlyValue(this, "ports", [...ports]);
  }
}

export class UIEvent extends Event {
  readonly detail: number;
  readonly view: Window | null;

  constructor(type: string, init?: UIEventInit | null) {
    super(type, init);
    const options = init ?? ({} as UIEventInit);
    const view = options.view ?? null;
    if (
      view !== null &&
      (typeof view !== "object" || (view as { window?: unknown }).window !== view)
    ) {
      throw new TypeError(
        `Failed to construct '${new.target.name}': Failed to read the 'view' property from 'UIEventInit': The provided value is not of type 'Window'.`
      );
    }
    this.detail = options.detail ?? 0;
    this.view = view;
  }

  /**
   * The legacy which, on UIEvent.prototype as in Chromium, which ignores an init's which:
   * a mouse event's button plus one, a keyboard event's keyCode, else 0.
   */
  get which(): number {
    if (this instanceof MouseEvent) {
      return Math.max(0, this.button + 1);
    }
    return this instanceof KeyboardEvent ? this.keyCode : 0;
  }

  initUIEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    view: Window | null = null,
    detail = 0
  ): void {
    requireArgument(arguments.length, "initUIEvent", "UIEvent");
    if (this._dispatching) {
      return;
    }
    this.initEvent(type, bubbles, cancelable);
    const self = this as Mutable<UIEvent>;
    self.view = view;
    self.detail = Number(detail) | 0;
  }
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

function requireArgument(count: number, method: string, interfaceName: string): void {
  if (count === 0) {
    throw new TypeError(
      `Failed to execute '${method}' on '${interfaceName}': 1 argument required, but only 0 present.`
    );
  }
}

export class CompositionEvent extends UIEvent {
  readonly data: string;

  constructor(type: string, init?: CompositionEventInit | null) {
    super(type, init);
    const options = init ?? ({} as CompositionEventInit);
    this.data = options.data ?? "";
  }
}

export class MouseEvent extends UIEvent {
  readonly altKey: boolean;
  readonly button: number;
  readonly buttons: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly relatedTarget: EventTarget | null;
  readonly screenX: number;
  readonly screenY: number;
  readonly shiftKey: boolean;

  constructor(type: string, init?: MouseEventInit | null) {
    super(type, init);
    const options = init ?? ({} as MouseEventInit);
    this.altKey = options.altKey ?? false;
    this.relatedTarget = options.relatedTarget ?? null;
    this.button = options.button ?? 0;
    this.buttons = options.buttons ?? 0;
    this.clientX = options.clientX ?? 0;
    this.clientY = options.clientY ?? 0;
    this.ctrlKey = options.ctrlKey ?? false;
    this.metaKey = options.metaKey ?? false;
    this.screenX = options.screenX ?? 0;
    this.screenY = options.screenY ?? 0;
    this.shiftKey = options.shiftKey ?? false;
    recordExtraModifiers(this, options as Record<string, unknown>);
  }

  getModifierState(keyArg: string): boolean {
    requireModifierKey(arguments.length, "MouseEvent");
    return modifierState(this, String(keyArg));
  }

  initMouseEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    view: Window | null = null,
    detail = 0,
    screenX = 0,
    screenY = 0,
    clientX = 0,
    clientY = 0,
    ctrlKey = false,
    altKey = false,
    shiftKey = false,
    metaKey = false,
    button = 0,
    relatedTarget: EventTarget | null = null
  ): void {
    requireArgument(arguments.length, "initMouseEvent", "MouseEvent");
    if (this._dispatching) {
      return;
    }
    this.initUIEvent(type, bubbles, cancelable, view, detail);
    const self = this as Mutable<MouseEvent>;
    self.screenX = Number(screenX) | 0;
    self.screenY = Number(screenY) | 0;
    self.clientX = Number(clientX) | 0;
    self.clientY = Number(clientY) | 0;
    self.ctrlKey = Boolean(ctrlKey);
    self.altKey = Boolean(altKey);
    self.shiftKey = Boolean(shiftKey);
    self.metaKey = Boolean(metaKey);
    self.button = (Number(button) << 16) >> 16;
    self.relatedTarget = relatedTarget;
  }

  get x(): number {
    return this.clientX;
  }

  get y(): number {
    return this.clientY;
  }

  get pageX(): number {
    return this.clientX + (mouseEventView(this)?.scrollX ?? 0);
  }

  get pageY(): number {
    return this.clientY + (mouseEventView(this)?.scrollY ?? 0);
  }

  /** The offset from the target's padding edge, as Chromium computes it. */
  get offsetX(): number {
    const target = mouseEventTargetElement(this);
    if (!target) {
      return this.clientX;
    }
    return this.clientX - target.getBoundingClientRect().left - target.clientLeft;
  }

  get offsetY(): number {
    const target = mouseEventTargetElement(this);
    if (!target) {
      return this.clientY;
    }
    return this.clientY - target.getBoundingClientRect().top - target.clientTop;
  }
}

interface GeometryElement {
  getBoundingClientRect(): { left: number; top: number };
  clientLeft: number;
  clientTop: number;
  ownerDocument?: { defaultView?: { scrollX: number; scrollY: number } | null } | null;
}

function mouseEventTargetElement(event: MouseEvent): GeometryElement | null {
  const target = event.target as unknown as Partial<GeometryElement> | null;
  return target && typeof target.getBoundingClientRect === "function"
    ? (target as GeometryElement)
    : null;
}

function mouseEventView(event: MouseEvent): { scrollX: number; scrollY: number } | null {
  const view = (event as unknown as { view?: { scrollX?: unknown } | null }).view;
  if (view && typeof view.scrollX === "number") {
    return view as { scrollX: number; scrollY: number };
  }
  return mouseEventTargetElement(event)?.ownerDocument?.defaultView ?? null;
}

export class DragEvent extends MouseEvent {
  readonly dataTransfer: DataTransfer | null;

  constructor(type: string, init?: DragEventInit | null) {
    super(type, init);
    const options = init ?? ({} as DragEventInit);
    this.dataTransfer = options.dataTransfer ?? null;
  }
}

export class WheelEvent extends MouseEvent {
  static readonly DOM_DELTA_PIXEL = 0;
  static readonly DOM_DELTA_LINE = 1;
  static readonly DOM_DELTA_PAGE = 2;

  readonly DOM_DELTA_PIXEL = WheelEvent.DOM_DELTA_PIXEL;
  readonly DOM_DELTA_LINE = WheelEvent.DOM_DELTA_LINE;
  readonly DOM_DELTA_PAGE = WheelEvent.DOM_DELTA_PAGE;

  readonly deltaMode: number;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaZ: number;

  constructor(type: string, init?: WheelEventInit | null) {
    super(type, init);
    const options = init ?? ({} as WheelEventInit);
    this.deltaX = options.deltaX ?? 0;
    this.deltaY = options.deltaY ?? 0;
    this.deltaZ = options.deltaZ ?? 0;
    this.deltaMode = options.deltaMode ?? WheelEvent.DOM_DELTA_PIXEL;
  }
}

export class PointerEvent extends MouseEvent {
  readonly height: number;
  readonly isPrimary: boolean;
  readonly pointerId: number;
  readonly pointerType: string;
  readonly pressure: number;
  readonly tangentialPressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly width: number;

  constructor(type: string, init?: PointerEventInit | null) {
    super(type, init);
    const options = init ?? ({} as PointerEventInit);
    this.height = options.height ?? 1;
    this.isPrimary = options.isPrimary ?? false;
    this.pointerId = options.pointerId ?? 0;
    this.pointerType = options.pointerType ?? "";
    this.pressure = options.pressure ?? 0;
    this.tangentialPressure = options.tangentialPressure ?? 0;
    this.tiltX = options.tiltX ?? 0;
    this.tiltY = options.tiltY ?? 0;
    this.twist = options.twist ?? 0;
    this.width = options.width ?? 1;
  }

  /** A synthetic event has no coalesced or predicted events, as in Chromium. */
  getCoalescedEvents(): PointerEvent[] {
    return [];
  }

  getPredictedEvents(): PointerEvent[] {
    return [];
  }
}

export class KeyboardEvent extends UIEvent {
  declare static readonly DOM_KEY_LOCATION_STANDARD: 0;
  declare static readonly DOM_KEY_LOCATION_LEFT: 1;
  declare static readonly DOM_KEY_LOCATION_RIGHT: 2;
  declare static readonly DOM_KEY_LOCATION_NUMPAD: 3;
  readonly altKey: boolean;
  readonly charCode: number;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly isComposing: boolean;
  readonly key: string;
  readonly keyCode: number;
  readonly location: number;
  readonly metaKey: boolean;
  readonly repeat: boolean;
  readonly shiftKey: boolean;

  constructor(type: string, init?: KeyboardEventInit | null) {
    super(type, init);
    const options = init ?? ({} as KeyboardEventInit);
    this.altKey = options.altKey ?? false;
    this.charCode = options.charCode ?? 0;
    this.code = options.code ?? "";
    this.ctrlKey = options.ctrlKey ?? false;
    this.isComposing = options.isComposing ?? false;
    this.key = options.key ?? "";
    this.keyCode = options.keyCode ?? 0;
    this.location = options.location ?? 0;
    this.metaKey = options.metaKey ?? false;
    this.repeat = options.repeat ?? false;
    this.shiftKey = options.shiftKey ?? false;
    recordExtraModifiers(this, options as Record<string, unknown>);
  }

  initKeyboardEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    view: Window | null = null,
    key = "",
    location = 0,
    ctrlKey = false,
    altKey = false,
    shiftKey = false,
    metaKey = false
  ): void {
    requireArgument(arguments.length, "initKeyboardEvent", "KeyboardEvent");
    if (this._dispatching) {
      return;
    }
    this.initUIEvent(type, bubbles, cancelable, view, 0);
    const self = this as Mutable<KeyboardEvent>;
    self.key = String(key);
    self.location = Number(location) >>> 0;
    self.ctrlKey = Boolean(ctrlKey);
    self.altKey = Boolean(altKey);
    self.shiftKey = Boolean(shiftKey);
    self.metaKey = Boolean(metaKey);
  }

  getModifierState(keyArg: string): boolean {
    requireModifierKey(arguments.length, "KeyboardEvent");
    return modifierState(this, String(keyArg));
  }
}

// The location constants, on the constructor and the prototype as in WebIDL.
for (const [name, value] of [
  ["DOM_KEY_LOCATION_STANDARD", 0],
  ["DOM_KEY_LOCATION_LEFT", 1],
  ["DOM_KEY_LOCATION_RIGHT", 2],
  ["DOM_KEY_LOCATION_NUMPAD", 3]
] as const) {
  Object.defineProperty(KeyboardEvent, name, { enumerable: true, value });
  Object.defineProperty(KeyboardEvent.prototype, name, { enumerable: true, value });
}

export class InputEvent extends UIEvent {
  readonly data: string | null;
  readonly dataTransfer: unknown | null;
  readonly inputType: string;
  readonly isComposing: boolean;

  constructor(type: string, init?: InputEventInit | null) {
    super(type, init);
    const options = init ?? ({} as InputEventInit);
    this.data = options.data ?? null;
    this.dataTransfer = options.dataTransfer ?? null;
    this.inputType = options.inputType ?? "";
    this.isComposing = options.isComposing ?? false;
  }
}

export class BeforeInputEvent extends InputEvent {
  constructor(type: string, init?: BeforeInputEventInit | null) {
    super(type, init);
  }
}

export class FocusEvent extends UIEvent {
  readonly relatedTarget: EventTarget | null;

  constructor(type: string, init?: FocusEventInit | null) {
    super(type, init);
    const options = init ?? ({} as FocusEventInit);
    this.relatedTarget = options.relatedTarget ?? null;
  }
}

export class ProgressEvent extends Event {
  readonly lengthComputable: boolean;
  readonly loaded: number;
  readonly total: number;

  constructor(type: string, init?: ProgressEventInit | null) {
    super(type, init);
    const options = init ?? ({} as ProgressEventInit);
    this.lengthComputable = options.lengthComputable ?? false;
    this.loaded = options.loaded ?? 0;
    this.total = options.total ?? 0;
  }
}

export class SubmitEvent extends Event {
  readonly submitter: HTMLElement | null;

  constructor(type: string, init?: SubmitEventInit | null) {
    super(type, init);
    const options = init ?? ({} as SubmitEventInit);
    this.submitter = options.submitter ?? null;
  }
}

export interface FormDataEventInit extends EventInit {
  formData: FormData;
}

/** The event a form fires while it constructs its entry list, with the FormData being built. */
export class FormDataEvent extends Event {
  readonly formData: FormData;

  constructor(type: string, init: FormDataEventInit) {
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to construct 'FormDataEvent': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    const formData = init?.formData;
    if (formData === undefined || formData === null) {
      throw new TypeError(
        "Failed to construct 'FormDataEvent': Failed to read the 'formData' property from 'FormDataEventInit': Required member is undefined."
      );
    }
    if (!(formData instanceof FormData)) {
      throw new TypeError(
        "Failed to construct 'FormDataEvent': Failed to read the 'formData' property from 'FormDataEventInit': Failed to convert value to 'FormData'."
      );
    }
    super(type, init);
    this.formData = formData;
  }
}

export class ClipboardEvent extends Event {
  readonly clipboardData: DataTransfer | null;

  constructor(type: string, init?: ClipboardEventInit | null) {
    super(type, init);
    const options = init ?? ({} as ClipboardEventInit);
    this.clipboardData = options.clipboardData ?? null;
  }
}

export class MutationEvent extends Event {
  static readonly MODIFICATION = 1;
  static readonly ADDITION = 2;
  static readonly REMOVAL = 3;

  readonly MODIFICATION = MutationEvent.MODIFICATION;
  readonly ADDITION = MutationEvent.ADDITION;
  readonly REMOVAL = MutationEvent.REMOVAL;

  readonly attrChange: number;
  readonly attrName: string;
  readonly newValue: string;
  readonly prevValue: string;
  readonly relatedNode: EventTarget | null;

  constructor(type: string, init?: MutationEventInit | null) {
    super(type, init);
    const options = init ?? ({} as MutationEventInit);
    this.relatedNode = options.relatedNode ?? null;
    this.prevValue = options.prevValue ?? "";
    this.newValue = options.newValue ?? "";
    this.attrName = options.attrName ?? "";
    this.attrChange = options.attrChange ?? 0;
  }

  initMutationEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    relatedNode: EventTarget | null = null,
    prevValue = "",
    newValue = "",
    attrName = "",
    attrChange = 0
  ): void {
    this.initEvent(type, bubbles, cancelable);
    defineReadonlyValue(this, "relatedNode", relatedNode);
    defineReadonlyValue(this, "prevValue", String(prevValue));
    defineReadonlyValue(this, "newValue", String(newValue));
    defineReadonlyValue(this, "attrName", String(attrName));
    defineReadonlyValue(this, "attrChange", Number(attrChange));
  }
}

export class TextEvent extends UIEvent {
  readonly data: string;

  constructor(type: string, init?: TextEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TextEventInit);
    this.data = options.data ?? "";
  }

  initTextEvent(
    type: string,
    bubbles = false,
    cancelable = false,
    view: Window | null = null,
    data = ""
  ): void {
    this.initEvent(type, bubbles, cancelable);
    defineReadonlyValue(this, "view", view);
    defineReadonlyValue(this, "data", String(data));
  }
}

export class TimeEvent extends Event {
  readonly detail: number;
  readonly view: Window | null;

  constructor(type: string, init?: TimeEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TimeEventInit);
    this.view = options.view ?? null;
    this.detail = options.detail ?? 0;
  }

  initTimeEvent(type: string, view: Window | null = null, detail = 0): void {
    this.initEvent(type, false, false);
    defineReadonlyValue(this, "view", view);
    defineReadonlyValue(this, "detail", Number(detail));
  }
}

export class TrackEvent extends Event {
  readonly track: unknown | null;

  constructor(type: string, init?: TrackEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TrackEventInit);
    this.track = options.track ?? null;
  }
}

export class WebGLContextEvent extends Event {
  readonly statusMessage: string;

  constructor(type: string, init?: WebGLContextEventInit | null) {
    super(type, init);
    const options = init ?? ({} as WebGLContextEventInit);
    this.statusMessage = options.statusMessage ?? "";
  }
}

export class Touch {
  readonly clientX: number;
  readonly clientY: number;
  readonly force: number;
  readonly identifier: number;
  readonly pageX: number;
  readonly pageY: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly rotationAngle: number;
  readonly screenX: number;
  readonly screenY: number;
  readonly target: EventTarget;

  constructor(init: TouchInit) {
    this.clientX = init.clientX ?? 0;
    this.clientY = init.clientY ?? 0;
    this.force = init.force ?? 0;
    this.identifier = init.identifier;
    this.pageX = init.pageX ?? 0;
    this.pageY = init.pageY ?? 0;
    this.radiusX = init.radiusX ?? 0;
    this.radiusY = init.radiusY ?? 0;
    this.rotationAngle = init.rotationAngle ?? 0;
    this.screenX = init.screenX ?? 0;
    this.screenY = init.screenY ?? 0;
    this.target = init.target;
  }
}

export class TouchEvent extends UIEvent {
  readonly altKey: boolean;
  readonly changedTouches: readonly Touch[];
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly targetTouches: readonly Touch[];
  readonly touches: readonly Touch[];

  constructor(type: string, init?: TouchEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TouchEventInit);
    this.altKey = options.altKey ?? false;
    this.changedTouches = options.changedTouches ?? [];
    this.ctrlKey = options.ctrlKey ?? false;
    this.metaKey = options.metaKey ?? false;
    this.shiftKey = options.shiftKey ?? false;
    this.targetTouches = options.targetTouches ?? [];
    this.touches = options.touches ?? [];
    recordExtraModifiers(this, options as Record<string, unknown>);
  }

  getModifierState(keyArg: string): boolean {
    requireModifierKey(arguments.length, "TouchEvent");
    return modifierState(this, String(keyArg));
  }
}

interface ListenerRecord {
  callback: EventListenerCallback;
  capture: boolean;
  once: boolean;
  passive: boolean;
  // Set when the listener is removed, so a dispatch that copied the list skips it.
  removed: boolean;
  // `on${type}` for the slot an event handler property holds among the listeners, else null.
  handler: string | null;
}

function listenerSignal(signal: unknown): AbortSignal {
  // An AbortSignal of another realm, such as a test runner's own context, is accepted too.
  if (
    !(signal instanceof AbortSignal) &&
    !(
      typeof signal === "object" &&
      signal !== null &&
      typeof (signal as AbortSignal).addEventListener === "function" &&
      typeof (signal as AbortSignal).aborted === "boolean"
    )
  ) {
    throw new TypeError(
      "Failed to execute 'addEventListener' on 'EventTarget': Failed to read the 'signal' property from 'AddEventListenerOptions': Failed to convert value to 'AbortSignal'."
    );
  }
  return signal as AbortSignal;
}

// The callback of an event handler's slot. It is never called; the slot runs the handler.
const eventHandlerSlotCallback: EventListenerCallback = () => {};

// Set by EventTarget's static block, which can read its private field.
let eventListenersFor: (
  target: EventTarget,
  create?: boolean
) => Map<string, ListenerRecord[]> | undefined;

// Listener maps of objects that borrow EventTarget's methods without being constructed as one,
// such as a global object the methods were copied onto, or a Proxy of a target, which defines
// the property on the target it wraps. Targets look there only once some map was stored so.
const foreignEventListenersKey = Symbol("NativeDOM.eventListeners");
let hasForeignEventListeners = false;
// Long listener lists, and every callback object ever added to one while it was long; see
// `addEventListener`. Short lists are scanned instead: a WeakSet entry per callback made every
// listener survive scavenges as an ephemeron (Vue Test Utils adds about 100 closures per mount).
const LONG_LISTENER_LIST = 32;
const longListenerLists = new WeakSet<ListenerRecord[]>();
const longListCallbacks = new WeakSet<object>();
const attributeEventHandlerCache = new WeakMap<
  EventTarget,
  Map<string, { handler: EventHandler | null; version: number }>
>();
// Desktop Chromium (checked in Chromium 158) exposes no ontouch* handlers: it adds them only
// with touch input ("expose legacy touch event APIs"), and document.createEvent("TouchEvent")
// follows the same switch. TouchEvent and Touch stay constructible.
const eventHandlerAttributes = [
  "abort",
  "afterprint",
  "animationcancel",
  "animationend",
  "animationiteration",
  "animationstart",
  "appinstalled",
  "auxclick",
  "beforecopy",
  "beforecut",
  "beforeinput",
  "beforeinstallprompt",
  "beforematch",
  "beforepaste",
  "beforeprint",
  "beforetoggle",
  "beforeunload",
  "beforexrselect",
  "blur",
  "cancel",
  "canplay",
  "canplaythrough",
  "change",
  "click",
  "close",
  "command",
  "compositionend",
  "compositionstart",
  "compositionupdate",
  "contentvisibilityautostatechange",
  "contextlost",
  "contextmenu",
  "contextrestored",
  "copy",
  "cut",
  "cuechange",
  "dblclick",
  "devicemotion",
  "deviceorientation",
  "deviceorientationabsolute",
  "drag",
  "dragend",
  "dragenter",
  "dragleave",
  "dragover",
  "dragstart",
  "drop",
  "durationchange",
  "emptied",
  "ended",
  "error",
  "focus",
  "focusin",
  "focusout",
  "formdata",
  "fullscreenchange",
  "fullscreenerror",
  "gamepadconnected",
  "gamepaddisconnected",
  "gotpointercapture",
  "hashchange",
  "input",
  "invalid",
  "keydown",
  "keypress",
  "keyup",
  "languagechange",
  "load",
  "loadeddata",
  "loadedmetadata",
  "loadstart",
  "lostpointercapture",
  "mousedown",
  "mouseenter",
  "mouseleave",
  "message",
  "messageerror",
  "mousemove",
  "mouseout",
  "mouseover",
  "mouseup",
  "mousewheel",
  "offline",
  "online",
  "pagehide",
  "pagereveal",
  "pageshow",
  "pageswap",
  "paste",
  "pause",
  "play",
  "playing",
  "pointercancel",
  "pointerdown",
  "pointerenter",
  "pointerleave",
  "pointermove",
  "pointerout",
  "pointerover",
  "pointerrawupdate",
  "pointerup",
  "popstate",
  "progress",
  "ratechange",
  "rejectionhandled",
  "reset",
  "resize",
  "scroll",
  "scrollend",
  "scrollsnapchange",
  "scrollsnapchanging",
  "search",
  "securitypolicyviolation",
  "seeked",
  "seeking",
  "select",
  "selectstart",
  "selectionchange",
  "slotchange",
  "stalled",
  "storage",
  "submit",
  "suspend",
  "timeupdate",
  "toggle",
  "transitioncancel",
  "transitionend",
  "transitionrun",
  "transitionstart",
  "unhandledrejection",
  "unload",
  "visibilitychange",
  "volumechange",
  "waiting",
  "webkitanimationend",
  "webkitanimationiteration",
  "webkitanimationstart",
  "webkitfullscreenchange",
  "webkitfullscreenerror",
  "webkittransitionend",
  "webglcontextcreationerror",
  "webglcontextlost",
  "webglcontextrestored",
  "wheel"
] as const;
const eventHandlers = new WeakMap<EventTarget, Map<string, EventHandler | null>>();
// The prefixed handlers listen for camel-cased event types (the HTML Standard's event handler
// event types), unlike their lowercase attribute names.
const legacyHandlerEventTypes: Record<string, string> = {
  webkitanimationend: "webkitAnimationEnd",
  webkitanimationiteration: "webkitAnimationIteration",
  webkitanimationstart: "webkitAnimationStart",
  webkittransitionend: "webkitTransitionEnd"
};
// The DOM Standard's invoke runs these legacy types' listeners for a trusted event when the
// target has no listener of its own type.
const legacyEventTypes = new Map([
  ["animationend", "webkitAnimationEnd"],
  ["animationiteration", "webkitAnimationIteration"],
  ["animationstart", "webkitAnimationStart"],
  ["transitionend", "webkitTransitionEnd"]
]);

type EventPath = (EventTarget | null)[];
/** A target whose event path may leave ancestors that cannot observe the event as null. */
type EventTargetWithPath = EventTarget & {
  _eventPath?: (event: Event) => EventPath;
  _resolveEventPathEntry?: (path: EventPath, index: number, force: boolean) => EventTarget | null;
};
type EventHandler = (event: Event) => unknown;
type EventTargetWithAttributeHandler = EventTarget & {
  _document?: { _mayHaveEventHandlerAttribute(target: object | null): boolean };
  document?: { defaultView?: unknown };
  getAttribute?: (name: string) => string | null;
  ownerDocument?: { defaultView?: unknown };
  window?: unknown;
};

export class EventTarget {
  // Set in the constructor, so every target has the same shape whether or not it has
  // listeners; adding a property to the first target that gets one changed its hidden class.
  #listeners: Map<string, ListenerRecord[]> | null = null;

  static {
    eventListenersFor = (target, create = true) => {
      if (!(#listeners in target)) {
        return foreignEventListenersFor(target, create);
      }
      let listeners = target.#listeners;
      if (hasForeignEventListeners) {
        listeners = adoptForeignEventListeners(target, listeners);
        target.#listeners = listeners;
      }
      if (listeners === null && create) {
        listeners = new Map();
        target.#listeners = listeners;
      }
      return listeners ?? undefined;
    };
  }

  get [Symbol.toStringTag](): string {
    return this.constructor.name;
  }

  addEventListener(
    type: string,
    listener: EventListenerCallback | null,
    options: EventListenerOptions = false
  ): void {
    // Read the options without building a normalized copy: this runs for every listener.
    // As in the DOM standard, they are read even when the callback is null.
    let capture: boolean;
    let once = false;
    let passive: boolean | undefined;
    let signal: AbortSignal | undefined;
    if (typeof options === "object" && options !== null) {
      capture = Boolean(options.capture);
      once = Boolean(options.once);
      passive = options.passive === undefined ? undefined : Boolean(options.passive);
      if (options.signal !== undefined) {
        signal = listenerSignal(options.signal);
      }
    } else {
      capture = Boolean(options);
    }
    if (!listener || signal?.aborted) {
      return;
    }
    const listenerMap = eventListenersFor(this)!;
    let listeners = listenerMap.get(type);
    if (!listeners) {
      listeners = [];
      listenerMap.set(type, listeners);
    }
    // On a long list, a callback never added to a long list (such as the
    // fresh closure each MediaQueryList adds to its window) cannot be a
    // duplicate, so skip the scan that made long lists quadratic to build.
    // Every callback of a list marked long is in longListCallbacks.
    const isObject = typeof listener === "function" || typeof listener === "object";
    let long = false;
    if (listeners.length >= LONG_LISTENER_LIST) {
      long = true;
      if (!longListenerLists.has(listeners)) {
        markLongListenerList(listeners);
      }
      if (
        (!isObject || longListCallbacks.has(listener)) &&
        indexOfListener(listeners, listener, capture) !== -1
      ) {
        return;
      }
    } else {
      if (indexOfListener(listeners, listener, capture) !== -1) {
        return;
      }
      // A list marked long that shrank keeps its mark, so its callbacks still go in the set.
      long = isObject && longListenerLists.has(listeners);
    }
    if (long && isObject) {
      longListCallbacks.add(listener);
    }
    const record: ListenerRecord = {
      callback: listener,
      capture,
      once,
      passive: passive ?? defaultPassive(this, type),
      removed: false,
      handler: null
    };
    listeners.push(record);
    if (signal !== undefined) {
      // The signal's abort removes this registration only, not one the same callback made
      // again after a removeEventListener (DOM "add an event listener", step 6).
      const list = listeners;
      signal.addEventListener(
        "abort",
        () => {
          if (record.removed) {
            return;
          }
          record.removed = true;
          const index = list.indexOf(record);
          if (index !== -1) {
            list.splice(index, 1);
          }
        },
        { once: true }
      );
    }
  }

  removeEventListener(
    type: string,
    listener: EventListenerCallback | null,
    options: EventListenerOptions = false
  ): void {
    const capture =
      typeof options === "object" && options !== null ? Boolean(options.capture) : Boolean(options);
    if (!listener) {
      return;
    }
    const listeners = eventListenersFor(this, false)?.get(type);
    if (!listeners) {
      return;
    }
    const index = indexOfListener(listeners, listener, capture);
    if (index !== -1) {
      listeners[index]!.removed = true;
      listeners.splice(index, 1);
    }
  }

  dispatchEvent(event: Event): boolean {
    if (!(event instanceof Event)) {
      throw new TypeError(
        "Failed to execute 'dispatchEvent' on 'EventTarget': parameter 1 is not of type 'Event'."
      );
    }
    if (event._dispatching || !event._initialized) {
      throw new DOMException(
        "Failed to execute 'dispatchEvent' on 'EventTarget': The event is already being dispatched or has not been initialized.",
        "InvalidStateError"
      );
    }

    const pathProvider = this as EventTargetWithPath;
    const path =
      typeof pathProvider._eventPath === "function" ? pathProvider._eventPath(event) : [this];
    const retargeted = retargetedTargets(path);
    event._startDispatch(this, path);
    // window.event: the event being dispatched, except to listeners in a shadow tree.
    const previousWindowEvent = currentWindowEvent;
    currentWindowEvent = event;
    // A stopPropagation() call before dispatch stops it before any listener runs.
    const stoppedBeforeDispatch = event._propagationStopped;

    // As in the DOM standard, capture listeners run from the root down to the target, then
    // the other listeners from the target up. Entries that are their own retargeted target,
    // the target and shadow hosts, run at AT_TARGET in both passes, and their non-capture
    // listeners run even when the event does not bubble. Once propagation stops, later
    // entries are skipped, including the target's non-capture listeners. The target has
    // its own calls so that they stay monomorphic.
    for (let index = stoppedBeforeDispatch ? 0 : path.length - 1; index >= 1; index--) {
      const current = path[index] ?? pathProvider._resolveEventPathEntry?.(path, index, false);
      if (!current) {
        continue;
      }
      const target = retargeted ? retargeted[index] : this;
      if (retargeted) {
        currentWindowEvent = isInShadowTree(current) ? undefined : event;
      }
      event._setTarget(target);
      event._setCurrentTarget(current);
      event._setEventPhase(current === target ? Event.AT_TARGET : Event.CAPTURING_PHASE);
      current._invoke(event, true);
      if (event._propagationStopped) {
        break;
      }
    }

    if (!event._propagationStopped) {
      if (retargeted) {
        currentWindowEvent = isInShadowTree(this) ? undefined : event;
      }
      event._setTarget(this);
      event._setCurrentTarget(this);
      event._setEventPhase(Event.AT_TARGET);
      this._invoke(event, true);
      if (!event._propagationStopped) {
        this._invoke(event, false);
      }
    }

    const bubbles = event.bubbles;
    if (!event._propagationStopped && (bubbles || retargeted)) {
      // As in Chromium (HTMLFormElement::HandleLocalEvents), a submit or reset event
      // that bubbles to a form other than its target stops there, so an outer form's
      // listeners don't see a nested form's submission.
      const stopsAtForm = event.type === "submit" || event.type === "reset";
      for (let index = 1; index < path.length; index++) {
        const entry = path[index];
        const target = retargeted ? retargeted[index] : this;
        // Unwrapped (null) entries are never targets.
        if (!bubbles && entry !== target) {
          continue;
        }
        const current = entry ?? pathProvider._resolveEventPathEntry?.(path, index, false);
        if (!current) {
          continue;
        }
        if (retargeted) {
          currentWindowEvent = isInShadowTree(current) ? undefined : event;
        }
        if (stopsAtForm && current !== target && isHTMLFormElement(current)) {
          event.stopPropagation();
          break;
        }
        event._setTarget(target);
        event._setCurrentTarget(current);
        event._setEventPhase(current === target ? Event.AT_TARGET : Event.BUBBLING_PHASE);
        current._invoke(event, false);
        if (event._propagationStopped) {
          break;
        }
      }
    }

    currentWindowEvent = previousWindowEvent;
    event._setTarget(this);
    event._finishDispatch();
    return !event.defaultPrevented;
  }

  _invoke(event: Event, capture: boolean): void {
    const listeners = eventListenersFor(this, false)?.get(event.type);
    // A handler set through its property runs from its slot among the listeners, as in
    // Chromium; one that only a content attribute set runs after them.
    let ranHandlerSlot = false;
    if (listeners !== undefined && listeners.length > 0) {
      if (listeners.length === 1) {
        // Nothing a lone listener adds or removes changes what runs, so it needs no copy.
        const record = listeners[0];
        if (record.handler !== null) {
          ranHandlerSlot = true;
          if (!capture) {
            runEventHandler(this, event, record.handler);
          }
        } else if (record.capture === capture) {
          runListener(this, event, record);
        }
      } else {
        // The listeners registered when the phase starts run, even if one removes another.
        for (const record of listeners.slice()) {
          if (record.handler !== null) {
            ranHandlerSlot = true;
          }
          if (record.capture !== capture || record.removed) {
            continue;
          }
          if (record.handler !== null) {
            runEventHandler(this, event, record.handler);
          } else {
            runListener(this, event, record);
          }
          if (event._immediatePropagationStopped) {
            break;
          }
        }
      }
    }
    let ranAttributeHandler = false;
    if (
      !capture &&
      !ranHandlerSlot &&
      !event._immediatePropagationStopped &&
      this.constructor !== EventTarget
    ) {
      const handler = (this as Record<string, unknown>)[eventHandlerPropertyName(event.type)];
      if (typeof handler === "function") {
        ranAttributeHandler = true;
        try {
          invokeEventHandler(this, event, handler);
        } catch (error) {
          reportListenerError(this, error);
        }
      }
    }
    if (
      (listeners === undefined || listeners.length === 0) &&
      !ranAttributeHandler &&
      event.isTrusted
    ) {
      invokeLegacyType(this, event, capture);
    }
  }
  attachEvent(type: string, listener: EventListenerCallback | null): void {
    this.addEventListener(normalizeLegacyEventType(type), listener);
  }

  detachEvent(type: string, listener: EventListenerCallback | null): void {
    this.removeEventListener(normalizeLegacyEventType(type), listener);
  }

  [eventTargetDestroySymbol](): void {
    eventListenersFor(this, false)?.clear();
    eventHandlers.delete(this);
  }
}

/**
 * Runs a trusted animation or transition event's listeners of its legacy type when the target
 * has none of its own type, which an attribute-only handler counts as in the capture phase.
 */
function invokeLegacyType(target: EventTarget, event: Event, capture: boolean): void {
  const type = event.type;
  const legacyType = legacyEventTypes.get(type);
  if (legacyType === undefined) {
    return;
  }
  if (
    capture &&
    target.constructor !== EventTarget &&
    typeof (target as unknown as Record<string, unknown>)[eventHandlerPropertyName(type)] ===
      "function"
  ) {
    return;
  }
  event._setType(legacyType);
  try {
    target._invoke(event, capture);
  } finally {
    event._setType(type);
  }
}

function runEventHandler(target: EventTarget, event: Event, name: string): void {
  const handler = (target as unknown as Record<string, unknown>)[name];
  if (typeof handler === "function") {
    try {
      invokeEventHandler(target, event, handler);
    } catch (error) {
      reportListenerError(target, error);
    }
  }
}

function invokeEventHandler(target: EventTarget, event: Event, handler: Function): void {
  // A window's onerror is an OnErrorEventHandler: it gets the error's
  // fields as arguments, and returning true cancels the event.
  if (event instanceof ErrorEvent && event.type === "error" && isWindowTarget(target)) {
    const result: unknown = handler.call(
      target,
      event.message,
      event.filename,
      event.lineno,
      event.colno,
      event.error
    );
    if (result === true) {
      event.preventDefault();
    }
  } else {
    handler.call(target, event);
  }
}

let currentWindowEvent: Event | undefined;

/** The window's current event (window.event), as the DOM standard sets it during dispatch. */
export function windowEvent(): Event | undefined {
  return currentWindowEvent;
}

function isInShadowTree(target: EventTarget): boolean {
  const node = target as { getRootNode?: () => unknown; nodeType?: number };
  if (typeof node.nodeType !== "number" || typeof node.getRootNode !== "function") {
    return false;
  }
  const root = node.getRootNode() as { nodeType?: number; host?: unknown } | null;
  return root?.nodeType === 11 && root.host != null;
}

const eventHandlerPropertyNames = new Map<string, string>();

/**
 * `on${type}`, reused across dispatches: a freshly concatenated key must be flattened and
 * looked up in V8's string table on every property read.
 */
function eventHandlerPropertyName(type: string): string {
  let name = eventHandlerPropertyNames.get(type);
  if (name === undefined) {
    if (eventHandlerPropertyNames.size >= 1024) {
      eventHandlerPropertyNames.clear();
    }
    // A prefixed type's handler is lowercase: onwebkitanimationend for webkitAnimationEnd.
    name = type.startsWith("webkit") ? `on${type.toLowerCase()}` : `on${type}`;
    eventHandlerPropertyNames.set(type, name);
  }
  return name;
}

function normalizeLegacyEventType(type: string): string {
  const normalized = String(type);
  return normalized.startsWith("on") ? normalized.slice(2) : normalized;
}

/**
 * The event target seen at each path index: the host of the nearest shadow root before that
 * index, or `path[0]`. Returns null when no shadow root is in the path, so every index sees
 * `path[0]`.
 */
function retargetedTargets(path: EventPath): EventTarget[] | null {
  if (!path.some(isShadowRootLike)) {
    return null;
  }
  // Retarget the target against each entry: it climbs to its shadow host
  // while its tree does not contain the entry, so a slotted light-DOM target
  // stays itself at the host, and a target inside a shadow tree becomes the
  // host outside it.
  const target = path[0]!;
  let previous = target;
  return path.map((entry) => {
    // Null entries are unwrapped light-DOM elements; they see what the
    // entry before them saw.
    previous = entry ? retarget(target, entry) : previous;
    return previous;
  });
}

type TreeNode = EventTarget & {
  getRootNode?: () => unknown;
  host?: unknown;
  mode?: unknown;
  nodeName?: unknown;
  parentNode?: unknown;
};

function isShadowRootLike(entry: EventTarget | null): boolean {
  const node = entry as TreeNode | null;
  return node?.nodeName === "#document-fragment" && node.host instanceof EventTarget;
}

function isClosedShadowRoot(entry: EventTarget | null): boolean {
  return isShadowRootLike(entry) && (entry as TreeNode).mode === "closed";
}

function retarget(target: EventTarget, against: EventTarget): EventTarget {
  let current = target as TreeNode;
  while (true) {
    const root = current.getRootNode?.() as TreeNode | undefined;
    if (!root || !isShadowRootLike(root) || containsAcrossShadows(root, against)) {
      return current;
    }
    current = root.host as TreeNode;
  }
}

// Whether `root` is a shadow-including inclusive ancestor of `node`.
function containsAcrossShadows(root: TreeNode, node: EventTarget): boolean {
  let current: TreeNode | undefined = node as TreeNode;
  while (current) {
    const currentRoot = current.getRootNode?.() as TreeNode | undefined;
    if (currentRoot === root || current === root) {
      return true;
    }
    current = isShadowRootLike(currentRoot ?? null) ? (currentRoot!.host as TreeNode) : undefined;
  }
  return false;
}

// A slot in the path because the entry before it is assigned to it, in a
// closed shadow tree.
function isSlotInClosedTree(path: readonly EventTarget[], index: number): boolean {
  const entry = path[index] as TreeNode;
  if (entry?.nodeName !== "SLOT" || index === 0) {
    return false;
  }
  const previous = path[index - 1] as TreeNode;
  return (
    previous.parentNode !== entry &&
    isClosedShadowRoot((entry.getRootNode?.() ?? null) as EventTarget | null)
  );
}

/**
 * composedPath() as the DOM Standard defines it: the path without the
 * nodes of closed shadow trees that `currentTarget` is outside of.
 */
function visibleComposedPath(
  path: readonly EventTarget[],
  currentTarget: EventTarget
): EventTarget[] {
  const composed: EventTarget[] = [currentTarget];
  let currentTargetIndex = 0;
  let currentTargetHiddenLevel = 0;
  for (let index = path.length - 1; index >= 0; index--) {
    if (isClosedShadowRoot(path[index])) {
      currentTargetHiddenLevel++;
    }
    if (path[index] === currentTarget) {
      currentTargetIndex = index;
      break;
    }
    if (isSlotInClosedTree(path, index)) {
      currentTargetHiddenLevel--;
    }
  }
  let currentHiddenLevel = currentTargetHiddenLevel;
  let maxHiddenLevel = currentTargetHiddenLevel;
  for (let index = currentTargetIndex - 1; index >= 0; index--) {
    if (isClosedShadowRoot(path[index])) {
      currentHiddenLevel++;
    }
    if (currentHiddenLevel <= maxHiddenLevel) {
      composed.unshift(path[index]);
    }
    if (isSlotInClosedTree(path, index)) {
      currentHiddenLevel--;
      maxHiddenLevel = Math.min(maxHiddenLevel, currentHiddenLevel);
    }
  }
  currentHiddenLevel = currentTargetHiddenLevel;
  maxHiddenLevel = currentTargetHiddenLevel;
  for (let index = currentTargetIndex + 1; index < path.length; index++) {
    if (isSlotInClosedTree(path, index)) {
      currentHiddenLevel++;
    }
    if (currentHiddenLevel <= maxHiddenLevel) {
      composed.push(path[index]);
    }
    if (isClosedShadowRoot(path[index])) {
      currentHiddenLevel--;
      maxHiddenLevel = Math.min(maxHiddenLevel, currentHiddenLevel);
    }
  }
  return composed;
}

/**
 * Where errors nothing handled go once the window has reported them: the host's
 * uncaught exceptions and unhandled rejections, for windows created with
 * `uncaughtErrors: "host"` (the test environments), so they fail the test as
 * they do under jsdom and happy-dom. Other windows keep them in the virtual
 * console.
 */
const hostErrorWindows = new WeakSet<object>();
// Captured at load, so a test's fake timers can't hold an uncaught error back.
const hostSetImmediate = globalThis.setImmediate.bind(globalThis);

export function reportUncaughtErrorsToHost(window: object): void {
  hostErrorWindows.add(window);
}

// The test environments make the document's defaultView their own global, so look
// through it to the Window that created the document.
function reportsToHost(window: object): boolean {
  if (hostErrorWindows.has(window)) {
    return true;
  }
  const associated = (window as { document?: { _associatedWindow?: object | null } }).document
    ?._associatedWindow;
  return associated != null && hostErrorWindows.has(associated);
}

/** Reports `error` as an uncaught exception of the window `target` belongs to. */
export function reportException(target: EventTarget, error: unknown): void {
  reportListenerError(target, error);
}

function reportListenerError(target: EventTarget, error: unknown): void {
  const window = windowForEventTarget(target);
  if (!window) {
    throw error;
  }
  happyDOMApiOf(window)?.virtualConsolePrinter._write(error);
  // An error thrown while an error is being reported (by onerror, say) is not reported again.
  if (reportingError) {
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  // The event is cancelable: a page handler that calls preventDefault() marks the
  // error handled, and Chromium then logs nothing.
  const errorEvent = new ErrorEvent("error", { cancelable: true, error, message });
  reportingError = true;
  let handled: boolean;
  try {
    handled = !window.dispatchEvent(errorEvent);
  } finally {
    reportingError = false;
  }
  if (!handled && reportsToHost(window)) {
    throwToHost(error);
  }
}

// The promises listener and timer callbacks returned, by the target they ran for.
// A native promise of any realm. A spoofed tag is harmless: Node never reports one.
function isPromise(value: unknown): value is Promise<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.prototype.toString.call(value) === "[object Promise]"
  );
}

const returnedPromises = new WeakMap<Promise<unknown>, EventTarget>();
let rejectionHookInstalled = false;

/**
 * Notes a promise an event listener or timer callback returned. A browser ignores the
 * return value, so the promise is left alone: code that handles it elsewhere keeps it
 * handled. If it rejects and nothing handles it, Node's unhandled rejection report is
 * turned into the window's `unhandledrejection` event first (see
 * `installRejectionHook`), as in Chromium.
 */
export function noteReturnedPromise(target: EventTarget, value: unknown): void {
  // Only a native promise, of any realm (Jest runs tests in a vm context): Node tracks
  // no other thenable, and Chromium never calls `then` on a returned one.
  if (!isPromise(value)) {
    return;
  }
  returnedPromises.set(value, target);
  if (!rejectionHookInstalled) {
    installRejectionHook();
  }
}

/**
 * Node reports a rejected promise that is still unhandled once microtasks drain, through
 * `process.emit("unhandledRejection")`, and treats it as handled when that returns true.
 * Wrapping `emit` lets a returned promise's report go to its window first: a handler that
 * cancels the event, or a window that doesn't report to the host, keeps it from Node's
 * listeners, as `preventDefault()` does in a browser.
 */
function installRejectionHook(): void {
  rejectionHookInstalled = true;
  type Emit = (this: unknown, name: string | symbol, ...args: unknown[]) => boolean;
  const hostProcess = globalThis.process as unknown as { emit?: Emit } | undefined;
  if (!hostProcess || typeof hostProcess.emit !== "function") {
    return;
  }
  const emit = hostProcess.emit;
  hostProcess.emit = function (name, ...args) {
    if (name === "unhandledRejection") {
      const promise = args[1] as Promise<unknown>;
      const target = isPromise(promise) ? returnedPromises.get(promise) : undefined;
      if (target) {
        returnedPromises.delete(promise);
        if (!reportUnhandledRejection(target, promise, args[0])) {
          return true;
        }
      }
    }
    return Reflect.apply(emit, this, [name, ...args]);
  } satisfies Emit;
}

/**
 * Reports a rejected promise nothing handled at its window: an `unhandledrejection` event,
 * as in Chromium. Returns whether the host should see it too: when no handler canceled
 * the event and the window reports to the host (or no window is left to report it).
 */
function reportUnhandledRejection(
  target: EventTarget,
  promise: Promise<unknown>,
  reason: unknown
): boolean {
  const window = windowForEventTarget(target);
  if (!window) {
    return true;
  }
  happyDOMApiOf(window)?.virtualConsolePrinter._write(reason);
  const event = new PromiseRejectionEvent("unhandledrejection", {
    cancelable: true,
    promise,
    reason
  });
  const handled = !window.dispatchEvent(event);
  return !handled && reportsToHost(window);
}

function throwToHost(error: unknown): void {
  // As jsdom's Vitest and Jest environments do: their runners listen for
  // uncaught exceptions and fail the test. Without a listener, throw it from a
  // task of its own, where Node treats it as uncaught.
  const hostProcess = globalThis.process;
  if (hostProcess && hostProcess.listenerCount("uncaughtException") > 0) {
    hostProcess.emit("uncaughtException", error as Error, "uncaughtException");
    return;
  }
  hostSetImmediate(() => {
    throw error;
  });
}

let reportingError = false;

function isWindowTarget(target: EventTarget): boolean {
  return (target as { window?: unknown }).window === target;
}

function windowForEventTarget(target: EventTarget): Window | null {
  const candidate = target as EventTarget & {
    defaultView?: Window | null;
    document?: { defaultView?: Window | null };
    ownerDocument?: { defaultView?: Window | null } | null;
    window?: Window;
  };
  return (
    candidate.ownerDocument?.defaultView ??
    candidate.document?.defaultView ??
    candidate.defaultView ??
    (candidate.window === candidate ? candidate.window : null) ??
    null
  );
}

function foreignEventListenersFor(
  target: object,
  create: boolean
): Map<string, ListenerRecord[]> | undefined {
  const withListeners = target as { [foreignEventListenersKey]?: Map<string, ListenerRecord[]> };
  if (!withListeners[foreignEventListenersKey] && create) {
    hasForeignEventListeners = true;
    Object.defineProperty(withListeners, foreignEventListenersKey, {
      configurable: true,
      value: new Map<string, ListenerRecord[]>()
    });
  }
  return withListeners[foreignEventListenersKey];
}

/**
 * Takes over the map a Proxy of `target` stored on it, merging it into the target's own, and
 * leaves the merged map there so later registrations through the Proxy go to it as well.
 */
function adoptForeignEventListeners(
  target: EventTarget,
  own: Map<string, ListenerRecord[]> | null
): Map<string, ListenerRecord[]> | null {
  const foreign = foreignEventListenersFor(target, false);
  if (foreign === undefined || foreign === own) {
    return own;
  }
  if (own !== null) {
    for (const [type, records] of foreign) {
      const ownRecords = own.get(type);
      if (!ownRecords) {
        own.set(type, records);
        continue;
      }
      for (const record of records) {
        if (indexOfListener(ownRecords, record.callback, record.capture) === -1) {
          ownRecords.push(record);
          const callback = record.callback;
          if (
            longListenerLists.has(ownRecords) &&
            (typeof callback === "function" || typeof callback === "object")
          ) {
            longListCallbacks.add(callback);
          }
        }
      }
    }
  }
  const merged = own ?? foreign;
  Object.defineProperty(target, foreignEventListenersKey, { configurable: true, value: merged });
  return merged;
}

function runListener(target: EventTarget, event: Event, record: ListenerRecord): void {
  if (record.once) {
    target.removeEventListener(event.type, record.callback, record.capture);
  }
  event._setPassiveListener(record.passive);
  try {
    const result =
      typeof record.callback === "function"
        ? record.callback.call(target, event)
        : record.callback.handleEvent(event);
    noteReturnedPromise(target, result);
  } catch (error) {
    reportListenerError(target, error);
  }
  event._setPassiveListener(false);
}

function markLongListenerList(listeners: ListenerRecord[]): void {
  longListenerLists.add(listeners);
  for (const record of listeners) {
    const callback = record.callback;
    if (typeof callback === "function" || typeof callback === "object") {
      longListCallbacks.add(callback);
    }
  }
}

function indexOfListener(
  listeners: readonly ListenerRecord[],
  callback: EventListenerCallback,
  capture: boolean
): number {
  for (let index = 0; index < listeners.length; index++) {
    const record = listeners[index];
    if (record.callback === callback && record.capture === capture) {
      return index;
    }
  }
  return -1;
}

const defaultPassiveTypes = new Set(["touchstart", "touchmove", "wheel", "mousewheel"]);

/**
 * The DOM Standard's default passive value: true for touch and wheel
 * listeners on the window, the document, its document element and body,
 * which Chromium also follows.
 */
function defaultPassive(target: EventTarget, type: string): boolean {
  if (!defaultPassiveTypes.has(type)) {
    return false;
  }
  const candidate = target as EventTarget & {
    document?: { defaultView?: unknown };
    nodeType?: number;
    ownerDocument?: { documentElement?: unknown; body?: unknown } | null;
  };
  if (candidate.document?.defaultView === target || candidate.nodeType === 9) {
    return true;
  }
  const document = candidate.ownerDocument;
  return Boolean(document && (document.documentElement === target || document.body === target));
}

export function defineEventHandlerAttributes(
  prototype: object,
  attributes: readonly string[]
): void {
  for (const attribute of attributes) {
    const type = legacyHandlerEventTypes[attribute] ?? attribute;
    Object.defineProperty(prototype, `on${attribute}`, {
      configurable: true,
      enumerable: true,
      get(this: EventTarget): EventHandler | null {
        const ownHandlers = eventHandlers.get(this);
        if (ownHandlers?.has(type)) {
          return ownHandlers.get(type) ?? null;
        }
        return attributeEventHandlerFor(this, type);
      },
      set(this: EventTarget, value: unknown): void {
        let ownHandlers = eventHandlers.get(this);
        if (!ownHandlers) {
          ownHandlers = new Map();
          eventHandlers.set(this, ownHandlers);
        }
        const handler = typeof value === "function" ? (value as EventHandler) : null;
        ownHandlers.set(type, handler);
        if (this.constructor !== EventTarget) {
          updateEventHandlerSlot(this, type, handler !== null);
        }
      }
    });
  }
}

/**
 * Keeps the slot an event handler holds among the target's listeners: the handler takes
 * it when first set, keeps it when replaced, and loses it when set to null, as Chromium does.
 */
function updateEventHandlerSlot(target: EventTarget, type: string, active: boolean): void {
  const name = eventHandlerPropertyName(type);
  const listenerMap = eventListenersFor(target, active);
  if (listenerMap === undefined) {
    return;
  }
  let listeners = listenerMap.get(type);
  if (listeners !== undefined) {
    for (let index = 0; index < listeners.length; index++) {
      const record = listeners[index];
      if (record.handler === name) {
        if (!active) {
          record.removed = true;
          listeners.splice(index, 1);
        }
        return;
      }
    }
  }
  if (!active) {
    return;
  }
  if (listeners === undefined) {
    listeners = [];
    listenerMap.set(type, listeners);
  }
  listeners.push({
    callback: eventHandlerSlotCallback,
    capture: false,
    once: false,
    // Like the tail call for an attribute handler, the slot doesn't mark the event passive.
    passive: false,
    removed: false,
    handler: name
  });
}

defineEventHandlerAttributes(EventTarget.prototype, eventHandlerAttributes);

function attributeEventHandlerFor(target: EventTarget, type: string): EventHandler | null {
  const withAttribute = target as EventTargetWithAttributeHandler;
  // Most documents have no `on*` attributes; skip the per-target attribute lookup then.
  if (withAttribute._document?._mayHaveEventHandlerAttribute(target) === false) {
    return null;
  }
  const version = mutationVersionForAttributeEventTarget(withAttribute);
  let cachedHandlers = attributeEventHandlerCache.get(target);
  const cached = cachedHandlers?.get(type);
  if (cached?.version === version) {
    return cached.handler;
  }
  const source = withAttribute.getAttribute?.(eventHandlerPropertyName(type));
  if (source === null || source === undefined) {
    cachedHandlers ??= new Map();
    cachedHandlers.set(type, { handler: null, version });
    attributeEventHandlerCache.set(target, cachedHandlers);
    return null;
  }

  const document = withAttribute.ownerDocument ?? withAttribute.document ?? null;
  const window = document?.defaultView ?? withAttribute.window ?? target;
  const callback = globalThis.Function("scope", `with (scope) { ${String(source)}\n }`) as (
    scope: Record<PropertyKey, unknown>
  ) => unknown;

  const handler = function eventHandler(this: EventTarget, event: Event): unknown {
    const scope = new Proxy(Object.create(null) as Record<PropertyKey, unknown>, {
      has() {
        return true;
      },
      get(_target, property) {
        if (property === Symbol.unscopables) {
          return undefined;
        }
        if (property === "event") {
          return event;
        }
        if (property === "window") {
          return window;
        }
        if (property === "document") {
          return document;
        }
        return (window as Record<PropertyKey, unknown>)[property];
      },
      set(_target, property, value) {
        (window as Record<PropertyKey, unknown>)[property] = value;
        return true;
      }
    });
    return callback.call(this, scope);
  };
  cachedHandlers ??= new Map();
  cachedHandlers.set(type, { handler, version });
  attributeEventHandlerCache.set(target, cachedHandlers);
  return handler;
}

function mutationVersionForAttributeEventTarget(target: EventTargetWithAttributeHandler): number {
  const document = target.ownerDocument ?? target.document ?? null;
  const version = (document as { _mutationVersion?: () => number } | null)?._mutationVersion;
  return typeof version === "function" ? version.call(document) : -1;
}

export class MediaQueryListEvent extends Event {
  readonly matches: boolean;
  readonly media: string;

  constructor(type: string, init: { matches?: boolean; media?: string } = {}) {
    super(type);
    this.matches = init.matches ?? false;
    this.media = init.media ?? "";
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
      this.#onchange !== null || (eventListenersFor(this, false)?.get("change")?.length ?? 0) > 0;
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
