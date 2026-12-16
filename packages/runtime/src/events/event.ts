import { beginPrototypeSetup } from "../prototype-setup.js";
import { getAttributeNSOf } from "../attribute-access.js";
import { DOMException } from "../errors.js";
import { happyDOMApiOf, NODE_DOCUMENT, RECORDED_NAMESPACE } from "../internal-symbols.js";
import type { Window } from "../index.js";
import { type TypeTable, typeTableDelete, typeTableGet, typeTableWith } from "../type-table.js";
import { afterMicrotaskCheckpoint } from "../window/host-timers.js";
import type { AddEventListenerOptions, ErrorEventInit, EventInit } from "./event-init.js";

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

// Web IDL resolves the (dictionary or boolean) union to the dictionary for
// every object, including a function passed as both Lit's handler and its options.
function isListenerDictionary(options: EventListenerOptions): options is AddEventListenerOptions {
  return (typeof options === "object" && options !== null) || typeof options === "function";
}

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

function calledFromNode(method: Function, prefix: string): boolean {
  const errorConstructor = Error as ErrorConstructor & {
    prepareStackTrace?: (error: Error, frames: NodeJS.CallSite[]) => unknown;
  };
  const prepare = errorConstructor.prepareStackTrace;
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 1;
  errorConstructor.prepareStackTrace = (_, frames) =>
    frames[0]?.getFileName()?.startsWith(prefix) === true;
  try {
    Error.captureStackTrace(hostEventStackHolder, method);
    return hostEventStackHolder.stack === true;
  } finally {
    hostEventStackHolder.stack = undefined;
    errorConstructor.prepareStackTrace = prepare;
    Error.stackTraceLimit = limit;
  }
}

function isHostEventCall(): boolean {
  if (!calledFromNode(Event, hostEventCallerPrefix)) return false;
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

export function recordExtraModifiers(event: object, options: Record<string, unknown>): void {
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
export function modifierState(event: ModifierFields, key: string): boolean {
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

function isHTMLFormElement(target: EventTarget): boolean {
  const element = target as { localName?: unknown; namespaceURI?: unknown };
  return element.localName === "form" && element.namespaceURI === HTML_NAMESPACE;
}

// Event's isTrusted accessor, set by its static block.
// oxlint-disable-next-line prefer-const
let isTrustedDescriptor: PropertyDescriptor;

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
    Object.defineProperty(this, "isTrusted", isTrustedDescriptor);
  }

  get type(): string {
    return this.#type;
  }

  /**
   * True only for events the runtime itself fires, as a user agent would. [LegacyUnforgeable]:
   * an own accessor of each event, as in Chromium, defined from one descriptor (isTrusted).
   */
  declare readonly isTrusted: boolean;

  static {
    isTrustedDescriptor = {
      configurable: false,
      enumerable: true,
      get(this: Event): boolean {
        return this.#trusted;
      }
    };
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
      this._cancel();
    }
  }

  get cancelBubble(): boolean {
    return this.#stopped;
  }

  set cancelBubble(value: boolean) {
    if (value) {
      this.#stopped = true;
      this.#syncHappyDomStateSymbols();
    }
  }

  initEvent(type: string, bubbles = false, cancelable = false): void {
    requireArgument(arguments.length, "initEvent", "Event");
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

  // The runtime's own reads and writes of an event's state use the members below, not
  // the IDL attributes and methods, which a page can shadow on the event or replace on
  // the prototype (user-event cancels an event and then shadows `defaultPrevented` and
  // `preventDefault`; Solid's delegation shadows `currentTarget`). Browsers read their
  // internal state; see docs/design/internal-state.md.

  /** The canceled flag. */
  get _canceled(): boolean {
    return this.#defaultPrevented;
  }

  /** preventDefault()'s steps, without calling a replaced `preventDefault`. */
  _cancel(): void {
    if (this.#cancelable && !this.#passiveListener) {
      this.#defaultPrevented = true;
    }
  }

  get _internalType(): string {
    return this.#type;
  }

  get _internalTarget(): EventTarget | null {
    return this.#target;
  }

  get _bubblesFlag(): boolean {
    return this.#bubbles;
  }

  get _trustedFlag(): boolean {
    return this.#trusted;
  }

  composedPath(): EventTarget[] {
    const owner = this.#pathOwner;
    let path = this.#path.map(
      (entry, index) => entry ?? owner?._resolveEventPathEntry?.(this.#path, index, true) ?? null
    ) as EventTarget[];
    // A load event's path stops at the document (see dispatchEvent).
    if (this.#type === "load" && path.length > 1 && isWindowLike(path[path.length - 1])) {
      path.pop();
    }
    const currentTarget = this.#currentTarget;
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

  /** The relatedTarget dispatch retargets: a MouseEvent's or FocusEvent's, else null. */
  _relatedTargetForDispatch(): EventTarget | null {
    return null;
  }

  /** Sets the relatedTarget a listener sees, retargeted against its current target. */
  _setRelatedTargetForDispatch(_relatedTarget: EventTarget | null): void {}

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

/** Defines WebIDL constants on an interface object and its prototype. */
export function defineEventConstants(
  eventInterface: { prototype: object },
  constants: ReadonlyArray<readonly [string, number]>
): void {
  for (const [name, value] of constants) {
    Object.defineProperty(eventInterface, name, { enumerable: true, value });
    Object.defineProperty(eventInterface.prototype, name, { enumerable: true, value });
  }
}

defineEventConstants(Event, [
  ["NONE", 0],
  ["CAPTURING_PHASE", 1],
  ["AT_TARGET", 2],
  ["BUBBLING_PHASE", 3]
]);

export class ErrorEvent extends Event {
  #colno: number;
  #error: unknown;
  #filename: string;
  #lineno: number;
  #message: string;

  constructor(type: string, init?: ErrorEventInit | null) {
    super(type, init);
    const options = init ?? ({} as ErrorEventInit);
    this.#message = String(options.message ?? "");
    this.#filename = String(options.filename ?? "");
    this.#lineno = Number(options.lineno ?? 0) >>> 0;
    this.#colno = Number(options.colno ?? 0) >>> 0;
    // Chromium's ErrorEventInit has no default for error, so it is undefined unless given
    // (the HTML Standard says null).
    this.#error = options.error;
  }

  get colno(): number {
    return this.#colno;
  }

  get error(): unknown {
    return this.#error;
  }

  get filename(): string {
    return this.#filename;
  }

  get lineno(): number {
    return this.#lineno;
  }

  get message(): string {
    return this.#message;
  }
}

export interface PromiseRejectionEventInit extends EventInit {
  promise: Promise<unknown>;
  reason?: unknown;
}

export class PromiseRejectionEvent extends Event {
  #promise: Promise<unknown>;
  #reason: unknown;

  constructor(type: string, init: PromiseRejectionEventInit) {
    super(type, init);
    if (init === null || typeof init !== "object" || !("promise" in init)) {
      throw new TypeError(
        "Failed to construct 'PromiseRejectionEvent': required member promise is undefined."
      );
    }
    this.#promise = init.promise;
    this.#reason = init.reason;
  }

  get promise(): Promise<unknown> {
    return this.#promise;
  }

  get reason(): unknown {
    return this.#reason;
  }
}

export function isWindowLike(value: unknown): boolean {
  return (
    typeof value === "object" && value !== null && (value as { window?: unknown }).window === value
  );
}

export function requireArgument(count: number, method: string, interfaceName: string): void {
  if (count === 0) {
    throw new TypeError(
      `Failed to execute '${method}' on '${interfaceName}': 1 argument required, but only 0 present.`
    );
  }
}

/** WebIDL's conversion to `EventListener?`: null, undefined, a function or an object. */
function requireListenerObject(listener: unknown, method: string): void {
  if (
    listener !== null &&
    listener !== undefined &&
    typeof listener !== "function" &&
    typeof listener !== "object"
  ) {
    throw new TypeError(
      `Failed to execute '${method}' on 'EventTarget': parameter 2 is not of type 'Object'.`
    );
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

interface SignalListeners {
  signal: AbortSignal;
  onAbort: () => void;
  records: Set<WeakRef<ListenerRecord>>;
}

interface SignalRegistration {
  group: SignalListeners;
  reference: WeakRef<ListenerRecord>;
  target: WeakRef<EventTarget>;
  type: string;
  list: ListenerRecord[];
}

// Most listeners have no signal. Keep their records small, and subscribe only once per
// signal. The subscription holds weak references so a live signal cannot root a target.
let signalGroups: WeakMap<AbortSignal, SignalListeners> | null = null;
let signalRegistrations: WeakMap<ListenerRecord, SignalRegistration> | null = null;
let signalFinalizer: FinalizationRegistry<{
  group: WeakRef<SignalListeners>;
  reference: WeakRef<ListenerRecord>;
}> | null = null;

function forgetSignalRegistration(
  group: SignalListeners,
  reference: WeakRef<ListenerRecord>
): void {
  if (group.records.delete(reference) && group.records.size === 0) {
    signalGroups!.delete(group.signal);
    group.signal.removeEventListener("abort", group.onAbort);
  }
}

function releaseListenerSignal(record: ListenerRecord): void {
  const registration = signalRegistrations?.get(record);
  if (registration !== undefined) {
    signalRegistrations!.delete(record);
    signalFinalizer!.unregister(registration.reference);
    forgetSignalRegistration(registration.group, registration.reference);
  }
}

function abortSignalListeners(group: SignalListeners): void {
  signalGroups!.delete(group.signal);
  const changed = new Map<ListenerRecord[], SignalRegistration>();
  for (const reference of group.records) {
    const record = reference.deref();
    if (record !== undefined) {
      const registration = signalRegistrations!.get(record)!;
      record.removed = true;
      signalRegistrations!.delete(record);
      changed.set(registration.list, registration);
    }
    signalFinalizer!.unregister(reference);
  }
  group.records.clear();
  for (const [list, { target, type }] of changed) {
    compactListeners(list);
    if (list.length === 0) {
      deleteEmptyListenerList(target.deref(), type, list);
    }
  }
}

function signalListenerGroup(signal: AbortSignal): SignalListeners {
  const groups = (signalGroups ??= new WeakMap());
  let group = groups.get(signal);
  if (group === undefined) {
    const created: SignalListeners = {
      signal,
      records: new Set(),
      onAbort: () => {
        if (signal.aborted) {
          signal.removeEventListener("abort", created.onAbort);
          abortSignalListeners(created);
        }
      }
    };
    groups.set(signal, created);
    // A controller's cancellation steps run before its DOM abort listeners, even
    // when a listener stops propagation. Subscribe to the underlying Node signal.
    if (Object.prototype.isPrototypeOf.call(AbortSignal.prototype, signal)) {
      AbortSignal.prototype.addEventListener.call(signal, "abort", created.onAbort);
    } else {
      signal.addEventListener("abort", created.onAbort);
    }
    group = created;
  }
  return group;
}

function registerListenerSignal(
  record: ListenerRecord,
  signal: AbortSignal,
  target: EventTarget,
  type: string,
  list: ListenerRecord[]
): void {
  const group = signalListenerGroup(signal);
  const reference = new WeakRef(record);
  group.records.add(reference);
  (signalRegistrations ??= new WeakMap()).set(record, {
    group,
    reference,
    target: new WeakRef(target),
    type,
    list
  });
  (signalFinalizer ??= new FinalizationRegistry(({ group, reference }) => {
    const liveGroup = group.deref();
    if (liveGroup !== undefined) {
      forgetSignalRegistration(liveGroup, reference);
    }
  })).register(record, { group: new WeakRef(group), reference }, reference);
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

// A target's listener lists by event type.
export type ListenerTable = TypeTable<ListenerRecord[]>;

export const listenerListEmptied = Symbol("listenerListEmptied");

/**
 * EventTarget's listener table, keyed by a symbol rather than a private field.
 *
 * Reason (t678 finding 1): each HTML interface is its own class, so the runtime's listener
 * sites see more than 4 maps and go megamorphic (V8 flag max_valid_polymorphic_map_count = 4;
 * src/ic/ic.cc:688 in V8 12.4, :674 in 13.6, :687 in 14.6), and TurboFan lowers each
 * megamorphic access to a KeyedHasIC_Megamorphic or KeyedLoadIC_Megamorphic call that it
 * can't merge with the next one (src/compiler/js-generic-lowering.cc:293,325 in 12.4 and
 * 13.6). The private field took `#listeners in t` and then `t.#listeners`, two such calls per
 * read; one load of this key, `undefined` on objects that only borrow EventTarget's methods,
 * answers both. Measurement: adding and removing a listener on 16 classes went from 233 to
 * 182 ns on Node 22 (276 to 211 on 24, 265 to 204 on 26), and Mantine's domSelfCpu medians
 * from 32.65 to 31.25 s, lower in 5 of 5 rounds; details in docs/design/performance.md,
 * "Read a target's listeners with one load". Unlike a private field, the key reaches through
 * a Proxy to the target it wraps, so a Proxy of a target reads and writes the target's own
 * table.
 *
 * Nodes define it as their first class field (Node), as EventTarget's field was, so their
 * shape is what was measured. Other targets define it non-enumerable, as the private field
 * was invisible: equality checks and snapshots that read own enumerable symbols (Vitest's
 * toEqual, pretty-format) would otherwise compare and print it. Nodes keep it enumerable,
 * as their other internal symbols are, since those tools compare and print nodes as DOM
 * nodes, and a defineProperty per node costs about 90 ns.
 */
export const EVENT_LISTENERS: unique symbol = Symbol("nativeDom.eventListeners");
/** Passed by Node to EventTarget's constructor: Node defines EVENT_LISTENERS itself. */
export const NODE_EVENT_TARGET: unique symbol = Symbol("nativeDom.nodeEventTarget");
/**
 * A target whose listenerListEmptied hook needs itself, not a Proxy of it (MediaQueryList),
 * keeps itself here, non-enumerable. A Proxy of the target reads through to it, as it does to
 * EVENT_LISTENERS, so a list emptied through the Proxy, or by a signal after the Proxy was
 * collected, still reaches the target.
 */
export const LISTENER_OWNER: unique symbol = Symbol("nativeDom.listenerOwner");

// Set by EventTarget's static block.
export let eventListenersFor: (target: EventTarget) => ListenerTable | undefined;
// Stores `type`'s first listener list on `target`.
let addListenerList: (target: EventTarget, type: string, list: ListenerRecord[]) => void;

// Targets that use another object's listener lists. A harness global uses its
// backing Window. A Node signal keeps its DOM registrations here so listeners
// also work on non-extensible signals and the host cannot retain a VM's Map.
export const windowEventTargets = new WeakMap<EventTarget, EventTarget>();

// Listener maps of objects that borrow EventTarget's methods without being constructed as one,
// such as a global object the methods were copied onto. A Proxy of a target uses the target's
// own table (EVENT_LISTENERS).
const foreignEventListenersKey = Symbol("NativeDOM.eventListeners");
// Tables of frozen targets, whose EVENT_LISTENERS can't be written. Targets look here only
// once some table was stored so.
let frozenTargetTables: WeakMap<object, ListenerTable> | null = null;
// Long listener lists, and every callback object ever added to one while it was long; see
// `addEventListener`. Short lists are scanned instead: a WeakSet entry per callback made every
// listener survive scavenges as an ephemeron (Vue Test Utils adds about 100 closures per mount).
const LONG_LISTENER_LIST = 32;
const longListenerLists = new WeakSet<ListenerRecord[]>();
const longListCallbacks = new WeakSet<object>();
/**
 * A content attribute's compiled handler, per target and event type: compiled once per
 * attribute value (`source`), and checked against the attribute only after a mutation
 * (`version`).
 */
const attributeEventHandlerCache = new WeakMap<
  EventTarget,
  Map<string, { handler: EventHandler | null; source: string | null; version: number }>
>();
// Chromium 158's GlobalEventHandlers, which HTMLElement, SVGElement, MathMLElement and
// Document each define; EventTarget defines none, so a Text node or a page's own EventTarget
// has no `on*` handler. Window defines its own list (window.ts).
// Desktop Chromium (checked in Chromium 158) exposes no ontouch* handlers: it adds them only
// with touch input ("expose legacy touch event APIs"), and document.createEvent("TouchEvent")
// follows the same switch. TouchEvent and Touch stay constructible.
export const globalEventHandlers = [
  "abort",
  "animationcancel",
  "animationend",
  "animationiteration",
  "animationstart",
  "auxclick",
  "beforeinput",
  "beforematch",
  "beforetoggle",
  "beforexrselect",
  "blur",
  "cancel",
  "canplay",
  "canplaythrough",
  "change",
  "click",
  "close",
  "command",
  "contentvisibilityautostatechange",
  "contextlost",
  "contextmenu",
  "contextrestored",
  "copy",
  "cuechange",
  "cut",
  "dblclick",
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
  "formdata",
  "gotpointercapture",
  "input",
  "installresult",
  "invalid",
  "keydown",
  "keypress",
  "keyup",
  "load",
  "loadeddata",
  "loadedmetadata",
  "loadstart",
  "lostpointercapture",
  "mousedown",
  "mouseenter",
  "mouseleave",
  "mousemove",
  "mouseout",
  "mouseover",
  "mouseup",
  "mousewheel",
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
  "progress",
  "ratechange",
  "reset",
  "resize",
  "scroll",
  "scrollend",
  "scrollsnapchange",
  "scrollsnapchanging",
  "securitypolicyviolation",
  "seeked",
  "seeking",
  "select",
  "selectionchange",
  "selectstart",
  "slotchange",
  "stalled",
  "submit",
  "suspend",
  "timeupdate",
  "toggle",
  "transitioncancel",
  "transitionend",
  "transitionrun",
  "transitionstart",
  "volumechange",
  "waiting",
  "webkitanimationend",
  "webkitanimationiteration",
  "webkitanimationstart",
  "webkittransitionend",
  "wheel"
] as const;
/** Chromium 158's handlers on Element (and Document) beyond GlobalEventHandlers. */
export const elementEventHandlers = [
  "beforecopy",
  "beforecut",
  "beforepaste",
  "fullscreenchange",
  "fullscreenerror",
  "search",
  "webkitfullscreenchange",
  "webkitfullscreenerror"
] as const;
/**
 * The handlers set through `on*` properties, per target and event type, with the content
 * attribute's value when the property was set (`attribute`, null when it had none) and the
 * document's mutation version since which it is known unchanged (`version`): a later
 * attribute change replaces the handler, as in the HTML Standard.
 */
const eventHandlers = new WeakMap<
  EventTarget,
  // `attribute` undefined matches no value: the content attribute applies on the next read.
  TypeTable<{ handler: EventHandler | null; attribute: string | null | undefined; version: number }>
>();
/** The event types some interface has an `on*` handler for (`defineEventHandlerAttributes`). */
const eventHandlerTypes = new Set<string>();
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

// The types whose listeners see CSS animation frames' events, legacy ones included.
const animationEventTypes = new Set([
  "animationstart",
  "animationiteration",
  "animationend",
  "animationcancel",
  "transitionrun",
  "transitionstart",
  "transitionend",
  "transitioncancel",
  "webkitAnimationStart",
  "webkitAnimationIteration",
  "webkitAnimationEnd",
  "webkitTransitionEnd"
]);

// Told of a target's first listener or handler of one of animationEventTypes (rendering.ts
// runs CSS animation frames only where they are observed).
let animationListenerHook: ((target: EventTarget) => void) | null = null;

export function setAnimationListenerHook(hook: (target: EventTarget) => void): void {
  animationListenerHook = hook;
}

type EventPath = (EventTarget | null)[];
/** A target whose event path may leave ancestors that cannot observe the event as null. */
type EventTargetWithPath = EventTarget & {
  _eventPath?: (event: Event) => EventPath;
  _resolveEventPathEntry?: (path: EventPath, index: number, force: boolean) => EventTarget | null;
  /**
   * `path[index]`, wrapped only when it is an element named one of `localNames` (in any
   * letter case); null for an unwrapped ancestor with another name.
   */
  _resolveEventPathEntryNamed?: (
    path: EventPath,
    index: number,
    localNames: ReadonlySet<string>
  ) => EventTarget | null;
  /** False when no path from this target can contain a shadow root. */
  _eventPathMayCrossShadowRoots?: () => boolean;
};

/**
 * A click's activation behavior, which the HTML elements define (html-element.ts): the
 * DOM Standard's activation target search finds the nearest entry `has` accepts, and `run`
 * dispatches the click (`dispatch`) inside that target's legacy-pre-activation, activation
 * and canceled-activation steps.
 */
export interface ClickActivation {
  /** The lowercase local names of the elements that may have activation behavior. */
  readonly localNames: ReadonlySet<string>;
  has(target: EventTarget): boolean;
  run(target: EventTarget, clicked: EventTarget, event: Event, dispatch: () => boolean): boolean;
}

let clickActivation: ClickActivation | null = null;

export function setClickActivation(activation: ClickActivation): void {
  clickActivation = activation;
}

/**
 * The HTML elements' own steps around a dispatch at one of them (html-element.ts): `before`
 * runs once the event is accepted for dispatch and returns true when `after` must run with
 * the dispatch's result. They run here rather than in an HTMLElement.prototype.dispatchEvent
 * override, which Chromium doesn't have: a `super.dispatchEvent` call makes TurboFan check
 * HTMLElement.prototype's map, and a test file that patches that shared prototype (user-event
 * does in every file) leaves a map holding its functions in optimized runtime code, which V8
 * keeps alive, and the finished file's context with it (docs/design/environments.md, "Map
 * retention").
 */
export interface ElementDispatchSteps {
  before(target: EventTarget, event: Event): boolean;
  after(target: EventTarget, event: Event, notCanceled: boolean): void;
}

let elementDispatchSteps: ElementDispatchSteps | null = null;

export function setElementDispatchSteps(steps: ElementDispatchSteps): void {
  elementDispatchSteps = steps;
}

/**
 * The DOM Standard's activation target of a click dispatched at `target` along `path`: the
 * target if it has activation behavior, otherwise, for a click that bubbles, the nearest
 * entry of the path that has one. An unwrapped ancestor is wrapped only when its name
 * could have activation behavior.
 */
function clickActivationTarget(
  activation: ClickActivation,
  target: EventTarget,
  event: Event,
  path: EventPath,
  pathEnd: number,
  pathProvider: EventTargetWithPath
): EventTarget | null {
  if (activation.has(target)) {
    return target;
  }
  if (!event._bubblesFlag) {
    return null;
  }
  for (let index = 1; index < pathEnd; index++) {
    const entry =
      path[index] ??
      pathProvider._resolveEventPathEntryNamed?.(path, index, activation.localNames) ??
      null;
    if (entry !== null && activation.has(entry)) {
      return entry;
    }
  }
  return null;
}
type EventHandler = (event: Event) => unknown;
type EventTargetWithAttributeHandler = EventTarget & {
  [NODE_DOCUMENT]?: { _mayHaveEventHandlerAttribute(target: object | null): boolean };
  document?: { defaultView?: unknown };
  localName?: string;
  namespaceURI?: string | null;
  ownerDocument?: { defaultView?: unknown };
  window?: object;
};

// The names of the EventTarget interfaces a window exposes, which EventTarget's
// Symbol.toStringTag reports. By name, as the runtime's own classes that a window doesn't
// expose itself (the per-window DocumentFragment's base, say) are named after an interface.
let exposedInterfaces: Set<string> | null = null;

/** Notes an interface a window exposes (see interface-tags.ts). */
export function noteExposedInterface(name: string): void {
  (exposedInterfaces ??= new Set(["EventTarget"])).add(name);
}

export class EventTarget {
  // Set in the constructor (by Node for nodes), so every target has the same shape whether or
  // not it has listeners; adding a property to the first target that gets one changed its
  // hidden class. Symbol-keyed, not private, so one load reads it (see EVENT_LISTENERS).
  declare [EVENT_LISTENERS]: ListenerTable | null;

  constructor();
  /** @internal Node's constructor passes NODE_EVENT_TARGET. */
  constructor(node: typeof NODE_EVENT_TARGET);
  constructor(node?: typeof NODE_EVENT_TARGET) {
    if (node !== NODE_EVENT_TARGET) {
      Object.defineProperty(this, EVENT_LISTENERS, {
        configurable: true,
        writable: true,
        value: null
      });
    }
  }

  static {
    // WebIDL's constructor takes no arguments; Node's internal one doesn't count.
    Object.defineProperty(EventTarget, "length", { value: 0 });
    eventListenersFor = (target) => {
      // One megamorphic load where `#listeners in target` plus `target.#listeners` took two
      // (EVENT_LISTENERS).
      const listeners = target[EVENT_LISTENERS];
      if (listeners === undefined) {
        const window = windowEventTargets.get(target);
        return window ? eventListenersFor(window) : foreignEventListenersFor(target, false);
      }
      if (frozenTargetTables !== null) {
        const frozen = frozenTargetTables.get(target);
        if (frozen !== undefined) return frozen;
      }
      return listeners ?? undefined;
    };
    addListenerList = (target, type, list) => {
      // One load picks the path and gives the table, where the private field took a brand
      // check here and a second check and load in eventListenersFor (EVENT_LISTENERS).
      const listeners = target[EVENT_LISTENERS];
      if (listeners === undefined) {
        const window = windowEventTargets.get(target);
        if (window) addListenerList(window, type, list);
        else foreignEventListenersFor(target, true)!.set(type, list);
        return;
      }
      const table = typeTableWith(
        frozenTargetTables?.get(target) ?? listeners ?? undefined,
        type,
        list
      );
      try {
        target[EVENT_LISTENERS] = table;
      } catch {
        // A frozen target can't take the store; the private field could still be written.
        (frozenTargetTables ??= new WeakMap()).set(target, table);
      }
    };
  }

  get [Symbol.toStringTag](): string {
    // WebIDL gives each interface's prototype its own tag, so a page's subclass (class
    // Store extends EventTarget) reports the nearest interface, not its own class name.
    // Until a window lists the interfaces, the constructor's name stands in.
    if (exposedInterfaces !== null) {
      for (
        let object: object | null = this;
        object !== null;
        object = Object.getPrototypeOf(object)
      ) {
        if (Object.hasOwn(object, "constructor")) {
          const { constructor } = object as { constructor: unknown };
          if (typeof constructor === "function" && exposedInterfaces.has(constructor.name)) {
            return constructor.name;
          }
        }
      }
    }
    return this.constructor.name;
  }

  addEventListener(
    type: string,
    listener: EventListenerCallback | null,
    options: EventListenerOptions = false
  ): void {
    if (this == null) {
      globalEventTarget("addEventListener").addEventListener(type, listener, options);
      return;
    }
    requireListenerObject(listener, "addEventListener");
    // Read the options without building a normalized copy: this runs for every listener.
    // As in the DOM standard, they are read even when the callback is null.
    let capture: boolean;
    let once = false;
    let passive: boolean | undefined;
    let signal: AbortSignal | undefined;
    if (isListenerDictionary(options)) {
      capture = Boolean(options.capture);
      once = Boolean(options.once);
      const passiveOption = options.passive;
      passive = passiveOption === undefined ? undefined : Boolean(passiveOption);
      const signalOption = options.signal;
      if (signalOption !== undefined) {
        signal = listenerSignal(signalOption);
      }
    } else {
      capture = Boolean(options);
    }
    if (!listener || signal?.aborted) {
      return;
    }
    let listeners = typeTableGet(eventListenersFor(this), type);
    if (listeners) {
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
    }
    const record: ListenerRecord = {
      callback: listener,
      capture,
      once,
      passive: passive ?? defaultPassive(this, type),
      removed: false,
      handler: null
    };
    if (listeners) {
      listeners.push(record);
    } else {
      // The first listener of a type: a list literal has a one-slot backing store, where
      // `[]` followed by push() allocates room for 17, and nothing can be a duplicate.
      listeners = [record];
      addListenerList(this, type, listeners);
      if (animationEventTypes.has(type)) {
        animationListenerHook?.(this);
      }
    }
    if (signal !== undefined) {
      // A Proxy of a target that keeps itself (LISTENER_OWNER) registers the target, so the
      // abort finds it after the Proxy is collected.
      const owner = (this as { [LISTENER_OWNER]?: EventTarget })[LISTENER_OWNER] ?? this;
      registerListenerSignal(record, signal, owner, type, listeners);
    }
  }

  removeEventListener(
    type: string,
    listener: EventListenerCallback | null,
    options: EventListenerOptions = false
  ): void {
    if (this == null) {
      globalEventTarget("removeEventListener").removeEventListener(type, listener, options);
      return;
    }
    requireListenerObject(listener, "removeEventListener");
    const capture = isListenerDictionary(options) ? Boolean(options.capture) : Boolean(options);
    if (!listener) {
      return;
    }
    const listeners = typeTableGet(eventListenersFor(this), type);
    if (!listeners) {
      return;
    }
    const index = indexOfListener(listeners, listener, capture);
    if (index !== -1) {
      const record = listeners[index]!;
      record.removed = true;
      listeners.splice(index, 1);
      deleteEmptyListenerList(this, type, listeners);
      releaseListenerSignal(record);
    }
  }

  dispatchEvent(event: Event): boolean {
    if (this == null) {
      return globalEventTarget("dispatchEvent").dispatchEvent(event);
    }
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
    if (elementDispatchSteps !== null && elementDispatchSteps.before(this, event)) {
      const notCanceled = dispatchFromTarget(this, event);
      elementDispatchSteps.after(this, event, notCanceled);
      return notCanceled;
    }
    return dispatchFromTarget(this, event);
  }

  _invoke(event: Event, capture: boolean): void {
    const type = event._internalType;
    const listeners = typeTableGet(eventListenersFor(this), type);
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
        } else if (!record.removed && record.capture === capture) {
          if (record.once) {
            record.removed = true;
            listeners.length = 0;
            deleteEmptyListenerList(this, type, listeners);
            releaseListenerSignal(record);
          }
          runListener(this, event, record);
        }
      } else {
        // The phase takes a snapshot. Mark once listeners before calling them so nested
        // dispatch and re-registration see them as gone. Compact the live list together.
        let compact = false;
        try {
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
              if (record.once) {
                record.removed = true;
                compact = true;
                releaseListenerSignal(record);
              }
              runListener(this, event, record);
            }
            if (event._immediatePropagationStopped) {
              break;
            }
          }
        } finally {
          if (compact) {
            compactListeners(listeners);
            deleteEmptyListenerList(this, type, listeners);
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
      const handler = handlerOutsideSlot(this, event._internalType);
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
      event._trustedFlag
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
    const listeners = eventListenersFor(this);
    if (Array.isArray(listeners)) {
      for (let index = 1; index < listeners.length; index += 2) {
        releaseListenerList(listeners[index] as ListenerRecord[]);
      }
      listeners.length = 0;
    } else {
      if (listeners !== undefined) {
        for (const list of listeners.values()) {
          releaseListenerList(list);
        }
        listeners.clear();
      }
    }
    eventHandlers.delete(this);
  }
}

/**
 * EventTarget's own dispatchEvent, for the runtime's internal dispatches (a label's click on
 * its control, readystatechange): Chromium fires those without calling the JS-visible method,
 * so a test's patch of EventTarget.prototype.dispatchEvent doesn't see them.
 */
export const eventTargetDispatchEvent = EventTarget.prototype.dispatchEvent;

export function releaseBackedEventTarget(target: EventTarget): void {
  EventTarget.prototype[eventTargetDestroySymbol].call(target);
  windowEventTargets.delete(target);
}

/**
 * EventTarget.dispatchEvent's steps for an accepted `event` at `target`: the event path,
 * a click's activation target, and the dispatch along the path.
 */
function dispatchFromTarget(target: EventTarget, event: Event): boolean {
  const pathProvider = target as EventTargetWithPath;
  const path =
    typeof pathProvider._eventPath === "function" ? pathProvider._eventPath(event) : [target];
  // The HTML Standard's Document "get the parent" is null for a load event, so one fired
  // in a document never reaches its window: the dispatch stops short of the path's end.
  // (The path may be a node's cached one, whose skipped entries resolve by identity, so it
  // isn't copied.)
  let pathEnd = path.length;
  if (event._internalType === "load" && pathEnd > 1 && isWindowLike(path[pathEnd - 1])) {
    pathEnd--;
  }
  // The DOM Standard's activation target: a click on a node inside a link, label or
  // button (an SVG icon, a text node) activates it, whatever the clicked node's interface.
  if (clickActivation !== null && event._internalType === "click") {
    const activationTarget = clickActivationTarget(
      clickActivation,
      target,
      event,
      path,
      pathEnd,
      pathProvider
    );
    if (activationTarget !== null) {
      return clickActivation.run(activationTarget, target, event, () =>
        dispatchAlongPath(target, event, path, pathEnd, pathProvider)
      );
    }
  }
  return dispatchAlongPath(target, event, path, pathEnd, pathProvider);
}

/**
 * The DOM Standard's dispatch steps along `path` (from `_eventPath`) for `event` at `target`,
 * from setting the event's path to clearing its dispatch flags. Returns false when the event
 * was canceled.
 */
function dispatchAlongPath(
  target: EventTarget,
  event: Event,
  initialPath: EventPath,
  initialPathEnd: number,
  pathProvider: EventTargetWithPath
): boolean {
  let path = initialPath;
  let pathEnd = initialPathEnd;
  // Without shadow roots in its document, a node's path has no shadow root to scan for.
  const mayCrossShadowRoots = pathProvider._eventPathMayCrossShadowRoots?.() !== false;
  let retargeted = mayCrossShadowRoots ? retargetedTargets(path) : null;
  // A MouseEvent's or FocusEvent's relatedTarget, retargeted against each entry: only when
  // a shadow tree is in the path or holds the relatedTarget, which can stop the path.
  const relatedTarget = mayCrossShadowRoots ? event._relatedTargetForDispatch() : null;
  let relatedTargets: EventTarget[] | null = null;
  if (relatedTarget !== null && (retargeted !== null || isInShadowTree(relatedTarget))) {
    // The DOM Standard's dispatch: nothing runs when the relatedTarget, retargeted against
    // the target, is the target (a mouseover at a host from inside its shadow tree).
    if (retarget(relatedTarget, target) === target && relatedTarget !== target) {
      return true;
    }
    const resolved: EventTarget[] = [];
    for (let index = 0; index < pathEnd; index++) {
      const entry = path[index] ?? pathProvider._resolveEventPathEntry?.(path, index, true);
      if (entry) {
        resolved.push(entry);
      }
    }
    retargeted = retargetedTargets(resolved);
    relatedTargets = [];
    // The path stops at the host the target climbs to when that host is the relatedTarget
    // retargeted against it: focus moving within one shadow tree stays in it.
    for (let index = 0; index < resolved.length; index++) {
      const entry = resolved[index]!;
      const entryRelatedTarget = retarget(relatedTarget, entry);
      if (index > 0 && retargeted !== null && retargeted[index] === entry) {
        if (entry === entryRelatedTarget) {
          resolved.length = index;
          break;
        }
      }
      relatedTargets.push(entryRelatedTarget);
    }
    path = resolved;
    pathEnd = resolved.length;
  }
  event._startDispatch(target, path);
  // window.event: the event being dispatched, except to listeners in a shadow tree.
  const previousWindowEvent = currentWindowEvent;
  currentWindowEvent = event;
  // A stopPropagation() call before dispatch stops it before any listener runs.
  const stoppedBeforeDispatch = event._propagationStopped;
  const type = event._internalType;
  const hasLegacy = event._trustedFlag && legacyEventTypes.has(type);

  // As in the DOM standard, capture listeners run from the root down to the target, then
  // the other listeners from the target up. Entries that are their own retargeted target,
  // the target and shadow hosts, run at AT_TARGET in both passes, and their non-capture
  // listeners run even when the event does not bubble. Once propagation stops, later
  // entries are skipped, including the target's non-capture listeners. The target has
  // its own calls so that they stay monomorphic.
  for (let index = stoppedBeforeDispatch ? 0 : pathEnd - 1; index >= 1; index--) {
    const current = path[index] ?? pathProvider._resolveEventPathEntry?.(path, index, false);
    if (!current) {
      continue;
    }
    if (!hasLegacy) {
      const listeners = eventListenersFor(current);
      if (listeners === undefined || typeTableGet(listeners, type) === undefined) {
        continue;
      }
    }
    const entryTarget = retargeted ? retargeted[index] : target;
    if (retargeted) {
      currentWindowEvent = isInShadowTree(current) ? undefined : event;
    }
    event._setTarget(entryTarget);
    if (relatedTargets !== null) {
      event._setRelatedTargetForDispatch(relatedTargets[index]!);
    }
    event._setCurrentTarget(current);
    event._setEventPhase(current === entryTarget ? Event.AT_TARGET : Event.CAPTURING_PHASE);
    current._invoke(event, true);
    if (event._propagationStopped) {
      break;
    }
  }

  if (!event._propagationStopped) {
    const targetListeners = hasLegacy ? undefined : eventListenersFor(target);
    const hasTargetListeners =
      hasLegacy ||
      (targetListeners !== undefined && typeTableGet(targetListeners, type) !== undefined);
    const targetDoc = (target as EventTargetWithAttributeHandler)[NODE_DOCUMENT];
    const mayHaveTargetBubbleHandler =
      hasTargetListeners ||
      targetDoc === undefined ||
      targetDoc._mayHaveEventHandlerAttribute(target);
    if (hasTargetListeners || mayHaveTargetBubbleHandler) {
      if (retargeted) {
        currentWindowEvent = isInShadowTree(target) ? undefined : event;
      }
      event._setTarget(target);
      if (relatedTargets !== null) {
        event._setRelatedTargetForDispatch(relatedTargets[0]!);
      }
      event._setCurrentTarget(target);
      event._setEventPhase(Event.AT_TARGET);
      if (hasTargetListeners) {
        target._invoke(event, true);
      }
      if (!event._propagationStopped && mayHaveTargetBubbleHandler) {
        target._invoke(event, false);
      }
    }
  }

  const bubbles = event._bubblesFlag;
  if (!event._propagationStopped && (bubbles || retargeted)) {
    // As in Chromium (HTMLFormElement::HandleLocalEvents), a submit or reset event
    // that bubbles to a form other than its target stops there, so an outer form's
    // listeners don't see a nested form's submission.
    const stopsAtForm = type === "submit" || type === "reset";
    for (let index = 1; index < pathEnd; index++) {
      const entry = path[index];
      const entryTarget = retargeted ? retargeted[index] : target;
      // Unwrapped (null) entries are never targets.
      if (!bubbles && entry !== entryTarget) {
        continue;
      }
      const current = entry ?? pathProvider._resolveEventPathEntry?.(path, index, false);
      if (!current) {
        continue;
      }
      if (stopsAtForm && current !== entryTarget && isHTMLFormElement(current)) {
        event.stopPropagation();
        break;
      }
      if (!hasLegacy) {
        const listeners = eventListenersFor(current);
        if (listeners === undefined || typeTableGet(listeners, type) === undefined) {
          const doc = (current as EventTargetWithAttributeHandler)[NODE_DOCUMENT];
          if (doc !== undefined && !doc._mayHaveEventHandlerAttribute(current)) {
            continue;
          }
        }
      }
      if (retargeted) {
        currentWindowEvent = isInShadowTree(current) ? undefined : event;
      }
      event._setTarget(entryTarget);
      if (relatedTargets !== null) {
        event._setRelatedTargetForDispatch(relatedTargets[index]!);
      }
      event._setCurrentTarget(current);
      event._setEventPhase(current === entryTarget ? Event.AT_TARGET : Event.BUBBLING_PHASE);
      current._invoke(event, false);
      if (event._propagationStopped) {
        break;
      }
    }
  }

  currentWindowEvent = previousWindowEvent;
  // After dispatch the target (and relatedTarget) is what the path's last entry saw, or null
  // when that is in a shadow tree, so a closed tree's nodes don't leak (DOM Standard,
  // clearTargets; Chromium sets the window's view).
  if (retargeted !== null) {
    const finalTarget = retargeted[pathEnd - 1] ?? target;
    const finalRelatedTarget = relatedTargets?.[pathEnd - 1] ?? null;
    const clear =
      isInShadowTree(finalTarget) ||
      (finalRelatedTarget !== null && isInShadowTree(finalRelatedTarget));
    event._setTarget(clear ? null : finalTarget);
    if (relatedTargets !== null) {
      event._setRelatedTargetForDispatch(clear ? null : finalRelatedTarget);
    }
  } else {
    event._setTarget(target);
    if (relatedTargets !== null) {
      const finalRelatedTarget = relatedTargets[pathEnd - 1] ?? null;
      event._setRelatedTargetForDispatch(
        finalRelatedTarget !== null && isInShadowTree(finalRelatedTarget)
          ? null
          : finalRelatedTarget
      );
    }
  }
  event._finishDispatch();
  return !event._canceled;
}

/**
 * Fires `event` at `target` from a task, with a microtask checkpoint after each listener, as
 * browsers run one when a callback returns to an empty stack (HTML's "clean up after running
 * script"). A dispatch from script gets none, since script is still on the stack. Only for a
 * target whose path is itself, such as a window, and an event with no legacy type. Location
 * tasks (popstate, hashchange) call it through fireLocationEvent, which leaves out tasks on a
 * fake clock: vue-router's popstate listener starts its navigation guards before a later
 * listener runs. The dispatch flags stay set, and
 * `window.event` stays the event, until the last listener's checkpoint, as in Chromium.
 */
export function dispatchFromTask(target: EventTarget, event: Event): void {
  event._startDispatch(target, [target]);
  event._setTarget(target);
  event._setCurrentTarget(target);
  event._setEventPhase(Event.AT_TARGET);
  const previousWindowEvent = currentWindowEvent;
  const type = event._internalType;
  // Each pass copies the list, as each of the DOM Standard's inner invokes does, so a
  // listener added during the capture pass or a checkpoint runs in the bubble pass.
  const passListeners = (): readonly ListenerRecord[] =>
    typeTableGet(eventListenersFor(target), type)?.slice() ?? emptyListenerRecords;
  let snapshot = passListeners();
  let capture = true;
  let index = 0;
  let ranHandlerSlot = false;
  const finish = (): void => {
    if (
      !ranHandlerSlot &&
      !event._propagationStopped &&
      !event._immediatePropagationStopped &&
      target.constructor !== EventTarget
    ) {
      currentWindowEvent = event;
      try {
        const handler = handlerOutsideSlot(target, type);
        if (typeof handler === "function") {
          invokeEventHandler(target, event, handler);
        }
      } catch (error) {
        reportListenerError(target, error);
      }
    }
    currentWindowEvent = previousWindowEvent;
    event._finishDispatch();
  };
  const step = (): void => {
    for (;;) {
      if (index === snapshot.length || event._immediatePropagationStopped) {
        // A capture listener's stopPropagation() at the target skips its other listeners.
        if (!capture || event._propagationStopped || event._immediatePropagationStopped) {
          break;
        }
        capture = false;
        index = 0;
        snapshot = passListeners();
        continue;
      }
      const record = snapshot[index++]!;
      if (record.handler !== null) {
        ranHandlerSlot = true;
      }
      if (record.capture !== capture || record.removed || (capture && record.handler !== null)) {
        continue;
      }
      currentWindowEvent = event;
      if (record.handler !== null) {
        try {
          runEventHandler(target, event, record.handler);
        } catch (error) {
          // The handler's own errors are reported inside; this is a throwing on* getter.
          reportListenerError(target, error);
        }
      } else {
        const listeners = typeTableGet(eventListenersFor(target), type);
        if (record.once && listeners !== undefined) {
          record.removed = true;
          compactListeners(listeners);
          deleteEmptyListenerList(target, type, listeners);
          releaseListenerSignal(record);
        }
        runListener(target, event, record);
      }
      afterMicrotaskCheckpoint(step);
      return;
    }
    // The attribute handler, the last callback, gets its checkpoint from the task's end.
    finish();
  };
  step();
}
const emptyListenerRecords: readonly ListenerRecord[] = [];

/**
 * Runs a trusted animation or transition event's listeners of its legacy type when the target
 * has none of its own type, which an attribute-only handler counts as in the capture phase.
 */
function invokeLegacyType(target: EventTarget, event: Event, capture: boolean): void {
  const type = event._internalType;
  const legacyType = legacyEventTypes.get(type);
  if (legacyType === undefined) {
    return;
  }
  // A callback can empty the list for the original type and start a new one.
  if ((typeTableGet(eventListenersFor(target), type)?.length ?? 0) > 0) {
    return;
  }
  if (
    capture &&
    target.constructor !== EventTarget &&
    typeof handlerOutsideSlot(target, type) === "function"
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

/**
 * The handler of `target` for `type` that has no slot among its listeners. A node's
 * property handler always has one, so for a node only a content attribute's can be
 * outside it, and no `on*` getter runs (Chromium reads its own handler); other targets
 * (MediaQueryList's onchange) answer through their property.
 */
function handlerOutsideSlot(target: EventTarget, type: string): unknown {
  const document = (target as EventTargetWithAttributeHandler)[NODE_DOCUMENT];
  if (document !== undefined) {
    return eventHandlerTypes.has(type) &&
      document._mayHaveEventHandlerAttribute(target) &&
      definesEventHandler(target, eventHandlerPropertyName(type))
      ? eventHandlerOf(target, type)
      : null;
  }
  return hasInterfaceEventHandlers(target)
    ? (target as unknown as Record<string, unknown>)[eventHandlerPropertyName(type)]
    : null;
}

// Per prototype and `on*` name: whether its chain defines that event handler.
const prototypeEventHandlers = new WeakMap<object, Map<string, boolean>>();

// Per prototype: the attribute lists defineEventHandlerAttributes defined on it. The lists are
// kept, not copied into a set: most are shared constants (globalEventHandlers goes on four
// prototypes). The measurement screen (runs=3) showed no counter change against 948b665:
// import-runtime 6.86 MB allocated, 4.63 MB retained (269aea4).
const definedEventHandlerLists = new WeakMap<object, (readonly string[])[]>();

/**
 * Whether `target`'s interface has the event handler `name`, as one of its `on*` accessors
 * (defineEventHandlerAttributes). A content attribute runs only then: Chromium 158 runs no
 * `onmessage` attribute on a div, since only body, frameset and Window have onmessage. The
 * answer comes from the names the runtime defined, not from the accessors now on the chain,
 * so a page that deletes or replaces an accessor (zone.js wraps HTMLElement.prototype's
 * on* accessors, jest.spyOn replaces one) doesn't change it: in Chromium 158 a
 * `<button onclick>` still runs after HTMLElement.prototype.onclick is replaced.
 */
function definesEventHandler(target: object, name: string): boolean {
  const prototype = Object.getPrototypeOf(target) as object | null;
  if (prototype === null) {
    return false;
  }
  let names = prototypeEventHandlers.get(prototype);
  let result = names?.get(name);
  if (result !== undefined) {
    return result;
  }
  result = false;
  const attribute = name.slice(2);
  for (let object: object | null = prototype; object !== null && !result;) {
    // Body's onfocus is the window's (defineWindowReflectingEventHandlers), so the element
    // has none of its own, though HTMLElement.prototype defines one.
    if (windowReflectingPrototypes.has(object) && windowReflectedTypes.has(attribute)) break;
    const lists = definedEventHandlerLists.get(object);
    if (lists !== undefined) {
      for (const list of lists) {
        if (list.includes(attribute)) {
          result = true;
          break;
        }
      }
    }
    object = Object.getPrototypeOf(object) as object | null;
  }
  if (names === undefined) {
    names = new Map();
    prototypeEventHandlers.set(prototype, names);
  }
  names.set(name, result);
  return result;
}

// Per prototype: whether its chain has a runtime interface below EventTarget. Filled once a
// window lists the interfaces.
const interfaceEventHandlerPrototypes = new WeakMap<object, boolean>();

/**
 * Whether `target`'s `on*` properties can be event handlers: those of an interface such as
 * XMLHttpRequest or MediaQueryList. A page's own class that extends EventTarget has none,
 * so Chromium never runs an `onload` field it declares, even one its own listener calls.
 * Like Symbol.toStringTag, interfaces are matched by name.
 */
function hasInterfaceEventHandlers(target: EventTarget): boolean {
  const prototype = Object.getPrototypeOf(target) as object | null;
  if (prototype === null || exposedInterfaces === null) {
    return true;
  }
  let result = interfaceEventHandlerPrototypes.get(prototype);
  if (result === undefined) {
    result = false;
    for (
      let object: object | null = prototype;
      object !== null && object !== EventTarget.prototype;
      object = Object.getPrototypeOf(object)
    ) {
      if (Object.hasOwn(object, "constructor")) {
        const { constructor } = object as { constructor: unknown };
        if (
          typeof constructor === "function" &&
          constructor.name !== "EventTarget" &&
          exposedInterfaces.has(constructor.name)
        ) {
          result = true;
          break;
        }
      }
    }
    interfaceEventHandlerPrototypes.set(prototype, result);
  }
  return result;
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
  if (event instanceof ErrorEvent && event._internalType === "error" && isWindowLike(target)) {
    const result: unknown = handler.call(
      target,
      event.message,
      event.filename,
      event.lineno,
      event.colno,
      event.error
    );
    if (result === true) {
      event._cancel();
    }
    return;
  }
  const result: unknown = handler.call(target, event);
  // The HTML Standard's event handler processing algorithm: a beforeunload handler's
  // non-null return value cancels the event and becomes its returnValue if that is
  // empty; any other handler cancels its event by returning false.
  if (event._internalType === "beforeunload" && isBeforeUnloadEvent(event)) {
    if (result !== null && result !== undefined) {
      const returnValue = `${result as string}`;
      event._cancel();
      if (event._beforeUnloadReturnValue === "") {
        event._beforeUnloadReturnValue = returnValue;
      }
    }
  } else if (result === false) {
    event._cancel();
  }
}

function isBeforeUnloadEvent(event: Event): event is Event & { _beforeUnloadReturnValue: string } {
  return "_beforeUnloadReturnValue" in event;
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

export function reportUncaughtErrorsToHost(window: EventTarget): void {
  hostErrorWindows.add(window);
  hostGlobalWindow = new WeakRef(window);
}

// character-data-utils.ts's activeWindow, set as it loads (an import here would be a cycle).
let activeWindow: (() => Window | null) | undefined;

export function setActiveWindowResolver(resolver: () => Window | null): void {
  activeWindow = resolver;
}

/**
 * The window that stands for the global of the realm the runtime's callbacks run in, which
 * browsers report an exception from a target with no window of its own to (a plain
 * EventTarget, a node of a document without a browsing context). Every window shares one
 * realm here: see activeWindow.
 */
function realmWindow(): Window | null {
  const window = activeWindow?.() ?? hostGlobalWindow?.deref();
  return window !== undefined && !(window as Window).closed ? (window as Window) : null;
}

/**
 * The latest window created with `uncaughtErrors: "host"`: the test environment's window,
 * whose members are the global's. Held weakly, so a closed environment's window can go.
 */
let hostGlobalWindow: WeakRef<EventTarget> | null = null;

/**
 * The target of an EventTarget method called with an undefined or null `this` (a detached
 * method, such as `const { addEventListener } = document.body`): as WebIDL's operations do,
 * the global object, here the test environment's window. Every class shares one realm, so the
 * method can't tell which window it belongs to; outside an environment there is none.
 */
function globalEventTarget(method: string): EventTarget {
  const window = hostGlobalWindow?.deref();
  if (window === undefined) {
    throw new TypeError(`Failed to execute '${method}' on 'EventTarget': Illegal invocation`);
  }
  return window;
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
  const window = windowForEventTarget(target) ?? realmWindow();
  if (!window) {
    // No window to report to: the host sees it as uncaught, as Node's own EventTarget
    // reports a throwing listener, and the dispatch goes on.
    throwToHost(error);
    return;
  }
  happyDOMApiOf(window)?.virtualConsolePrinter._write(error);
  // An error thrown while an error is being reported (by onerror, say) is not reported again.
  if (reportingError) {
    return;
  }
  const message = uncaughtErrorMessage(error);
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

/**
 * The message of the error event that reports `error`: as in Chromium, which takes V8's
 * message for an uncaught exception, "Uncaught " and then the error's name and message, or
 * the thrown value as a string ("Uncaught str", "Uncaught null").
 */
function uncaughtErrorMessage(error: unknown): string {
  let text: string;
  try {
    text =
      Object.prototype.toString.call(error) === "[object Error]"
        ? Error.prototype.toString.call(error)
        : String(error);
  } catch {
    // A value String() can't convert, such as an object with no prototype.
    text = Object.prototype.toString.call(error);
  }
  return `Uncaught ${text}`;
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
 * In realm mode (@native-dom/vitest's vmThreads and vmForks pools) each test file's vm
 * context runs the runtime again, and the worker routes unhandled rejections for all of them
 * through one hook of its own (vitest's node/realm.ts), which drops this realm's `report`
 * when the realm is disposed. A `process.emit` wrapper created here would be a function of
 * this realm on the worker's process, keeping the realm alive after its file ends. The symbol
 * is there only while the runtime script runs, so it is read here, at the top level.
 */
const realmRejections = (globalThis as Record<symbol, unknown>)[
  Symbol.for("native-dom.realm-rejections")
] as
  | {
      track(
        promise: Promise<unknown>,
        report: (promise: Promise<unknown>, reason: unknown) => boolean
      ): void;
    }
  | undefined;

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
  if (realmRejections) {
    realmRejections.track(value, reportReturnedPromise);
  } else if (!rejectionHookInstalled) {
    installRejectionHook();
  }
}

/**
 * Node's unhandled rejection report for a promise: whether Node's listeners should see it
 * too (false when the window handled it).
 */
function reportReturnedPromise(promise: Promise<unknown>, reason: unknown): boolean {
  const target = returnedPromises.get(promise);
  if (!target) {
    return true;
  }
  returnedPromises.delete(promise);
  return reportUnhandledRejection(target, promise, reason);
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
    if (
      name === "unhandledRejection" &&
      isPromise(args[1]) &&
      !reportReturnedPromise(args[1], args[0])
    ) {
      return true;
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
  // In realm mode a file's teardown strips the window's members from the realm's global, and
  // a promise can still reject after it.
  if (!window || typeof window.dispatchEvent !== "function") {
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
    Object.defineProperty(withListeners, foreignEventListenersKey, {
      configurable: true,
      value: new Map<string, ListenerRecord[]>()
    });
  }
  return withListeners[foreignEventListenersKey];
}

function runListener(target: EventTarget, event: Event, record: ListenerRecord): void {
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

function compactListeners(list: ListenerRecord[]): void {
  let kept = 0;
  for (const record of list) {
    if (!record.removed) {
      list[kept++] = record;
    }
  }
  list.length = kept;
}

function deleteEmptyListenerList(
  target: EventTarget | undefined,
  type: string,
  list: ListenerRecord[],
  table?: ListenerTable
): void {
  if (list.length === 0) {
    table ??= target === undefined ? undefined : eventListenersFor(target);
    if (table && typeTableGet(table, type) === list) {
      typeTableDelete(table, type);
      (target as (EventTarget & { [listenerListEmptied]?(type: string): void }) | undefined)?.[
        listenerListEmptied
      ]?.(type);
    }
  }
}

function releaseListenerList(list: ListenerRecord[]): void {
  for (const record of list) {
    record.removed = true;
    releaseListenerSignal(record);
  }
  list.length = 0;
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
    if (!record.removed && record.callback === callback && record.capture === capture) {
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

/**
 * The `on*` accessors, one descriptor per attribute name, shared by every interface that
 * defines that handler. GlobalEventHandlers goes on four prototypes (HTMLElement, SVGElement,
 * MathMLElement, Document) and Window repeats most of it: the lists make 655 definitions
 * of 164 names, so each realm creates 164 get/set pairs instead of 655. Against a descriptor
 * per definition, the screen's import-runtime counters fell from 4.69 to 4.68 MB retained and
 * from 6.96 to 6.89 MB allocated. Chromium gives each interface its own functions; only
 * their identity differs.
 */
const eventHandlerDescriptors = new Map<string, PropertyDescriptor & { name: string }>();

export function eventHandlerDescriptor(attribute: string): PropertyDescriptor & { name: string } {
  let descriptor = eventHandlerDescriptors.get(attribute);
  if (descriptor !== undefined) {
    return descriptor;
  }
  const type = legacyHandlerEventTypes[attribute] ?? attribute;
  eventHandlerTypes.add(type);
  descriptor = {
    name: `on${attribute}`,
    configurable: true,
    enumerable: true,
    get(this: EventTarget): EventHandler | null {
      return eventHandlerOf(this, type);
    },
    set(this: EventTarget, value: unknown): void {
      const ownHandlers = eventHandlers.get(this);
      const handler = typeof value === "function" ? (value as EventHandler) : null;
      const target = this as EventTargetWithAttributeHandler;
      const table = typeTableWith(ownHandlers, type, {
        handler,
        attribute: eventHandlerAttributeValue(target, type),
        version: mutationVersionForAttributeEventTarget(target)
      });
      if (table !== ownHandlers) {
        eventHandlers.set(this, table);
      }
      if (this.constructor !== EventTarget) {
        updateEventHandlerSlot(this, type, handler !== null);
      }
    }
  };
  eventHandlerDescriptors.set(attribute, descriptor);
  return descriptor;
}

export function defineEventHandlerAttributes(
  prototype: object,
  attributes: readonly string[]
): void {
  beginPrototypeSetup(prototype);
  const lists = definedEventHandlerLists.get(prototype);
  if (lists === undefined) {
    definedEventHandlerLists.set(prototype, [attributes]);
  } else {
    lists.push(attributes);
  }
  for (const attribute of attributes) {
    const descriptor = eventHandlerDescriptor(attribute);
    // defineProperty reads only the descriptor fields, so the extra `name` is ignored.
    Object.defineProperty(prototype, descriptor.name, descriptor);
  }
}

/**
 * The event handlers body and frameset elements forward to their document's window: the
 * HTML Standard's Window-reflecting body element event handler set and WindowEventHandlers.
 * Chromium 158 keeps ongamepadconnected and ongamepaddisconnected as the element's own
 * handlers, so sections.ts and obsolete.ts define those two as ordinary ones.
 */
export const windowReflectingBodyEventHandlers: readonly string[] = [
  "blur",
  "error",
  "focus",
  "load",
  "resize",
  "scroll",
  "afterprint",
  "beforeprint",
  "beforeunload",
  "hashchange",
  "languagechange",
  "message",
  "messageerror",
  "offline",
  "online",
  "pagehide",
  "pageshow",
  "popstate",
  "rejectionhandled",
  "storage",
  "unhandledrejection",
  "unload"
];
const windowReflectedTypes = new Set(windowReflectingBodyEventHandlers);

/**
 * Whether a body's or frameset's content attribute for `type` sets the window's handler.
 * Chromium 158 ignores the onrejectionhandled and onunhandledrejection attributes, and
 * frameset's onmessageerror (Blink's HTMLBodyElement and HTMLFrameSetElement
 * ParseAttribute don't list them), though their properties forward.
 */
function forwardsAttribute(localName: string | undefined, type: string): boolean {
  return (
    windowReflectedTypes.has(type) &&
    type !== "rejectionhandled" &&
    type !== "unhandledrejection" &&
    (type !== "messageerror" || localName === "body")
  );
}
/** Their `on*` names, whose attributes run change steps (dom/element.ts). */
export const windowReflectingEventHandlerNames: ReadonlySet<string> = new Set(
  windowReflectingBodyEventHandlers.map((type) => `on${type}`)
);

/**
 * Defines body's or frameset's forwarded `on*` properties: they read and set the handler of
 * the element's document's window, and are null without one (a DOMParser document's body),
 * as in Chromium 158. Their content attributes are the window's too: see
 * `reflectingBodyOf`.
 */
export function defineWindowReflectingEventHandlers(prototype: object): void {
  beginPrototypeSetup(prototype);
  // Body and frameset share one get/set pair per name, as `eventHandlerDescriptor` shares
  // them across interfaces (per-file setup allocations, docs/design/performance.md).
  windowReflectingDescriptors ??= windowReflectingBodyEventHandlers.map((attribute) => {
    const name = `on${attribute}`;
    return {
      name,
      configurable: true,
      enumerable: true,
      get(this: EventTargetWithAttributeHandler): unknown {
        return bodyWindowOf(this)?.[name] ?? null;
      },
      set(this: EventTargetWithAttributeHandler, value: unknown): void {
        const window = bodyWindowOf(this);
        if (window !== null) window[name] = value;
      }
    };
  });
  windowReflectingPrototypes.add(prototype);
  for (const descriptor of windowReflectingDescriptors) {
    // defineProperty reads only the descriptor fields, so the extra `name` is ignored.
    Object.defineProperty(prototype, descriptor.name, descriptor);
  }
}

let windowReflectingDescriptors: (PropertyDescriptor & { name: string })[] | undefined;
const windowReflectingPrototypes = new WeakSet<object>();

function bodyWindowOf(element: EventTargetWithAttributeHandler): Record<string, unknown> | null {
  return ((element[NODE_DOCUMENT] as { defaultView?: unknown } | undefined)?.defaultView ??
    null) as Record<string, unknown> | null;
}

/**
 * Per document and forwarded event type: the body or frameset whose attribute is the
 * window's handler, with the document's body element and its attribute when that was last
 * checked, so a body element or attribute the parser brought since can take over.
 */
const bodyHandlerSources = new WeakMap<
  object,
  Map<
    string,
    {
      element: EventTargetWithAttributeHandler;
      body: EventTargetWithAttributeHandler | null;
      bodyValue: string | null;
    }
  >
>();

/**
 * The attribute change steps of a body or frameset element's forwarded `on*` attribute,
 * which script set or removed without a namespace: that element's attribute becomes the
 * window's handler, or a removal leaves the window none, as the HTML Standard and
 * Chromium 158 do for any body or frameset of the document, attached or not. The handler
 * is compiled when it is read, as in Chromium. Parsed attributes run no change steps; the
 * window reads document.body's then (`reflectingBodyOf`).
 */
export function bodyEventHandlerAttributeChanged(element: object, name: string): void {
  const type = name.slice(2);
  const target = element as unknown as EventTargetWithAttributeHandler;
  if (
    target.namespaceURI !== HTML_NAMESPACE ||
    (target.localName !== "body" && target.localName !== "frameset") ||
    !forwardsAttribute(target.localName, type)
  ) {
    return;
  }
  const window = bodyWindowOf(target) as unknown as EventTarget | null;
  if (window === null) return;
  const document = target[NODE_DOCUMENT] as unknown as { body?: unknown };
  const body = documentBodyElement(document.body, type);
  let sources = bodyHandlerSources.get(document);
  if (sources === undefined) {
    sources = new Map();
    bodyHandlerSources.set(document, sources);
  }
  sources.set(type, { element: target, body, bodyValue: nullNamespaceValue(body, name) });
  if (getAttributeNSOf(element, null, name) === null) {
    // A removal deactivates the window's handler.
    eventHandlerDescriptor(type).set!.call(window, null);
    return;
  }
  // The attribute's handler replaces whatever the property set, and takes the handler's
  // slot among the window's listeners now, as a property set would.
  const ownHandlers = eventHandlers.get(window);
  const table = typeTableWith(ownHandlers, type, {
    handler: null,
    attribute: undefined,
    version: -1
  });
  if (table !== ownHandlers) eventHandlers.set(window, table);
  updateEventHandlerSlot(window, type, true);
}

/** `body` when it is a body or frameset element whose attribute for `type` forwards. */
function documentBodyElement(body: unknown, type: string): EventTargetWithAttributeHandler | null {
  const element = body as EventTargetWithAttributeHandler | null | undefined;
  return element !== null &&
    element !== undefined &&
    element.namespaceURI === HTML_NAMESPACE &&
    (element.localName === "body" || element.localName === "frameset") &&
    forwardsAttribute(element.localName, type)
    ? element
    : null;
}

function nullNamespaceValue(
  element: EventTargetWithAttributeHandler | null,
  name: string
): string | null {
  if (element === null) return null;
  const value = getAttributeNSOf(element, null, name);
  return value === null || value === undefined ? null : String(value);
}

/**
 * The element whose content attribute is `target`'s handler for a Window event handler
 * body forwards, when `target` is its document's window: the body or frameset whose
 * attribute script set last (`bodyEventHandlerAttributeChanged`), or the document's body
 * element. A body element or attribute that appeared since without change steps (parsed)
 * takes over, as Chromium's parser sets the window's handler. Replacing the body element
 * with one that has no attribute keeps the handler, as in Chromium.
 */
function reflectingBodyOf(
  target: EventTarget,
  type: string
): EventTargetWithAttributeHandler | null {
  if (!windowReflectedTypes.has(type)) return null;
  const document = (target as { document?: unknown }).document as
    | {
        defaultView?: unknown;
        _associatedWindow?: unknown;
        body?: EventTargetWithAttributeHandler | null;
        _mayHaveEventHandlerAttribute?(target: object | null): boolean;
      }
    | null
    | undefined;
  if (
    document === null ||
    typeof document !== "object" ||
    typeof document._mayHaveEventHandlerAttribute !== "function" ||
    // The Window, or a test environment's global, which is the document's defaultView there.
    (document._associatedWindow !== target && document.defaultView !== target)
  ) {
    return null;
  }
  const sources = bodyHandlerSources.get(document);
  let source = sources?.get(type);
  if (source === undefined && !document._mayHaveEventHandlerAttribute(null)) return null;
  const name = eventHandlerPropertyName(type);
  const body = documentBodyElement(document.body, type);
  const bodyValue = nullNamespaceValue(body, name);
  if (
    source === undefined ||
    (bodyValue !== null && (source.body !== body || source.bodyValue !== bodyValue))
  ) {
    if (bodyValue === null) return source?.element ?? body;
    source = { element: body!, body, bodyValue };
    if (sources === undefined) bodyHandlerSources.set(document, new Map([[type, source]]));
    else sources.set(type, source);
    return body;
  }
  source.body = body;
  source.bodyValue = bodyValue;
  return source.element;
}

/**
 * The event handler of `target` for `type`, as its `on*` property returns it: the one a
 * property set, unless the content attribute changed since, then the attribute's.
 */
function eventHandlerOf(target: EventTarget, type: string): EventHandler | null {
  const ownHandlers = eventHandlers.get(target);
  const own = typeTableGet(ownHandlers, type);
  if (own === undefined) {
    return attributeEventHandlerFor(target, type);
  }
  const withAttribute = target as EventTargetWithAttributeHandler;
  const version = mutationVersionForAttributeEventTarget(withAttribute);
  if (version === own.version && version !== -1) {
    return own.handler;
  }
  const attribute = eventHandlerAttributeValue(withAttribute, type);
  if (attribute === own.attribute) {
    own.version = version;
    return own.handler;
  }
  // The HTML Standard's attribute change steps: setting or removing the content attribute
  // after the property replaces the handler (a removal deactivates it).
  typeTableDelete(ownHandlers!, type);
  if (attribute === null && target.constructor !== EventTarget) {
    updateEventHandlerSlot(target, type, false);
  }
  return attributeEventHandlerFor(target, type);
}

/**
 * Whether `target` is an Element or a Proxy of one. Every Element has the RECORDED_NAMESPACE
 * field, and `in` reads it through a Proxy. Not `getAttribute`: a ProcessingInstruction has
 * one too, and Element's getAttributeNS throws on it.
 */
function isElementTarget(target: object): boolean {
  return RECORDED_NAMESPACE in target;
}

/** The `on*` content attribute's value for `type`, or null for none or a non-element. */
function eventHandlerAttributeValue(
  target: EventTargetWithAttributeHandler,
  type: string
): string | null {
  if (!isElementTarget(target)) {
    const body = reflectingBodyOf(target, type);
    if (body === null) return null;
    target = body;
  } else if (target[NODE_DOCUMENT]?._mayHaveEventHandlerAttribute(target) === false) {
    return null;
  }
  // Through Element's own method, not a page's override (docs/design/internal-state.md), and
  // only the attribute without a namespace: a namespaced `onclick` is no handler.
  const value = getAttributeNSOf(target, null, eventHandlerPropertyName(type));
  return value === null || value === undefined ? null : String(value);
}

/**
 * Keeps the slot an event handler holds among the target's listeners: the handler takes
 * it when first set, keeps it when replaced, and loses it when set to null, as Chromium does.
 */
function updateEventHandlerSlot(target: EventTarget, type: string, active: boolean): void {
  const name = eventHandlerPropertyName(type);
  const listeners = typeTableGet(eventListenersFor(target), type);
  if (listeners !== undefined) {
    for (let index = 0; index < listeners.length; index++) {
      const record = listeners[index];
      if (record.handler === name) {
        if (!active) {
          record.removed = true;
          listeners.splice(index, 1);
          deleteEmptyListenerList(target, type, listeners);
        }
        return;
      }
    }
  }
  if (!active) {
    return;
  }
  const record: ListenerRecord = {
    callback: eventHandlerSlotCallback,
    capture: false,
    once: false,
    // Like the tail call for an attribute handler, the slot doesn't mark the event passive.
    passive: false,
    removed: false,
    handler: name
  };
  if (listeners === undefined) {
    // A one-slot list, as addEventListener gives the first listener of a type.
    addListenerList(target, type, [record]);
    if (animationEventTypes.has(type)) {
      animationListenerHook?.(target);
    }
  } else {
    listeners.push(record);
  }
}

function attributeEventHandlerFor(target: EventTarget, type: string): EventHandler | null {
  const withAttribute = target as EventTargetWithAttributeHandler;
  // Most documents have no `on*` attributes; skip the per-target attribute lookup then.
  if (!isElementTarget(target)) {
    if (reflectingBodyOf(target, type) === null) return null;
  } else if (withAttribute[NODE_DOCUMENT]?._mayHaveEventHandlerAttribute(target) === false) {
    return null;
  }
  const version = mutationVersionForAttributeEventTarget(withAttribute);
  let cachedHandlers = attributeEventHandlerCache.get(target);
  const cached = cachedHandlers?.get(type);
  if (cached !== undefined && cached.version === version && version !== -1) {
    return cached.handler;
  }
  const source = eventHandlerAttributeValue(withAttribute, type);
  if (cached !== undefined && cached.source === source) {
    // Unchanged by the mutation: the same function, compiled once per value.
    cached.version = version;
    return cached.handler;
  }
  const handler =
    source === null
      ? null
      : compileEventHandler(withAttribute, eventHandlerPropertyName(type), source);
  if (cachedHandlers === undefined) {
    cachedHandlers = new Map();
    attributeEventHandlerCache.set(target, cachedHandlers);
  }
  cachedHandlers.set(type, { handler, source, version });
  return handler;
}

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
// The elements whose form owner is in an event handler's scope (Chromium's
// HTMLElement::formOwner for listed elements).
const formOwnerScopeElements = new Set([
  "button",
  "fieldset",
  "input",
  "object",
  "output",
  "select",
  "textarea"
]);
/** Each window's global scope for content attribute handlers (`windowScopeFor`). */
const windowScopes = new WeakMap<object, object>();

/**
 * The HTML Standard's "getting the current value of the event handler" for a content
 * attribute: a function named after the attribute, `function onclick(event) { ... }`, whose
 * scope is the element, its form owner, its document and then the window. As in Chromium,
 * an SVG element's handler names its parameter `evt`. A syntax error is reported to the
 * window and leaves no handler. A window's handler from body's attribute has only the
 * window in scope, and its onerror takes the OnErrorEventHandler's five parameters.
 */
function compileEventHandler(
  target: EventTargetWithAttributeHandler,
  name: string,
  source: string
): EventHandler | null {
  const forWindow = !isElementTarget(target);
  const document = forWindow
    ? null
    : ((target.ownerDocument ?? target.document ?? null) as object | null);
  // A test environment's global is the document's defaultView, which holds the page's
  // globals, where the Window object doesn't.
  const window = forWindow
    ? (target.document?.defaultView ?? target)
    : ((document as { defaultView?: unknown } | null)?.defaultView ?? target.window);
  const parameter =
    forWindow && name === "onerror"
      ? "event, source, lineno, colno, error"
      : target.namespaceURI === SVG_NAMESPACE
        ? "evt"
        : "event";
  const form =
    target.namespaceURI === HTML_NAMESPACE &&
    formOwnerScopeElements.has(target.localName ?? "") &&
    (target as { form?: unknown }).form instanceof EventTarget
      ? ((target as { form?: unknown }).form as object)
      : null;
  try {
    // The source alone first, as a function body, so one that closes the function early is
    // a syntax error rather than code around it.
    globalThis.Function(parameter, source);
    // Each scope's `with` is entered in its own function, which gets the remaining scopes
    // as `this` rather than as a parameter that the handler could see.
    const factory = globalThis.Function(
      "windowScope",
      "with (windowScope) return (function () {\n" +
        "  with (this[0]) return (function () {\n" +
        "    with (this[1]) return (function () {\n" +
        `      with (this[2]) return function ${name}(${parameter}) {\n${source}\n};\n` +
        "    }).call(this);\n" +
        "  }).call(this);\n" +
        "}).call(this);"
    ) as (this: object[], windowScope: object) => EventHandler;
    return factory.call(
      [document ?? {}, form ?? {}, forWindow ? {} : target],
      windowScopeFor(window ?? target)
    );
  } catch (error) {
    reportException(target, error);
    return null;
  }
}

/**
 * The outermost scope of a window's content attribute handlers: every name resolves on the
 * window, and assignments to undeclared names create window properties.
 */
function windowScopeFor(window: object): object {
  let scope = windowScopes.get(window);
  if (scope === undefined) {
    scope = new Proxy(Object.create(null) as Record<PropertyKey, unknown>, {
      has() {
        return true;
      },
      get(_target, property) {
        if (property === Symbol.unscopables) {
          return undefined;
        }
        return (window as Record<PropertyKey, unknown>)[property];
      },
      set(_target, property, value) {
        (window as Record<PropertyKey, unknown>)[property] = value;
        return true;
      }
    });
    windowScopes.set(window, scope);
  }
  return scope;
}

function mutationVersionForAttributeEventTarget(target: EventTargetWithAttributeHandler): number {
  const document = target.ownerDocument ?? target.document ?? null;
  const version = (document as { _mutationVersion?: () => number } | null)?._mutationVersion;
  return typeof version === "function" ? version.call(document) : -1;
}
