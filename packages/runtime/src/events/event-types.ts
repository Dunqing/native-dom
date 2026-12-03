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
import { Event, requireArgument, defineReadonlyValue } from "./event.js";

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

  /** returnValue's internal state, which event handler return values read and set. */
  get _beforeUnloadReturnValue(): string {
    return this.#returnValue;
  }

  set _beforeUnloadReturnValue(value: string) {
    this.#returnValue = value;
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
