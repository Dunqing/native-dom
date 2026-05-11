import { createRequire } from "node:module";
import type { NativeDocument as NativeDocumentBinding } from "@native-dom/native-core";

const require = createRequire(import.meta.url);
const nativeCore = require("@native-dom/native-core") as typeof import("@native-dom/native-core");
const { parseHtmlDocumentNative } = nativeCore;
const hostSetTimeout = globalThis.setTimeout.bind(globalThis);
const hostClearTimeout = globalThis.clearTimeout.bind(globalThis);
const hostSetInterval = globalThis.setInterval.bind(globalThis);
const hostClearInterval = globalThis.clearInterval.bind(globalThis);
const hostQueueMicrotask = globalThis.queueMicrotask.bind(globalThis);

export type NodeId = number;
type EventListenerCallback = ((event: Event) => void) | { handleEvent(event: Event): void };
type EventListenerOptions = boolean | AddEventListenerOptions;
type NodeInput = Node | string;
type NodeFilterCallback = ((node: Node) => number) | { acceptNode(node: Node): number };
type TimerHandle = ReturnType<typeof globalThis.setTimeout>;
type IntersectionObserverCallback = (
  entries: readonly IntersectionObserverEntry[],
  observer: IntersectionObserver
) => void;
type ResizeObserverCallback = (
  entries: readonly ResizeObserverEntry[],
  observer: ResizeObserver
) => void;

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";

export const NodeFilter = {
  FILTER_ACCEPT: 1,
  FILTER_REJECT: 2,
  FILTER_SKIP: 3,
  SHOW_ALL: 0xffffffff,
  SHOW_ELEMENT: 0x1,
  SHOW_ATTRIBUTE: 0x2,
  SHOW_TEXT: 0x4,
  SHOW_CDATA_SECTION: 0x8,
  SHOW_ENTITY_REFERENCE: 0x10,
  SHOW_ENTITY: 0x20,
  SHOW_PROCESSING_INSTRUCTION: 0x40,
  SHOW_COMMENT: 0x80,
  SHOW_DOCUMENT: 0x100,
  SHOW_DOCUMENT_TYPE: 0x200,
  SHOW_DOCUMENT_FRAGMENT: 0x400,
  SHOW_NOTATION: 0x800
} as const;

export interface RuntimeStatsSnapshot {
  enabled: boolean;
  nativeCalls: Record<string, number>;
  operations: Record<string, number>;
  wrappers: {
    created: number;
    cacheHits: number;
    documentHits: number;
    byKind: Record<string, number>;
  };
}

interface MutableRuntimeStats {
  enabled: boolean;
  nativeCalls: Record<string, number>;
  operations: Record<string, number>;
  wrappers: {
    created: number;
    cacheHits: number;
    documentHits: number;
    byKind: Record<string, number>;
  };
}

const runtimeStats: MutableRuntimeStats = createRuntimeStats(false);
const nativeDocumentProxyCache = new WeakMap<object, NativeDocumentBinding>();

export function resetRuntimeStats(enabled = true): RuntimeStatsSnapshot {
  runtimeStats.enabled = enabled;
  runtimeStats.nativeCalls = emptyCounterMap();
  runtimeStats.operations = emptyCounterMap();
  runtimeStats.wrappers = {
    created: 0,
    cacheHits: 0,
    documentHits: 0,
    byKind: emptyCounterMap()
  };
  return getRuntimeStats();
}

export function setRuntimeStatsEnabled(enabled: boolean): RuntimeStatsSnapshot {
  runtimeStats.enabled = enabled;
  return getRuntimeStats();
}

export function getRuntimeStats(): RuntimeStatsSnapshot {
  return {
    enabled: runtimeStats.enabled,
    nativeCalls: snapshotCounterMap(runtimeStats.nativeCalls),
    operations: snapshotCounterMap(runtimeStats.operations),
    wrappers: {
      created: runtimeStats.wrappers.created,
      cacheHits: runtimeStats.wrappers.cacheHits,
      documentHits: runtimeStats.wrappers.documentHits,
      byKind: snapshotCounterMap(runtimeStats.wrappers.byKind)
    }
  };
}

function createRuntimeStats(enabled: boolean): MutableRuntimeStats {
  return {
    enabled,
    nativeCalls: emptyCounterMap(),
    operations: emptyCounterMap(),
    wrappers: {
      created: 0,
      cacheHits: 0,
      documentHits: 0,
      byKind: emptyCounterMap()
    }
  };
}

function emptyCounterMap(): Record<string, number> {
  return Object.create(null) as Record<string, number>;
}

function snapshotCounterMap(counts: Record<string, number>): Record<string, number> {
  return Object.fromEntries(
    Object.entries(counts).sort(([left], [right]) => left.localeCompare(right))
  );
}

function incrementCounter(counts: Record<string, number>, name: string): void {
  counts[name] = (counts[name] ?? 0) + 1;
}

function recordNativeCall(name: string): void {
  if (!runtimeStats.enabled) {
    return;
  }
  incrementCounter(runtimeStats.nativeCalls, name);
}

function recordOperation(name: string): void {
  if (!runtimeStats.enabled) {
    return;
  }
  incrementCounter(runtimeStats.operations, name);
}

function recordWrapperCreated(kind: string): void {
  if (!runtimeStats.enabled) {
    return;
  }
  runtimeStats.wrappers.created++;
  incrementCounter(runtimeStats.wrappers.byKind, kind);
}

function instrumentNativeDocument(native: NativeDocumentBinding): NativeDocumentBinding {
  if (!runtimeStats.enabled || typeof native !== "object" || native === null) {
    return native;
  }
  const cached = nativeDocumentProxyCache.get(native as object);
  if (cached) {
    return cached;
  }

  const functionCache = new Map<PropertyKey, unknown>();
  const proxy = new Proxy(native as object, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof value !== "function") {
        return value;
      }
      if (functionCache.has(property)) {
        return functionCache.get(property);
      }
      const wrapped = (...args: unknown[]) => {
        recordNativeCall(String(property));
        return Reflect.apply(value, target, args);
      };
      functionCache.set(property, wrapped);
      return wrapped;
    }
  }) as NativeDocumentBinding;
  nativeDocumentProxyCache.set(native as object, proxy);
  return proxy;
}

function prepareNativeDocument(native: NativeDocumentBinding): NativeDocumentBinding {
  return runtimeStats.enabled ? instrumentNativeDocument(native) : native;
}

interface AddEventListenerOptions {
  capture?: boolean;
  once?: boolean;
  passive?: boolean;
}

export class DOMException extends Error {
  constructor(message = "", name = "Error") {
    super(message);
    this.name = name;
  }
}

export class Location {
  #href: string;

  constructor(href = "about:blank") {
    this.#href = href;
  }

  get href(): string {
    return this.#href;
  }

  set href(value: string) {
    this.#href = this.#resolveHref(value);
  }

  get origin(): string {
    return this.#url().origin;
  }

  get protocol(): string {
    return this.#url().protocol;
  }

  set protocol(value: string) {
    const url = this.#url();
    url.protocol = String(value);
    this.#href = url.href;
  }

  get host(): string {
    return this.#url().host;
  }

  set host(value: string) {
    const url = this.#url();
    url.host = String(value);
    this.#href = url.href;
  }

  get hostname(): string {
    return this.#url().hostname;
  }

  set hostname(value: string) {
    const url = this.#url();
    url.hostname = String(value);
    this.#href = url.href;
  }

  get port(): string {
    return this.#url().port;
  }

  set port(value: string) {
    const url = this.#url();
    url.port = String(value);
    this.#href = url.href;
  }

  get pathname(): string {
    return this.#url().pathname;
  }

  set pathname(value: string) {
    const url = this.#url();
    url.pathname = String(value);
    this.#href = url.href;
  }

  get search(): string {
    return this.#url().search;
  }

  set search(value: string) {
    const url = this.#url();
    url.search = String(value);
    this.#href = url.href;
  }

  get hash(): string {
    return this.#url().hash;
  }

  set hash(value: string) {
    const url = this.#url();
    url.hash = String(value);
    this.#href = url.href;
  }

  assign(url: string): void {
    this.href = url;
  }

  replace(url: string): void {
    this.href = url;
  }

  reload(): void {}

  toString(): string {
    return this.href;
  }

  #url(): URL {
    try {
      return new URL(this.#href);
    } catch {
      return new URL(this.#href, locationFallbackBase(this.#href));
    }
  }

  #resolveHref(value: string): string {
    const next = String(value);
    try {
      return new URL(next, locationFallbackBase(this.#href)).href;
    } catch {
      return next;
    }
  }
}

const objectUrlRegistry = new Map<string, Blob>();
let objectUrlCounter = 0;

export class URL extends globalThis.URL {
  static createObjectURL(object: Blob): string {
    const createObjectURL = globalThis.URL.createObjectURL;
    if (typeof createObjectURL === "function") {
      return createObjectURL.call(globalThis.URL, object);
    }
    const random =
      typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : String(++objectUrlCounter);
    const objectUrl = `blob:native-dom:${random}`;
    objectUrlRegistry.set(objectUrl, object);
    return objectUrl;
  }

  static revokeObjectURL(url: string): void {
    const revokeObjectURL = globalThis.URL.revokeObjectURL;
    if (typeof revokeObjectURL === "function") {
      revokeObjectURL.call(globalThis.URL, String(url));
      return;
    }
    objectUrlRegistry.delete(String(url));
  }
}

function locationFallbackBase(href: string): string {
  try {
    const current = new URL(href);
    if (current.protocol !== "about:" && current.protocol !== "data:") {
      return current.href;
    }
  } catch {
    // Fall back below.
  }
  return "http://localhost/";
}

export class Navigator {
  readonly userAgent =
    "Mozilla/5.0 (X11; Darwin arm64) AppleWebKit/537.36 (KHTML, like Gecko) NativeDOM/0.0.0";
  readonly cookieEnabled = true;
}

export class ScreenOrientation {
  readonly angle = 0;
  readonly type = "landscape-primary";
}

export class Screen {
  readonly width = 1024;
  readonly height = 768;
  readonly availWidth = 1024;
  readonly availHeight = 768;
  readonly colorDepth = 24;
  readonly pixelDepth = 24;
  readonly orientation = new ScreenOrientation();
}

export class Storage {
  readonly #entries = new Map<string, string>();

  get length(): number {
    return this.#entries.size;
  }

  key(index: number): string | null {
    return [...this.#entries.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.#entries.get(String(key)) ?? null;
  }

  setItem(key: string, value: string): void {
    this.#entries.set(String(key), String(value));
  }

  removeItem(key: string): void {
    this.#entries.delete(String(key));
  }

  clear(): void {
    this.#entries.clear();
  }
}

export class ResizeObserver {
  readonly #callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
  }

  observe(_target: Element): void {
    void this.#callback;
  }

  unobserve(_target: Element): void {}

  disconnect(): void {}
}

export interface ResizeObserverEntry {
  target: Element;
}

export interface IntersectionObserverInit {
  root?: Element | Document | null;
  rootMargin?: string;
  threshold?: number | number[];
}

export class IntersectionObserverEntry {
  readonly time: number;
  readonly rootBounds: DOMRectReadOnly | null;
  readonly boundingClientRect: DOMRectReadOnly;
  readonly intersectionRect: DOMRectReadOnly;
  readonly isIntersecting: boolean;
  readonly intersectionRatio: number;
  readonly target: Element;

  constructor(init: {
    target: Element;
    time?: number;
    rootBounds?: DOMRectReadOnly | null;
    boundingClientRect?: DOMRectReadOnly;
    intersectionRect?: DOMRectReadOnly;
    isIntersecting?: boolean;
    intersectionRatio?: number;
  }) {
    this.time = init.time ?? Date.now();
    this.rootBounds = init.rootBounds ?? null;
    this.boundingClientRect = init.boundingClientRect ?? new DOMRectReadOnly();
    this.intersectionRect = init.intersectionRect ?? new DOMRectReadOnly();
    this.isIntersecting = init.isIntersecting ?? false;
    this.intersectionRatio = init.intersectionRatio ?? 0;
    this.target = init.target;
  }
}

export class IntersectionObserver {
  readonly #callback: IntersectionObserverCallback;
  readonly #observed = new Set<Element>();
  readonly root: Element | Document | null;
  readonly rootMargin: string;
  readonly thresholds: number[];

  constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
    this.#callback = callback;
    this.root = options.root ?? null;
    this.rootMargin = options.rootMargin ?? "0px";
    this.thresholds = Array.isArray(options.threshold)
      ? [...options.threshold]
      : [options.threshold ?? 0];
  }

  observe(target: Element): void {
    this.#observed.add(target);
    void this.#callback;
  }

  unobserve(target: Element): void {
    this.#observed.delete(target);
  }

  disconnect(): void {
    this.#observed.clear();
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

export class Selection {
  #ranges: Range[] = [];

  get rangeCount(): number {
    return this.#ranges.length;
  }

  get anchorNode(): Node | null {
    return this.#ranges[0]?.startContainer ?? null;
  }

  get focusNode(): Node | null {
    return this.#ranges[0]?.endContainer ?? null;
  }

  get isCollapsed(): boolean {
    return this.rangeCount === 0 || this.#ranges.every((range) => range.collapsed);
  }

  addRange(range: Range): void {
    this.#ranges = [range];
  }

  removeAllRanges(): void {
    this.#ranges = [];
  }

  getRangeAt(index: number): Range {
    const range = this.#ranges[index];
    if (!range) {
      throw new DOMException("Selection range index is out of bounds", "IndexSizeError");
    }
    return range;
  }

  toString(): string {
    return this.#ranges.map((range) => String(range)).join("");
  }
}

export class DataTransfer {
  dropEffect = "none";
  effectAllowed = "all";
  readonly items = new DataTransferItemList();
  readonly #data = new Map<string, string>();

  get files(): FileList {
    return new FileList(...this.items);
  }

  get types(): string[] {
    return [...this.#data.keys()];
  }

  clearData(format?: string): void {
    if (format === undefined) {
      this.#data.clear();
      return;
    }
    this.#data.delete(String(format));
  }

  getData(format: string): string {
    return this.#data.get(String(format)) ?? "";
  }

  setData(format: string, data: string): void {
    this.#data.set(String(format), String(data));
  }

  setDragImage(_image: Element, _x: number, _y: number): void {}
}

export class DataTransferItemList extends Array<unknown> {
  add(item: unknown): unknown {
    this.push(item);
    return item;
  }

  remove(index: number): void {
    this.splice(index, 1);
  }

  clear(): void {
    this.length = 0;
  }
}

export class FileList extends Array<unknown> {
  item(index: number): unknown | null {
    return this[index] ?? null;
  }
}

export type FormDataEntryValue = string;

export class FormData {
  readonly #entries: Array<[string, FormDataEntryValue]> = [];

  constructor(form?: HTMLElement) {
    if (!form) {
      return;
    }
    if (!(form instanceof HTMLElement) || form.localName !== "form") {
      throw new TypeError("FormData constructor argument must be a form element");
    }
    for (const element of form.elements ?? []) {
      const entry = formDataEntryFor(element);
      if (entry) {
        this.#entries.push(entry);
      }
    }
  }

  append(name: string, value: FormDataEntryValue): void {
    this.#entries.push([String(name), String(value)]);
  }

  delete(name: string): void {
    const normalizedName = String(name);
    for (let index = this.#entries.length - 1; index >= 0; index--) {
      if (this.#entries[index][0] === normalizedName) {
        this.#entries.splice(index, 1);
      }
    }
  }

  get(name: string): FormDataEntryValue | null {
    return this.#entries.find(([entryName]) => entryName === String(name))?.[1] ?? null;
  }

  getAll(name: string): FormDataEntryValue[] {
    return this.#entries
      .filter(([entryName]) => entryName === String(name))
      .map(([, value]) => value);
  }

  has(name: string): boolean {
    return this.#entries.some(([entryName]) => entryName === String(name));
  }

  set(name: string, value: FormDataEntryValue): void {
    const normalizedName = String(name);
    const firstIndex = this.#entries.findIndex(([entryName]) => entryName === normalizedName);
    if (firstIndex === -1) {
      this.append(normalizedName, value);
      return;
    }
    this.#entries[firstIndex] = [normalizedName, String(value)];
    for (let index = this.#entries.length - 1; index > firstIndex; index--) {
      if (this.#entries[index][0] === normalizedName) {
        this.#entries.splice(index, 1);
      }
    }
  }

  forEach(
    callback: (value: FormDataEntryValue, key: string, formData: FormData) => void,
    thisArg?: unknown
  ): void {
    for (const [name, value] of this.#entries) {
      callback.call(thisArg, value, name, this);
    }
  }

  entries(): IterableIterator<[string, FormDataEntryValue]> {
    return this.#entries[Symbol.iterator]();
  }

  keys(): IterableIterator<string> {
    return this.#entries.map(([name]) => name)[Symbol.iterator]();
  }

  values(): IterableIterator<FormDataEntryValue> {
    return this.#entries.map(([, value]) => value)[Symbol.iterator]();
  }

  [Symbol.iterator](): IterableIterator<[string, FormDataEntryValue]> {
    return this.entries();
  }
}

export class Event {
  static readonly NONE = 0;
  static readonly CAPTURING_PHASE = 1;
  static readonly AT_TARGET = 2;
  static readonly BUBBLING_PHASE = 3;

  readonly NONE = Event.NONE;
  readonly CAPTURING_PHASE = Event.CAPTURING_PHASE;
  readonly AT_TARGET = Event.AT_TARGET;
  readonly BUBBLING_PHASE = Event.BUBBLING_PHASE;

  readonly type: string;
  readonly bubbles: boolean;
  readonly cancelable: boolean;
  readonly composed: boolean;
  readonly timeStamp = Date.now();
  target: EventTarget | null = null;
  currentTarget: EventTarget | null = null;
  eventPhase = 0;
  defaultPrevented = false;
  #stopped = false;
  #immediateStopped = false;
  #passiveListener = false;
  #path: EventTarget[] = [];

  constructor(type: string, init: EventInit = {}) {
    this.type = type;
    this.bubbles = init.bubbles ?? false;
    this.cancelable = init.cancelable ?? false;
    this.composed = init.composed ?? false;
  }

  initEvent(type: string, bubbles = false, cancelable = false): void {
    defineReadonlyValue(this, "type", String(type));
    defineReadonlyValue(this, "bubbles", Boolean(bubbles));
    defineReadonlyValue(this, "cancelable", Boolean(cancelable));
    this.defaultPrevented = false;
  }

  stopPropagation(): void {
    this.#stopped = true;
  }

  stopImmediatePropagation(): void {
    this.#stopped = true;
    this.#immediateStopped = true;
  }

  preventDefault(): void {
    if (this.cancelable && !this.#passiveListener) {
      this.defaultPrevented = true;
    }
  }

  composedPath(): EventTarget[] {
    return [...this.#path];
  }

  get _propagationStopped(): boolean {
    return this.#stopped;
  }

  get _immediatePropagationStopped(): boolean {
    return this.#immediateStopped;
  }

  _startDispatch(target: EventTarget, path: EventTarget[]): void {
    try {
      this.target = target;
    } catch {
      Object.defineProperty(this, "target", {
        configurable: true,
        enumerable: true,
        writable: true,
        value: target
      });
    }
    this.#path = path;
    this.#stopped = false;
    this.#immediateStopped = false;
  }

  _setCurrentTarget(target: EventTarget | null): void {
    try {
      this.currentTarget = target;
    } catch {
      Object.defineProperty(this, "currentTarget", {
        configurable: true,
        enumerable: true,
        writable: true,
        value: target
      });
    }
  }

  _setPassiveListener(passive: boolean): void {
    this.#passiveListener = passive;
  }

  _finishDispatch(): void {
    this._setCurrentTarget(null);
    this.eventPhase = Event.NONE;
    this.#passiveListener = false;
  }
}

export interface CustomEventInit<T = unknown> extends EventInit {
  detail?: T;
}

export class CustomEvent<T = unknown> extends Event {
  readonly detail: T | null;

  constructor(type: string, init: CustomEventInit<T> = {}) {
    super(type, init);
    this.detail = init.detail ?? null;
  }

  initCustomEvent(type: string, bubbles = false, cancelable = false, detail: T | null = null): void {
    this.initEvent(type, bubbles, cancelable);
    defineReadonlyValue(this, "detail", detail);
  }
}

function defineReadonlyValue(target: object, property: string, value: unknown): void {
  Object.defineProperty(target, property, {
    configurable: true,
    enumerable: true,
    value
  });
}

export class PopStateEvent extends Event {
  readonly state: unknown;

  constructor(type: string, init: PopStateEventInit = {}) {
    super(type, init);
    this.state = init.state ?? null;
  }
}

export class UIEvent extends Event {
  readonly detail: number;
  readonly view: Window | null;

  constructor(type: string, init: UIEventInit = {}) {
    super(type, init);
    this.detail = init.detail ?? 0;
    this.view = init.view ?? null;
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
  readonly screenX: number;
  readonly screenY: number;
  readonly shiftKey: boolean;

  constructor(type: string, init: MouseEventInit = {}) {
    super(type, init);
    this.altKey = init.altKey ?? false;
    this.button = init.button ?? 0;
    this.buttons = init.buttons ?? 0;
    this.clientX = init.clientX ?? 0;
    this.clientY = init.clientY ?? 0;
    this.ctrlKey = init.ctrlKey ?? false;
    this.metaKey = init.metaKey ?? false;
    this.screenX = init.screenX ?? 0;
    this.screenY = init.screenY ?? 0;
    this.shiftKey = init.shiftKey ?? false;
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

  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.height = init.height ?? 1;
    this.isPrimary = init.isPrimary ?? false;
    this.pointerId = init.pointerId ?? 0;
    this.pointerType = init.pointerType ?? "";
    this.pressure = init.pressure ?? 0;
    this.tangentialPressure = init.tangentialPressure ?? 0;
    this.tiltX = init.tiltX ?? 0;
    this.tiltY = init.tiltY ?? 0;
    this.twist = init.twist ?? 0;
    this.width = init.width ?? 1;
  }
}

export class KeyboardEvent extends UIEvent {
  readonly altKey: boolean;
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly isComposing: boolean;
  readonly key: string;
  readonly keyCode: number;
  readonly location: number;
  readonly metaKey: boolean;
  readonly repeat: boolean;
  readonly shiftKey: boolean;
  readonly which: number;

  constructor(type: string, init: KeyboardEventInit = {}) {
    super(type, init);
    this.altKey = init.altKey ?? false;
    this.code = init.code ?? "";
    this.ctrlKey = init.ctrlKey ?? false;
    this.isComposing = init.isComposing ?? false;
    this.key = init.key ?? "";
    this.keyCode = init.keyCode ?? 0;
    this.location = init.location ?? 0;
    this.metaKey = init.metaKey ?? false;
    this.repeat = init.repeat ?? false;
    this.shiftKey = init.shiftKey ?? false;
    this.which = init.which ?? this.keyCode;
  }

  getModifierState(keyArg: string): boolean {
    switch (keyArg) {
      case "Alt":
        return this.altKey;
      case "Control":
        return this.ctrlKey;
      case "Meta":
        return this.metaKey;
      case "Shift":
        return this.shiftKey;
      default:
        return false;
    }
  }
}

export class InputEvent extends UIEvent {
  readonly data: string | null;
  readonly dataTransfer: unknown | null;
  readonly inputType: string;
  readonly isComposing: boolean;

  constructor(type: string, init: InputEventInit = {}) {
    super(type, init);
    this.data = init.data ?? null;
    this.dataTransfer = init.dataTransfer ?? null;
    this.inputType = init.inputType ?? "";
    this.isComposing = init.isComposing ?? false;
  }
}

export class FocusEvent extends UIEvent {
  readonly relatedTarget: EventTarget | null;

  constructor(type: string, init: FocusEventInit = {}) {
    super(type, init);
    this.relatedTarget = init.relatedTarget ?? null;
  }
}

export class SubmitEvent extends Event {
  readonly submitter: HTMLElement | null;

  constructor(type: string, init: SubmitEventInit = {}) {
    super(type, init);
    this.submitter = init.submitter ?? null;
  }
}

export class ClipboardEvent extends Event {
  readonly clipboardData: DataTransfer | null;

  constructor(type: string, init: ClipboardEventInit = {}) {
    super(type, init);
    this.clipboardData = init.clipboardData ?? null;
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

  constructor(type: string, init: TouchEventInit = {}) {
    super(type, init);
    this.altKey = init.altKey ?? false;
    this.changedTouches = init.changedTouches ?? [];
    this.ctrlKey = init.ctrlKey ?? false;
    this.metaKey = init.metaKey ?? false;
    this.shiftKey = init.shiftKey ?? false;
    this.targetTouches = init.targetTouches ?? [];
    this.touches = init.touches ?? [];
  }
}

interface ListenerRecord {
  callback: EventListenerCallback;
  capture: boolean;
  once: boolean;
  passive: boolean;
}

const eventListenersKey = Symbol("NativeDOM.eventListeners");

type EventTargetWithListeners = EventTarget & {
  [eventListenersKey]?: Map<string, ListenerRecord[]>;
};

export class EventTarget {
  get [Symbol.toStringTag](): string {
    return this.constructor.name;
  }

  addEventListener(
    type: string,
    listener: EventListenerCallback | null,
    options: EventListenerOptions = false
  ): void {
    if (!listener) {
      return;
    }
    const normalized = normalizeListenerOptions(options);
    const listenerMap = eventListenersFor(this)!;
    let listeners = listenerMap.get(type);
    if (!listeners) {
      listeners = [];
      listenerMap.set(type, listeners);
    }
    if (
      listeners.some(
        (record) => record.callback === listener && record.capture === normalized.capture
      )
    ) {
      return;
    }
    listeners.push({
      callback: listener,
      capture: normalized.capture,
      once: normalized.once,
      passive: normalized.passive
    });
  }

  removeEventListener(
    type: string,
    listener: EventListenerCallback | null,
    options: EventListenerOptions = false
  ): void {
    if (!listener) {
      return;
    }
    const capture = normalizeListenerOptions(options).capture;
    const listeners = eventListenersFor(this, false)?.get(type);
    if (!listeners) {
      return;
    }
    const index = listeners.findIndex(
      (record) => record.callback === listener && record.capture === capture
    );
    if (index !== -1) {
      listeners.splice(index, 1);
    }
  }

  dispatchEvent(event: Event): boolean {
    if (!(event instanceof Event)) {
      throw new TypeError("dispatchEvent() argument must be an Event");
    }

    const path = this instanceof Node ? this._eventPath() : [this];
    event._startDispatch(this, path);

    if (path.length > 1) {
      for (let index = path.length - 1; index >= 1; index--) {
        event._setCurrentTarget(path[index]);
        event.eventPhase = Event.CAPTURING_PHASE;
        path[index]._invoke(event, true);
        if (event._propagationStopped) {
          break;
        }
      }
    }

    if (!event._propagationStopped || event.currentTarget === this) {
      event._setCurrentTarget(this);
      event.eventPhase = Event.CAPTURING_PHASE;
      this._invoke(event, true);
    }
    if (!event._immediatePropagationStopped) {
      event._setCurrentTarget(this);
      event.eventPhase = Event.AT_TARGET;
      this._invoke(event, false);
    }

    if (event.bubbles && !event._propagationStopped) {
      for (let index = 1; index < path.length; index++) {
        const current = path[index];
        event._setCurrentTarget(current);
        event.eventPhase = Event.BUBBLING_PHASE;
        current._invoke(event, false);
        if (event._propagationStopped) {
          break;
        }
      }
    }

    event._finishDispatch();
    return !event.defaultPrevented;
  }

  _invoke(event: Event, capture: boolean): void {
    const listeners = eventListenersFor(this, false)?.get(event.type);
    if (listeners) {
      for (const record of listeners.slice()) {
        if (record.capture !== capture) {
          continue;
        }
        if (record.once) {
          this.removeEventListener(event.type, record.callback, { capture: record.capture });
        }
        event._setPassiveListener(record.passive);
        if (typeof record.callback === "function") {
          record.callback.call(this, event);
        } else {
          record.callback.handleEvent(event);
        }
        event._setPassiveListener(false);
        if (event._propagationStopped) {
          if (event._immediatePropagationStopped) {
            break;
          }
        }
      }
    }
    if (!capture && !event._immediatePropagationStopped) {
      const handler = (this as Record<string, unknown>)[`on${event.type}`];
      if (typeof handler === "function") {
        handler.call(this, event);
      }
    }
  }
}

function eventListenersFor(
  target: EventTarget,
  create = true
): Map<string, ListenerRecord[]> | undefined {
  const withListeners = target as EventTargetWithListeners;
  if (!withListeners[eventListenersKey] && create) {
    Object.defineProperty(withListeners, eventListenersKey, {
      configurable: true,
      value: new Map<string, ListenerRecord[]>()
    });
  }
  return withListeners[eventListenersKey];
}

function normalizeListenerOptions(options: EventListenerOptions): Required<AddEventListenerOptions> {
  if (typeof options === "boolean") {
    return {
      capture: options,
      once: false,
      passive: false
    };
  }
  return {
    capture: options.capture ?? false,
    once: options.once ?? false,
    passive: options.passive ?? false
  };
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
  onchange: ((event: MediaQueryListEvent) => void) | null = null;
  readonly media: string;
  readonly matches: boolean;

  constructor(media: string, matches = false) {
    super();
    this.media = media;
    this.matches = matches;
  }

  addListener(listener: EventListenerCallback | null): void {
    this.addEventListener("change", listener);
  }

  removeListener(listener: EventListenerCallback | null): void {
    this.removeEventListener("change", listener);
  }

  dispatchEvent(event: Event): boolean {
    const result = super.dispatchEvent(event);
    if (event.type === "change" && this.onchange) {
      this.onchange.call(this, event as MediaQueryListEvent);
    }
    return result;
  }
}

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
    this.#location.href = entry.url;
    this.#eventTarget?.dispatchEvent(new PopStateEvent("popstate", { state: entry.state }));
  }

  #applyUrl(url: string | URL | null | undefined): string {
    if (url !== undefined && url !== null && String(url) !== "") {
      this.#location.href = String(url);
    }
    return this.#location.href;
  }
}

export type CustomElementConstructor = {
  new (): HTMLElement;
  observedAttributes?: readonly string[];
};

interface CustomElementDefinition {
  readonly constructor: CustomElementConstructor;
  readonly name: string;
  readonly observedAttributes: readonly string[];
}

export class CustomElementRegistry {
  readonly #definitions = new Map<string, CustomElementDefinition>();
  readonly #constructorNames = new Map<CustomElementConstructor, string>();
  readonly #whenDefined = new Map<string, { promise: Promise<void>; resolve: () => void }>();
  #version = 0;

  define(name: string, constructor: CustomElementConstructor): void {
    const normalizedName = validateCustomElementName(name);
    if (this.#definitions.has(normalizedName) || this.#constructorNames.has(constructor)) {
      throw new DOMException(
        `The custom element "${normalizedName}" has already been defined.`,
        "DOMException"
      );
    }
    const definition = {
      constructor,
      name: normalizedName,
      observedAttributes: [...(constructor.observedAttributes ?? [])].map((attribute) =>
        String(attribute).toLowerCase()
      )
    };
    this.#definitions.set(normalizedName, definition);
    this.#constructorNames.set(constructor, normalizedName);
    this.#version++;
    this.#whenDefined.get(normalizedName)?.resolve();
  }

  get(name: string): CustomElementConstructor | undefined {
    return this.#definitions.get(String(name).toLowerCase())?.constructor;
  }

  getName(constructor: CustomElementConstructor): string | null {
    return this.#constructorNames.get(constructor) ?? null;
  }

  whenDefined(name: string): Promise<void> {
    const normalizedName = validateCustomElementName(name);
    if (this.#definitions.has(normalizedName)) {
      return Promise.resolve();
    }
    let pending = this.#whenDefined.get(normalizedName);
    if (!pending) {
      let resolve!: () => void;
      const promise = new Promise<void>((resolver) => {
        resolve = resolver;
      });
      pending = { promise, resolve };
      this.#whenDefined.set(normalizedName, pending);
    }
    return pending.promise;
  }

  upgrade(_root: Node): void {}

  _definitionFor(name: string): CustomElementDefinition | undefined {
    return this.#definitions.get(String(name).toLowerCase());
  }

  _hasDefinitions(): boolean {
    return this.#definitions.size > 0;
  }

  _version(): number {
    return this.#version;
  }
}

function validateCustomElementName(name: string): string {
  const normalizedName = String(name).toLowerCase();
  if (!/^[a-z][.0-9_a-z-]*-[.0-9_a-z-]*$/.test(normalizedName)) {
    throw new DOMException(`"${name}" is not a valid custom element name.`, "SyntaxError");
  }
  return normalizedName;
}

export class Range {
  static readonly START_TO_START = 0;
  static readonly START_TO_END = 1;
  static readonly END_TO_END = 2;
  static readonly END_TO_START = 3;

  readonly START_TO_START = Range.START_TO_START;
  readonly START_TO_END = Range.START_TO_END;
  readonly END_TO_END = Range.END_TO_END;
  readonly END_TO_START = Range.END_TO_START;

  startContainer: Node;
  startOffset = 0;
  endContainer: Node;
  endOffset = 0;
  readonly #document: Document;

  constructor(document: Document) {
    this.#document = document;
    this.startContainer = document;
    this.endContainer = document;
  }

  get collapsed(): boolean {
    return this.startContainer === this.endContainer && this.startOffset === this.endOffset;
  }

  get commonAncestorContainer(): Node {
    let current: Node | null = this.startContainer;
    while (current) {
      if (current.contains(this.endContainer)) {
        return current;
      }
      current = current.parentNode;
    }
    return this.#document;
  }

  setStart(node: Node, offset: number): void {
    this.startContainer = node;
    this.startOffset = offset;
  }

  setEnd(node: Node, offset: number): void {
    this.endContainer = node;
    this.endOffset = offset;
  }

  setStartBefore(node: Node): void {
    const parent = node.parentNode;
    if (!parent) {
      throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
    }
    this.setStart(parent, nodeIndex(node));
  }

  setStartAfter(node: Node): void {
    const parent = node.parentNode;
    if (!parent) {
      throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
    }
    this.setStart(parent, nodeIndex(node) + 1);
  }

  setEndBefore(node: Node): void {
    const parent = node.parentNode;
    if (!parent) {
      throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
    }
    this.setEnd(parent, nodeIndex(node));
  }

  setEndAfter(node: Node): void {
    const parent = node.parentNode;
    if (!parent) {
      throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
    }
    this.setEnd(parent, nodeIndex(node) + 1);
  }

  selectNode(node: Node): void {
    const parent = node.parentNode;
    if (!parent) {
      throw new DOMException("Node has no parent.", "InvalidNodeTypeError");
    }
    const index = nodeIndex(node);
    this.setStart(parent, index);
    this.setEnd(parent, index + 1);
  }

  selectNodeContents(node: Node): void {
    this.setStart(node, 0);
    this.setEnd(node, rangeNodeLength(node));
  }

  collapse(toStart = false): void {
    if (toStart) {
      this.setEnd(this.startContainer, this.startOffset);
    } else {
      this.setStart(this.endContainer, this.endOffset);
    }
  }

  cloneRange(): Range {
    const range = new Range(this.#document);
    range.setStart(this.startContainer, this.startOffset);
    range.setEnd(this.endContainer, this.endOffset);
    return range;
  }

  cloneContents(): DocumentFragment {
    const fragment = this.#document.createDocumentFragment();
    if (this.startContainer !== this.endContainer) {
      return fragment;
    }
    if (this.startContainer.nodeType === Node.TEXT_NODE) {
      fragment.appendChild(
        this.#document.createTextNode(
          (this.startContainer.nodeValue ?? "").slice(this.startOffset, this.endOffset)
        )
      );
      return fragment;
    }
    const children = [...this.startContainer.childNodes].slice(this.startOffset, this.endOffset);
    for (const child of children) {
      fragment.appendChild(this.#document.importNode(child, true));
    }
    return fragment;
  }

  deleteContents(): void {
    if (this.startContainer !== this.endContainer || this.startContainer.nodeType === Node.TEXT_NODE) {
      return;
    }
    const children = [...this.startContainer.childNodes].slice(this.startOffset, this.endOffset);
    for (const child of children) {
      this.startContainer.removeChild(child);
    }
    this.collapse(true);
  }

  insertNode(node: Node): void {
    if (this.startContainer.nodeType === Node.TEXT_NODE) {
      this.startContainer.parentNode?.insertBefore(node, this.startContainer);
      return;
    }
    this.startContainer.insertBefore(node, this.startContainer.childNodes.item(this.startOffset));
  }

  createContextualFragment(html: string): DocumentFragment {
    return fragmentFromHtml(this.#document, html);
  }

  detach(): void {}

  toString(): string {
    return this.cloneContents().textContent;
  }
}

function rangeNodeLength(node: Node): number {
  return node.nodeType === Node.TEXT_NODE || node.nodeType === Node.COMMENT_NODE
    ? (node.nodeValue ?? "").length
    : node.childNodes.length;
}

function nodeIndex(node: Node): number {
  return node.parentNode ? [...node.parentNode.childNodes].indexOf(node) : -1;
}

export class ValidityState {
  readonly badInput: boolean;
  readonly patternMismatch = false;
  readonly rangeOverflow: boolean;
  readonly rangeUnderflow: boolean;
  readonly stepMismatch = false;
  readonly tooLong: boolean;
  readonly tooShort: boolean;
  readonly typeMismatch: boolean;
  readonly customError: boolean;
  readonly valueMissing: boolean;
  readonly valid: boolean;

  constructor(
    init: {
      badInput?: boolean;
      customError?: boolean;
      rangeOverflow?: boolean;
      rangeUnderflow?: boolean;
      tooLong?: boolean;
      tooShort?: boolean;
      typeMismatch?: boolean;
      valueMissing?: boolean;
    } = {}
  ) {
    this.badInput = init.badInput ?? false;
    this.customError = init.customError ?? false;
    this.rangeOverflow = init.rangeOverflow ?? false;
    this.rangeUnderflow = init.rangeUnderflow ?? false;
    this.tooLong = init.tooLong ?? false;
    this.tooShort = init.tooShort ?? false;
    this.typeMismatch = init.typeMismatch ?? false;
    this.valueMissing = init.valueMissing ?? false;
    this.valid =
      !this.badInput &&
      !this.customError &&
      !this.rangeOverflow &&
      !this.rangeUnderflow &&
      !this.tooLong &&
      !this.tooShort &&
      !this.typeMismatch &&
      !this.valueMissing;
  }
}

export interface DOMRectInit {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export class DOMRectReadOnly {
  x: number;
  y: number;
  width: number;
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;

  constructor(x = 0, y = 0, width = 0, height = 0) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
    this.top = y;
    this.right = x + width;
    this.bottom = y + height;
    this.left = x;
  }

  static fromRect(rect: DOMRectInit = {}): DOMRectReadOnly {
    return new DOMRectReadOnly(rect.x ?? 0, rect.y ?? 0, rect.width ?? 0, rect.height ?? 0);
  }

  toJSON(): Record<string, number> {
    return {
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      top: this.top,
      right: this.right,
      bottom: this.bottom,
      left: this.left
    };
  }
}

export class DOMRect extends DOMRectReadOnly {
  static fromRect(rect: DOMRectInit = {}): DOMRect {
    return new DOMRect(rect.x ?? 0, rect.y ?? 0, rect.width ?? 0, rect.height ?? 0);
  }
}

export class Window extends EventTarget {
  #animationFrameHandle = 0;
  readonly #animationFrames = new Map<number, TimerHandle>();
  readonly #timeouts = new Set<TimerHandle>();
  readonly #intervals = new Set<TimerHandle>();
  #closed = false;
  readonly #selection = new Selection();
  readonly document: Document;
  readonly Window = Window;
  readonly window = this;
  readonly self = this;
  readonly top = this;
  readonly parent = this;
  readonly location: Location;
  readonly history: History;
  readonly Image: new (width?: number, height?: number) => HTMLImageElement;
  readonly navigator = new Navigator();
  readonly screen = new Screen();
  readonly localStorage = new Storage();
  readonly sessionStorage = new Storage();
  readonly URL = URL;
  readonly URLSearchParams = globalThis.URLSearchParams;
  readonly Blob = globalThis.Blob;
  readonly File = globalThis.File;
  readonly Headers = globalThis.Headers;
  readonly Request = globalThis.Request;
  readonly Response = globalThis.Response;
  readonly AbortController = globalThis.AbortController;
  readonly fetch = globalThis.fetch.bind(globalThis);
  readonly customElements = new CustomElementRegistry();
  readonly innerWidth = 1024;
  readonly innerHeight = 768;
  readonly outerWidth = 1024;
  readonly outerHeight = 768;
  readonly queueMicrotask = hostQueueMicrotask;
  readonly devicePixelRatio = 1;
  readonly FormData = FormData;
  readonly Storage = Storage;
  readonly Node = Node;
  readonly Element = Element;
  readonly HTMLElement = HTMLElement;
  readonly HTMLHtmlElement = HTMLHtmlElement;
  readonly HTMLBodyElement = HTMLBodyElement;
  readonly SVGElement = SVGElement;
  readonly MathMLElement = MathMLElement;
  readonly DocumentFragment = DocumentFragment;
  readonly ShadowRoot = ShadowRoot;
  readonly HTMLButtonElement = HTMLButtonElement;
  readonly HTMLCanvasElement = HTMLCanvasElement;
  readonly HTMLFormElement = HTMLFormElement;
  readonly HTMLIFrameElement = HTMLElement;
  readonly HTMLImageElement = HTMLImageElement;
  readonly HTMLInputElement = HTMLInputElement;
  readonly HTMLLinkElement = HTMLLinkElement;
  readonly HTMLOptionElement = HTMLOptionElement;
  readonly HTMLScriptElement = HTMLScriptElement;
  readonly HTMLSelectElement = HTMLSelectElement;
  readonly HTMLStyleElement = HTMLStyleElement;
  readonly HTMLTableCellElement = HTMLTableCellElement;
  readonly HTMLTableElement = HTMLTableElement;
  readonly HTMLTableRowElement = HTMLTableRowElement;
  readonly HTMLTableSectionElement = HTMLTableSectionElement;
  readonly HTMLTemplateElement = HTMLTemplateElement;
  readonly HTMLTextAreaElement = HTMLTextAreaElement;
  readonly HTMLCollection = NativeNodeList;
  readonly NodeList = NativeNodeList;
  readonly Document = Document;
  readonly Text = Text;
  readonly Comment = Comment;
  readonly DOMParser = DOMParser;
  readonly DocumentType = DocumentType;
  readonly DOMRect = DOMRect;
  readonly DOMRectReadOnly = DOMRectReadOnly;
  readonly EventTarget = EventTarget;
  readonly Event = Event;
  readonly CustomEvent = CustomEvent;
  readonly UIEvent = UIEvent;
  readonly MouseEvent = MouseEvent;
  readonly PointerEvent = PointerEvent;
  readonly KeyboardEvent = KeyboardEvent;
  readonly InputEvent = InputEvent;
  readonly FocusEvent = FocusEvent;
  readonly SubmitEvent = SubmitEvent;
  readonly PopStateEvent = PopStateEvent;
  readonly ClipboardEvent = ClipboardEvent;
  readonly Touch = Touch;
  readonly TouchEvent = TouchEvent;
  readonly ResizeObserver = ResizeObserver;
  readonly IntersectionObserver = IntersectionObserver;
  readonly IntersectionObserverEntry = IntersectionObserverEntry;
  readonly Selection = Selection;
  readonly DataTransfer = DataTransfer;
  readonly DataTransferItemList = DataTransferItemList;
  readonly FileList = FileList;
  readonly MutationObserver = MutationObserver;
  readonly DOMException = DOMException;
  readonly Range = Range;
  readonly TreeWalker = TreeWalker;
  readonly NodeIterator = NodeIterator;
  readonly ValidityState = ValidityState;
  readonly NodeFilter = NodeFilter;
  readonly Location = Location;
  readonly History = History;
  readonly Navigator = Navigator;
  readonly Screen = Screen;
  readonly ScreenOrientation = ScreenOrientation;
  readonly MediaQueryList = MediaQueryList;
  readonly MediaQueryListEvent = MediaQueryListEvent;
  readonly NamedNodeMap = NamedNodeMap;
  readonly XMLSerializer = XMLSerializer;
  readonly CSSStyleDeclaration = CSSStyleDeclaration;
  readonly CSSRule = CSSRule;
  readonly CSSStyleRule = CSSStyleRule;
  readonly CSSMediaRule = CSSMediaRule;
  readonly CSSStyleSheet = CSSStyleSheet;
  readonly CustomElementRegistry = CustomElementRegistry;

  constructor(html = "", url = "about:blank") {
    super();
    this.location = new Location(url);
    this.history = new History(this.location, this);
    this.document = new Document(this, html);
    this.Image = createImageConstructor(this.document);
  }

  setTimeout(handler: TimerHandler, timeout?: number, ...arguments_: unknown[]): TimerHandle {
    const handle = hostSetTimeout(() => {
      this.#timeouts.delete(handle);
      if (this.#closed) {
        return;
      }
      if (typeof handler === "function") {
        handler(...arguments_);
      } else {
        globalThis.Function(String(handler))();
      }
    }, timeout);
    this.#timeouts.add(handle);
    return handle;
  }

  clearTimeout(handle?: TimerHandle): void {
    if (handle === undefined) {
      return;
    }
    this.#timeouts.delete(handle);
    hostClearTimeout(handle);
  }

  setInterval(handler: TimerHandler, timeout?: number, ...arguments_: unknown[]): TimerHandle {
    const handle = hostSetInterval(() => {
      if (this.#closed) {
        return;
      }
      if (typeof handler === "function") {
        handler(...arguments_);
      } else {
        globalThis.Function(String(handler))();
      }
    }, timeout);
    this.#intervals.add(handle);
    return handle;
  }

  clearInterval(handle?: TimerHandle): void {
    if (handle === undefined) {
      return;
    }
    this.#intervals.delete(handle);
    hostClearInterval(handle);
  }

  getComputedStyle(element: Element, _pseudoElement?: string): CSSStyleDeclaration {
    const style = new CSSStyleDeclaration(element.getAttribute("style") ?? "");
    if (element.hasAttribute("hidden")) {
      style.display = "none";
    }
    if (!style.display) {
      style.display = defaultDisplayFor(element.localName);
    }
    if (!style.visibility) {
      style.visibility = inheritedVisibility(element);
    }
    return style;
  }

  requestAnimationFrame(callback: (time: number) => void): number {
    const id = ++this.#animationFrameHandle;
    const handle = hostSetTimeout(() => {
      this.#animationFrames.delete(id);
      callback(Date.now());
    }, 16);
    this.#animationFrames.set(id, handle);
    return id;
  }

  cancelAnimationFrame(id: number): void {
    const handle = this.#animationFrames.get(id);
    if (handle) {
      hostClearTimeout(handle);
      this.#animationFrames.delete(id);
    }
  }

  matchMedia(query: string): MediaQueryList {
    return new MediaQueryList(String(query), false);
  }

  getSelection(): Selection {
    return this.#selection;
  }

  close(): void {
    this.#closed = true;
    for (const handle of this.#timeouts) {
      hostClearTimeout(handle);
    }
    this.#timeouts.clear();
    for (const handle of this.#intervals) {
      hostClearInterval(handle);
    }
    this.#intervals.clear();
    for (const handle of this.#animationFrames.values()) {
      hostClearTimeout(handle);
    }
    this.#animationFrames.clear();
  }

  cancelAsync(): void {
    this.close();
  }
}

function inheritedVisibility(element: Element): string {
  let current: Element | null = element;
  while (current) {
    const visibility = new CSSStyleDeclaration(current.getAttribute("style") ?? "").visibility;
    if (visibility) {
      return visibility;
    }
    current = current.parentElement;
  }
  return "";
}

function defaultDisplayFor(localName: string): string {
  switch (localName) {
    case "body":
    case "div":
    case "form":
    case "main":
    case "option":
    case "p":
    case "section":
      return "block";
    case "button":
    case "input":
    case "select":
    case "textarea":
      return "inline-block";
    case "table":
      return "table";
    case "tbody":
      return "table-row-group";
    case "tr":
      return "table-row";
    case "th":
    case "td":
      return "table-cell";
    default:
      return "";
  }
}

export class Node extends EventTarget {
  static readonly ELEMENT_NODE = 1;
  static readonly TEXT_NODE = 3;
  static readonly COMMENT_NODE = 8;
  static readonly DOCUMENT_NODE = 9;
  static readonly DOCUMENT_TYPE_NODE = 10;
  static readonly DOCUMENT_FRAGMENT_NODE = 11;
  static readonly DOCUMENT_POSITION_DISCONNECTED = 1;
  static readonly DOCUMENT_POSITION_PRECEDING = 2;
  static readonly DOCUMENT_POSITION_FOLLOWING = 4;
  static readonly DOCUMENT_POSITION_CONTAINS = 8;
  static readonly DOCUMENT_POSITION_CONTAINED_BY = 16;
  static readonly DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC = 32;

  declare readonly ELEMENT_NODE: typeof Node.ELEMENT_NODE;
  declare readonly TEXT_NODE: typeof Node.TEXT_NODE;
  declare readonly COMMENT_NODE: typeof Node.COMMENT_NODE;
  declare readonly DOCUMENT_NODE: typeof Node.DOCUMENT_NODE;
  declare readonly DOCUMENT_TYPE_NODE: typeof Node.DOCUMENT_TYPE_NODE;
  declare readonly DOCUMENT_FRAGMENT_NODE: typeof Node.DOCUMENT_FRAGMENT_NODE;
  declare readonly DOCUMENT_POSITION_DISCONNECTED: typeof Node.DOCUMENT_POSITION_DISCONNECTED;
  declare readonly DOCUMENT_POSITION_PRECEDING: typeof Node.DOCUMENT_POSITION_PRECEDING;
  declare readonly DOCUMENT_POSITION_FOLLOWING: typeof Node.DOCUMENT_POSITION_FOLLOWING;
  declare readonly DOCUMENT_POSITION_CONTAINS: typeof Node.DOCUMENT_POSITION_CONTAINS;
  declare readonly DOCUMENT_POSITION_CONTAINED_BY: typeof Node.DOCUMENT_POSITION_CONTAINED_BY;
  declare readonly DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: typeof Node.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC;

  protected readonly _document: Document;
  protected readonly _id: NodeId;
  #nodeName: string | null;
  #textContentCache = "";
  #textContentCacheVersion = -1;

  constructor(document: Document, id: NodeId, nodeName: string | null = null) {
    super();
    this._document = document;
    this._id = id;
    this.#nodeName = nodeName;
  }

  get nodeName(): string {
    this.#nodeName ??= this._document._native.nodeName(this._id);
    return this.#nodeName;
  }

  get nodeType(): number {
    switch (this.nodeName) {
      case "#document":
        return 9;
      case "#document-type":
        return 10;
      case "#document-fragment":
        return 11;
      case "#text":
        return 3;
      case "#comment":
        return 8;
      default:
        return 1;
    }
  }

  get nodeValue(): string | null {
    return this._document._native.nodeValue(this._id);
  }

  set nodeValue(value: string | null) {
    if (runtimeStats.enabled) {
      recordOperation("nodeValueSet");
    }
    if (!hasMutationObservers()) {
      this._document._native.setNodeValue(this._id, value ?? "");
      if (this.nodeType === 3 || this.nodeType === 8) {
        this._document._bumpMutationVersion();
      }
      return;
    }

    const oldValue = this.nodeValue;
    this._document._native.setNodeValue(this._id, value ?? "");
    if (this.nodeType === 3 || this.nodeType === 8) {
      this._document._bumpMutationVersion();
      notifyMutation({
        type: "characterData",
        target: this,
        addedNodes: [],
        removedNodes: [],
        attributeName: null,
        oldValue
      });
    }
  }

  get textContent(): string {
    if (this.nodeType === 3 || this.nodeType === 8) {
      return this.nodeValue ?? "";
    }
    const mutationVersion = this._document._mutationVersion();
    if (this.#textContentCacheVersion === mutationVersion) {
      return this.#textContentCache;
    }
    const value = this._document._native.textContent(this._id);
    this.#textContentCache = value;
    this.#textContentCacheVersion = mutationVersion;
    return value;
  }

  set textContent(value: string) {
    if (runtimeStats.enabled) {
      recordOperation("textContentSet");
    }
    if (this.nodeType === 3 || this.nodeType === 8) {
      if (!hasActiveMutationObservers) {
        this._document._native.setNodeValue(this._id, value);
        this._document._bumpMutationVersion();
        return;
      }

      const oldValue = this.nodeValue;
      this._document._native.setNodeValue(this._id, value);
      this._document._bumpMutationVersion();
      notifyMutation({
        type: "characterData",
        target: this,
        addedNodes: [],
        removedNodes: [],
        attributeName: null,
        oldValue
      });
      return;
    }

    if (hasActiveMutationObservers) {
      while (this.firstChild) {
        this.removeChild(this.firstChild);
      }
      if (value !== "") {
        this.appendChild(this._document.createTextNode(value));
      }
      return;
    }

    this._document._native.setTextContent(this._id, value);
    this._document._bumpMutationVersion();
  }

  get ownerDocument(): Document | null {
    return this._document;
  }

  get parentNode(): Node | null {
    const id = this._document._native.parentNode(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get parentElement(): Element | null {
    const parent = this.parentNode;
    return parent instanceof Element ? parent : null;
  }

  get isConnected(): boolean {
    return this._document._native.isConnected(this._id);
  }

  get firstChild(): Node | null {
    const id = this._document._native.firstChild(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get lastChild(): Node | null {
    const id = this._document._native.lastChild(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get nextSibling(): Node | null {
    const id = this._document._native.nextSibling(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get previousSibling(): Node | null {
    const id = this._document._native.previousSibling(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get previousElementSibling(): Element | null {
    const id = this._document._native.previousElementSibling(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get nextElementSibling(): Element | null {
    const id = this._document._native.nextElementSibling(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get childNodes(): NativeNodeList<Node> {
    return new NativeNodeList(this._document, this._document._native.childNodes(this._id));
  }

  hasChildNodes(): boolean {
    return this.firstChild !== null;
  }

  appendChild<T extends Node>(child: T): T {
    if (runtimeStats.enabled) {
      recordOperation("appendChild");
    }
    child = this.#adoptForMutation(child);
    const hasObservers = hasActiveMutationObservers;
    if (child instanceof DocumentFragment) {
      if (!hasObservers) {
        if (this._document._native.appendDocumentFragment(this._id, child._nativeId)) {
          this._document._bumpMutationVersion();
        }
        return child;
      }
      while (child.firstChild) {
        this.appendChild(child.firstChild);
      }
      return child;
    }
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (!hasObservers && !hasCustomElements) {
      this._document._native.appendChild(this._id, child._nativeId);
      this._document._bumpMutationVersion();
      return child;
    }
    const oldParent = hasCustomElements ? child.parentNode : null;
    const wasConnected = hasCustomElements && child.isConnected;
    this._document._native.appendChild(this._id, child._nativeId);
    this._document._bumpMutationVersion();
    if (hasCustomElements) {
      notifyCustomElementReparented(child, oldParent, wasConnected);
    }
    if (hasObservers) {
      notifyMutation({
        type: "childList",
        target: this,
        addedNodes: [child],
        removedNodes: [],
        attributeName: null,
        oldValue: null
      });
    }
    return child;
  }

  append(...nodes: NodeInput[]): void {
    for (const node of nodes) {
      this.appendChild(this.#toNode(node));
    }
  }

  prepend(...nodes: NodeInput[]): void {
    const reference = this.firstChild;
    for (const node of nodes) {
      this.insertBefore(this.#toNode(node), reference);
    }
  }

  insertBefore<T extends Node>(child: T, referenceNode: Node | null): T {
    if (runtimeStats.enabled) {
      recordOperation("insertBefore");
    }
    child = this.#adoptForMutation(child);
    if (referenceNode) {
      this.#assertSameDocument(referenceNode);
    }
    const hasObservers = hasActiveMutationObservers;
    if (child instanceof DocumentFragment) {
      if (!hasObservers) {
        const moved = this._document._native.insertDocumentFragment(
          this._id,
          child._nativeId,
          referenceNode?._nativeId ?? null
        );
        if (moved) {
          this._document._bumpMutationVersion();
        }
        return child;
      }
      while (child.firstChild) {
        this.insertBefore(child.firstChild, referenceNode);
      }
      return child;
    }
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (!hasObservers && !hasCustomElements) {
      this._document._native.insertBefore(
        this._id,
        child._nativeId,
        referenceNode?._nativeId ?? null
      );
      this._document._bumpMutationVersion();
      return child;
    }
    const oldParent = hasCustomElements ? child.parentNode : null;
    const wasConnected = hasCustomElements && child.isConnected;
    this._document._native.insertBefore(
      this._id,
      child._nativeId,
      referenceNode?._nativeId ?? null
    );
    this._document._bumpMutationVersion();
    if (hasCustomElements) {
      notifyCustomElementReparented(child, oldParent, wasConnected);
    }
    if (hasObservers) {
      notifyMutation({
        type: "childList",
        target: this,
        addedNodes: [child],
        removedNodes: [],
        attributeName: null,
        oldValue: null
      });
    }
    return child;
  }

  removeChild<T extends Node>(child: T): T {
    if (runtimeStats.enabled) {
      recordOperation("removeChild");
    }
    this.#assertSameDocument(child);
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    const wasConnected = hasCustomElements && child.isConnected;
    const hasObservers = hasMutationObservers();
    if (!hasObservers) {
      this._document._native.removeChild(this._id, child._nativeId);
      this._document._bumpMutationVersion();
      if (hasCustomElements && wasConnected) {
        notifyCustomElementDisconnected(child);
      }
      return child;
    }

    const previousSibling = child.previousSibling;
    const nextSibling = child.nextSibling;
    this._document._native.removeChild(this._id, child._nativeId);
    this._document._bumpMutationVersion();
    if (hasCustomElements && wasConnected) {
      notifyCustomElementDisconnected(child);
    }
    notifyMutation({
      type: "childList",
      target: this,
      addedNodes: [],
      removedNodes: [child],
      attributeName: null,
      oldValue: null,
      previousSibling,
      nextSibling
    });
    return child;
  }

  replaceChild<T extends Node>(newChild: Node, oldChild: T): T {
    if (runtimeStats.enabled) {
      recordOperation("replaceChild");
    }
    newChild = this.#adoptForMutation(newChild);
    this.#assertSameDocument(oldChild);
    if (newChild === oldChild) {
      return oldChild;
    }
    if (newChild instanceof DocumentFragment) {
      this.insertBefore(newChild, oldChild);
      this.removeChild(oldChild);
      return oldChild;
    }
    if (!hasMutationObservers()) {
      const hasCustomElements = this._document._hasCustomElementDefinitions();
      const oldWasConnected = hasCustomElements && oldChild.isConnected;
      const newOldParent = hasCustomElements ? newChild.parentNode : null;
      const newWasConnected = hasCustomElements && newChild.isConnected;
      this._document._native.replaceChild(this._id, newChild._nativeId, oldChild._nativeId);
      this._document._bumpMutationVersion();
      if (hasCustomElements && oldWasConnected) {
        notifyCustomElementDisconnected(oldChild);
      }
      if (hasCustomElements) {
        notifyCustomElementReparented(newChild, newOldParent, newWasConnected);
      }
      return oldChild;
    }
    this.insertBefore(newChild, oldChild);
    this.removeChild(oldChild);
    return oldChild;
  }

  replaceChildren(...nodes: NodeInput[]): void {
    if (runtimeStats.enabled) {
      recordOperation("replaceChildren");
    }
    if (hasMutationObservers()) {
      while (this.firstChild) {
        this.removeChild(this.firstChild);
      }
      this.append(...nodes);
      return;
    }

    this._document._native.clearChildren(this._id);
    this._document._bumpMutationVersion();
    this.append(...nodes);
  }

  cloneNode(deep = false): Node {
    return this._document._wrap(this._document._native.cloneNode(this._id, deep));
  }

  contains(other: Node | null): boolean {
    if (!other || other._document !== this._document) {
      return false;
    }
    return this._document._native.contains(this._id, other._nativeId);
  }

  getRootNode(): Node {
    let current: Node = this;
    while (current.parentNode) {
      current = current.parentNode;
    }
    return current;
  }

  isSameNode(other: Node | null): boolean {
    return this === other;
  }

  isEqualNode(other: Node | null): boolean {
    if (!other || this.nodeType !== other.nodeType || this.nodeName !== other.nodeName) {
      return false;
    }
    if (this.nodeValue !== other.nodeValue) {
      return false;
    }
    if (this instanceof Element || other instanceof Element) {
      if (!(this instanceof Element) || !(other instanceof Element)) {
        return false;
      }
      const attributeNames = this.getAttributeNames();
      const otherAttributeNames = other.getAttributeNames();
      if (attributeNames.length !== otherAttributeNames.length) {
        return false;
      }
      for (const name of attributeNames) {
        if (this.getAttribute(name) !== other.getAttribute(name)) {
          return false;
        }
      }
    }

    const children = [...this.childNodes];
    const otherChildren = [...other.childNodes];
    return (
      children.length === otherChildren.length &&
      children.every((child, index) => child.isEqualNode(otherChildren[index]))
    );
  }

  compareDocumentPosition(other: Node): number {
    if (this === other) {
      return 0;
    }
    if (other._document !== this._document) {
      return (
        Node.DOCUMENT_POSITION_DISCONNECTED |
        Node.DOCUMENT_POSITION_FOLLOWING |
        Node.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC
      );
    }
    return this._document._native.compareDocumentPosition(this._id, other._nativeId);
  }

  normalize(): void {
    if (runtimeStats.enabled) {
      recordOperation("normalize");
    }
    if (!hasMutationObservers()) {
      if (this._document._native.normalizeSubtree(this._id)) {
        this._document._bumpMutationVersion();
      }
      return;
    }

    let child = this.firstChild;
    while (child) {
      const next = child.nextSibling;
      if (child.nodeType !== Node.TEXT_NODE) {
        child.normalize();
        child = next;
        continue;
      }

      let data = child.nodeValue ?? "";
      let sibling = next;
      while (sibling?.nodeType === Node.TEXT_NODE) {
        data += sibling.nodeValue ?? "";
        const siblingToRemove = sibling;
        sibling = sibling.nextSibling;
        this.removeChild(siblingToRemove);
      }

      if (data === "") {
        this.removeChild(child);
      } else if (child.nodeValue !== data) {
        child.nodeValue = data;
      }
      child = sibling;
    }
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  before(...nodes: NodeInput[]): void {
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    for (const node of nodes) {
      parent.insertBefore(this.#toNode(node), this);
    }
  }

  after(...nodes: NodeInput[]): void {
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    const reference = this.nextSibling;
    for (const node of nodes) {
      parent.insertBefore(this.#toNode(node), reference);
    }
  }

  replaceWith(...nodes: NodeInput[]): void {
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    for (const node of nodes) {
      parent.insertBefore(this.#toNode(node), this);
    }
    parent.removeChild(this);
  }

  _eventPath(): EventTarget[] {
    const path: EventTarget[] = [this];
    let current: Node | null = this.parentNode;
    while (current) {
      path.push(current);
      current = current.parentNode;
    }
    path.push(this._document.defaultView);
    return path;
  }

  get _nativeId(): NodeId {
    return this._id;
  }

  #assertSameDocument(node: Node): void {
    if (node._document !== this._document) {
      throw new Error("Cross-document node mutations are not implemented");
    }
  }

  #adoptForMutation<T extends Node>(node: T): T {
    const targetDocument = this._document;
    return !targetDocument || node._document === targetDocument
      ? node
      : (importNodeIntoDocument(targetDocument, node, true) as T);
  }

  #toNode(node: NodeInput): Node {
    return typeof node === "string" ? this._document.createTextNode(node) : node;
  }
}

Object.defineProperties(Node.prototype, {
  ELEMENT_NODE: { value: Node.ELEMENT_NODE },
  TEXT_NODE: { value: Node.TEXT_NODE },
  COMMENT_NODE: { value: Node.COMMENT_NODE },
  DOCUMENT_NODE: { value: Node.DOCUMENT_NODE },
  DOCUMENT_TYPE_NODE: { value: Node.DOCUMENT_TYPE_NODE },
  DOCUMENT_FRAGMENT_NODE: { value: Node.DOCUMENT_FRAGMENT_NODE },
  DOCUMENT_POSITION_DISCONNECTED: { value: Node.DOCUMENT_POSITION_DISCONNECTED },
  DOCUMENT_POSITION_PRECEDING: { value: Node.DOCUMENT_POSITION_PRECEDING },
  DOCUMENT_POSITION_FOLLOWING: { value: Node.DOCUMENT_POSITION_FOLLOWING },
  DOCUMENT_POSITION_CONTAINS: { value: Node.DOCUMENT_POSITION_CONTAINS },
  DOCUMENT_POSITION_CONTAINED_BY: { value: Node.DOCUMENT_POSITION_CONTAINED_BY },
  DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: {
    value: Node.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC
  }
});

function nativeDocumentOrder(root: Node): { document: Document; ids: readonly NodeId[] } {
  const document = root.ownerDocument;
  if (!document) {
    throw new Error("Node has no owner document");
  }
  return {
    document,
    ids: document._native.documentOrderIds(root._nativeId)
  };
}

export interface Attr {
  localName: string;
  name: string;
  value: string;
}

export class NamedNodeMap extends Array<Attr> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  constructor(attributes: Iterable<Attr> = []) {
    super();
    for (const attribute of attributes) {
      this.push(attribute);
    }
  }

  item(index: number): Attr | null {
    return this[index] ?? null;
  }

  getNamedItem(name: string): Attr | null {
    const normalizedName = String(name).toLowerCase();
    return this.find((attribute) => attribute.name === normalizedName) ?? null;
  }

  getNamedItemNS(_namespace: string | null, localName: string): Attr | null {
    const normalizedName = String(localName).toLowerCase();
    return this.find((attribute) => attribute.localName === normalizedName) ?? null;
  }
}

export type MutationRecordType = "attributes" | "characterData" | "childList";

export interface MutationObserverInit {
  attributes?: boolean;
  attributeFilter?: string[];
  attributeOldValue?: boolean;
  characterData?: boolean;
  characterDataOldValue?: boolean;
  childList?: boolean;
  subtree?: boolean;
}

export class MutationRecord {
  readonly type: MutationRecordType;
  readonly target: Node;
  readonly addedNodes: readonly Node[];
  readonly removedNodes: readonly Node[];
  readonly attributeName: string | null;
  readonly oldValue: string | null;
  readonly previousSibling: Node | null;
  readonly nextSibling: Node | null;

  constructor(init: {
    type: MutationRecordType;
    target: Node;
    addedNodes: readonly Node[];
    removedNodes: readonly Node[];
    attributeName: string | null;
    oldValue: string | null;
    previousSibling?: Node | null;
    nextSibling?: Node | null;
  }) {
    this.type = init.type;
    this.target = init.target;
    this.addedNodes = init.addedNodes;
    this.removedNodes = init.removedNodes;
    this.attributeName = init.attributeName;
    this.oldValue = init.oldValue;
    this.previousSibling = init.previousSibling ?? null;
    this.nextSibling = init.nextSibling ?? null;
  }
}

type MutationCallback = (records: MutationRecord[], observer: MutationObserver) => void;

const mutationObservers = new Set<MutationObserver>();
let hasActiveMutationObservers = false;

function hasMutationObservers(): boolean {
  if (runtimeStats.enabled) {
    recordOperation("observerChecks");
  }
  return hasActiveMutationObservers;
}

export class MutationObserver {
  readonly #callback: MutationCallback;
  readonly #observed = new Map<Node, MutationObserverInit>();
  #records: MutationRecord[] = [];
  #scheduled = false;

  constructor(callback: MutationCallback) {
    this.#callback = callback;
  }

  observe(target: Node, options?: MutationObserverInit): void {
    if (!target) {
      throw new TypeError(
        "Failed to execute 'observe' on 'MutationObserver': The first parameter \"target\" should be of type \"Node\"."
      );
    }
    this.#observed.set(target, normalizeMutationObserverOptions(options));
    mutationObservers.add(this);
    hasActiveMutationObservers = true;
  }

  disconnect(): void {
    this.#observed.clear();
    this.#records = [];
    mutationObservers.delete(this);
    hasActiveMutationObservers = mutationObservers.size > 0;
  }

  takeRecords(): MutationRecord[] {
    const records = this.#records;
    this.#records = [];
    return records;
  }

  _enqueue(record: MutationRecord): void {
    const matched = this.#matchingOptions(record);
    if (!matched) {
      return;
    }

    this.#records.push(
      new MutationRecord({
        ...record,
        oldValue:
          (record.type === "attributes" && matched.attributeOldValue) ||
          (record.type === "characterData" && matched.characterDataOldValue)
            ? record.oldValue
            : null
      })
    );

    if (!this.#scheduled) {
      this.#scheduled = true;
      queueMicrotask(() => {
        this.#scheduled = false;
        const records = this.takeRecords();
        if (records.length > 0) {
          this.#callback(records, this);
        }
      });
    }
  }

  #matchingOptions(record: MutationRecord): MutationObserverInit | null {
    for (const [target, options] of this.#observed) {
      if (record.target !== target && !(options.subtree && target.contains(record.target))) {
        continue;
      }
      if (record.type === "childList" && options.childList) {
        return options;
      }
      if (record.type === "attributes" && options.attributes) {
        if (
          options.attributeFilter &&
          (!record.attributeName || !options.attributeFilter.includes(record.attributeName))
        ) {
          continue;
        }
        return options;
      }
      if (record.type === "characterData" && options.characterData) {
        return options;
      }
    }
    return null;
  }
}

function normalizeMutationObserverOptions(options?: MutationObserverInit): MutationObserverInit {
  if (!options) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object must set at least one of 'attributes', 'characterData', or 'childList' to true."
    );
  }

  if (options.attributeOldValue && options.attributes === false) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object may only set 'attributeOldValue' to true when 'attributes' is true or not present."
    );
  }
  if (options.attributeFilter && options.attributes === false) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object may only set 'attributeFilter' when 'attributes' is true or not present."
    );
  }
  if (options.characterDataOldValue && options.characterData === false) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object may only set 'characterDataOldValue' to true when 'characterData' is true or not present."
    );
  }

  const normalized: MutationObserverInit = {
    ...options,
    attributes:
      options.attributes ?? (options.attributeOldValue || options.attributeFilter ? true : undefined),
    characterData: options.characterData ?? (options.characterDataOldValue ? true : undefined),
    attributeFilter: options.attributeFilter?.map((name) => name.toLowerCase())
  };

  if (!normalized.childList && !normalized.attributes && !normalized.characterData) {
    throw new TypeError(
      "Failed to execute 'observe' on 'MutationObserver': The options object must set at least one of 'attributes', 'characterData', or 'childList' to true."
    );
  }

  return normalized;
}

function notifyMutation(record: {
  type: MutationRecordType;
  target: Node;
  addedNodes: readonly Node[];
  removedNodes: readonly Node[];
  attributeName: string | null;
  oldValue: string | null;
  previousSibling?: Node | null;
  nextSibling?: Node | null;
}): void {
  if (mutationObservers.size === 0) {
    return;
  }
  const mutationRecord = new MutationRecord(record);
  for (const observer of mutationObservers) {
    observer._enqueue(mutationRecord);
  }
}

export class DOMImplementation {
  readonly #document: Document | null;

  constructor(document: Document | null = null) {
    this.#document = document;
  }

  createHTMLDocument(_title = ""): Document {
    return new Window().document;
  }

  createDocumentType(name: string, publicId = "", systemId = ""): DocumentType {
    const document = this.#document ?? new Window().document;
    return document._wrap(
      document._native.createDocumentType(String(name), String(publicId), String(systemId))
    ) as DocumentType;
  }
}

export class DOMParser {
  parseFromString(markup: string, _type: string): Document {
    return new Window(String(markup)).document;
  }
}

export class XMLSerializer {
  serializeToString(node: Node): string {
    if (node instanceof Document) {
      return addRootHtmlNamespace(node.documentElement.outerHTML);
    }
    if (node instanceof Element) {
      return addRootHtmlNamespace(node.outerHTML);
    }
    const document = node instanceof Document ? node : node.ownerDocument;
    return document?._native.serializeNode(node._nativeId) ?? "";
  }
}

function addRootHtmlNamespace(markup: string): string {
  if (/^<[^\s>]+[\s>]/.test(markup) && !/^<[^\s>]+\s[^>]*\bxmlns=/.test(markup)) {
    return markup.replace(/^<([^\s>]+)/, '<$1 xmlns="http://www.w3.org/1999/xhtml"');
  }
  return markup;
}

interface CookieEntry {
  readonly hasValue: boolean;
  readonly name: string;
  readonly value: string;
}

let customElementConstruction: {
  readonly document: Document;
  readonly id: NodeId;
  readonly nodeName: string;
} | null = null;

function parseDocumentCookie(cookieText: string): CookieEntry | null {
  const [pair] = cookieText.split(";");
  const trimmedPair = pair?.trim() ?? "";
  if (!trimmedPair) {
    return null;
  }
  const equalsIndex = trimmedPair.indexOf("=");
  if (equalsIndex === -1) {
    return {
      hasValue: false,
      name: trimmedPair,
      value: ""
    };
  }
  const name = trimmedPair.slice(0, equalsIndex).trim();
  if (!name) {
    return null;
  }
  return {
    hasValue: true,
    name,
    value: trimmedPair.slice(equalsIndex + 1).trim()
  };
}

export class Document extends Node {
  readonly defaultView: Window;
  readonly implementation: DOMImplementation;
  _native: NativeDocumentBinding;
  #wrappers = new Map<NodeId, Node>();
  #activeElement: Element | null = null;
  #documentNodeId: NodeId;
  #documentElementId: NodeId;
  #headId: NodeId;
  #bodyId: NodeId;
  #mutationVersion = 0;
  #namespaces = new Map<NodeId, string>();
  #cookies = new Map<string, CookieEntry>();
  #queryAllCache = new Map<
    string,
    { readonly version: number; readonly ids: readonly NodeId[] }
  >();
  #lastQueryAllRootId: NodeId | null = null;
  #lastQueryAllSelector = "";
  #lastQueryAllVersion = -1;
  #lastQueryAllIds: readonly NodeId[] = [];
  #queryOneCache = new Map<
    string,
    { readonly version: number; readonly id: NodeId | null }
  >();
  #lastQueryOneRootId: NodeId | null = null;
  #lastQueryOneSelector = "";
  #lastQueryOneVersion = -1;
  #lastQueryOneId: NodeId | null = null;
  #classNameCache = new Map<
    string,
    { readonly version: number; readonly ids: readonly NodeId[] }
  >();
  #lastClassNameRootId: NodeId | null = null;
  #lastClassNameSelector = "";
  #lastClassNameVersion = -1;
  #lastClassNameIds: readonly NodeId[] = [];
  #matchesCache = new Map<
    string,
    { readonly version: number; readonly result: boolean }
  >();
  #lastMatchesId: NodeId | null = null;
  #lastMatchesSelector = "";
  #lastMatchesVersion = -1;
  #lastMatchesResult = false;
  #closestCache = new Map<
    string,
    { readonly version: number; readonly id: NodeId | null }
  >();
  #lastClosestId: NodeId | null = null;
  #lastClosestSelector = "";
  #lastClosestVersion = -1;
  #lastClosestResult: NodeId | null = null;
  #customElementRegistryVersion = -1;
  #hasCustomElementDefinitions = false;

  constructor(defaultView: Window, html = "") {
    if (runtimeStats.enabled) {
      recordNativeCall("parseHtmlDocumentNative");
    }
    const native = prepareNativeDocument(parseHtmlDocumentNative(html));
    const documentNodeId = native.documentNode();
    super(undefined as unknown as Document, documentNodeId, "#document");
    this.defaultView = defaultView;
    this._native = native;
    this.#documentNodeId = documentNodeId;
    this.#documentElementId = native.documentElement();
    this.#headId = native.head();
    this.#bodyId = native.body();
    this.implementation = new DOMImplementation(this);
    Object.defineProperty(this, "_document", {
      configurable: false,
      value: this
    });
    if (runtimeStats.enabled) {
      recordWrapperCreated("#document");
    }
  }

  get documentElement(): Element {
    return this._wrap(this.#documentElementId, "HTML") as Element;
  }

  get doctype(): DocumentType | null {
    const id = this._native.documentType();
    return id == null ? null : (this._wrap(id) as DocumentType);
  }

  get head(): Element {
    return this._wrap(this.#headId, "HEAD") as Element;
  }

  get body(): HTMLElement {
    return this._wrap(this.#bodyId, "BODY") as HTMLElement;
  }

  get URL(): string {
    return this.defaultView.location.href;
  }

  get documentURI(): string {
    return this.URL;
  }

  get characterSet(): string {
    return "UTF-8";
  }

  get charset(): string {
    return this.characterSet;
  }

  get inputEncoding(): string {
    return this.characterSet;
  }

  get contentType(): string {
    return "text/html";
  }

  get readyState(): string {
    return "interactive";
  }

  get visibilityState(): string {
    return "visible";
  }

  get hidden(): boolean {
    return this.visibilityState !== "visible";
  }

  get cookie(): string {
    return [...this.#cookies.values()]
      .map((cookie) => (cookie.hasValue ? `${cookie.name}=${cookie.value}` : cookie.name))
      .join("; ");
  }

  set cookie(value: string) {
    const cookie = parseDocumentCookie(String(value));
    if (!cookie) {
      return;
    }
    this.#cookies.delete(cookie.name);
    this.#cookies.set(cookie.name, cookie);
  }

  get styleSheets(): readonly CSSStyleSheet[] {
    return [...this.querySelectorAll("style")]
      .filter((element): element is HTMLStyleElement => element instanceof HTMLStyleElement)
      .map((element) => element.sheet)
      .filter((sheet): sheet is CSSStyleSheet => sheet !== null);
  }

  hasFocus(): boolean {
    return true;
  }

  get title(): string {
    return this.head.querySelector("title")?.textContent ?? "";
  }

  set title(value: string) {
    let title = this.head.querySelector("title");
    if (!title) {
      title = this.createElement("title");
      this.head.appendChild(title);
    }
    title.textContent = String(value);
  }

  get ownerDocument(): null {
    return null;
  }

  get activeElement(): Element | null {
    return this.#activeElement ?? this.body;
  }

  querySelector(selector: string): Element | null {
    const id = this._querySelector(this.#documentNodeId, selector);
    return id == null ? null : (this._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    return new NativeNodeList(this, this._querySelectorAll(this.#documentNodeId, selector));
  }

  getElementById(id: string): Element | null {
    const nativeId = this._native.elementById(this.#documentNodeId, String(id));
    return nativeId == null ? null : (this._wrap(nativeId) as Element);
  }

  createElement(localName: string): HTMLElement {
    if (runtimeStats.enabled) {
      recordOperation("createElement");
    }
    const normalizedName = String(localName).toLowerCase();
    const id = this._native.createElement(normalizedName);
    const nodeName = normalizedName.toUpperCase();
    const definition =
      normalizedName.includes("-") && this._hasCustomElementDefinitions()
        ? this.defaultView.customElements._definitionFor(normalizedName)
        : undefined;
    if (definition) {
      const previousConstruction = customElementConstruction;
      customElementConstruction = {
        document: this,
        id,
        nodeName
      };
      try {
        const element = new definition.constructor();
        this._storeWrapper(id, element);
        return element;
      } finally {
        customElementConstruction = previousConstruction;
      }
    }
    return this._wrapCreatedHTMLElement(id, nodeName);
  }

  createElementNS(namespaceURI: string | null, qualifiedName: string): Element {
    if (runtimeStats.enabled) {
      recordOperation("createElementNS");
    }
    const id = this._native.createElement(qualifiedName);
    if (namespaceURI) {
      this.#namespaces.set(id, namespaceURI);
    }
    return this._wrap(id, qualifiedName.toUpperCase()) as Element;
  }

  createTextNode(value: string): Text {
    if (runtimeStats.enabled) {
      recordOperation("createTextNode");
    }
    const id = this._native.createTextNode(value);
    const node = new Text(this, id, "#text");
    this.#wrappers.set(id, node);
    if (runtimeStats.enabled) {
      recordWrapperCreated("#text");
    }
    return node;
  }

  createComment(value: string): Comment {
    if (runtimeStats.enabled) {
      recordOperation("createComment");
    }
    const id = this._native.createComment(value);
    const node = new Comment(this, id, "#comment");
    this.#wrappers.set(id, node);
    if (runtimeStats.enabled) {
      recordWrapperCreated("#comment");
    }
    return node;
  }

  createDocumentFragment(): DocumentFragment {
    if (runtimeStats.enabled) {
      recordOperation("createDocumentFragment");
    }
    const id = this._native.createDocumentFragment();
    const fragment = new DocumentFragment(this, id, "#document-fragment");
    this.#wrappers.set(id, fragment);
    if (runtimeStats.enabled) {
      recordWrapperCreated("#document-fragment");
    }
    return fragment;
  }

  createRange(): Range {
    return new Range(this);
  }

  createEvent(eventInterface: string): Event {
    switch (String(eventInterface).toLowerCase()) {
      case "customevent":
        return new CustomEvent("");
      case "event":
      case "events":
      case "htmlevents":
        return new Event("");
      case "uievent":
      case "uievents":
        return new UIEvent("");
      case "mouseevent":
      case "mouseevents":
        return new MouseEvent("");
      case "pointerevent":
      case "pointerevents":
        return new PointerEvent("");
      case "keyboardevent":
      case "keyboardevents":
        return new KeyboardEvent("");
      case "focusevent":
      case "focusevents":
        return new FocusEvent("");
      case "inputevent":
      case "inputevents":
        return new InputEvent("");
      case "clipboardevent":
      case "clipboardevents":
        return new ClipboardEvent("");
      case "touchevent":
      case "touchevents":
        return new TouchEvent("");
      default:
        throw new DOMException(
          `The event interface "${eventInterface}" is not supported.`,
          "NotSupportedError"
        );
    }
  }

  getSelection(): Selection {
    return this.defaultView.getSelection();
  }

  createTreeWalker(
    root: Node,
    whatToShow: number = NodeFilter.SHOW_ALL,
    filter: NodeFilterCallback | null = null
  ): TreeWalker {
    return new TreeWalker(root, whatToShow, filter);
  }

  createNodeIterator(
    root: Node,
    whatToShow: number = NodeFilter.SHOW_ALL,
    filter: NodeFilterCallback | null = null
  ): NodeIterator {
    return new NodeIterator(root, whatToShow, filter);
  }

  importNode<T extends Node>(node: T, deep = false): T {
    return importNodeIntoDocument(this, node, deep) as T;
  }

  adoptNode<T extends Node>(node: T): T {
    if (node instanceof Document) {
      throw new DOMException("Document nodes cannot be adopted.", "NotSupportedError");
    }
    if (node.ownerDocument === this) {
      node.parentNode?.removeChild(node);
      return node;
    }

    const adopted = importNodeIntoDocument(this, node, true) as T;
    node.parentNode?.removeChild(node);
    return adopted;
  }

  getElementsByTagName(tagName: string): NativeNodeList<Element> {
    return this.querySelectorAll(tagName);
  }

  getElementsByClassName(classNames: string): NativeNodeList<Element> {
    return new NativeNodeList(this, this._elementsByClassName(this.#documentNodeId, String(classNames)));
  }

  getElementsByName(name: string): NativeNodeList<Element> {
    return new NativeNodeList(this, this._native.elementsByName(this.#documentNodeId, String(name)));
  }

  _setActiveElement(element: Element | null): void {
    this.#activeElement = element;
  }

  _replaceWithHtml(html: string): void {
    if (runtimeStats.enabled) {
      recordNativeCall("parseHtmlDocumentNative");
    }
    this._native = prepareNativeDocument(parseHtmlDocumentNative(html));
    this.#wrappers = new Map();
    this.#activeElement = null;
    this.#documentNodeId = this._native.documentNode();
    this.#documentElementId = this._native.documentElement();
    this.#headId = this._native.head();
    this.#bodyId = this._native.body();
    this.#namespaces.clear();
    this.#mutationVersion++;
    this.#queryAllCache.clear();
    this.#queryOneCache.clear();
    this.#classNameCache.clear();
    this.#matchesCache.clear();
    this.#closestCache.clear();
    this.#lastQueryAllRootId = null;
    this.#lastQueryOneRootId = null;
    this.#lastClassNameRootId = null;
    this.#lastMatchesId = null;
    this.#lastClosestId = null;
    (this as unknown as { _id: NodeId })._id = this.#documentNodeId;
  }

  _mutationVersion(): number {
    return this.#mutationVersion;
  }

  _documentNodeId(): NodeId {
    return this.#documentNodeId;
  }

  _storeWrapper(id: NodeId, node: Node): void {
    this.#wrappers.set(id, node);
  }

  _hasCustomElementDefinitions(): boolean {
    if (runtimeStats.enabled) {
      recordOperation("customElementCheckCalls");
    }
    const registry = this.defaultView.customElements;
    const version = registry._version();
    if (version !== this.#customElementRegistryVersion) {
      if (runtimeStats.enabled) {
        recordOperation("customElementRegistryReads");
      }
      this.#customElementRegistryVersion = version;
      this.#hasCustomElementDefinitions = registry._hasDefinitions();
    }
    return this.#hasCustomElementDefinitions;
  }

  _bumpMutationVersion(): void {
    if (runtimeStats.enabled) {
      recordOperation("mutationBumps");
    }
    this.#mutationVersion++;
    // Cache entries are version-tagged, so hot mutation loops only need to
    // advance the version. Periodic pruning bounds stale entries.
    if (
      (this.#mutationVersion & 1023) === 0 &&
      (this.#queryAllCache.size > 0 ||
        this.#queryOneCache.size > 0 ||
        this.#classNameCache.size > 0 ||
        this.#matchesCache.size > 0 ||
        this.#closestCache.size > 0)
    ) {
      this.#queryAllCache.clear();
      this.#queryOneCache.clear();
      this.#classNameCache.clear();
      this.#matchesCache.clear();
      this.#closestCache.clear();
    }
  }

  _namespaceFor(id: NodeId): string {
    return this.#namespaces.get(id) ?? HTML_NAMESPACE;
  }

  _querySelectorAll(rootId: NodeId, selector: string): readonly NodeId[] {
    if (
      this.#lastQueryAllVersion === this.#mutationVersion &&
      this.#lastQueryAllRootId === rootId &&
      this.#lastQueryAllSelector === selector
    ) {
      return this.#lastQueryAllIds;
    }

    const key = `${rootId}\u0000${selector}`;
    const cached = this.#queryAllCache.get(key);
    if (cached?.version === this.#mutationVersion) {
      this.#lastQueryAllRootId = rootId;
      this.#lastQueryAllSelector = selector;
      this.#lastQueryAllVersion = this.#mutationVersion;
      this.#lastQueryAllIds = cached.ids;
      return cached.ids;
    }
    const ids = this._native.querySelectorAll(rootId, selector);
    this.#queryAllCache.set(key, {
      version: this.#mutationVersion,
      ids
    });
    this.#lastQueryAllRootId = rootId;
    this.#lastQueryAllSelector = selector;
    this.#lastQueryAllVersion = this.#mutationVersion;
    this.#lastQueryAllIds = ids;
    return ids;
  }

  _querySelector(rootId: NodeId, selector: string): NodeId | null {
    if (
      this.#lastQueryOneVersion === this.#mutationVersion &&
      this.#lastQueryOneRootId === rootId &&
      this.#lastQueryOneSelector === selector
    ) {
      return this.#lastQueryOneId;
    }

    const key = `${rootId}\u0000${selector}`;
    const cached = this.#queryOneCache.get(key);
    if (cached?.version === this.#mutationVersion) {
      this.#lastQueryOneRootId = rootId;
      this.#lastQueryOneSelector = selector;
      this.#lastQueryOneVersion = this.#mutationVersion;
      this.#lastQueryOneId = cached.id;
      return cached.id;
    }
    const id = this._native.querySelector(rootId, selector) ?? null;
    this.#queryOneCache.set(key, {
      version: this.#mutationVersion,
      id
    });
    this.#lastQueryOneRootId = rootId;
    this.#lastQueryOneSelector = selector;
    this.#lastQueryOneVersion = this.#mutationVersion;
    this.#lastQueryOneId = id;
    return id;
  }

  _elementsByClassName(rootId: NodeId, classNames: string): readonly NodeId[] {
    if (
      this.#lastClassNameVersion === this.#mutationVersion &&
      this.#lastClassNameRootId === rootId &&
      this.#lastClassNameSelector === classNames
    ) {
      return this.#lastClassNameIds;
    }

    const key = `${rootId}\u0000${classNames}`;
    const cached = this.#classNameCache.get(key);
    if (cached?.version === this.#mutationVersion) {
      this.#lastClassNameRootId = rootId;
      this.#lastClassNameSelector = classNames;
      this.#lastClassNameVersion = this.#mutationVersion;
      this.#lastClassNameIds = cached.ids;
      return cached.ids;
    }
    const ids = this._native.elementsByClassName(rootId, classNames);
    this.#classNameCache.set(key, {
      version: this.#mutationVersion,
      ids
    });
    this.#lastClassNameRootId = rootId;
    this.#lastClassNameSelector = classNames;
    this.#lastClassNameVersion = this.#mutationVersion;
    this.#lastClassNameIds = ids;
    return ids;
  }

  _matchesSelector(id: NodeId, selector: string): boolean {
    if (
      this.#lastMatchesVersion === this.#mutationVersion &&
      this.#lastMatchesId === id &&
      this.#lastMatchesSelector === selector
    ) {
      return this.#lastMatchesResult;
    }

    const key = `${id}\u0000${selector}`;
    const cached = this.#matchesCache.get(key);
    if (cached?.version === this.#mutationVersion) {
      this.#lastMatchesId = id;
      this.#lastMatchesSelector = selector;
      this.#lastMatchesVersion = this.#mutationVersion;
      this.#lastMatchesResult = cached.result;
      return cached.result;
    }
    const result = this._native.matchesSelector(id, selector);
    this.#matchesCache.set(key, {
      version: this.#mutationVersion,
      result
    });
    this.#lastMatchesId = id;
    this.#lastMatchesSelector = selector;
    this.#lastMatchesVersion = this.#mutationVersion;
    this.#lastMatchesResult = result;
    return result;
  }

  _closest(id: NodeId, selector: string): NodeId | null {
    if (
      this.#lastClosestVersion === this.#mutationVersion &&
      this.#lastClosestId === id &&
      this.#lastClosestSelector === selector
    ) {
      return this.#lastClosestResult;
    }

    const key = `${id}\u0000${selector}`;
    const cached = this.#closestCache.get(key);
    if (cached?.version === this.#mutationVersion) {
      this.#lastClosestId = id;
      this.#lastClosestSelector = selector;
      this.#lastClosestVersion = this.#mutationVersion;
      this.#lastClosestResult = cached.id;
      return cached.id;
    }
    const result = this._native.closest(id, selector) ?? null;
    this.#closestCache.set(key, {
      version: this.#mutationVersion,
      id: result
    });
    this.#lastClosestId = id;
    this.#lastClosestSelector = selector;
    this.#lastClosestVersion = this.#mutationVersion;
    this.#lastClosestResult = result;
    return result;
  }

  _wrapCreatedHTMLElement(id: NodeId, nodeName: string): HTMLElement {
    const wrapper = createHTMLElementWrapper(this, id, nodeName);
    this.#wrappers.set(id, wrapper);
    if (runtimeStats.enabled) {
      recordWrapperCreated(nodeName);
    }
    return wrapper;
  }

  _wrap(id: NodeId, knownNodeName: string | null = null): Node {
    if (id === this.#documentNodeId) {
      if (runtimeStats.enabled) {
        runtimeStats.wrappers.documentHits++;
      }
      return this;
    }

    const existing = this.#wrappers.get(id);
    if (existing) {
      if (runtimeStats.enabled) {
        runtimeStats.wrappers.cacheHits++;
      }
      return existing;
    }

    if (knownNodeName != null) {
      const wrapper =
        knownNodeName === "#text"
          ? new Text(this, id, knownNodeName)
          : knownNodeName === "#comment"
            ? new Comment(this, id, knownNodeName)
            : knownNodeName === "#document-fragment"
              ? new DocumentFragment(this, id, knownNodeName)
              : this.#namespaces.get(id) === SVG_NAMESPACE
                ? new SVGElement(this, id, knownNodeName)
                : this.#namespaces.get(id) === MATHML_NAMESPACE
                  ? new MathMLElement(this, id, knownNodeName)
                  : createHTMLElementWrapper(this, id, knownNodeName);
      this.#wrappers.set(id, wrapper);
      if (runtimeStats.enabled) {
        recordWrapperCreated(knownNodeName);
      }
      return wrapper;
    }

    const nodeType = this._native.nodeType(id);
    const nodeName = this._native.nodeName(id);
    const wrapper =
      nodeType === Node.TEXT_NODE
        ? new Text(this, id, nodeName)
        : nodeType === Node.COMMENT_NODE
          ? new Comment(this, id, nodeName)
          : nodeType === Node.DOCUMENT_TYPE_NODE
            ? new DocumentType(this, id, nodeName)
            : nodeType === Node.DOCUMENT_FRAGMENT_NODE
              ? new DocumentFragment(this, id, nodeName)
              : this.#namespaces.get(id) === SVG_NAMESPACE
                ? new SVGElement(this, id, nodeName)
                : this.#namespaces.get(id) === MATHML_NAMESPACE
                  ? new MathMLElement(this, id, nodeName)
                  : createHTMLElementWrapper(this, id, nodeName);
    this.#wrappers.set(id, wrapper);
    if (runtimeStats.enabled) {
      recordWrapperCreated(nodeName);
    }
    return wrapper;
  }
}

function importNodeIntoDocument(document: Document, node: Node, deep: boolean): Node {
  switch (node.nodeType) {
    case Node.ELEMENT_NODE: {
      const element = node as Element;
      const clone = document.createElement(element.localName);
      for (const attribute of element.attributes) {
        clone.setAttribute(attribute.name, attribute.value);
      }
      if (deep) {
        appendImportedChildren(
          document,
          clone,
          element instanceof HTMLTemplateElement ? element.content : element
        );
      }
      return clone;
    }
    case Node.TEXT_NODE:
      return document.createTextNode(node.nodeValue ?? "");
    case Node.COMMENT_NODE:
      return document.createComment(node.nodeValue ?? "");
    case Node.DOCUMENT_TYPE_NODE: {
      const documentType = node as DocumentType;
      return document.implementation.createDocumentType(
        documentType.name,
        documentType.publicId,
        documentType.systemId
      );
    }
    case Node.DOCUMENT_FRAGMENT_NODE: {
      const fragment = document.createDocumentFragment();
      if (deep) {
        appendImportedChildren(document, fragment, node);
      }
      return fragment;
    }
    default: {
      const fragment = document.createDocumentFragment();
      if (deep) {
        appendImportedChildren(document, fragment, node);
      }
      return fragment;
    }
  }
}

function appendImportedChildren(document: Document, clone: Node, source: Node): void {
  for (const child of source.childNodes) {
    clone.appendChild(importNodeIntoDocument(document, child, true));
  }
}

function createHTMLElementWrapper(
  document: Document,
  id: NodeId,
  nodeName: string
): HTMLElement {
  switch (nodeName) {
    case "BUTTON":
      return new HTMLButtonElement(document, id, nodeName);
    case "CANVAS":
      return new HTMLCanvasElement(document, id, nodeName);
    case "FORM":
      return new HTMLFormElement(document, id, nodeName);
    case "HTML":
      return new HTMLHtmlElement(document, id, nodeName);
    case "BODY":
      return new HTMLBodyElement(document, id, nodeName);
    case "IMG":
      return new HTMLImageElement(document, id, nodeName);
    case "INPUT":
      return new HTMLInputElement(document, id, nodeName);
    case "LINK":
      return new HTMLLinkElement(document, id, nodeName);
    case "OPTION":
      return new HTMLOptionElement(document, id, nodeName);
    case "SCRIPT":
      return new HTMLScriptElement(document, id, nodeName);
    case "SELECT":
      return new HTMLSelectElement(document, id, nodeName);
    case "STYLE":
      return new HTMLStyleElement(document, id, nodeName);
    case "TABLE":
      return new HTMLTableElement(document, id, nodeName);
    case "TBODY":
    case "TFOOT":
    case "THEAD":
      return new HTMLTableSectionElement(document, id, nodeName);
    case "TD":
    case "TH":
      return new HTMLTableCellElement(document, id, nodeName);
    case "TEMPLATE":
      return new HTMLTemplateElement(document, id, nodeName);
    case "TR":
      return new HTMLTableRowElement(document, id, nodeName);
    case "TEXTAREA":
      return new HTMLTextAreaElement(document, id, nodeName);
    default:
      return new HTMLElement(document, id, nodeName);
  }
}

export type DOMStringMap = Record<string, string>;

export class CSSStyleDeclaration {
  parentRule: CSSRule | null = null;

  readonly #properties = new Map<string, string>();
  readonly #element: Element | null;
  #outlineNone = false;

  constructor(cssText = "", element: Element | null = null) {
    this.#element = element;
    this.cssText = cssText;
  }

  get cssText(): string {
    return this.#orderedProperties()
      .map(([name, value]) => `${name}: ${value};`)
      .join(" ");
  }

  set cssText(value: string) {
    this.#properties.clear();
    this.#outlineNone = false;
    for (const declaration of value.split(";")) {
      const [name, ...rest] = declaration.split(":");
      if (!name || rest.length === 0) {
        continue;
      }
      this.#properties.set(normalizeStyleName(name), rest.join(":").trim());
    }
    this.#sync();
  }

  get length(): number {
    return this.#orderedProperties().length;
  }

  get display(): string {
    return this.getPropertyValue("display");
  }

  set display(value: string) {
    this.setProperty("display", value);
  }

  get flexDirection(): string {
    return this.getPropertyValue("flex-direction");
  }

  set flexDirection(value: string) {
    this.setProperty("flex-direction", value);
  }

  get backgroundColor(): string {
    return this.getPropertyValue("background-color");
  }

  set backgroundColor(value: string) {
    this.setProperty("background-color", value);
  }

  get color(): string {
    return this.getPropertyValue("color");
  }

  set color(value: string) {
    this.setProperty("color", value);
  }

  get visibility(): string {
    return this.getPropertyValue("visibility");
  }

  set visibility(value: string) {
    this.setProperty("visibility", value);
  }

  get pointerEvents(): string {
    return this.getPropertyValue("pointer-events");
  }

  set pointerEvents(value: string) {
    this.setProperty("pointer-events", value);
  }

  get opacity(): string {
    return this.getPropertyValue("opacity");
  }

  set opacity(value: string) {
    this.setProperty("opacity", value);
  }

  get outlineColor(): string {
    return this.getPropertyValue("outline-color");
  }

  set outlineColor(value: string) {
    this.setProperty("outline-color", value);
  }

  get outlineStyle(): string {
    return this.getPropertyValue("outline-style");
  }

  set outlineStyle(value: string) {
    this.setProperty("outline-style", value);
  }

  get outlineWidth(): string {
    return this.getPropertyValue("outline-width");
  }

  set outlineWidth(value: string) {
    this.setProperty("outline-width", value);
  }

  get outline(): string {
    return this.getPropertyValue("outline");
  }

  set outline(value: string) {
    if (String(value).trim() === "none") {
      this.#properties.delete("outline");
      this.#properties.delete("outline-color");
      this.#properties.delete("outline-style");
      this.#properties.delete("outline-width");
      this.#outlineNone = true;
      this.#sync();
      return;
    }
    this.setProperty("outline", value);
  }

  get animation(): string {
    return this.getPropertyValue("animation");
  }

  set animation(value: string) {
    this.setProperty("animation", value);
  }

  get content(): string {
    return this.getPropertyValue("content");
  }

  set content(value: string) {
    this.setProperty("content", value);
  }

  get width(): string {
    return this.getPropertyValue("width");
  }

  set width(value: string) {
    this.setProperty("width", value);
  }

  get inlineSize(): string {
    return this.getPropertyValue("inline-size");
  }

  set inlineSize(value: string) {
    this.setProperty("inline-size", value);
  }

  get minWidth(): string {
    return this.getPropertyValue("min-width");
  }

  set minWidth(value: string) {
    this.setProperty("min-width", value);
  }

  get height(): string {
    return this.getPropertyValue("height");
  }

  set height(value: string) {
    this.setProperty("height", value);
  }

  get blockSize(): string {
    return this.getPropertyValue("block-size");
  }

  set blockSize(value: string) {
    this.setProperty("block-size", value);
  }

  get border(): string {
    return this.getPropertyValue("border");
  }

  set border(value: string) {
    this.setProperty("border", value);
  }

  get clip(): string {
    return this.getPropertyValue("clip");
  }

  set clip(value: string) {
    this.setProperty("clip", value);
  }

  get clipPath(): string {
    return this.getPropertyValue("clip-path");
  }

  set clipPath(value: string) {
    this.setProperty("clip-path", value);
  }

  get caretColor(): string {
    return this.getPropertyValue("caret-color");
  }

  set caretColor(value: string) {
    this.setProperty("caret-color", value);
  }

  get margin(): string {
    return this.getPropertyValue("margin");
  }

  set margin(value: string) {
    this.setProperty("margin", value);
  }

  get overflow(): string {
    return this.getPropertyValue("overflow");
  }

  set overflow(value: string) {
    this.setProperty("overflow", value);
  }

  get padding(): string {
    return this.getPropertyValue("padding");
  }

  set padding(value: string) {
    this.setProperty("padding", value);
  }

  get whiteSpace(): string {
    return this.getPropertyValue("white-space");
  }

  set whiteSpace(value: string) {
    this.setProperty("white-space", value);
  }

  get wordWrap(): string {
    return this.getPropertyValue("word-wrap");
  }

  set wordWrap(value: string) {
    this.setProperty("word-wrap", value);
  }

  get transitionDuration(): string {
    return this.getPropertyValue("transition-duration");
  }

  set transitionDuration(value: string) {
    this.setProperty("transition-duration", value);
  }

  get animationDuration(): string {
    return this.getPropertyValue("animation-duration");
  }

  set animationDuration(value: string) {
    this.setProperty("animation-duration", value);
  }

  get animationName(): string {
    return this.getPropertyValue("animation-name");
  }

  set animationName(value: string) {
    this.setProperty("animation-name", value);
  }

  get top(): string {
    return this.getPropertyValue("top");
  }

  set top(value: string) {
    this.setProperty("top", value);
  }

  get right(): string {
    return this.getPropertyValue("right");
  }

  set right(value: string) {
    this.setProperty("right", value);
  }

  get bottom(): string {
    return this.getPropertyValue("bottom");
  }

  set bottom(value: string) {
    this.setProperty("bottom", value);
  }

  get left(): string {
    return this.getPropertyValue("left");
  }

  set left(value: string) {
    this.setProperty("left", value);
  }

  get position(): string {
    return this.getPropertyValue("position");
  }

  set position(value: string) {
    this.setProperty("position", value);
  }

  get transform(): string {
    return this.getPropertyValue("transform");
  }

  set transform(value: string) {
    this.setProperty("transform", value);
  }

  get transformOrigin(): string {
    return this.getPropertyValue("transform-origin");
  }

  set transformOrigin(value: string) {
    this.setProperty("transform-origin", value);
  }

  get WebkitTransform(): string {
    return this.getPropertyValue("WebkitTransform");
  }

  set WebkitTransform(value: string) {
    this.setProperty("WebkitTransform", value);
  }

  get MozTransform(): string {
    return this.getPropertyValue("MozTransform");
  }

  set MozTransform(value: string) {
    this.setProperty("MozTransform", value);
  }

  get msTransform(): string {
    return this.getPropertyValue("msTransform");
  }

  set msTransform(value: string) {
    this.setProperty("msTransform", value);
  }

  get OTransform(): string {
    return this.getPropertyValue("OTransform");
  }

  set OTransform(value: string) {
    this.setProperty("OTransform", value);
  }

  get boxSizing(): string {
    return this.getPropertyValue("boxSizing");
  }

  set boxSizing(value: string) {
    this.setProperty("boxSizing", value);
  }

  get zIndex(): string {
    return this.getPropertyValue("zIndex");
  }

  set zIndex(value: string) {
    this.setProperty("zIndex", value);
  }

  get touchAction(): string {
    return this.getPropertyValue("touchAction");
  }

  set touchAction(value: string) {
    this.setProperty("touchAction", value);
  }

  get userSelect(): string {
    return this.getPropertyValue("userSelect");
  }

  set userSelect(value: string) {
    this.setProperty("userSelect", value);
  }

  item(index: number): string {
    return this.#orderedProperties()[index]?.[0] ?? "";
  }

  getPropertyValue(name: string): string {
    const normalized = normalizeStyleName(name);
    if (this.#outlineNone) {
      if (normalized === "outline-color" || normalized === "outline-style") {
        return "none";
      }
      if (normalized === "outline-width") {
        return "initial";
      }
    }
    return this.#properties.get(normalized) ?? "";
  }

  setProperty(name: string, value: string | number | null): void {
    const normalized = normalizeStyleName(name);
    if (normalized === "outline" && String(value).trim() === "none") {
      this.outline = "none";
      return;
    }
    if (isOutlineProperty(normalized)) {
      this.#outlineNone = false;
    }
    if (value == null || String(value).trim() === "") {
      this.#properties.delete(normalized);
    } else {
      this.#properties.set(normalized, normalizeStyleValue(normalized, value));
    }
    this.#sync();
  }

  removeProperty(name: string): string {
    const normalized = normalizeStyleName(name);
    const previous = this.getPropertyValue(normalized);
    if (isOutlineProperty(normalized)) {
      this.#outlineNone = false;
    }
    this.#properties.delete(normalized);
    this.#sync();
    return previous;
  }

  #orderedProperties(): [string, string][] {
    const entries: [string, string][] = [...this.#properties];
    if (this.#outlineNone) {
      entries.push(["outline-color", "none"]);
      entries.push(["outline-style", "none"]);
      entries.push(["outline-width", "initial"]);
    }
    return entries;
  }

  #sync(): void {
    if (this.#element) {
      const cssText = this.cssText;
      if (cssText) {
        this.#element.setAttribute("style", cssText);
      } else {
        this.#element.removeAttribute("style");
      }
    }
  }
}

export class CSSRule {
  static readonly STYLE_RULE = 1;
  static readonly MEDIA_RULE = 4;

  readonly type: number;
  parentRule: CSSRule | null = null;
  parentStyleSheet: CSSStyleSheet | null = null;

  constructor(type: number) {
    this.type = type;
  }

  get cssText(): string {
    return "";
  }
}

export class CSSStyleRule extends CSSRule {
  selectorText: string;
  readonly style: CSSStyleDeclaration;

  constructor(selectorText: string, styleText: string) {
    super(CSSRule.STYLE_RULE);
    this.selectorText = selectorText.trim();
    this.style = new CSSStyleDeclaration(styleText);
    this.style.parentRule = this;
  }

  get cssText(): string {
    const declarations = this.style.cssText;
    return `${this.selectorText} {${declarations ? ` ${declarations} ` : " "}}`;
  }
}

export class CSSMediaRule extends CSSRule {
  readonly conditionText: string;
  readonly cssRules: CSSRule[] = [];
  readonly media: string[] & { mediaText: string };

  constructor(conditionText: string, rules: CSSRule[] = []) {
    super(CSSRule.MEDIA_RULE);
    this.conditionText = conditionText.trim();
    this.media = Object.assign([this.conditionText], { mediaText: this.conditionText });
    for (const rule of rules) {
      rule.parentRule = this;
      this.cssRules.push(rule);
    }
  }

  get cssText(): string {
    const inner = this.cssRules.map((rule) => `  ${rule.cssText}`).join("\n");
    return `@media ${this.conditionText} {\n${inner}\n}`;
  }
}

export class CSSStyleSheet {
  readonly cssRules: CSSRule[] = [];
  disabled = false;
  href: string | null = null;
  ownerRule: CSSRule | null = null;
  title: string | null = null;

  constructor(cssText = "") {
    if (cssText) {
      this.replaceSync(cssText);
    }
  }

  insertRule(ruleText: string, index = this.cssRules.length): number {
    const normalizedIndex = Number(index);
    if (
      !Number.isInteger(normalizedIndex) ||
      normalizedIndex < 0 ||
      normalizedIndex > this.cssRules.length
    ) {
      throw new DOMException("The index provided is outside the rule list.", "IndexSizeError");
    }
    const rules = parseCssRules(String(ruleText), this);
    if (rules.length !== 1) {
      throw new DOMException(
        `Failed to parse the rule '${String(ruleText)}'.`,
        "SyntaxError"
      );
    }
    this.cssRules.splice(normalizedIndex, 0, rules[0]);
    return normalizedIndex;
  }

  deleteRule(index = 0): void {
    const normalizedIndex = Number(index);
    if (
      Number.isInteger(normalizedIndex) &&
      normalizedIndex >= 0 &&
      normalizedIndex < this.cssRules.length
    ) {
      this.cssRules.splice(normalizedIndex, 1);
    }
  }

  replaceSync(cssText: string): void {
    this.cssRules.splice(0, this.cssRules.length, ...parseCssRules(String(cssText), this));
  }
}

function parseCssRules(cssText: string, sheet: CSSStyleSheet): CSSRule[] {
  const rules: CSSRule[] = [];
  const source = stripCssComments(cssText);
  let cursor = 0;
  while (cursor < source.length) {
    while (/\s/.test(source[cursor] ?? "")) {
      cursor++;
    }
    if (cursor >= source.length) {
      break;
    }

    const openBrace = source.indexOf("{", cursor);
    if (openBrace === -1) {
      throw new DOMException(`Failed to parse the rule '${cssText}'.`, "SyntaxError");
    }
    const closeBrace = findMatchingCssBrace(source, openBrace);
    if (closeBrace === -1) {
      throw new DOMException(`Failed to parse the rule '${cssText}'.`, "SyntaxError");
    }

    const prelude = source.slice(cursor, openBrace).trim();
    const block = source.slice(openBrace + 1, closeBrace).trim();
    const rule = createCssRule(prelude, block, sheet, cssText);
    rules.push(rule);
    cursor = closeBrace + 1;
  }
  return rules;
}

function createCssRule(
  prelude: string,
  block: string,
  sheet: CSSStyleSheet,
  sourceText: string
): CSSRule {
  if (!prelude) {
    throw new DOMException(`Failed to parse the rule '${sourceText}'.`, "SyntaxError");
  }
  if (prelude.toLowerCase().startsWith("@media ")) {
    const mediaRule = new CSSMediaRule(prelude.slice(7), parseCssRules(block, sheet));
    mediaRule.parentStyleSheet = sheet;
    for (const child of mediaRule.cssRules) {
      child.parentRule = mediaRule;
      child.parentStyleSheet = sheet;
    }
    return mediaRule;
  }
  if (prelude.startsWith("@") || !block.includes(":")) {
    throw new DOMException(`Failed to parse the rule '${sourceText}'.`, "SyntaxError");
  }
  const rule = new CSSStyleRule(prelude, block);
  rule.parentStyleSheet = sheet;
  return rule;
}

function findMatchingCssBrace(source: string, openBrace: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let index = openBrace; index < source.length; index++) {
    const character = source[index];
    if (quote) {
      if (character === "\\" && index + 1 < source.length) {
        index++;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }
    if (character === "\"" || character === "'") {
      quote = character;
      continue;
    }
    if (character === "{") {
      depth++;
      continue;
    }
    if (character === "}") {
      depth--;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

function stripCssComments(cssText: string): string {
  return cssText.replace(/\/\*[\s\S]*?\*\//g, "");
}

function isOutlineProperty(name: string): boolean {
  return (
    name === "outline" ||
    name === "outline-color" ||
    name === "outline-style" ||
    name === "outline-width"
  );
}

function normalizeStyleName(name: string): string {
  return name
    .trim()
    .replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`)
    .toLowerCase();
}

const numericLengthProperties = new Set([
  "block-size",
  "border",
  "bottom",
  "height",
  "inline-size",
  "left",
  "margin",
  "min-width",
  "padding",
  "right",
  "top",
  "width"
]);

function normalizeStyleValue(name: string, value: string | number): string {
  if (typeof value === "number" && numericLengthProperties.has(name)) {
    return `${value}px`;
  }
  if (
    typeof value === "string" &&
    numericLengthProperties.has(name) &&
    /^-?\d+(?:\.\d+)?$/.test(value.trim())
  ) {
    return `${value.trim()}px`;
  }
  return String(value).trim();
}

export class DOMTokenList {
  readonly #element: Element;
  readonly #attributeName: string;

  constructor(element: Element, attributeName: string) {
    this.#element = element;
    this.#attributeName = attributeName;
  }

  get length(): number {
    return this.#tokens().length;
  }

  get value(): string {
    return this.#element.getAttribute(this.#attributeName) ?? "";
  }

  set value(value: string) {
    this.#element.setAttribute(this.#attributeName, value);
  }

  item(index: number): string | null {
    return this.#tokens()[index] ?? null;
  }

  contains(token: string): boolean {
    validateToken(token);
    return this.#tokens().includes(token);
  }

  add(...tokens: string[]): void {
    tokens.forEach(validateToken);
    const next = this.#tokens();
    for (const token of tokens) {
      if (!next.includes(token)) {
        next.push(token);
      }
    }
    this.#setTokens(next);
  }

  remove(...tokens: string[]): void {
    tokens.forEach(validateToken);
    const removals = new Set(tokens);
    this.#setTokens(this.#tokens().filter((token) => !removals.has(token)));
  }

  toggle(token: string, force?: boolean): boolean {
    validateToken(token);
    const tokens = this.#tokens();
    const hasToken = tokens.includes(token);
    if (force === true || (!hasToken && force !== false)) {
      if (!hasToken) {
        tokens.push(token);
        this.#setTokens(tokens);
      }
      return true;
    }

    if (hasToken) {
      this.#setTokens(tokens.filter((current) => current !== token));
    }
    return false;
  }

  replace(oldToken: string, newToken: string): boolean {
    validateToken(oldToken);
    validateToken(newToken);
    const tokens = this.#tokens();
    const index = tokens.indexOf(oldToken);
    if (index === -1) {
      return false;
    }
    tokens[index] = newToken;
    this.#setTokens([...new Set(tokens)]);
    return true;
  }

  forEach(callback: (token: string, index: number, list: DOMTokenList) => void): void {
    this.#tokens().forEach((token, index) => callback(token, index, this));
  }

  toString(): string {
    return this.value;
  }

  [Symbol.iterator](): Iterator<string> {
    return this.#tokens()[Symbol.iterator]();
  }

  #tokens(): string[] {
    const value = this.value.trim();
    return value === "" ? [] : [...new Set(value.split(/[\t\n\f\r ]+/))];
  }

  #setTokens(tokens: string[]): void {
    this.#element.setAttribute(this.#attributeName, tokens.join(" "));
  }
}

function validateToken(token: string): void {
  if (token === "" || /[\t\n\f\r ]/.test(token)) {
    throw new TypeError("The token provided must not be empty or contain whitespace");
  }
}

function createDataset(element: Element): DOMStringMap {
  return new Proxy(Object.create(null) as DOMStringMap, {
    deleteProperty(_target, property): boolean {
      if (typeof property !== "string") {
        return false;
      }
      element.removeAttribute(datasetPropertyToAttribute(property));
      return true;
    },
    get(_target, property): string | undefined {
      if (typeof property !== "string") {
        return undefined;
      }
      const value = element.getAttribute(datasetPropertyToAttribute(property));
      return value ?? undefined;
    },
    getOwnPropertyDescriptor(_target, property): PropertyDescriptor | undefined {
      if (typeof property !== "string" || !(property in element.dataset)) {
        return undefined;
      }
      return {
        configurable: true,
        enumerable: true,
        value: element.dataset[property],
        writable: true
      };
    },
    has(_target, property): boolean {
      return typeof property === "string" && element.hasAttribute(datasetPropertyToAttribute(property));
    },
    ownKeys(): string[] {
      return element
        .getAttributeNames()
        .map(datasetAttributeToProperty)
        .filter((property): property is string => property != null);
    },
    set(_target, property, value): boolean {
      if (typeof property !== "string") {
        return false;
      }
      element.setAttribute(datasetPropertyToAttribute(property), String(value));
      return true;
    }
  });
}

function datasetPropertyToAttribute(property: string): string {
  return `data-${property.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}`;
}

function datasetAttributeToProperty(attributeName: string): string | null {
  if (!attributeName.startsWith("data-") || attributeName.length === 5) {
    return null;
  }
  return attributeName
    .slice(5)
    .replace(/-([a-z])/g, (_match, char: string) => char.toUpperCase());
}

export class Element extends Node {
  #classList: DOMTokenList | null = null;
  #dataset: DOMStringMap | null = null;
  #localName: string | null = null;
  #shadowRoot: ShadowRoot | null = null;
  #style: CSSStyleDeclaration | null = null;

  get children(): NativeNodeList<Element> {
    return new NativeNodeList(this._document, this._document._native.elementChildren(this._id));
  }

  get childElementCount(): number {
    return this._document._native.childElementCount(this._id);
  }

  get firstElementChild(): Element | null {
    const id = this._document._native.firstElementChild(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get lastElementChild(): Element | null {
    const id = this._document._native.lastElementChild(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get previousElementSibling(): Element | null {
    const id = this._document._native.previousElementSibling(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get nextElementSibling(): Element | null {
    const id = this._document._native.nextElementSibling(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get tagName(): string {
    return this.nodeName;
  }

  get localName(): string {
    this.#localName ??= this.nodeName.toLowerCase();
    return this.#localName;
  }

  get namespaceURI(): string {
    return this._document._namespaceFor(this._id);
  }

  get shadowRoot(): ShadowRoot | null {
    return this.#shadowRoot?.mode === "open" ? this.#shadowRoot : null;
  }

  attachShadow(init: ShadowRootInit): ShadowRoot {
    if (this.#shadowRoot) {
      throw new DOMException("Shadow root has already been attached.", "DOMException");
    }
    const mode = init.mode;
    if (mode !== "open" && mode !== "closed") {
      throw new TypeError("Shadow root mode must be \"open\" or \"closed\".");
    }
    const root = new ShadowRoot(
      this._document,
      this._document._native.createDocumentFragment(),
      this,
      mode
    );
    this.#shadowRoot = root;
    return root;
  }

  get innerHTML(): string {
    return this._document._native.serializeChildren(this._id);
  }

  set innerHTML(html: string) {
    if (!hasMutationObservers()) {
      this._document._native.setInnerHtml(this._id, html);
      this._document._bumpMutationVersion();
      return;
    }

    const removedNodes = [...this.childNodes];
    this._document._native.setInnerHtml(this._id, html);
    this._document._bumpMutationVersion();
    notifyMutation({
      type: "childList",
      target: this,
      addedNodes: [...this.childNodes],
      removedNodes,
      attributeName: null,
      oldValue: null
    });
  }

  get outerHTML(): string {
    return this._document._native.serializeNode(this._id);
  }

  set outerHTML(html: string) {
    const parentId = this._document._native.parentNode(this._id);
    if (parentId == null) {
      return;
    }
    if (!hasMutationObservers() && !this._document._hasCustomElementDefinitions()) {
      if (this._document._native.replaceWithHtmlFragment(this._id, html, "div")) {
        this._document._bumpMutationVersion();
      }
      return;
    }
    const parent = this._document._wrap(parentId);
    const fragment = fragmentFromHtml(this._document, html);
    parent.insertBefore(fragment, this);
    parent.removeChild(this);
  }

  get id(): string {
    return this.getAttribute("id") ?? "";
  }

  set id(value: string) {
    this.setAttribute("id", value);
  }

  get className(): string {
    return this.getAttribute("class") ?? "";
  }

  set className(value: string) {
    this.setAttribute("class", value);
  }

  get classList(): DOMTokenList {
    this.#classList ??= new DOMTokenList(this, "class");
    return this.#classList;
  }

  get dataset(): DOMStringMap {
    this.#dataset ??= createDataset(this);
    return this.#dataset;
  }

  get style(): CSSStyleDeclaration {
    this.#style ??= new CSSStyleDeclaration(this.getAttribute("style") ?? "", this);
    return this.#style;
  }

  get clientWidth(): number {
    return elementBox(this).width;
  }

  get clientHeight(): number {
    return elementBox(this).height;
  }

  get scrollWidth(): number {
    return this.clientWidth;
  }

  get scrollHeight(): number {
    return this.clientHeight;
  }

  get offsetWidth(): number {
    return elementBox(this).width;
  }

  get offsetHeight(): number {
    return elementBox(this).height;
  }

  getBoundingClientRect(): DOMRect {
    const box = elementBox(this);
    return new DOMRect(box.left, box.top, box.width, box.height);
  }

  getClientRects(): DOMRect[] {
    if (this.ownerDocument && this.isConnected && elementDisplay(this) !== "none") {
      return [this.getBoundingClientRect()];
    }
    return [];
  }

  setAttribute(name: string, value: string): void {
    if (runtimeStats.enabled) {
      recordOperation("setAttribute");
    }
    const normalizedName = this.#normalizeAttributeName(name);
    const stringValue = String(value);
    const hasObservers = hasMutationObservers();
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (!hasObservers && !hasCustomElements) {
      this._document._native.setAttribute(this._id, normalizedName, stringValue);
      this._document._bumpMutationVersion();
      return;
    }

    const oldValue = this.getAttribute(normalizedName);
    this._document._native.setAttribute(this._id, normalizedName, stringValue);
    this._document._bumpMutationVersion();
    if (hasCustomElements) {
      notifyCustomElementAttributeChanged(this, normalizedName, oldValue, stringValue);
    }
    if (hasObservers) {
      notifyMutation({
        type: "attributes",
        target: this,
        addedNodes: [],
        removedNodes: [],
        attributeName: normalizedName,
        oldValue
      });
    }
  }

  getAttribute(name: string): string | null {
    return this._document._native.getAttribute(this._id, this.#normalizeAttributeName(name));
  }

  getAttributeNode(name: string): Attr | null {
    const normalizedName = this.#normalizeAttributeName(name);
    const value = this.getAttribute(normalizedName);
    return value == null
      ? null
      : {
          localName: normalizedName,
          name: normalizedName,
          value
        };
  }

  hasAttribute(name: string): boolean {
    return this.getAttribute(name) !== null;
  }

  hasAttributes(): boolean {
    return this.getAttributeNames().length > 0;
  }

  getAttributeNames(): string[] {
    return this._document._native.attributeNames(this._id);
  }

  get attributes(): NamedNodeMap {
    return new NamedNodeMap(
      this.getAttributeNames().map((name) => ({
        localName: name,
        name,
        value: this.getAttribute(name) ?? ""
      }))
    );
  }

  matches(selector: string): boolean {
    try {
      return this._document._matchesSelector(this._id, selector);
    } catch {
      return false;
    }
  }

  scrollIntoView(_arg?: boolean | ScrollIntoViewOptions): void {}

  removeAttribute(name: string): void {
    if (runtimeStats.enabled) {
      recordOperation("removeAttribute");
    }
    const normalizedName = this.#normalizeAttributeName(name);
    const oldValue = this.getAttribute(normalizedName);
    if (oldValue === null) {
      return;
    }
    if (!hasMutationObservers()) {
      this._document._native.removeAttribute(this._id, normalizedName);
      this._document._bumpMutationVersion();
      notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
      return;
    }

    this._document._native.removeAttribute(this._id, normalizedName);
    this._document._bumpMutationVersion();
    notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
    notifyMutation({
      type: "attributes",
      target: this,
      addedNodes: [],
      removedNodes: [],
      attributeName: normalizedName,
      oldValue
    });
  }

  toggleAttribute(name: string, force?: boolean): boolean {
    if (force === true) {
      this.setAttribute(name, "");
      return true;
    }
    if (force === false) {
      this.removeAttribute(name);
      return false;
    }
    if (this.hasAttribute(name)) {
      this.removeAttribute(name);
      return false;
    }
    this.setAttribute(name, "");
    return true;
  }

  querySelector(selector: string): Element | null {
    const id = this._document._querySelector(this._id, selector);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    return new NativeNodeList(this._document, this._document._querySelectorAll(this._id, selector));
  }

  closest(selector: string): Element | null {
    try {
      const id = this._document._closest(this._id, selector);
      return id == null ? null : (this._document._wrap(id) as Element);
    } catch {
      return null;
    }
  }

  getElementsByTagName(tagName: string): NativeNodeList<Element> {
    return this.querySelectorAll(tagName);
  }

  getElementsByClassName(classNames: string): NativeNodeList<Element> {
    return new NativeNodeList(this._document, this._document._elementsByClassName(this._id, String(classNames)));
  }

  insertAdjacentElement(position: string, element: Element): Element | null {
    return this.#insertAdjacentNode(position, element) ? element : null;
  }

  insertAdjacentHTML(position: string, html: string): void {
    if (!hasMutationObservers() && !this._document._hasCustomElementDefinitions()) {
      const normalized = position.toLowerCase();
      let moved = false;
      switch (normalized) {
        case "beforebegin": {
          const parentId = this._document._native.parentNode(this._id);
          if (parentId != null) {
            moved = this._document._native.insertHtmlFragment(parentId, this._id, html, "div");
          }
          break;
        }
        case "afterbegin":
          moved = this._document._native.insertHtmlFragment(
            this._id,
            this._document._native.firstChild(this._id),
            html,
            "div"
          );
          break;
        case "beforeend":
          moved = this._document._native.insertHtmlFragment(this._id, null, html, "div");
          break;
        case "afterend": {
          const parentId = this._document._native.parentNode(this._id);
          if (parentId != null) {
            moved = this._document._native.insertHtmlFragment(
              parentId,
              this._document._native.nextSibling(this._id),
              html,
              "div"
            );
          }
          break;
        }
        default:
          throw new DOMException(
            "Position must be one of beforebegin, afterbegin, beforeend, or afterend",
            "SyntaxError"
          );
      }
      if (moved) {
        this._document._bumpMutationVersion();
      }
      return;
    }
    this.#insertAdjacentNode(position, fragmentFromHtml(this._document, html));
  }

  insertAdjacentText(position: string, data: string): void {
    this.#insertAdjacentNode(position, this._document.createTextNode(String(data)));
  }

  #insertAdjacentNode(position: string, node: Node): Node | null {
    switch (position.toLowerCase()) {
      case "beforebegin":
        return this.parentNode ? this.parentNode.insertBefore(node, this) : null;
      case "afterbegin":
        return this.insertBefore(node, this.firstChild);
      case "beforeend":
        return this.appendChild(node);
      case "afterend":
        return this.parentNode ? this.parentNode.insertBefore(node, this.nextSibling) : null;
      default:
        throw new DOMException(
          "Position must be one of beforebegin, afterbegin, beforeend, or afterend",
          "SyntaxError"
        );
    }
  }

  #normalizeAttributeName(name: string): string {
    const value = String(name);
    return this.namespaceURI === HTML_NAMESPACE ? value.toLowerCase() : value;
  }
}

function elementBox(element: Element): { left: number; top: number; width: number; height: number } {
  if (elementDisplay(element) === "none") {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const style = inlineStyleFor(element);
  return {
    left: pixelValue(style.getPropertyValue("left")),
    top: pixelValue(style.getPropertyValue("top")),
    width: pixelValue(style.getPropertyValue("width")),
    height: pixelValue(style.getPropertyValue("height"))
  };
}

function elementDisplay(element: Element): string {
  if (element.hasAttribute("hidden")) {
    return "none";
  }
  return inlineStyleFor(element).display;
}

function inlineStyleFor(element: Element): CSSStyleDeclaration {
  return new CSSStyleDeclaration(element.getAttribute("style") ?? "");
}

function pixelValue(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseNonNegativeInteger(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function resolveElementUrl(element: Element, value: string): string {
  if (!value) {
    return "";
  }
  const base = element.ownerDocument?.URL ?? "about:blank";
  if (base.startsWith("about:") || base.startsWith("data:")) {
    return value;
  }
  try {
    return new URL(value, base).href;
  } catch {
    return value;
  }
}

function fragmentFromHtml(document: Document, html: string): DocumentFragment {
  return document._wrap(
    document._native.createHtmlFragment(String(html), "div")
  ) as DocumentFragment;
}

export class SVGElement extends Element {}

export class MathMLElement extends Element {}

interface HTMLElementState {
  checked?: boolean | null;
  customValidityMessage?: string;
  selected?: boolean | null;
  value?: string | null;
}

const htmlElementState = new WeakMap<HTMLElement, HTMLElementState>();

function getHTMLElementState(element: HTMLElement): HTMLElementState {
  let state = htmlElementState.get(element);
  if (!state) {
    state = {};
    htmlElementState.set(element, state);
  }
  return state;
}

export class HTMLElement extends Element {
  constructor(document?: Document, id?: NodeId, nodeName: string | null = null) {
    if (document && id !== undefined) {
      super(document, id, nodeName);
      return;
    }
    if (customElementConstruction) {
      super(
        customElementConstruction.document,
        customElementConstruction.id,
        customElementConstruction.nodeName
      );
      return;
    }
    const active = activeDocument();
    super(active, active._native.createElement("div"), "DIV");
  }

  get innerText(): string {
    return this.textContent;
  }

  set innerText(value: string) {
    this.textContent = String(value);
  }

  get hidden(): boolean {
    return this.hasAttribute("hidden");
  }

  set hidden(value: boolean) {
    if (value) {
      this.setAttribute("hidden", "");
    } else {
      this.removeAttribute("hidden");
    }
  }

  get type(): string {
    return this.getAttribute("type") ?? (this.localName === "input" ? "text" : "");
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }

  get name(): string {
    return this.getAttribute("name") ?? "";
  }

  set name(value: string) {
    this.setAttribute("name", String(value));
  }

  get placeholder(): string {
    return this.getAttribute("placeholder") ?? "";
  }

  set placeholder(value: string) {
    this.setAttribute("placeholder", String(value));
  }

  get htmlFor(): string {
    return this.getAttribute("for") ?? "";
  }

  set htmlFor(value: string) {
    this.setAttribute("for", String(value));
  }

  get value(): string {
    if (this.localName === "select") {
      const option = this.options?.item(this.selectedIndex);
      return option?.value ?? "";
    }
    if (this.localName === "option") {
      return this.getAttribute("value") ?? this.textContent;
    }
    if (this.localName === "textarea") {
      return htmlElementState.get(this)?.value ?? this.defaultValue;
    }
    return htmlElementState.get(this)?.value ?? this.defaultValue;
  }

  set value(value: string) {
    if (this.localName === "select") {
      const options = [...(this.options ?? [])];
      const index = options.findIndex((option) => option.value === String(value));
      if (index !== -1) {
        this.selectedIndex = index;
      }
      return;
    }
    const nextValue = value === null ? "" : String(value);
    if (
      this.localName === "input" &&
      this.type.toLowerCase() === "number" &&
      nextValue !== "" &&
      !isValidNumberValue(nextValue)
    ) {
      getHTMLElementState(this).value = "";
      return;
    }
    getHTMLElementState(this).value = nextValue;
  }

  get defaultValue(): string {
    if (this.localName === "textarea") {
      return this.textContent;
    }
    return this.getAttribute("value") ?? "";
  }

  set defaultValue(value: string) {
    if (this.localName === "textarea") {
      this.textContent = String(value);
      return;
    }
    this.setAttribute("value", String(value));
  }

  get checked(): boolean {
    return htmlElementState.get(this)?.checked ?? this.defaultChecked;
  }

  set checked(value: boolean) {
    getHTMLElementState(this).checked = value;
  }

  get defaultChecked(): boolean {
    return this.hasAttribute("checked");
  }

  set defaultChecked(value: boolean) {
    this.#toggleBooleanAttribute("checked", value);
  }

  get readOnly(): boolean {
    return this.hasAttribute("readonly");
  }

  set readOnly(value: boolean) {
    this.#toggleBooleanAttribute("readonly", value);
  }

  get multiple(): boolean {
    return this.hasAttribute("multiple");
  }

  set multiple(value: boolean) {
    this.#toggleBooleanAttribute("multiple", value);
  }

  get selected(): boolean {
    return htmlElementState.get(this)?.selected ?? this.hasAttribute("selected");
  }

  set selected(value: boolean) {
    getHTMLElementState(this).selected = value;
  }

  get selectedIndex(): number {
    const options = [...(this.options ?? [])];
    if (options.length === 0) {
      return -1;
    }
    const selectedIndex = options.findIndex((option) => option.selected);
    return selectedIndex === -1 ? 0 : selectedIndex;
  }

  set selectedIndex(value: number) {
    const options = [...(this.options ?? [])];
    options.forEach((option, index) => {
      option.selected = index === value;
    });
  }

  get options(): NativeNodeList<HTMLElement> | undefined {
    if (this.localName !== "select") {
      return undefined;
    }
    return new NativeNodeList(
      this._document,
      [...this.querySelectorAll("option")].map((option) => option._nativeId)
    );
  }

  get text(): string {
    return this.textContent;
  }

  set text(value: string) {
    this.textContent = String(value);
  }

  get form(): HTMLElement | null {
    if (!isFormAssociatedElement(this)) {
      return null;
    }
    const formId = this.getAttribute("form");
    if (formId) {
      const form = this._document.getElementById(formId);
      return form instanceof HTMLElement && form.localName === "form" ? form : null;
    }
    const form = this.closest("form");
    return form instanceof HTMLElement ? form : null;
  }

  get elements(): NativeNodeList<HTMLElement> | undefined {
    if (this.localName !== "form") {
      return undefined;
    }
    const selector = "button, fieldset, input, object, output, select, textarea";
    const descendants = [...this.querySelectorAll(selector)];
    const external = this.id
      ? [...this._document.querySelectorAll("[form]")]
          .filter((element) => element.getAttribute("form") === this.id)
      : [];
    return new NativeNodeList(
      this._document,
      [...descendants, ...external]
        .filter((element): element is HTMLElement => element instanceof HTMLElement)
        .filter((element) => element.form === this)
        .map((element) => element._nativeId)
    );
  }

  get control(): HTMLElement | null {
    if (this.localName !== "label") {
      return null;
    }
    if (this.htmlFor) {
      const control = this._document.getElementById(this.htmlFor);
      return control instanceof HTMLElement ? control : null;
    }
    return [...this.querySelectorAll("button, input, meter, output, progress, select, textarea")]
      .filter(isLabelableElement)[0] ?? null;
  }

  get labels(): NativeNodeList<HTMLElement> | undefined {
    if (!isLabelableElement(this)) {
      return undefined;
    }
    const labels = [...this._document.querySelectorAll("label")].filter(
      (label): label is HTMLElement => label instanceof HTMLElement && label.control === this
    );
    return new NativeNodeList(
      this._document,
      labels.map((label) => label._nativeId)
    );
  }

  get validity(): ValidityState | undefined {
    if (!hasValidityState(this)) {
      return undefined;
    }
    return new ValidityState({
      customError: (htmlElementState.get(this)?.customValidityMessage ?? "") !== "",
      rangeOverflow: this.#isRangeOverflow(),
      rangeUnderflow: this.#isRangeUnderflow(),
      tooLong: this.#isTooLong(),
      tooShort: this.#isTooShort(),
      typeMismatch: this.#isTypeMismatch(),
      valueMissing: this.#isValueMissing()
    });
  }

  get validationMessage(): string {
    return htmlElementState.get(this)?.customValidityMessage ?? "";
  }

  get willValidate(): boolean | undefined {
    if (this.localName !== "input" && this.localName !== "select") {
      return undefined;
    }
    if (isDisabledFormElement(this) || this.readOnly) {
      return false;
    }
    return !(this.localName === "input" && this.type.toLowerCase() === "hidden");
  }

  setCustomValidity(message: string): void {
    getHTMLElementState(this).customValidityMessage = String(message);
  }

  checkValidity(): boolean {
    if (this.localName === "form") {
      return [...(this.elements ?? [])].every((element) => element.checkValidity());
    }
    if (!hasValidityState(this)) {
      return true;
    }
    if (
      isDisabledFormElement(this) ||
      this.readOnly ||
      (this.localName === "input" && this.type.toLowerCase() === "hidden")
    ) {
      return true;
    }
    return this.validity?.valid ?? true;
  }

  reportValidity(): boolean {
    return this.checkValidity();
  }

  click(): void {
    this.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  }

  submit(): void {
    this.requestSubmit();
  }

  requestSubmit(): void {
    if (this.localName !== "form") {
      return;
    }
    if (!this.checkValidity()) {
      return;
    }
    this.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true }));
  }

  reset(): void {
    if (this.localName !== "form") {
      return;
    }
    const event = new Event("reset", { bubbles: true, cancelable: true });
    if (!this.dispatchEvent(event)) {
      return;
    }
    for (const element of this.elements ?? []) {
      element.#resetFormValue();
    }
  }

  focus(): void {
    if (this._document.activeElement === this) {
      return;
    }
    const previous = this._document.activeElement;
    if (previous instanceof HTMLElement && previous !== this._document.body) {
      previous.#blurWithoutFocusCheck();
    }
    this._document._setActiveElement(this);
    this.dispatchEvent(new FocusEvent("focus"));
    this.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  }

  blur(): void {
    if (this._document.activeElement !== this) {
      return;
    }
    this.#blurWithoutFocusCheck();
  }

  #blurWithoutFocusCheck(): void {
    this._document._setActiveElement(null);
    this.dispatchEvent(new FocusEvent("blur"));
    this.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  }

  #toggleBooleanAttribute(name: string, value: boolean): void {
    if (value) {
      this.setAttribute(name, "");
    } else {
      this.removeAttribute(name);
    }
  }

  #resetFormValue(): void {
    if (this.localName === "input") {
      const state = getHTMLElementState(this);
      state.value = null;
      state.checked = null;
      return;
    }
    if (this.localName === "textarea") {
      getHTMLElementState(this).value = null;
      return;
    }
    if (this.localName === "select") {
      for (const option of this.options ?? []) {
        getHTMLElementState(option).selected = null;
      }
      const options = [...(this.options ?? [])];
      const selectedIndex = options.findIndex((option) => option.hasAttribute("selected"));
      this.selectedIndex = selectedIndex === -1 && options.length > 0 ? 0 : selectedIndex;
    }
  }

  #isValueMissing(): boolean {
    if (!["input", "select", "textarea"].includes(this.localName)) {
      return false;
    }
    if (!this.hasAttribute("required")) {
      return false;
    }
    if (this.localName === "input") {
      const type = this.type.toLowerCase();
      if (type === "checkbox" || type === "radio") {
        return !this.checked;
      }
    }
    return this.value === "";
  }

  #isTypeMismatch(): boolean {
    if (this.localName !== "input" || this.value === "") {
      return false;
    }
    if (this.type.toLowerCase() === "email") {
      return !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.value);
    }
    return false;
  }

  #isRangeUnderflow(): boolean {
    if (this.localName !== "input" || this.type.toLowerCase() !== "number" || this.value === "") {
      return false;
    }
    const min = Number.parseFloat(this.getAttribute("min") ?? "");
    return Number.isFinite(min) && Number.parseFloat(this.value) < min;
  }

  #isRangeOverflow(): boolean {
    if (this.localName !== "input" || this.type.toLowerCase() !== "number" || this.value === "") {
      return false;
    }
    const max = Number.parseFloat(this.getAttribute("max") ?? "");
    return Number.isFinite(max) && Number.parseFloat(this.value) > max;
  }

  #isTooShort(): boolean {
    if (!["input", "textarea"].includes(this.localName) || this.value === "") {
      return false;
    }
    const minLength = Number.parseInt(this.getAttribute("minlength") ?? "", 10);
    return Number.isFinite(minLength) && this.value.length < minLength;
  }

  #isTooLong(): boolean {
    if (!["input", "textarea"].includes(this.localName) || this.value === "") {
      return false;
    }
    const maxLength = Number.parseInt(this.getAttribute("maxlength") ?? "", 10);
    return Number.isFinite(maxLength) && this.value.length > maxLength;
  }
}

export class HTMLButtonElement extends HTMLElement {
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }
}

export class HTMLCanvasElement extends HTMLElement {
  get width(): number {
    return Number.parseInt(this.getAttribute("width") ?? "300", 10);
  }

  set width(value: number) {
    this.setAttribute("width", String(value));
  }

  get height(): number {
    return Number.parseInt(this.getAttribute("height") ?? "150", 10);
  }

  set height(value: number) {
    this.setAttribute("height", String(value));
  }

  getContext(_contextId: string, ..._arguments_: unknown[]): null {
    return null;
  }

  toDataURL(_type?: string, ..._arguments_: unknown[]): string {
    return "data:,";
  }
}

export class HTMLFormElement extends HTMLElement {}

export class HTMLHtmlElement extends HTMLElement {}

export class HTMLBodyElement extends HTMLElement {}

export class HTMLImageElement extends HTMLElement {
  get alt(): string {
    return this.getAttribute("alt") ?? "";
  }

  set alt(value: string) {
    this.setAttribute("alt", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, this.getAttribute("src") ?? "");
  }

  set src(value: string) {
    this.setAttribute("src", String(value));
  }

  get currentSrc(): string {
    return this.src;
  }

  get srcset(): string {
    return this.getAttribute("srcset") ?? "";
  }

  set srcset(value: string) {
    this.setAttribute("srcset", String(value));
  }

  get sizes(): string {
    return this.getAttribute("sizes") ?? "";
  }

  set sizes(value: string) {
    this.setAttribute("sizes", String(value));
  }

  get width(): number {
    return parseNonNegativeInteger(this.getAttribute("width"), 0);
  }

  set width(value: number) {
    this.setAttribute("width", String(Math.max(0, Number(value) || 0)));
  }

  get height(): number {
    return parseNonNegativeInteger(this.getAttribute("height"), 0);
  }

  set height(value: number) {
    this.setAttribute("height", String(Math.max(0, Number(value) || 0)));
  }

  get naturalWidth(): number {
    return 0;
  }

  get naturalHeight(): number {
    return 0;
  }

  get complete(): boolean {
    return false;
  }

  get loading(): string {
    return this.getAttribute("loading") ?? "auto";
  }

  set loading(value: string) {
    this.setAttribute("loading", String(value));
  }

  get decoding(): string {
    return this.getAttribute("decoding") ?? "auto";
  }

  set decoding(value: string) {
    this.setAttribute("decoding", String(value));
  }

  get crossOrigin(): string | null {
    return this.getAttribute("crossorigin");
  }

  set crossOrigin(value: string | null) {
    if (value === null) {
      this.removeAttribute("crossorigin");
      return;
    }
    this.setAttribute("crossorigin", String(value));
  }

  get referrerPolicy(): string {
    return this.getAttribute("referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    this.setAttribute("referrerpolicy", String(value));
  }
}

function createImageConstructor(
  document: Document
): new (width?: number, height?: number) => HTMLImageElement {
  const ImageConstructor = function Image(width?: number, height?: number): HTMLImageElement {
    const element = document.createElement("img") as HTMLImageElement;
    Object.setPrototypeOf(element, ImageConstructor.prototype);
    if (width !== undefined) {
      element.width = width;
    }
    if (height !== undefined) {
      element.height = height;
    }
    return element;
  } as unknown as new (width?: number, height?: number) => HTMLImageElement;

  Object.setPrototypeOf(ImageConstructor.prototype, HTMLImageElement.prototype);
  Object.defineProperty(ImageConstructor.prototype, "constructor", {
    configurable: true,
    value: ImageConstructor,
    writable: true
  });
  return ImageConstructor;
}

export class HTMLLinkElement extends HTMLElement {
  #disabled: boolean | undefined;

  get href(): string {
    return resolveElementUrl(this, this.getAttribute("href") ?? "");
  }

  set href(value: string) {
    this.setAttribute("href", String(value));
  }

  get rel(): string {
    return this.getAttribute("rel") ?? "";
  }

  set rel(value: string) {
    this.setAttribute("rel", String(value));
  }

  get as(): string {
    return this.getAttribute("as") ?? "";
  }

  set as(value: string) {
    this.setAttribute("as", String(value));
  }

  get type(): string {
    return this.getAttribute("type") ?? "";
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }

  get media(): string {
    return this.getAttribute("media") ?? "";
  }

  set media(value: string) {
    this.setAttribute("media", String(value));
  }

  get crossOrigin(): string {
    return this.getAttribute("crossorigin") ?? "";
  }

  set crossOrigin(value: string) {
    this.setAttribute("crossorigin", String(value));
  }

  get referrerPolicy(): string {
    return this.getAttribute("referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    this.setAttribute("referrerpolicy", String(value));
  }

  get disabled(): boolean | undefined {
    return this.#disabled;
  }

  set disabled(value: boolean) {
    this.#disabled = Boolean(value);
  }

  get sheet(): CSSStyleSheet | null {
    return null;
  }
}

export class HTMLScriptElement extends HTMLElement {
  get src(): string {
    return resolveElementUrl(this, this.getAttribute("src") ?? "");
  }

  set src(value: string) {
    this.setAttribute("src", String(value));
  }

  get type(): string {
    return this.getAttribute("type") ?? "";
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }

  get charset(): string {
    return this.getAttribute("charset") ?? "";
  }

  set charset(value: string) {
    this.setAttribute("charset", String(value));
  }

  get lang(): string {
    return this.getAttribute("lang") ?? "";
  }

  set lang(value: string) {
    this.setAttribute("lang", String(value));
  }

  get async(): boolean {
    return this.hasAttribute("async");
  }

  set async(value: boolean) {
    toggleBooleanAttribute(this, "async", value);
  }

  get defer(): boolean {
    return this.hasAttribute("defer");
  }

  set defer(value: boolean) {
    toggleBooleanAttribute(this, "defer", value);
  }

  get noModule(): boolean {
    return this.hasAttribute("nomodule");
  }

  set noModule(value: boolean) {
    toggleBooleanAttribute(this, "nomodule", value);
  }

  get crossOrigin(): string {
    return this.getAttribute("crossorigin") ?? "";
  }

  set crossOrigin(value: string) {
    this.setAttribute("crossorigin", String(value));
  }

  get integrity(): string {
    return this.getAttribute("integrity") ?? "";
  }

  set integrity(value: string) {
    this.setAttribute("integrity", String(value));
  }

  get referrerPolicy(): string {
    return this.getAttribute("referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    this.setAttribute("referrerpolicy", String(value));
  }

  get text(): string {
    return this.textContent;
  }

  set text(value: string) {
    this.textContent = String(value);
  }
}

export class HTMLTableElement extends HTMLElement {
  get caption(): HTMLElement | null {
    return this.#directChild("caption");
  }

  get tHead(): HTMLTableSectionElement | null {
    return this.#directChild("thead") as HTMLTableSectionElement | null;
  }

  get tFoot(): HTMLTableSectionElement | null {
    return this.#directChild("tfoot") as HTMLTableSectionElement | null;
  }

  get tBodies(): NativeNodeList<HTMLTableSectionElement> {
    return collectionFromElements(
      this._document,
      [...this.children].filter(
        (element): element is HTMLTableSectionElement =>
          element instanceof HTMLTableSectionElement && element.localName === "tbody"
      )
    );
  }

  get rows(): NativeNodeList<HTMLTableRowElement> {
    return collectionFromElements(
      this._document,
      [...this.querySelectorAll("tr")].filter(
        (element): element is HTMLTableRowElement => element instanceof HTMLTableRowElement
      )
    );
  }

  createTHead(): HTMLTableSectionElement {
    return this.tHead ?? this.appendChild(this._document.createElement("thead") as HTMLTableSectionElement);
  }

  deleteTHead(): void {
    this.tHead?.remove();
  }

  createTFoot(): HTMLTableSectionElement {
    return this.tFoot ?? this.appendChild(this._document.createElement("tfoot") as HTMLTableSectionElement);
  }

  deleteTFoot(): void {
    this.tFoot?.remove();
  }

  createTBody(): HTMLTableSectionElement {
    return this.appendChild(this._document.createElement("tbody") as HTMLTableSectionElement);
  }

  insertRow(index = -1): HTMLTableRowElement {
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, true);
    const row = this._document.createElement("tr") as HTMLTableRowElement;
    if (normalizedIndex === rows.length) {
      const bodies = [...this.tBodies];
      const container = bodies[bodies.length - 1] ?? this.createTBody();
      container.appendChild(row);
      return row;
    }
    rows[normalizedIndex].parentNode?.insertBefore(row, rows[normalizedIndex]);
    return row;
  }

  deleteRow(index: number): void {
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, false);
    rows[normalizedIndex]?.remove();
  }

  #directChild(localName: string): HTMLElement | null {
    return (
      [...this.children].find(
        (element): element is HTMLElement =>
          element instanceof HTMLElement && element.localName === localName
      ) ?? null
    );
  }
}

export class HTMLTableSectionElement extends HTMLElement {
  get rows(): NativeNodeList<HTMLTableRowElement> {
    return collectionFromElements(
      this._document,
      [...this.children].filter(
        (element): element is HTMLTableRowElement => element instanceof HTMLTableRowElement
      )
    );
  }

  insertRow(index = -1): HTMLTableRowElement {
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, true);
    const row = this._document.createElement("tr") as HTMLTableRowElement;
    if (normalizedIndex === rows.length) {
      this.appendChild(row);
      return row;
    }
    this.insertBefore(row, rows[normalizedIndex]);
    return row;
  }

  deleteRow(index: number): void {
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, false);
    rows[normalizedIndex]?.remove();
  }
}

export class HTMLTableRowElement extends HTMLElement {
  get cells(): NativeNodeList<HTMLTableCellElement> {
    return collectionFromElements(
      this._document,
      [...this.children].filter(
        (element): element is HTMLTableCellElement => element instanceof HTMLTableCellElement
      )
    );
  }

  get rowIndex(): number {
    const table = this.closest("table") as HTMLTableElement | null;
    return table ? [...table.rows].indexOf(this) : -1;
  }

  get sectionRowIndex(): number {
    const parent = this.parentElement;
    if (parent instanceof HTMLTableSectionElement) {
      return [...parent.rows].indexOf(this);
    }
    return -1;
  }

  insertCell(index = -1): HTMLTableCellElement {
    const cells = [...this.cells];
    const normalizedIndex = normalizeTableIndex(index, cells.length, true);
    const cell = this._document.createElement("td") as HTMLTableCellElement;
    if (normalizedIndex === cells.length) {
      this.appendChild(cell);
      return cell;
    }
    this.insertBefore(cell, cells[normalizedIndex]);
    return cell;
  }

  deleteCell(index: number): void {
    const cells = [...this.cells];
    const normalizedIndex = normalizeTableIndex(index, cells.length, false);
    cells[normalizedIndex]?.remove();
  }
}

export class HTMLTableCellElement extends HTMLElement {
  get cellIndex(): number {
    const parent = this.parentElement;
    if (parent instanceof HTMLTableRowElement) {
      return [...parent.cells].indexOf(this);
    }
    return -1;
  }

  get colSpan(): number {
    return parseNonNegativeInteger(this.getAttribute("colspan"), 1) || 1;
  }

  set colSpan(value: number) {
    this.setAttribute("colspan", String(Math.max(1, Number(value) || 1)));
  }

  get rowSpan(): number {
    return parseNonNegativeInteger(this.getAttribute("rowspan"), 1) || 1;
  }

  set rowSpan(value: number) {
    this.setAttribute("rowspan", String(Math.max(1, Number(value) || 1)));
  }
}

function collectionFromElements<T extends Element>(
  document: Document,
  elements: readonly T[]
): NativeNodeList<T> {
  return new NativeNodeList(
    document,
    elements.map((element) => element._nativeId)
  );
}

function normalizeTableIndex(index: number, length: number, allowAppend: boolean): number {
  const normalizedIndex = Number(index);
  if (!Number.isInteger(normalizedIndex)) {
    throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
  }
  if (normalizedIndex === -1) {
    return allowAppend ? length : length - 1;
  }
  if (normalizedIndex < 0 || normalizedIndex > length || (!allowAppend && normalizedIndex === length)) {
    throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
  }
  return normalizedIndex;
}

function customElementDefinitionFor(element: Element): CustomElementDefinition | undefined {
  return element.ownerDocument?.defaultView.customElements._definitionFor(element.localName);
}

function notifyCustomElementReparented(
  node: Node,
  oldParent: Node | null,
  wasConnected: boolean
): void {
  const movedBetweenParents = oldParent !== null && oldParent !== node.parentNode;
  const isConnected = node.isConnected;
  if (wasConnected && (movedBetweenParents || !isConnected)) {
    notifyCustomElementDisconnected(node);
  }
  if (isConnected && (!wasConnected || movedBetweenParents)) {
    notifyCustomElementConnected(node);
  }
}

function notifyCustomElementConnected(node: Node): void {
  if (node instanceof Element) {
    const callback = (node as { connectedCallback?: () => void }).connectedCallback;
    if (customElementDefinitionFor(node) && typeof callback === "function") {
      callback.call(node);
    }
  }
  for (const child of node.childNodes) {
    notifyCustomElementConnected(child);
  }
}

function notifyCustomElementDisconnected(node: Node): void {
  if (node instanceof Element) {
    const callback = (node as { disconnectedCallback?: () => void }).disconnectedCallback;
    if (customElementDefinitionFor(node) && typeof callback === "function") {
      callback.call(node);
    }
  }
  for (const child of node.childNodes) {
    notifyCustomElementDisconnected(child);
  }
}

function notifyCustomElementAttributeChanged(
  element: Element,
  name: string,
  oldValue: string | null,
  newValue: string | null
): void {
  const definition = customElementDefinitionFor(element);
  if (!definition?.observedAttributes.includes(name)) {
    return;
  }
  const callback = (
    element as {
      attributeChangedCallback?: (
        name: string,
        oldValue: string | null,
        newValue: string | null
      ) => void;
    }
  ).attributeChangedCallback;
  if (typeof callback === "function") {
    callback.call(element, name, oldValue, newValue);
  }
}

export class HTMLTemplateElement extends HTMLElement {
  readonly #content: DocumentFragment;

  constructor(document: Document, id: NodeId, nodeName: string) {
    super(document, id, nodeName);
    const contentId = document._native.templateContent(id);
    this.#content =
      contentId == null
        ? document.createDocumentFragment()
        : (document._wrap(contentId, "#document-fragment") as DocumentFragment);
  }

  get content(): DocumentFragment {
    return this.#content;
  }

  get firstChild(): Node | null {
    return this.#content.firstChild;
  }

  get lastChild(): Node | null {
    return this.#content.lastChild;
  }

  get innerHTML(): string {
    return this.#content.innerHTML;
  }

  set innerHTML(html: string) {
    this.#content.innerHTML = html;
  }

  appendChild<T extends Node>(child: T): T {
    return this.#content.appendChild(child);
  }

  append(...nodes: NodeInput[]): void {
    this.#content.append(...nodes);
  }

  prepend(...nodes: NodeInput[]): void {
    this.#content.prepend(...nodes);
  }

  insertBefore<T extends Node>(child: T, referenceNode: Node | null): T {
    return this.#content.insertBefore(child, referenceNode);
  }

  removeChild<T extends Node>(child: T): T {
    return this.#content.removeChild(child);
  }

  replaceChild<T extends Node>(newChild: Node, oldChild: T): T {
    return this.#content.replaceChild(newChild, oldChild);
  }

  replaceChildren(...nodes: NodeInput[]): void {
    this.#content.replaceChildren(...nodes);
  }
}

export class HTMLInputElement extends HTMLElement {
  get accept(): string {
    return this.getAttribute("accept") ?? "";
  }

  set accept(value: string) {
    this.setAttribute("accept", String(value));
  }

  get files(): readonly unknown[] {
    return [];
  }

  get value(): string {
    return super.value;
  }

  set value(value: string) {
    super.value = value;
  }

  get checked(): boolean {
    return super.checked;
  }

  set checked(value: boolean) {
    super.checked = value;
  }

  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get multiple(): boolean {
    return super.multiple;
  }

  set multiple(value: boolean) {
    super.multiple = value;
  }

  get required(): boolean {
    return this.hasAttribute("required");
  }

  set required(value: boolean) {
    toggleBooleanAttribute(this, "required", value);
  }
}

export class HTMLOptionElement extends HTMLElement {
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }
}

export class HTMLSelectElement extends HTMLElement {
  get value(): string {
    return super.value;
  }

  set value(value: string) {
    super.value = value;
  }

  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get required(): boolean {
    return this.hasAttribute("required");
  }

  set required(value: boolean) {
    toggleBooleanAttribute(this, "required", value);
  }
}

export class HTMLStyleElement extends HTMLElement {
  #sheet: CSSStyleSheet | null = null;
  #sheetText = "";

  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get media(): string {
    return this.getAttribute("media") ?? "";
  }

  set media(value: string) {
    this.setAttribute("media", String(value));
  }

  get type(): string {
    return this.getAttribute("type") ?? "";
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }

  get sheet(): CSSStyleSheet | null {
    if (!this.isConnected) {
      return null;
    }
    this.#sheet ??= new CSSStyleSheet();
    const text = this.textContent;
    if (text !== this.#sheetText) {
      this.#sheet.replaceSync(text);
      this.#sheetText = text;
    }
    return this.#sheet;
  }
}

export class HTMLTextAreaElement extends HTMLElement {
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get required(): boolean {
    return this.hasAttribute("required");
  }

  set required(value: boolean) {
    toggleBooleanAttribute(this, "required", value);
  }
}

function toggleBooleanAttribute(element: Element, name: string, value: boolean): void {
  if (value) {
    element.setAttribute(name, "");
  } else {
    element.removeAttribute(name);
  }
}

function isValidNumberValue(value: string): boolean {
  return value.trim() !== "" && Number.isFinite(Number(value));
}

function isLabelableElement(element: Element): element is HTMLElement {
  if (!(element instanceof HTMLElement)) {
    return false;
  }
  if (element.localName === "input" && element.type.toLowerCase() === "hidden") {
    return false;
  }
  return ["button", "meter", "output", "progress", "select", "textarea", "input"].includes(
    element.localName
  );
}

function isDisabledFormElement(element: HTMLElement): boolean {
  return element.hasAttribute("disabled");
}

function hasValidityState(element: Element): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    ["button", "input", "select", "textarea"].includes(element.localName)
  );
}

function isFormAssociatedElement(element: Element): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    ["button", "fieldset", "input", "object", "output", "select", "textarea"].includes(
      element.localName
    )
  );
}

function formDataEntryFor(element: HTMLElement): [string, string] | null {
  if (!["input", "select", "textarea"].includes(element.localName)) {
    return null;
  }
  if (isDisabledFormElement(element) || !element.name) {
    return null;
  }

  if (element.localName === "input") {
    const type = element.type.toLowerCase();
    if (["button", "file", "image", "reset", "submit"].includes(type)) {
      return null;
    }
    if ((type === "checkbox" || type === "radio") && !element.checked) {
      return null;
    }
    if ((type === "checkbox" || type === "radio") && !element.hasAttribute("value")) {
      return [element.name, "on"];
    }
  }

  return [element.name, element.value];
}

export interface EventInit {
  bubbles?: boolean;
  cancelable?: boolean;
  composed?: boolean;
}

export interface PopStateEventInit extends EventInit {
  state?: unknown;
}

export interface UIEventInit extends EventInit {
  detail?: number;
  view?: Window | null;
}

export interface EventModifierInit extends UIEventInit {
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
}

export interface MouseEventInit extends EventModifierInit {
  button?: number;
  buttons?: number;
  clientX?: number;
  clientY?: number;
  screenX?: number;
  screenY?: number;
}

export interface PointerEventInit extends MouseEventInit {
  height?: number;
  isPrimary?: boolean;
  pointerId?: number;
  pointerType?: string;
  pressure?: number;
  tangentialPressure?: number;
  tiltX?: number;
  tiltY?: number;
  twist?: number;
  width?: number;
}

export interface KeyboardEventInit extends EventModifierInit {
  code?: string;
  isComposing?: boolean;
  key?: string;
  keyCode?: number;
  location?: number;
  repeat?: boolean;
  which?: number;
}

export interface InputEventInit extends UIEventInit {
  data?: string | null;
  dataTransfer?: unknown | null;
  inputType?: string;
  isComposing?: boolean;
}

export interface FocusEventInit extends UIEventInit {
  relatedTarget?: EventTarget | null;
}

export interface SubmitEventInit extends EventInit {
  submitter?: HTMLElement | null;
}

export interface ClipboardEventInit extends EventInit {
  clipboardData?: DataTransfer | null;
}

export interface TouchInit {
  clientX?: number;
  clientY?: number;
  force?: number;
  identifier: number;
  pageX?: number;
  pageY?: number;
  radiusX?: number;
  radiusY?: number;
  rotationAngle?: number;
  screenX?: number;
  screenY?: number;
  target: EventTarget;
}

export interface TouchEventInit extends EventModifierInit {
  changedTouches?: readonly Touch[];
  targetTouches?: readonly Touch[];
  touches?: readonly Touch[];
}

export interface ShadowRootInit {
  delegatesFocus?: boolean;
  mode: "open" | "closed";
}

export interface ScrollIntoViewOptions {
  behavior?: "auto" | "instant" | "smooth";
  block?: "start" | "center" | "end" | "nearest";
  inline?: "start" | "center" | "end" | "nearest";
}

function activeDocument(): Document {
  const candidate = (globalThis as { document?: unknown }).document;
  return candidate instanceof Document ? candidate : new Window().document;
}

export class Text extends Node {
  constructor(document: Document, id: NodeId, nodeName?: string | null);
  constructor(data?: string);
  constructor(documentOrData: Document | string = "", id?: NodeId, nodeName: string | null = "#text") {
    if (documentOrData instanceof Document && id !== undefined) {
      super(documentOrData, id, nodeName);
      return;
    }
    const document = activeDocument();
    super(document, document._native.createTextNode(String(documentOrData ?? "")), "#text");
  }

  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    this.nodeValue = value;
  }
}

export class Comment extends Node {
  constructor(document: Document, id: NodeId, nodeName?: string | null);
  constructor(data?: string);
  constructor(
    documentOrData: Document | string = "",
    id?: NodeId,
    nodeName: string | null = "#comment"
  ) {
    if (documentOrData instanceof Document && id !== undefined) {
      super(documentOrData, id, nodeName);
      return;
    }
    const document = activeDocument();
    super(document, document._native.createComment(String(documentOrData ?? "")), "#comment");
  }

  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    this.nodeValue = value;
  }
}

export class DocumentType extends Node {
  constructor(document: Document, id: NodeId, nodeName: string | null = null) {
    super(document, id, nodeName);
  }

  get name(): string {
    return this._document._native.documentTypeName(this._id);
  }

  get publicId(): string {
    return this._document._native.documentTypePublicId(this._id);
  }

  get systemId(): string {
    return this._document._native.documentTypeSystemId(this._id);
  }

  get nodeType(): number {
    return Node.DOCUMENT_TYPE_NODE;
  }

  get nodeValue(): null {
    return null;
  }

  set nodeValue(_value: string | null) {}

  get textContent(): string {
    return "";
  }

  set textContent(_value: string) {}

  get outerHTML(): string {
    return this._document._native.serializeNode(this._id);
  }
}

export class DocumentFragment extends Node {
  constructor(document?: Document, id?: NodeId, nodeName: string | null = "#document-fragment") {
    if (document instanceof Document && id !== undefined) {
      super(document, id, nodeName);
      return;
    }
    const active = activeDocument();
    super(active, active._native.createDocumentFragment(), "#document-fragment");
  }

  get children(): NativeNodeList<Element> {
    return new NativeNodeList(this._document, this._document._native.elementChildren(this._id));
  }

  get childElementCount(): number {
    return this._document._native.childElementCount(this._id);
  }

  get firstElementChild(): Element | null {
    const id = this._document._native.firstElementChild(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get lastElementChild(): Element | null {
    const id = this._document._native.lastElementChild(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get innerHTML(): string {
    return this._document._native.serializeChildren(this._id);
  }

  set innerHTML(html: string) {
    if (!hasMutationObservers()) {
      this._document._native.setInnerHtml(this._id, html);
      this._document._bumpMutationVersion();
      return;
    }
    while (this.firstChild) {
      this.removeChild(this.firstChild);
    }
    this.appendChild(fragmentFromHtml(this._document, html));
  }

  querySelector(selector: string): Element | null {
    const id = this._document._querySelector(this._id, selector);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    return new NativeNodeList(this._document, this._document._querySelectorAll(this._id, selector));
  }

  getElementById(id: string): Element | null {
    const nativeId = this._document._native.elementById(this._id, String(id));
    return nativeId == null ? null : (this._document._wrap(nativeId) as Element);
  }
}

export class ShadowRoot extends DocumentFragment {
  readonly delegatesFocus = false;
  readonly host: Element;
  readonly mode: "open" | "closed";

  constructor(document: Document, id: NodeId, host: Element, mode: "open" | "closed") {
    super(document, id, "#document-fragment");
    this.host = host;
    this.mode = mode;
  }
}

export class TreeWalker {
  currentNode: Node;
  readonly root: Node;
  readonly whatToShow: number;
  readonly filter: NodeFilterCallback | null;
  readonly #document: Document;
  readonly #nodeIds: readonly NodeId[];
  #index = 0;

  constructor(
    root: Node,
    whatToShow: number = NodeFilter.SHOW_ALL,
    filter: NodeFilterCallback | null = null
  ) {
    this.root = root;
    this.currentNode = root;
    this.whatToShow = whatToShow;
    this.filter = filter;
    const order = nativeDocumentOrder(root);
    this.#document = order.document;
    this.#nodeIds = order.ids;
  }

  nextNode(): Node | null {
    for (let index = this.#index + 1; index < this.#nodeIds.length; index++) {
      const node = this.#document._wrap(this.#nodeIds[index]);
      if (this.#accepts(node)) {
        this.#index = index;
        this.currentNode = node;
        return node;
      }
    }
    return null;
  }

  previousNode(): Node | null {
    for (let index = this.#index - 1; index >= 0; index--) {
      const node = this.#document._wrap(this.#nodeIds[index]);
      if (this.#accepts(node)) {
        this.#index = index;
        this.currentNode = node;
        return node;
      }
    }
    return null;
  }

  #accepts(node: Node): boolean {
    if (!(this.whatToShow & nodeFilterMaskFor(node))) {
      return false;
    }
    if (!this.filter) {
      return true;
    }
    const result =
      typeof this.filter === "function"
        ? this.filter(node)
        : this.filter.acceptNode(node);
    return result === NodeFilter.FILTER_ACCEPT;
  }
}

export class NodeIterator {
  readonly root: Node;
  readonly whatToShow: number;
  readonly filter: NodeFilterCallback | null;
  readonly #document: Document;
  readonly #nodeIds: readonly NodeId[];
  #index = -1;

  constructor(
    root: Node,
    whatToShow: number = NodeFilter.SHOW_ALL,
    filter: NodeFilterCallback | null = null
  ) {
    this.root = root;
    this.whatToShow = whatToShow;
    this.filter = filter;
    const order = nativeDocumentOrder(root);
    this.#document = order.document;
    this.#nodeIds = order.ids;
  }

  nextNode(): Node | null {
    for (let index = this.#index + 1; index < this.#nodeIds.length; index++) {
      const node = this.#document._wrap(this.#nodeIds[index]);
      if (this.#accepts(node)) {
        this.#index = index;
        return node;
      }
    }
    return null;
  }

  previousNode(): Node | null {
    for (let index = this.#index - 1; index >= 0; index--) {
      const node = this.#document._wrap(this.#nodeIds[index]);
      if (this.#accepts(node)) {
        this.#index = index;
        return node;
      }
    }
    return null;
  }

  detach(): void {}

  #accepts(node: Node): boolean {
    if (!(this.whatToShow & nodeFilterMaskFor(node))) {
      return false;
    }
    if (!this.filter) {
      return true;
    }
    const result =
      typeof this.filter === "function"
        ? this.filter(node)
        : this.filter.acceptNode(node);
    return result === NodeFilter.FILTER_ACCEPT;
  }
}

function nodeFilterMaskFor(node: Node): number {
  switch (node.nodeType) {
    case Node.ELEMENT_NODE:
      return NodeFilter.SHOW_ELEMENT;
    case Node.TEXT_NODE:
      return NodeFilter.SHOW_TEXT;
    case Node.COMMENT_NODE:
      return NodeFilter.SHOW_COMMENT;
    case Node.DOCUMENT_NODE:
      return NodeFilter.SHOW_DOCUMENT;
    case Node.DOCUMENT_TYPE_NODE:
      return NodeFilter.SHOW_DOCUMENT_TYPE;
    case Node.DOCUMENT_FRAGMENT_NODE:
      return NodeFilter.SHOW_DOCUMENT_FRAGMENT;
    default:
      return 0;
  }
}

export class NativeNodeList<T extends Node = Node> {
  readonly #document: Document;
  readonly #ids: readonly NodeId[];

  constructor(document: Document, ids: readonly NodeId[]) {
    this.#document = document;
    this.#ids = ids;
    return new Proxy(this, {
      get(target, property): unknown {
        if (typeof property === "string" && isNodeListIndex(property, target.length)) {
          return target.item(Number(property));
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
      getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
        if (typeof property === "string" && isNodeListIndex(property, target.length)) {
          return {
            configurable: true,
            enumerable: true,
            value: target.item(Number(property))
          };
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      has(target, property): boolean {
        return (
          (typeof property === "string" && isNodeListIndex(property, target.length)) ||
          Reflect.has(target, property)
        );
      },
      ownKeys(target): ArrayLike<string | symbol> {
        return [
          ...Array.from({ length: target.length }, (_value, index) => String(index)),
          ...Reflect.ownKeys(target)
        ];
      }
    });
  }

  get length(): number {
    return this.#ids.length;
  }

  item(index: number): T | null {
    const id = this.#ids[index];
    return id == null ? null : (this.#document._wrap(id) as T);
  }

  forEach(callback: (value: T, index: number, list: NativeNodeList<T>) => void): void {
    for (let index = 0; index < this.length; index++) {
      const value = this.item(index);
      if (value) {
        callback(value, index, this);
      }
    }
  }

  [Symbol.iterator](): Iterator<T> {
    let index = 0;
    return {
      next: (): IteratorResult<T> => {
        const value = this.item(index++);
        return value == null ? { done: true, value: undefined } : { done: false, value };
      }
    };
  }
}

function isNodeListIndex(property: string, length: number): boolean {
  if (!/^(0|[1-9]\d*)$/.test(property)) {
    return false;
  }
  const index = Number(property);
  return Number.isSafeInteger(index) && index >= 0 && index < length;
}
