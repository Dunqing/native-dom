import type { Blob } from "../platform/file.js";
import type { Storage } from "../platform/platform.js";
import type { Window } from "../index.js";
import type {
  AnimationEventInit,
  BeforeUnloadEventInit,
  BlobEventInit,
  CloseEventInit,
  CustomEventInit,
  HashChangeEventInit,
  MessageEventInit,
  PageTransitionEventInit,
  PopStateEventInit,
  StorageEventInit,
  TransitionEventInit
} from "./event-init.js";
import { Event, isWindowLike, requireArgument } from "./event.js";

export class CustomEvent<T = unknown> extends Event {
  #detail: T | null;

  constructor(type: string, init?: CustomEventInit<T> | null) {
    super(type, init);
    const options = init ?? ({} as CustomEventInit<T>);
    this.#detail = options.detail ?? null;
  }

  get detail(): T | null {
    return this.#detail;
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
    this.#detail = detail;
  }
}

export class CloseEvent extends Event {
  #code: number;
  #reason: string;
  #wasClean: boolean;

  constructor(type: string, init?: CloseEventInit | null) {
    super(type, init);
    const options = init ?? ({} as CloseEventInit);
    this.#wasClean = Boolean(options.wasClean);
    this.#code = Number(options.code ?? 0) & 0xffff;
    this.#reason = String(options.reason ?? "");
  }

  get code(): number {
    return this.#code;
  }

  get reason(): string {
    return this.#reason;
  }

  get wasClean(): boolean {
    return this.#wasClean;
  }
}

export class BlobEvent extends Event {
  #data: Blob;
  #timecode: number;

  constructor(type: string, init?: BlobEventInit | null) {
    super(type, init);
    const options = init ?? ({} as BlobEventInit);
    this.#data = options.data;
    this.#timecode = options.timecode ?? 0;
  }

  get data(): Blob {
    return this.#data;
  }

  get timecode(): number {
    return this.#timecode;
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

  /** returnValue's internal state, which event handler return values read and set. */
  get _beforeUnloadReturnValue(): string {
    return this.#returnValue;
  }

  set _beforeUnloadReturnValue(value: string) {
    this.#returnValue = value;
  }
}

export class HashChangeEvent extends Event {
  #newURL: string;
  #oldURL: string;

  constructor(type: string, init?: HashChangeEventInit | null) {
    super(type, init);
    const options = init ?? ({} as HashChangeEventInit);
    this.#oldURL = String(options.oldURL ?? "");
    this.#newURL = String(options.newURL ?? "");
  }

  get newURL(): string {
    return this.#newURL;
  }

  get oldURL(): string {
    return this.#oldURL;
  }
}

export class PageTransitionEvent extends Event {
  #persisted: boolean;

  constructor(type: string, init?: PageTransitionEventInit | null) {
    super(type, init);
    const options = init ?? ({} as PageTransitionEventInit);
    this.#persisted = Boolean(options.persisted);
  }

  get persisted(): boolean {
    return this.#persisted;
  }
}

export class StorageEvent extends Event {
  #key: string | null;
  #newValue: string | null;
  #oldValue: string | null;
  #storageArea: Storage | null;
  #url: string;

  constructor(type: string, init?: StorageEventInit | null) {
    super(type, init);
    const options = init ?? ({} as StorageEventInit);
    this.#key = options.key == null ? null : String(options.key);
    this.#oldValue = options.oldValue == null ? null : String(options.oldValue);
    this.#newValue = options.newValue == null ? null : String(options.newValue);
    this.#url = String(options.url ?? "");
    this.#storageArea = options.storageArea ?? null;
  }

  get key(): string | null {
    return this.#key;
  }

  get newValue(): string | null {
    return this.#newValue;
  }

  get oldValue(): string | null {
    return this.#oldValue;
  }

  get storageArea(): Storage | null {
    return this.#storageArea;
  }

  get url(): string {
    return this.#url;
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
    this.#key = key;
    this.#oldValue = oldValue;
    this.#newValue = newValue;
    this.#url = String(url);
    this.#storageArea = storageArea;
  }
}

export class AnimationEvent extends Event {
  #animationName: string;
  #elapsedTime: number;
  #pseudoElement: string;

  constructor(type: string, init?: AnimationEventInit | null) {
    super(type, init);
    const options = init ?? ({} as AnimationEventInit);
    this.#animationName = String(options.animationName ?? "");
    this.#elapsedTime = Number(options.elapsedTime ?? 0);
    this.#pseudoElement = String(options.pseudoElement ?? "");
  }

  get animationName(): string {
    return this.#animationName;
  }

  get elapsedTime(): number {
    return this.#elapsedTime;
  }

  get pseudoElement(): string {
    return this.#pseudoElement;
  }
}

export class TransitionEvent extends Event {
  #elapsedTime: number;
  #propertyName: string;
  #pseudoElement: string;

  constructor(type: string, init?: TransitionEventInit | null) {
    super(type, init);
    const options = init ?? ({} as TransitionEventInit);
    this.#propertyName = String(options.propertyName ?? "");
    this.#elapsedTime = Number(options.elapsedTime ?? 0);
    this.#pseudoElement = String(options.pseudoElement ?? "");
  }

  get elapsedTime(): number {
    return this.#elapsedTime;
  }

  get propertyName(): string {
    return this.#propertyName;
  }

  get pseudoElement(): string {
    return this.#pseudoElement;
  }
}

export class PopStateEvent extends Event {
  #state: unknown;

  constructor(type: string, init?: PopStateEventInit | null) {
    super(type, init);
    const options = init ?? ({} as PopStateEventInit);
    this.#state = options.state ?? null;
  }

  get state(): unknown {
    return this.#state;
  }

  /** Whether the user agent animated the navigation: never here. */
  get hasUAVisualTransition(): boolean {
    return false;
  }
}

function constructMessageEventError(member: string, type: string): string {
  return `Failed to construct 'MessageEvent': Failed to read the '${member}' property from 'MessageEventInit': Failed to convert value to '${type}'.`;
}

/**
 * MessageEventInit's `source`, a `(WindowProxy or MessagePort or ServiceWorker)?`: null for
 * undefined or null, else a window or a MessagePort (this runtime has no ServiceWorker).
 * Chromium 158 throws a TypeError for any other object, a Proxy of a window included.
 */
function messageSource(value: unknown, message: string): Window | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (isWindowLike(value) || isMessagePort(value)) {
    return value as Window;
  }
  throw new TypeError(message);
}

/** MessageEventInit's `ports`, a `sequence<MessagePort>`. */
function messagePorts(value: unknown, message: string): unknown[] {
  if (
    typeof value !== "object" ||
    value === null ||
    typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] !== "function"
  ) {
    throw new TypeError(message);
  }
  const ports = [...(value as Iterable<unknown>)];
  for (const port of ports) {
    if (!isMessagePort(port)) {
      throw new TypeError(message);
    }
  }
  return ports;
}

// The host's MessagePort, the one MessageChannel creates (host-globals.ts).
const hostMessagePort = (globalThis as { MessagePort?: Function }).MessagePort;

function isMessagePort(value: unknown): boolean {
  return hostMessagePort !== undefined && value instanceof hostMessagePort;
}

export class MessageEvent<T = unknown> extends Event {
  #data: T | null;
  #lastEventId: string;
  #origin: string;
  #ports: readonly unknown[];
  #source: Window | null;

  constructor(type: string, init?: MessageEventInit<T> | null) {
    super(type, init);
    const options = init ?? ({} as MessageEventInit<T>);
    this.#data = Object.prototype.hasOwnProperty.call(options, "data")
      ? (options as { data: T }).data
      : null;
    // Web IDL reads the members in lexicographic order.
    this.#lastEventId = String(options.lastEventId ?? "");
    this.#origin = String(options.origin ?? "");
    const ports = options.ports;
    // A frozen array, the same object on every read, as in Chromium.
    this.#ports = Object.freeze(
      ports === undefined
        ? []
        : messagePorts(ports, constructMessageEventError("ports", "MessagePort"))
    );
    this.#source = messageSource(
      options.source,
      constructMessageEventError("source", "EventTarget")
    );
  }

  get data(): T | null {
    return this.#data;
  }

  get lastEventId(): string {
    return this.#lastEventId;
  }

  get origin(): string {
    return this.#origin;
  }

  get ports(): readonly unknown[] {
    return this.#ports;
  }

  get source(): Window | null {
    return this.#source;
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
    // Web IDL converts every argument before the method runs: a bad one changes nothing.
    const convertedOrigin = String(origin);
    const convertedLastEventId = String(lastEventId);
    const convertedSource = messageSource(
      source,
      "Failed to execute 'initMessageEvent' on 'MessageEvent': parameter 7 is not of type 'EventTarget'."
    );
    const convertedPorts = messagePorts(
      ports,
      "Failed to execute 'initMessageEvent' on 'MessageEvent': parameter 8 is not of type 'MessagePort'."
    );
    this.initEvent(type, bubbles, cancelable);
    this.#data = data;
    this.#origin = convertedOrigin;
    this.#lastEventId = convertedLastEventId;
    this.#source = convertedSource;
    this.#ports = Object.freeze(convertedPorts);
  }

  /** The sender's user activation: none for a message sent here. */
  get userActivation(): null {
    return null;
  }
}
