import { createRequire } from "node:module";
import type { NativeDocument as NativeDocumentBinding } from "@native-dom/native-core";
import { createDataset, DOMTokenList, type DOMStringMap } from "./attributes.js";
import {
  CSS,
  CSSMediaRule,
  CSSRule,
  CSSStyleDeclaration,
  CSSStyleRule,
  CSSStyleSheet
} from "./css.js";
import {
  CustomElementRegistry,
  type CustomElementConstructor,
  type CustomElementDefinition
} from "./custom-elements.js";
import { DOMException } from "./errors.js";
import {
  ClipboardEvent,
  CustomEvent,
  Event,
  EventTarget,
  FocusEvent,
  InputEvent,
  KeyboardEvent,
  MediaQueryList,
  MediaQueryListEvent,
  MouseEvent,
  PointerEvent,
  PopStateEvent,
  SubmitEvent,
  Touch,
  TouchEvent,
  UIEvent
} from "./events.js";
import {
  DOMPoint,
  DOMPointReadOnly,
  DOMRect,
  DOMRectReadOnly,
  ValidityState,
  type DOMPointInit,
  type DOMRectInit
} from "./geometry.js";
import { History } from "./history.js";
import { IntersectionObserver, IntersectionObserverEntry, ResizeObserver } from "./observers.js";
import {
  getRuntimeStats,
  prepareNativeDocument,
  recordNativeCall,
  recordOperation,
  recordWrapperCreated,
  resetRuntimeStats,
  runtimeStats,
  setRuntimeStatsEnabled,
  type RuntimeStatsSnapshot
} from "./stats.js";
import {
  DataTransfer,
  DataTransferItemList,
  FileList,
  Location,
  Navigator,
  Screen,
  ScreenOrientation,
  Storage,
  URL
} from "./platform.js";
import {
  SVGAngle,
  SVGAnimatedAngle,
  SVGAnimatedBoolean,
  SVGAnimatedEnumeration,
  SVGAnimatedInteger,
  SVGAnimatedLength,
  SVGAnimatedLengthList,
  SVGAnimatedNumber,
  SVGAnimatedNumberList,
  SVGAnimatedPreserveAspectRatio,
  SVGAnimatedRect,
  SVGAnimatedString,
  SVGAnimatedTransformList,
  SVGLength,
  SVGMatrix,
  SVGNumber,
  SVGPoint,
  SVGPointList,
  SVGPreserveAspectRatio,
  SVGPreserveAspectRatioAlignEnum,
  SVGPreserveAspectRatioMeetOrSliceEnum,
  SVGRect,
  SVGStringList,
  SVGTransform,
  SVGTransformList,
  installSVGElementAccessors
} from "./svg.js";

export {
  ClipboardEvent,
  CSS,
  CSSMediaRule,
  CSSRule,
  CSSStyleDeclaration,
  CSSStyleRule,
  CSSStyleSheet,
  CustomEvent,
  CustomElementRegistry,
  DataTransfer,
  DataTransferItemList,
  DOMException,
  DOMTokenList,
  DOMPoint,
  DOMPointReadOnly,
  DOMRect,
  DOMRectReadOnly,
  Event,
  EventTarget,
  FileList,
  FocusEvent,
  getRuntimeStats,
  History,
  InputEvent,
  IntersectionObserver,
  IntersectionObserverEntry,
  KeyboardEvent,
  Location,
  MediaQueryList,
  MediaQueryListEvent,
  MouseEvent,
  Navigator,
  PointerEvent,
  PopStateEvent,
  resetRuntimeStats,
  ResizeObserver,
  Screen,
  ScreenOrientation,
  setRuntimeStatsEnabled,
  Storage,
  SVGAngle,
  SVGAnimatedAngle,
  SVGAnimatedBoolean,
  SVGAnimatedEnumeration,
  SVGAnimatedInteger,
  SVGAnimatedLength,
  SVGAnimatedLengthList,
  SVGAnimatedNumber,
  SVGAnimatedNumberList,
  SVGAnimatedPreserveAspectRatio,
  SVGAnimatedRect,
  SVGAnimatedString,
  SVGAnimatedTransformList,
  SVGLength,
  SVGMatrix,
  SVGNumber,
  SVGPoint,
  SVGPointList,
  SVGPreserveAspectRatio,
  SVGPreserveAspectRatioAlignEnum,
  SVGPreserveAspectRatioMeetOrSliceEnum,
  SVGRect,
  SVGStringList,
  SVGTransform,
  SVGTransformList,
  SubmitEvent,
  Touch,
  TouchEvent,
  UIEvent,
  ValidityState,
  URL,
  type CustomElementConstructor,
  type CustomElementDefinition,
  type DOMPointInit,
  type DOMRectInit,
  type DOMStringMap,
  type RuntimeStatsSnapshot
};

export type {
  AddEventListenerOptions,
  ClipboardEventInit,
  CustomEventInit,
  EventInit,
  EventListenerCallback,
  EventListenerOptions,
  EventModifierInit,
  FocusEventInit,
  InputEventInit,
  KeyboardEventInit,
  MouseEventInit,
  PointerEventInit,
  PopStateEventInit,
  SubmitEventInit,
  TouchEventInit,
  TouchInit,
  UIEventInit
} from "./events.js";
export type {
  IntersectionObserverCallback,
  IntersectionObserverInit,
  ResizeObserverCallback,
  ResizeObserverEntry
} from "./observers.js";

const require = createRequire(import.meta.url);
const nativeCore = require("@native-dom/native-core") as typeof import("@native-dom/native-core");
const { parseHtmlDocumentNative } = nativeCore;
const hostSetTimeout = globalThis.setTimeout.bind(globalThis);
const hostClearTimeout = globalThis.clearTimeout.bind(globalThis);
const hostSetInterval = globalThis.setInterval.bind(globalThis);
const hostClearInterval = globalThis.clearInterval.bind(globalThis);
const hostQueueMicrotask = globalThis.queueMicrotask.bind(globalThis);

export type NodeId = number;
type NodeInput = Node | string;
type NodeFilterCallback = ((node: Node) => number) | { acceptNode(node: Node): number };
type TimerHandle = ReturnType<typeof globalThis.setTimeout>;
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/";
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
const ILLEGAL_CONSTRUCTOR_SYMBOL = Symbol.for("illegalConstructor");
const ID_SYMBOL = Symbol.for("id");
const KIND_SYMBOL = Symbol.for("kind");
const LABEL_SYMBOL = Symbol.for("label");
const LANGUAGE_SYMBOL = Symbol.for("language");
const TRACK_SYMBOL = Symbol.for("track");
const CAPABILITIES_SYMBOL = Symbol.for("capabilities");
const SETTINGS_SYMBOL = Symbol.for("settings");

interface PendingElementInit {
  attributes: Map<string, string | null>;
  hasTextContent: boolean;
  textContent: string;
}

const pendingElementInits = new WeakMap<object, PendingElementInit>();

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
    if (
      this.startContainer !== this.endContainer ||
      this.startContainer.nodeType === Node.TEXT_NODE
    ) {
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

function normalizeSelectorInput(selector: unknown): string {
  if (typeof selector === "symbol") {
    throw new TypeError("Cannot convert a Symbol value to a string");
  }
  return String(selector);
}

export interface WindowOptions {
  console?: typeof globalThis.console;
  height?: number;
  innerHeight?: number;
  innerWidth?: number;
  settings?: {
    [key: string]: unknown;
    device?: {
      mediaType?: string;
      prefersColorScheme?: string;
    };
    navigator?: {
      userAgent?: string;
    };
    viewport?: {
      height?: number;
      width?: number;
    };
  };
  url?: string;
  width?: number;
}

interface NormalizedWindowOptions {
  console: typeof globalThis.console;
  height: number;
  html: string;
  navigatorUserAgent?: string;
  settings?: WindowOptions["settings"];
  url: string;
  width: number;
}

export interface HappyDOMDetachedWindowAPI {
  close(): void;
  setURL(url: string): void;
  waitUntilComplete(): Promise<void>;
  settings: Record<string, unknown>;
  virtualConsolePrinter: {
    readAsString(): string;
    _write(value: unknown): void;
    _clear(): void;
  };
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
  readonly opener: Window | null = null;
  readonly location: Location;
  readonly history: History;
  readonly happyDOM: HappyDOMDetachedWindowAPI;
  readonly Image: new (width?: number, height?: number) => HTMLImageElement;
  readonly Audio: new (src?: string) => HTMLAudioElement;
  readonly console: typeof globalThis.console;
  readonly navigator: Navigator;
  readonly screen: Screen;
  readonly localStorage = new Storage();
  readonly sessionStorage = new Storage();
  readonly URL = URL;
  readonly URLSearchParams = globalThis.URLSearchParams;
  readonly Blob = globalThis.Blob;
  readonly File = globalThis.File;
  readonly Headers = globalThis.Headers;
  readonly Request: typeof globalThis.Request;
  readonly Response = globalThis.Response;
  readonly AbortController = globalThis.AbortController;
  readonly fetch = globalThis.fetch.bind(globalThis);
  readonly customElements = new CustomElementRegistry();
  readonly innerWidth: number;
  readonly innerHeight: number;
  readonly outerWidth: number;
  readonly outerHeight: number;
  readonly queueMicrotask = hostQueueMicrotask;
  readonly devicePixelRatio = 1;
  readonly Attr = Attr;
  readonly FormData = FormData;
  readonly Storage = Storage;
  readonly Node = Node;
  readonly Element = Element;
  readonly HTMLElement = HTMLElement;
  readonly HTMLUnknownElement = HTMLUnknownElement;
  readonly HTMLHtmlElement = HTMLHtmlElement;
  readonly HTMLBodyElement = HTMLBodyElement;
  readonly HTMLDataListElement = HTMLDataListElement;
  readonly HTMLDetailsElement = HTMLElement;
  readonly HTMLDialogElement = HTMLDialogElement;
  readonly HTMLDivElement = HTMLElement;
  readonly SVGElement = SVGElement;
  readonly SVGStyleElement = SVGStyleElement;
  readonly SVGScriptElement = SVGScriptElement;
  readonly SVGComponentTransferFunctionElement = SVGElement;
  readonly SVGAngle = SVGAngle;
  readonly SVGAnimatedAngle = SVGAnimatedAngle;
  readonly SVGAnimatedBoolean = SVGAnimatedBoolean;
  readonly SVGAnimatedEnumeration = SVGAnimatedEnumeration;
  readonly SVGAnimatedInteger = SVGAnimatedInteger;
  readonly SVGAnimatedLength = SVGAnimatedLength;
  readonly SVGAnimatedLengthList = SVGAnimatedLengthList;
  readonly SVGAnimatedNumber = SVGAnimatedNumber;
  readonly SVGAnimatedNumberList = SVGAnimatedNumberList;
  readonly SVGAnimatedPreserveAspectRatio = SVGAnimatedPreserveAspectRatio;
  readonly SVGAnimatedRect = SVGAnimatedRect;
  readonly SVGAnimatedString = SVGAnimatedString;
  readonly SVGAnimatedTransformList = SVGAnimatedTransformList;
  readonly SVGLength = SVGLength;
  readonly DOMMatrix = SVGMatrix;
  readonly DOMMatrixReadOnly = SVGMatrix;
  readonly SVGMatrix = SVGMatrix;
  readonly SVGNumber = SVGNumber;
  readonly SVGPoint = SVGPoint;
  readonly SVGPointList = SVGPointList;
  readonly SVGPreserveAspectRatio = SVGPreserveAspectRatio;
  readonly SVGRect = SVGRect;
  readonly SVGStringList = SVGStringList;
  readonly SVGTransform = SVGTransform;
  readonly SVGTransformList = SVGTransformList;
  readonly SVGUnitTypes = {
    SVG_UNIT_TYPE_UNKNOWN: 0,
    SVG_UNIT_TYPE_USERSPACEONUSE: 1,
    SVG_UNIT_TYPE_OBJECTBOUNDINGBOX: 2
  };
  readonly MathMLElement = MathMLElement;
  readonly DocumentFragment = DocumentFragment;
  readonly ShadowRoot = ShadowRoot;
  readonly HTMLAnchorElement = HTMLAnchorElement;
  readonly HTMLAreaElement = HTMLAreaElement;
  readonly HTMLBaseElement = HTMLBaseElement;
  readonly HTMLButtonElement = HTMLButtonElement;
  readonly HTMLCanvasElement = HTMLCanvasElement;
  readonly HTMLDataElement = HTMLDataElement;
  readonly HTMLDListElement = HTMLElement;
  readonly HTMLFormElement = HTMLFormElement;
  readonly HTMLEmbedElement = HTMLEmbedElement;
  readonly HTMLFieldSetElement = HTMLFieldSetElement;
  readonly HTMLIFrameElement = HTMLIFrameElement;
  readonly HTMLImageElement = HTMLImageElement;
  readonly HTMLMediaElement = HTMLMediaElement;
  readonly HTMLAudioElement = HTMLAudioElement;
  readonly HTMLVideoElement = HTMLVideoElement;
  readonly HTMLInputElement = HTMLInputElement;
  readonly HTMLLabelElement = HTMLElement;
  readonly HTMLLegendElement = HTMLLegendElement;
  readonly HTMLLIElement = HTMLLIElement;
  readonly HTMLLinkElement = HTMLLinkElement;
  readonly HTMLMapElement = HTMLMapElement;
  readonly HTMLMetaElement = HTMLMetaElement;
  readonly HTMLModElement = HTMLModElement;
  readonly HTMLMeterElement = HTMLMeterElement;
  readonly HTMLObjectElement = HTMLObjectElement;
  readonly HTMLOListElement = HTMLOListElement;
  readonly HTMLOptGroupElement = HTMLOptGroupElement;
  readonly HTMLOptionElement = HTMLOptionElement;
  readonly HTMLOutputElement = HTMLOutputElement;
  readonly HTMLProgressElement = HTMLProgressElement;
  readonly HTMLQuoteElement = HTMLQuoteElement;
  readonly HTMLScriptElement = HTMLScriptElement;
  readonly HTMLSelectElement = HTMLSelectElement;
  readonly HTMLSlotElement = HTMLSlotElement;
  readonly HTMLSourceElement = HTMLSourceElement;
  readonly HTMLStyleElement = HTMLStyleElement;
  readonly HTMLSpanElement = HTMLElement;
  readonly HTMLTableCaptionElement = HTMLTableCaptionElement;
  readonly HTMLTableCellElement = HTMLTableCellElement;
  readonly HTMLTableColElement = HTMLTableColElement;
  readonly HTMLTableElement = HTMLTableElement;
  readonly HTMLTableRowElement = HTMLTableRowElement;
  readonly HTMLTableSectionElement = HTMLTableSectionElement;
  readonly HTMLTemplateElement = HTMLTemplateElement;
  readonly HTMLTextAreaElement = HTMLTextAreaElement;
  readonly HTMLTimeElement = HTMLTimeElement;
  readonly HTMLTitleElement = HTMLTitleElement;
  readonly HTMLTrackElement = HTMLTrackElement;
  readonly HTMLCollection = NativeNodeList;
  readonly NodeList = NativeNodeList;
  readonly Document = Document;
  readonly Text = Text;
  readonly Comment = Comment;
  readonly ProcessingInstruction = ProcessingInstruction;
  readonly DOMParser = DOMParser;
  readonly DocumentType = DocumentType;
  readonly DOMRect = DOMRect;
  readonly DOMRectReadOnly = DOMRectReadOnly;
  readonly DOMPoint = DOMPoint;
  readonly DOMPointReadOnly = DOMPointReadOnly;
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
  readonly MediaStream = MediaStream;
  readonly MediaStreamTrack = MediaStreamTrack;
  readonly CanvasCaptureMediaStreamTrack = CanvasCaptureMediaStreamTrack;
  readonly ImageBitmap = ImageBitmap;
  readonly OffscreenCanvas = OffscreenCanvas;
  readonly RemotePlayback = RemotePlayback;
  readonly TimeRanges = TimeRanges;
  readonly TextTrack = TextTrack;
  readonly TextTrackCue = TextTrackCue;
  readonly TextTrackCueList = TextTrackCueList;
  readonly TextTrackList = TextTrackList;
  readonly VTTCue = VTTCue;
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
  readonly DOMTokenList = DOMTokenList;
  readonly XMLSerializer = XMLSerializer;
  readonly CSSStyleDeclaration = CSSStyleDeclaration;
  readonly CSS = CSS;
  readonly CSSRule = CSSRule;
  readonly CSSStyleRule = CSSStyleRule;
  readonly CSSMediaRule = CSSMediaRule;
  readonly CSSStyleSheet = CSSStyleSheet;
  readonly CustomElementRegistry = CustomElementRegistry;

  constructor(html?: string, url?: string);
  constructor(options?: WindowOptions);
  constructor(htmlOrOptions: string | WindowOptions = "", url = "about:blank") {
    super();
    const options = normalizeWindowOptions(htmlOrOptions, url);
    this.console = options.console;
    this.innerWidth = options.width;
    this.innerHeight = options.height;
    this.outerWidth = options.width;
    this.outerHeight = options.height;
    this.navigator = new Navigator({ userAgent: options.navigatorUserAgent });
    this.screen = new Screen(options.width, options.height);
    this.location = new Location(options.url);
    this.history = new History(this.location, this);
    this.Request = createRequestConstructor(this.location);
    this.document = new Document(this, options.html);
    this.happyDOM = createHappyDOMApi(this, options);
    this.Image = createImageConstructor(this.document);
    this.Audio = createAudioConstructor(this.document);
    this.document._installWindowNamedPropertiesForSubtree(this.document);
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
    return new CSSStyleDeclaration("", null, () => computedStyleFor(element));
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
    disconnectMutationObserversForDocument(this.document);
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

function normalizeWindowOptions(
  htmlOrOptions: string | WindowOptions | undefined,
  url: string
): NormalizedWindowOptions {
  if (isWindowOptions(htmlOrOptions)) {
    const viewport = htmlOrOptions.settings?.viewport;
    const width = numberOption(
      htmlOrOptions.width ?? htmlOrOptions.innerWidth ?? viewport?.width,
      1024
    );
    const height = numberOption(
      htmlOrOptions.height ?? htmlOrOptions.innerHeight ?? viewport?.height,
      768
    );
    return {
      console: htmlOrOptions.console ?? globalThis.console,
      height,
      html: "",
      navigatorUserAgent: htmlOrOptions.settings?.navigator?.userAgent,
      settings: htmlOrOptions.settings,
      url: htmlOrOptions.url ?? url,
      width
    };
  }

  return {
    console: globalThis.console,
    height: 768,
    html: htmlOrOptions ?? "",
    settings: undefined,
    url,
    width: 1024
  };
}

function isWindowOptions(value: unknown): value is WindowOptions {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberOption(value: unknown, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function createHappyDOMApi(
  window: Window,
  options: NormalizedWindowOptions
): HappyDOMDetachedWindowAPI {
  const virtualConsoleMessages: string[] = [];
  return {
    close() {
      window.close();
    },
    setURL(url: string) {
      window.location.href = String(url);
    },
    waitUntilComplete() {
      return new Promise<void>((resolve) => {
        hostSetTimeout(resolve, 0);
      });
    },
    settings: normalizeHappyDOMSettings(window, options),
    virtualConsolePrinter: {
      readAsString() {
        return virtualConsoleMessages.join("\n");
      },
      _write(value: unknown) {
        virtualConsoleMessages.push(formatVirtualConsoleValue(value));
      },
      _clear() {
        virtualConsoleMessages.length = 0;
      }
    }
  };
}

function formatVirtualConsoleValue(value: unknown): string {
  if (value instanceof Error) {
    return value.stack ?? `${value.name}: ${value.message}`;
  }
  return String(value);
}

function normalizeHappyDOMSettings(
  window: Window,
  options: NormalizedWindowOptions
): Record<string, unknown> {
  const settings = options.settings ?? {};
  const device = isRecord(settings.device) ? settings.device : {};
  const navigator = isRecord(settings.navigator) ? settings.navigator : {};
  return {
    disableCSSFileLoading: false,
    disableErrorCapturing: false,
    disableIframePageLoading: false,
    disableJavaScriptEvaluation: false,
    disableJavaScriptFileLoading: false,
    enableFileSystemHttpRequests: false,
    enableJavaScriptEvaluation: false,
    errorCapture: "tryAndCatch",
    ...settings,
    device: {
      mediaType: "screen",
      prefersColorScheme: "light",
      ...device
    },
    navigator: {
      userAgent: window.navigator.userAgent,
      ...navigator
    },
    viewport: {
      height: options.height,
      width: options.width
    }
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function createRequestConstructor(location: Location): typeof globalThis.Request {
  const NativeDOMRequest = class extends globalThis.Request {
    constructor(
      input: ConstructorParameters<typeof globalThis.Request>[0],
      init?: ConstructorParameters<typeof globalThis.Request>[1]
    ) {
      super(resolveRequestInput(input, location.href), init);
    }
  };

  return NativeDOMRequest as typeof globalThis.Request;
}

function resolveRequestInput(
  input: ConstructorParameters<typeof globalThis.Request>[0],
  baseUrl: string
): ConstructorParameters<typeof globalThis.Request>[0] {
  if (typeof input !== "string") {
    return input;
  }

  try {
    return new globalThis.URL(input).href;
  } catch {
    // Resolve relative URLs below.
  }

  for (const base of [baseUrl, "http://localhost/"]) {
    try {
      return new globalThis.URL(input, base).href;
    } catch {
      // Keep trying fallbacks.
    }
  }

  return input;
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
  static readonly PROCESSING_INSTRUCTION_NODE = 7;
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
  declare readonly PROCESSING_INSTRUCTION_NODE: typeof Node.PROCESSING_INSTRUCTION_NODE;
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
  #childNodesList: NativeNodeList<Node> | null = null;
  #textContentCache = "";
  #textContentCacheVersion = -1;

  constructor(document: Document, id: NodeId, nodeName: string | null = null) {
    super();
    if (arguments.length === 0) {
      const window = (this as unknown as Record<symbol, unknown>)[Symbol.for("window")];
      if (!(window instanceof Window)) {
        throw new TypeError("Illegal constructor");
      }
      document = window.document;
      id = document.createDocumentFragment()._nativeId;
      nodeName = "";
    }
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
    const nextValue = value == null ? "" : String(value);
    if (!hasMutationObservers()) {
      this._document._native.setNodeValue(this._id, nextValue);
      if (this.nodeType === 3 || this.nodeType === 8) {
        this._document._bumpMutationVersion();
      }
      return;
    }

    const oldValue = this.nodeValue;
    this._document._native.setNodeValue(this._id, nextValue);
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
    const pendingInit = pendingElementInits.get(this);
    if (pendingInit?.hasTextContent) {
      return pendingInit.textContent;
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
    const nextValue = String(value);
    if (this.nodeType === 3 || this.nodeType === 8) {
      if (!hasActiveMutationObservers) {
        this._document._native.setNodeValue(this._id, nextValue);
        this._document._bumpMutationVersion();
        return;
      }

      const oldValue = this.nodeValue;
      this._document._native.setNodeValue(this._id, nextValue);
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
      if (nextValue !== "") {
        this.appendChild(this._document.createTextNode(nextValue));
      }
      return;
    }

    if (canDeferElementInit(this)) {
      setPendingElementTextContent(this as unknown as Element, nextValue);
      this._document._bumpMutationVersion();
      this.#textContentCache = nextValue;
      this.#textContentCacheVersion = this._document._mutationVersion();
      return;
    }

    flushPendingElementInit(this);
    this._document._native.setTextContent(this._id, nextValue);
    this._document._bumpMutationVersion();
  }

  get ownerDocument(): Document | null {
    return this._document;
  }

  get baseURI(): string {
    return this._document.baseURI;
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
    flushPendingElementInit(this);
    const id = this._document._native.firstChild(this._id);
    return id == null ? null : this._document._wrap(id);
  }

  get lastChild(): Node | null {
    flushPendingElementInit(this);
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
    flushPendingElementInit(this);
    this.#childNodesList ??= new NativeNodeList(
      this._document,
      () => {
        flushPendingElementInit(this);
        return this._document._native.childNodes(this._id);
      },
      undefined,
      { namedItemMode: "none" }
    );
    return this.#childNodesList;
  }

  hasChildNodes(): boolean {
    const pendingInit = pendingElementInits.get(this);
    if (pendingInit?.hasTextContent) {
      return pendingInit.textContent !== "";
    }
    return this.firstChild !== null;
  }

  appendChild<T extends Node>(child: T): T {
    if (runtimeStats.enabled) {
      recordOperation("appendChild");
    }
    if (child.contains(this)) {
      throw new DOMException(
        "Failed to execute 'appendChild' on 'Node': The new node is a parent of the node to insert to.",
        "DOMException"
      );
    }
    flushPendingElementInit(this);
    child = this.#adoptForMutation(child);
    const slotSnapshot = slotChangeSnapshotForHost(this, child);
    const hasObservers = hasActiveMutationObservers;
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (child instanceof DocumentFragment) {
      if (!hasObservers && !hasCustomElements) {
        if (this.isConnected) {
          this._document._installWindowNamedPropertiesForSubtree(child);
        }
        if (this._document._native.appendDocumentFragment(this._id, child._nativeId)) {
          this._document._bumpMutationVersion();
        }
        notifySlotChanges(slotSnapshot);
        return child;
      }
      while (child.firstChild) {
        this.appendChild(child.firstChild);
      }
      return child;
    }
    if (!hasObservers && !hasCustomElements) {
      if (!appendPendingElementInit(this, child)) {
        flushPendingElementInit(child);
        this._document._native.appendChild(this._id, child._nativeId);
      }
      this._document._bumpMutationVersion();
      this.#installWindowNamedPropertiesForInsertedNode(child);
      notifySlotChanges(slotSnapshot);
      notifyConnectedSlotChanges(child);
      queueCustomElementUpgradesInSubtree(child);
      return child;
    }
    flushPendingElementInit(child);
    const oldParent = hasCustomElements ? child.parentNode : null;
    const wasConnected = hasCustomElements && child.isConnected;
    this._document._native.appendChild(this._id, child._nativeId);
    this._document._bumpMutationVersion();
    this.#installWindowNamedPropertiesForInsertedNode(child);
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
    notifySlotChanges(slotSnapshot);
    notifyConnectedSlotChanges(child);
    queueCustomElementUpgradesInSubtree(child);
    return child;
  }

  append(...nodes: NodeInput[]): void {
    flushPendingElementInit(this);
    if (!hasActiveMutationObservers && !this._document._hasCustomElementDefinitions()) {
      const children = this.#toMutationNodes(nodes);
      if (children && children.length > 0) {
        for (const child of children) {
          flushPendingElementInit(child);
        }
        if (
          this._document._native.appendChildren(
            this._id,
            children.map((node) => node._nativeId)
          )
        ) {
          this._document._bumpMutationVersion();
          for (const child of children) {
            this.#installWindowNamedPropertiesForInsertedNode(child);
          }
        }
        return;
      }
    }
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
    if (arguments.length < 2) {
      throw new TypeError(
        "Failed to execute 'insertBefore' on 'Node': 2 arguments required, but only 1 present."
      );
    }
    if (child.contains(this)) {
      throw new DOMException(
        "Failed to execute 'insertBefore' on 'Node': The new node is a parent of the node to insert to.",
        "DOMException"
      );
    }
    flushPendingElementInit(this);
    child = this.#adoptForMutation(child);
    if (referenceNode) {
      this.#assertSameDocument(referenceNode);
      if (referenceNode.parentNode !== this) {
        throw new DOMException(
          "Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.",
          "DOMException"
        );
      }
    }
    const hasObservers = hasActiveMutationObservers;
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (child instanceof DocumentFragment) {
      if (!hasObservers && !hasCustomElements) {
        if (this.isConnected) {
          this._document._installWindowNamedPropertiesForSubtree(child);
        }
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
    flushPendingElementInit(child);
    if (!hasObservers && !hasCustomElements) {
      this._document._native.insertBefore(
        this._id,
        child._nativeId,
        referenceNode?._nativeId ?? null
      );
      this._document._bumpMutationVersion();
      this.#installWindowNamedPropertiesForInsertedNode(child);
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
    this.#installWindowNamedPropertiesForInsertedNode(child);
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
    flushPendingElementInit(this);
    flushPendingElementInit(child);
    this.#assertSameDocument(child);
    const slotSnapshot = slotChangeSnapshotForHost(this, child);
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    const wasConnected = hasCustomElements && child.isConnected;
    const hasObservers = hasMutationObservers();
    if (!hasObservers) {
      this._document._native.removeChild(this._id, child._nativeId);
      this._document._bumpMutationVersion();
      if (hasCustomElements && wasConnected) {
        notifyCustomElementDisconnected(child);
      }
      cancelCustomElementUpgradesInSubtree(child);
      notifySlotChanges(slotSnapshot);
      return child;
    }

    const previousSibling = child.previousSibling;
    const nextSibling = child.nextSibling;
    this._document._native.removeChild(this._id, child._nativeId);
    this._document._bumpMutationVersion();
    if (hasCustomElements && wasConnected) {
      notifyCustomElementDisconnected(child);
    }
    cancelCustomElementUpgradesInSubtree(child);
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
    notifySlotChanges(slotSnapshot);
    return child;
  }

  replaceChild<T extends Node>(newChild: Node, oldChild: T): T {
    if (runtimeStats.enabled) {
      recordOperation("replaceChild");
    }
    flushPendingElementInit(this);
    flushPendingElementInit(oldChild);
    newChild = this.#adoptForMutation(newChild);
    this.#assertSameDocument(oldChild);
    if (newChild === oldChild) {
      return oldChild;
    }
    flushPendingElementInit(newChild);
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
      this.#installWindowNamedPropertiesForInsertedNode(newChild);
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
    flushPendingElementInit(this);
    const hasObservers = hasMutationObservers();
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (!hasObservers && !hasCustomElements) {
      const children = this.#toMutationNodes(nodes);
      if (children) {
        for (const child of children) {
          flushPendingElementInit(child);
        }
        if (
          this._document._native.replaceChildren(
            this._id,
            children.map((node) => node._nativeId)
          )
        ) {
          this._document._bumpMutationVersion();
          for (const child of children) {
            this.#installWindowNamedPropertiesForInsertedNode(child);
          }
        }
        return;
      }
    }
    if (hasObservers) {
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
    flushPendingElementInit(this);
    const clone = this._document._wrap(this._document._native.cloneNode(this._id, deep));
    copyCloneState(this, clone, Boolean(deep));
    return clone;
  }

  contains(other: Node | null): boolean {
    if (!other || other._document !== this._document) {
      return false;
    }
    return this._document._native.contains(this._id, other._nativeId);
  }

  getRootNode(options: { composed?: boolean } = {}): Node {
    let current: Node = this;
    while (current.parentNode) {
      current = current.parentNode;
    }
    if (options.composed && current instanceof ShadowRoot && current.host.isConnected) {
      return current.host.getRootNode(options);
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
    if (!targetDocument || node._document === targetDocument) {
      return node;
    }
    const adopted = importNodeIntoDocument(targetDocument, node, true);
    adoptWrapperIdentity(targetDocument, node, adopted);
    return node;
  }

  #toNode(node: NodeInput): Node {
    return typeof node === "string" ? this._document.createTextNode(node) : node;
  }

  #toMutationNodes(nodes: NodeInput[]): Node[] | null {
    const children: Node[] = [];
    for (const node of nodes) {
      const child = this.#adoptForMutation(this.#toNode(node));
      if (child instanceof DocumentFragment) {
        return null;
      }
      children.push(child);
    }
    return children;
  }

  #installWindowNamedPropertiesForInsertedNode(node: Node): void {
    if (this.isConnected) {
      this._document._installWindowNamedPropertiesForSubtree(node);
    }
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

function nativeDocumentOrder(
  root: Node,
  whatToShow: number = NodeFilter.SHOW_ALL
): { document: Document; ids: readonly NodeId[] } {
  const document = root.ownerDocument;
  if (!document) {
    throw new Error("Node has no owner document");
  }
  return {
    document,
    ids:
      whatToShow === NodeFilter.SHOW_ALL
        ? document._native.documentOrderIds(root._nativeId)
        : document._native.documentOrderIdsByFilter(root._nativeId, whatToShow >>> 0)
  };
}

function pendingElementInitFor(element: Element): PendingElementInit {
  let init = pendingElementInits.get(element);
  if (!init) {
    init = {
      attributes: new Map(),
      hasTextContent: false,
      textContent: ""
    };
    pendingElementInits.set(element, init);
  }
  return init;
}

function canDeferElementInit(node: Node): boolean {
  const document = node.ownerDocument;
  return (
    node instanceof Element &&
    document !== null &&
    !hasActiveMutationObservers &&
    !document._hasCustomElementDefinitions() &&
    document._native.parentNode(node._nativeId) === null
  );
}

function setPendingElementTextContent(element: Element, value: string): void {
  const init = pendingElementInitFor(element);
  init.hasTextContent = true;
  init.textContent = value;
}

function setPendingElementAttribute(element: Element, name: string, value: string | null): void {
  pendingElementInitFor(element).attributes.set(name, value);
}

function pendingElementAttribute(element: Element, name: string): string | null | undefined {
  const init = pendingElementInits.get(element);
  return init?.attributes.has(name) ? (init.attributes.get(name) ?? null) : undefined;
}

function appendPendingElementInit(parent: Node, child: Node): boolean {
  if (!(child instanceof Element)) {
    return false;
  }
  const init = pendingElementInits.get(child);
  if (!init) {
    return false;
  }

  const attributeNames: string[] = [];
  const attributeValues: string[] = [];
  for (const [name, value] of init.attributes) {
    if (value === null) {
      return false;
    }
    attributeNames.push(name);
    attributeValues.push(value);
  }

  const textContent = init.hasTextContent ? init.textContent : undefined;
  const document = parent.ownerDocument;
  if (!document) {
    return false;
  }
  document._native.appendChildWithElementInit(
    parent._nativeId,
    child._nativeId,
    attributeNames,
    attributeValues,
    textContent
  );
  pendingElementInits.delete(child);
  return true;
}

function flushPendingElementInit(node: Node): void {
  if (!(node instanceof Element)) {
    return;
  }
  const init = pendingElementInits.get(node);
  if (!init) {
    return;
  }
  const document = node.ownerDocument;
  if (!document) {
    return;
  }

  for (const [name, value] of init.attributes) {
    if (value === null) {
      document._native.removeAttribute(node._nativeId, name);
    } else {
      document._native.setAttribute(node._nativeId, name, value);
    }
  }
  if (init.hasTextContent) {
    document._native.setTextContent(node._nativeId, init.textContent);
  }
  pendingElementInits.delete(node);
  document._bumpMutationVersion();
}

const attrLocalNameSymbol = Symbol.for("localName");
const attrNameSymbol = Symbol.for("name");
const attrNamespaceURISymbol = Symbol.for("namespaceURI");
const attrOwnerElementSymbol = Symbol.for("ownerElement");
const attrOwnerDocumentSymbol = Symbol.for("ownerDocument");
const attrPrefixSymbol = Symbol.for("prefix");
const attrSpecifiedSymbol = Symbol.for("specified");
const attrValueSymbol = Symbol.for("value");
const elementNamespaceURISymbol = Symbol.for("namespaceURI");
const elementShadowRootSymbol = Symbol.for("shadowRoot");
const elementTagNameSymbol = Symbol.for("tagName");

export class Attr {
  [attrLocalNameSymbol]: string;
  [attrNameSymbol]: string;
  [attrNamespaceURISymbol]: string | null;
  [attrOwnerElementSymbol]: Element | null = null;
  [attrOwnerDocumentSymbol]: Document | null;
  [attrPrefixSymbol]: string | null;
  [attrSpecifiedSymbol] = true;
  [attrValueSymbol]: string | null;

  constructor(
    name: string,
    namespaceURI: string | null = null,
    value: string | null = null,
    ownerDocument: Document | null = null
  ) {
    const { localName, prefix } =
      namespaceURI === null
        ? { localName: String(name), prefix: null }
        : parseQualifiedAttributeName(name);
    this[attrLocalNameSymbol] = localName;
    this[attrNameSymbol] = String(name);
    this[attrNamespaceURISymbol] = namespaceURI;
    this[attrOwnerDocumentSymbol] = ownerDocument;
    this[attrPrefixSymbol] = prefix;
    this[attrValueSymbol] = value === null ? null : String(value);
  }

  get [Symbol.toStringTag](): string {
    return "Attr";
  }

  get nodeType(): number {
    return 2;
  }

  get nodeName(): string {
    return this.name;
  }

  get namespaceURI(): string | null {
    return this[attrNamespaceURISymbol];
  }

  get name(): string {
    return this[attrNameSymbol];
  }

  get localName(): string {
    return this[attrLocalNameSymbol];
  }

  get prefix(): string | null {
    return this[attrPrefixSymbol];
  }

  get value(): string | null {
    const owner = this.ownerElement;
    if (!owner) {
      return this[attrValueSymbol];
    }
    return owner.getAttributeNS(this.namespaceURI, this.localName) ?? this[attrValueSymbol];
  }

  set value(value: string) {
    this[attrValueSymbol] = String(value);
    const owner = this.ownerElement;
    if (owner) {
      owner.setAttributeNS(this.namespaceURI, this.name, this[attrValueSymbol]);
    }
  }

  get nodeValue(): string | null {
    return this.value;
  }

  set nodeValue(value: string) {
    this.value = String(value);
  }

  get textContent(): string | null {
    return this.value;
  }

  set textContent(value: string) {
    this.value = String(value);
  }

  get specified(): boolean {
    return this[attrSpecifiedSymbol];
  }

  get ownerElement(): Element | null {
    return this[attrOwnerElementSymbol];
  }

  get ownerDocument(): Document | null {
    return this.ownerElement?.ownerDocument ?? this[attrOwnerDocumentSymbol];
  }

  cloneNode(): Attr {
    const clone = new Attr(this.name, this.namespaceURI, this.value, this.ownerDocument);
    clone[attrLocalNameSymbol] = this.localName;
    clone[attrPrefixSymbol] = this.prefix;
    clone[attrSpecifiedSymbol] = this.specified;
    return clone;
  }
}

function parseQualifiedAttributeName(name: string): { localName: string; prefix: string | null } {
  const stringName = String(name);
  const colonIndex = stringName.indexOf(":");
  if (colonIndex === -1) {
    return { localName: stringName, prefix: null };
  }
  return {
    localName: stringName.slice(colonIndex + 1),
    prefix: stringName.slice(0, colonIndex)
  };
}

export class NamedNodeMap extends Array<Attr> {
  static get [Symbol.species](): ArrayConstructor {
    return Array;
  }

  readonly #ownerElement: Element | null;

  constructor(attributes: Iterable<Attr> = [], ownerElement: Element | null = null) {
    super();
    this.#ownerElement = ownerElement;
    for (const attribute of attributes) {
      this.push(attribute);
      this.#defineNamedProperty(attribute);
    }
    return new Proxy(this, {
      get(target, property, receiver) {
        if (
          typeof property === "string" &&
          !(property in target) &&
          !/^(?:0|[1-9]\d*)$/.test(property)
        ) {
          return target.getNamedItem(property) ?? undefined;
        }
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
      has(target, property) {
        return (
          (typeof property === "string" && target.getNamedItem(property) !== null) ||
          Reflect.has(target, property)
        );
      }
    });
  }

  get [Symbol.toStringTag](): string {
    return "NamedNodeMap";
  }

  toString(): string {
    return "[object NamedNodeMap]";
  }

  item(index: number): Attr | null {
    return this[index] ?? null;
  }

  getNamedItem(name: string): Attr | null {
    const normalizedName = this.#normalizeName(String(name));
    return this.find((attribute) => attribute.name === normalizedName) ?? null;
  }

  getNamedItemNS(namespaceURI: string | null, localName: string): Attr | null {
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    const normalizedName =
      normalizedNamespace === null ? this.#normalizeName(String(localName)) : String(localName);
    return (
      this.find(
        (attribute) =>
          attribute.localName === normalizedName && attribute.namespaceURI === normalizedNamespace
      ) ?? null
    );
  }

  setNamedItem(attribute: Attr): Attr | null {
    return this.#setNamedItem(attribute);
  }

  setNamedItemNS(attribute: Attr): Attr | null {
    return this.#setNamedItem(attribute);
  }

  removeNamedItem(name: string): Attr {
    const attribute = this.getNamedItem(name);
    if (!attribute || !this.#ownerElement) {
      throw new DOMException(
        `Failed to execute 'removeNamedItem' on 'NamedNodeMap': No item with name '${String(
          name
        )}' was found.`,
        "NotFoundError"
      );
    }
    this.#ownerElement.removeAttributeNode(attribute);
    return attribute;
  }

  removeNamedItemNS(namespaceURI: string | null, localName: string): Attr {
    const attribute = this.getNamedItemNS(namespaceURI, localName);
    if (!attribute || !this.#ownerElement) {
      throw new DOMException(
        `Failed to execute 'removeNamedItemNS' on 'NamedNodeMap': No item with namespace '${String(
          namespaceURI
        )}' and local name '${String(localName)}' was found.`,
        "NotFoundError"
      );
    }
    this.#ownerElement.removeAttributeNode(attribute);
    return attribute;
  }

  #setNamedItem(attribute: Attr): Attr | null {
    if (!this.#ownerElement) {
      return null;
    }
    return this.#ownerElement.setAttributeNode(attribute);
  }

  #normalizeName(name: string): string {
    return this.#ownerElement?.namespaceURI === HTML_NAMESPACE ? name.toLowerCase() : name;
  }

  #defineNamedProperty(attribute: Attr): void {
    if (this.getNamedItem(attribute.name) !== attribute) {
      return;
    }
    if (attribute.name in this) {
      return;
    }
    Object.defineProperty(this, attribute.name, {
      configurable: true,
      enumerable: false,
      get: () => this.getNamedItem(attribute.name)
    });
  }
}

const elementAttributeNodes = new WeakMap<Element, Map<string, Attr>>();
const suppressedAttributeNodeSync = new WeakSet<Element>();

function normalizeAttributeNamespace(namespaceURI: string | null): string | null {
  if (namespaceURI === null || namespaceURI === undefined || namespaceURI === "") {
    return null;
  }
  return String(namespaceURI);
}

function inferredAttributeNamespace(name: string): string | null {
  if (name === "xmlns" || name.startsWith("xmlns:")) {
    return XMLNS_NAMESPACE;
  }
  if (name.startsWith("xml:")) {
    return XML_NAMESPACE;
  }
  if (name.startsWith("xlink:")) {
    return XLINK_NAMESPACE;
  }
  return null;
}

function attributeNodeKey(namespaceURI: string | null, localName: string): string {
  return `${namespaceURI ?? ""}\u0000${localName}`;
}

function storedAttributeNodesFor(element: Element): Map<string, Attr> {
  let attributes = elementAttributeNodes.get(element);
  if (!attributes) {
    attributes = new Map();
    elementAttributeNodes.set(element, attributes);
  }
  return attributes;
}

function detachStoredAttributeNode(
  element: Element,
  namespaceURI: string | null,
  localName: string
): void {
  const attributes = elementAttributeNodes.get(element);
  const attribute = attributes?.get(attributeNodeKey(namespaceURI, localName));
  if (attribute) {
    attribute[attrOwnerElementSymbol] = null;
    attributes?.delete(attributeNodeKey(namespaceURI, localName));
  }
}

function detachStoredAttributeNodesByName(element: Element, name: string): void {
  const attributes = elementAttributeNodes.get(element);
  if (!attributes) {
    return;
  }
  for (const [key, attribute] of attributes) {
    if (attribute.name === name) {
      attribute[attrOwnerElementSymbol] = null;
      attributes.delete(key);
    }
  }
}

function storedAttributeNode(
  element: Element,
  namespaceURI: string | null,
  localName: string
): Attr | null {
  return elementAttributeNodes.get(element)?.get(attributeNodeKey(namespaceURI, localName)) ?? null;
}

function storedAttributeNodeByName(element: Element, name: string): Attr | null {
  const attributes = elementAttributeNodes.get(element);
  if (!attributes) {
    return null;
  }
  for (const attribute of attributes.values()) {
    if (attribute.name === name) {
      return attribute;
    }
  }
  return null;
}

function setStoredAttributeNode(
  element: Element,
  name: string,
  namespaceURI: string | null,
  value: string
): Attr {
  const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
  const { localName, prefix } =
    normalizedNamespace === null
      ? { localName: name, prefix: null }
      : parseQualifiedAttributeName(name);
  const key = attributeNodeKey(normalizedNamespace, localName);
  const attributes = storedAttributeNodesFor(element);
  let attribute = attributes.get(key);
  if (!attribute) {
    attribute = new Attr(name, normalizedNamespace, value, element.ownerDocument);
    attributes.set(key, attribute);
  }
  attribute[attrNameSymbol] = name;
  attribute[attrLocalNameSymbol] = localName;
  attribute[attrNamespaceURISymbol] = normalizedNamespace;
  attribute[attrPrefixSymbol] = prefix;
  attribute[attrValueSymbol] = value;
  attribute[attrOwnerElementSymbol] = element;
  return attribute;
}

function attrForElement(
  element: Element,
  name: string,
  namespaceURI: string | null = null
): Attr | null {
  const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
  if (normalizedNamespace === null) {
    const storedByName = storedAttributeNodeByName(element, name);
    if (storedByName) {
      return storedByName;
    }
  }
  const value = element.getAttributeNS(normalizedNamespace, name);
  if (value === null) {
    return null;
  }
  const { localName } =
    normalizedNamespace === null ? { localName: name } : parseQualifiedAttributeName(name);
  const key = attributeNodeKey(normalizedNamespace, localName);
  const stored = storedAttributeNodesFor(element).get(key);
  if (stored) {
    stored[attrValueSymbol] = value;
    stored[attrOwnerElementSymbol] = element;
    return stored;
  }
  const attribute = new Attr(name, normalizedNamespace, value, element.ownerDocument);
  attribute[attrOwnerElementSymbol] = element;
  storedAttributeNodesFor(element).set(key, attribute);
  return attribute;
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
  readonly attributeNamespace: string | null;
  readonly oldValue: string | null;
  readonly previousSibling: Node | null;
  readonly nextSibling: Node | null;

  constructor(init: {
    type: MutationRecordType;
    target: Node;
    addedNodes: readonly Node[];
    removedNodes: readonly Node[];
    attributeName: string | null;
    attributeNamespace?: string | null;
    oldValue: string | null;
    previousSibling?: Node | null;
    nextSibling?: Node | null;
  }) {
    this.type = init.type;
    this.target = init.target;
    this.addedNodes = init.addedNodes;
    this.removedNodes = init.removedNodes;
    this.attributeName = init.attributeName;
    this.attributeNamespace = init.attributeNamespace ?? null;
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

  _disconnectIfObservingDocument(document: Document): void {
    for (const target of this.#observed.keys()) {
      if (target === document || target.ownerDocument === document) {
        this.disconnect();
        return;
      }
    }
  }
}

function disconnectMutationObserversForDocument(document: Document): void {
  for (const observer of mutationObservers) {
    observer._disconnectIfObservingDocument(document);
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
      options.attributes ??
      (options.attributeOldValue || options.attributeFilter ? true : undefined),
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
  readonly expired: boolean;
}

let customElementConstruction: {
  readonly document: Document;
  readonly id: NodeId;
  readonly nodeName: string;
} | null = null;

function parseDocumentCookie(cookieText: string, currentUrl: string): CookieEntry | null {
  const [pair, ...attributes] = cookieText.split(";");
  const trimmedPair = pair?.trim() ?? "";
  if (!trimmedPair) {
    return null;
  }
  let current: globalThis.URL;
  try {
    current = new globalThis.URL(currentUrl);
  } catch {
    current = new globalThis.URL("http://localhost/");
  }
  let expires: Date | null = null;
  for (const attribute of attributes) {
    const [rawName, ...rawValue] = attribute.split("=");
    const name = rawName.trim().toLowerCase();
    const value = rawValue.join("=").trim();
    if (name === "domain") {
      const domain = value.replace(/^\./, "").toLowerCase();
      const hostname = current.hostname.toLowerCase();
      if (!domain || (hostname !== domain && !hostname.endsWith(`.${domain}`))) {
        return null;
      }
    } else if (name === "path") {
      const path = value.startsWith("/") ? value : `/${value}`;
      if (!current.pathname.startsWith(path)) {
        return null;
      }
    } else if (name === "expires") {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) {
        expires = date;
      }
    }
  }
  const equalsIndex = trimmedPair.indexOf("=");
  if (equalsIndex === -1) {
    return {
      expired: expires !== null && expires <= new Date(),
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
    expired: expires !== null && expires <= new Date(),
    hasValue: true,
    name,
    value: trimmedPair.slice(equalsIndex + 1).trim()
  };
}

function cookieKey(cookie: CookieEntry): string {
  return `${cookie.name}\u0000${cookie.hasValue ? "value" : "flag"}`;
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
  #localNames = new Map<NodeId, string>();
  #cookies = new Map<string, CookieEntry>();
  #queryAllCache = new Map<string, { readonly version: number; readonly ids: readonly NodeId[] }>();
  #lastQueryAllRootId: NodeId | null = null;
  #lastQueryAllSelector = "";
  #lastQueryAllVersion = -1;
  #lastQueryAllIds: readonly NodeId[] = [];
  #queryOneCache = new Map<string, { readonly version: number; readonly id: NodeId | null }>();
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
  #matchesCache = new Map<string, { readonly version: number; readonly result: boolean }>();
  #lastMatchesId: NodeId | null = null;
  #lastMatchesSelector = "";
  #lastMatchesVersion = -1;
  #lastMatchesResult = false;
  #closestCache = new Map<string, { readonly version: number; readonly id: NodeId | null }>();
  #lastClosestId: NodeId | null = null;
  #lastClosestSelector = "";
  #lastClosestVersion = -1;
  #lastClosestResult: NodeId | null = null;
  #customElementRegistryVersion = -1;
  #hasCustomElementDefinitions = false;
  #windowNamedProperties = new Set<string>();
  #hasWritten = false;
  #currentScript: HTMLScriptElement | null = null;
  #readyState: "interactive" | "complete" = "interactive";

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
    hostSetTimeout(() => {
      if (this.#readyState === "complete") {
        return;
      }
      this.#readyState = "complete";
      super.dispatchEvent(new Event("readystatechange"));
    }, 0);
  }

  get documentElement(): Element {
    return this._wrap(this.#documentElementId, "HTML") as Element;
  }

  get children(): NativeNodeList<Element> {
    return new NativeNodeList(this, [this.#documentElementId]);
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

  get domain(): string {
    try {
      return new globalThis.URL(this.URL).hostname;
    } catch {
      return "";
    }
  }

  get location(): Location {
    return this.defaultView.location;
  }

  get baseURI(): string {
    const base = this.querySelector("base[href]");
    if (base) {
      return resolveElementUrl(base, base.getAttribute("href") ?? "");
    }
    return this.location.href;
  }

  get characterSet(): string {
    return this.head.querySelector("meta[charset]")?.getAttribute("charset") ?? "UTF-8";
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

  get referrer(): string {
    return "";
  }

  get readyState(): string {
    return this.#readyState;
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
    const cookie = parseDocumentCookie(String(value), this.defaultView.location.href);
    if (!cookie) {
      return;
    }
    const key = cookieKey(cookie);
    this.#cookies.delete(key);
    if (!cookie.expired) {
      this.#cookies.set(key, cookie);
    }
  }

  get styleSheets(): readonly CSSStyleSheet[] {
    return [...this.querySelectorAll("style,link")]
      .map((element) =>
        element instanceof HTMLStyleElement || element instanceof HTMLLinkElement
          ? element.sheet
          : element instanceof SVGStyleElement
          ? element.sheet
          : null
      )
      .filter((sheet): sheet is CSSStyleSheet => sheet !== null);
  }

  get links(): NativeNodeList<Element> {
    return this.querySelectorAll("a[href],area[href]");
  }

  get forms(): NativeNodeList<HTMLFormElement> {
    return new NativeNodeList(
      this,
      [...this.querySelectorAll("form")].map((element) => element._nativeId)
    );
  }

  get images(): NativeNodeList<HTMLImageElement> {
    return new NativeNodeList(
      this,
      [...this.querySelectorAll("img")].map((element) => element._nativeId)
    );
  }

  get scripts(): NativeNodeList<HTMLScriptElement> {
    return new NativeNodeList(
      this,
      [...this.querySelectorAll("script")].map((element) => element._nativeId)
    );
  }

  hasFocus(): boolean {
    return this.documentElement.isConnected;
  }

  get title(): string {
    const title = this.head.querySelector("title");
    if (!title) {
      return "";
    }
    return documentTitleTextContent(title).trim();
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
    if (this.#activeElement && isConnectedForFocus(this.#activeElement)) {
      return documentActiveElement(this.#activeElement);
    }
    this.#activeElement = null;
    return this.body;
  }

  get currentScript(): HTMLScriptElement | null {
    return this.#currentScript;
  }

  get scrollingElement(): Element {
    return this.documentElement;
  }

  querySelector(selector: string): Element | null {
    const id = this._querySelector(this.#documentNodeId, normalizeSelectorInput(selector));
    return id == null ? null : (this._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    return new NativeNodeList(
      this,
      this._querySelectorAll(this.#documentNodeId, normalizeSelectorInput(selector))
    );
  }

  getElementById(id: string): Element | null {
    const nativeId = this._native.elementById(this.#documentNodeId, String(id));
    return nativeId == null ? null : (this._wrap(nativeId) as Element);
  }

  createAttribute(name: string): Attr {
    return new Attr(String(name).toLowerCase(), null, null, this);
  }

  createAttributeNS(namespaceURI: string | null, qualifiedName: string): Attr {
    return new Attr(String(qualifiedName), namespaceURI, null, this);
  }

  createElement(localName: string, options: { is?: string } = {}): HTMLElement {
    if (runtimeStats.enabled) {
      recordOperation("createElement");
    }
    const normalizedName = asciiLowercase(localName);
    const id = this._native.createElement(normalizedName);
    const nodeName = normalizedName.toUpperCase();
    this.#localNames.set(id, normalizedName);
    const definition = this.#customElementDefinitionForCreation(normalizedName, options);
    if (definition) {
      return constructCustomElement(this, id, nodeName, definition);
    }
    return this._wrapCreatedHTMLElement(id, nodeName);
  }

  createElementNS(
    namespaceURI: string | null,
    qualifiedName: string,
    options: { is?: string } = {}
  ): Element {
    if (runtimeStats.enabled) {
      recordOperation("createElementNS");
    }
    const name = String(qualifiedName);
    const nodeName = namespaceURI === HTML_NAMESPACE ? name.toUpperCase() : name;
    const id = this._native.createElement(name);
    if (namespaceURI) {
      this.#namespaces.set(id, namespaceURI);
    }
    this.#localNames.set(id, name);
    if (namespaceURI === HTML_NAMESPACE) {
      const definition = this.#customElementDefinitionForCreation(asciiLowercase(name), options);
      if (definition) {
        return constructCustomElement(this, id, nodeName, definition);
      }
      if (name !== asciiLowercase(name)) {
        const element = new HTMLUnknownElement(this, id, nodeName);
        this.#wrappers.set(id, element);
        if (runtimeStats.enabled) {
          recordWrapperCreated(nodeName);
        }
        return element;
      }
    }
    return this._wrap(id, nodeName) as Element;
  }

  createTextNode(value?: unknown): Text {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'createTextNode' on 'Document': 1 argument required, but only 0 present."
      );
    }
    if (runtimeStats.enabled) {
      recordOperation("createTextNode");
    }
    const id = this._native.createTextNode(String(value));
    const node = new Text(this, id, "#text");
    this.#wrappers.set(id, node);
    if (runtimeStats.enabled) {
      recordWrapperCreated("#text");
    }
    return node;
  }

  createComment(value?: unknown): Comment {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'createComment' on 'Document': 1 argument required, but only 0 present."
      );
    }
    if (runtimeStats.enabled) {
      recordOperation("createComment");
    }
    const id = this._native.createComment(String(value));
    const node = new Comment(this, id, "#comment");
    this.#wrappers.set(id, node);
    if (runtimeStats.enabled) {
      recordWrapperCreated("#comment");
    }
    return node;
  }

  createProcessingInstruction(target: string, data: string): ProcessingInstruction {
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to execute 'createProcessingInstruction' on 'Document': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    const normalizedTarget = String(target);
    const normalizedData = String(data);
    if (!isValidXmlName(normalizedTarget)) {
      throw new DOMException(
        `Failed to execute 'createProcessingInstruction' on 'Document': The target provided ('${normalizedTarget}') is not a valid name.`
      );
    }
    if (normalizedData.includes("?>")) {
      throw new DOMException(
        `Failed to execute 'createProcessingInstruction' on 'Document': The data provided ('?>') contains '?>'`
      );
    }
    const id = this._native.createComment(normalizedData);
    const node = new ProcessingInstruction(this, id, normalizedTarget);
    this.#wrappers.set(id, node);
    if (runtimeStats.enabled) {
      recordWrapperCreated(normalizedTarget);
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
    return new NativeNodeList(
      this,
      this._elementsByClassName(this.#documentNodeId, String(classNames))
    );
  }

  getElementsByName(name: string): NativeNodeList<Element> {
    return new NativeNodeList(
      this,
      this._native.elementsByName(this.#documentNodeId, String(name))
    );
  }

  queryCommandSupported(command?: string): boolean {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'queryCommandSupported' on 'Document': 1 argument required, but only 0 present."
      );
    }
    void command;
    return true;
  }

  elementFromPoint(_x: number, _y: number): Element | null {
    return null;
  }

  open(): Document {
    this._replaceWithHtml("");
    this.#hasWritten = false;
    this.#readyState = "interactive";
    return this;
  }

  close(): void {}

  dispatchEvent(event: Event): boolean {
    if (event.type !== "load") {
      return super.dispatchEvent(event);
    }
    Object.defineProperty(this, "_eventPath", {
      configurable: true,
      value: () => [this]
    });
    try {
      return super.dispatchEvent(event);
    } finally {
      delete (this as unknown as { _eventPath?: unknown })._eventPath;
    }
  }

  write(...markup: string[]): void {
    const html = markup.map((part) => String(part)).join("");
    if (!this.#hasWritten) {
      this._replaceWithHtml(html);
      this.#hasWritten = true;
      return;
    }

    this.body.appendChild(fragmentFromHtml(this, html));
  }

  cloneNode(deep = false): Document {
    const clone = new Window("").document;
    if (deep) {
      clone._replaceWithHtml(this.documentElement.outerHTML);
    } else {
      Object.defineProperty(clone, "children", {
        configurable: true,
        value: new NativeNodeList<Element>(clone, [])
      });
    }
    Object.defineProperty(clone, "defaultView", {
      configurable: true,
      value: null
    });
    Object.defineProperty(clone, Symbol.for("window"), {
      configurable: true,
      value: this.defaultView
    });
    return clone;
  }

  _setActiveElement(element: Element | null): void {
    this.#activeElement = element;
  }

  _activeElementRaw(): Element | null {
    return this.#activeElement;
  }

  _setCurrentScript(script: HTMLScriptElement | null): void {
    this.#currentScript = script;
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
    this.#localNames.clear();
    this.#readyState = "interactive";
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
    this.#resetWindowNamedProperties();
    this._installWindowNamedPropertiesForSubtree(this);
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
    if (
      typeof registry?._version !== "function" ||
      typeof registry?._hasDefinitions !== "function"
    ) {
      return false;
    }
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

  #customElementDefinitionForCreation(
    localName: string,
    options: { is?: string } | undefined
  ): CustomElementDefinition | undefined {
    if (!this._hasCustomElementDefinitions()) {
      return undefined;
    }
    const registry = this.defaultView.customElements;
    if (options?.is !== undefined) {
      const definition = registry._definitionFor(options.is);
      return definition?.extends === localName ? definition : undefined;
    }
    if (!localName.includes("-")) {
      return undefined;
    }
    const definition = registry._definitionFor(localName);
    return definition?.extends === undefined ? definition : undefined;
  }

  _installWindowNamedPropertiesForSubtree(node: Node): void {
    let ids: readonly NodeId[];
    try {
      ids = this._native.documentOrderIds(node._nativeId);
    } catch {
      return;
    }
    for (const id of ids) {
      if (this._native.nodeType(id) !== Node.ELEMENT_NODE) {
        continue;
      }
      const name = this._native.getAttribute(id, "id");
      if (name) {
        this._installWindowNamedProperty(name);
      }
      if (this._native.nodeName(id) === "FORM") {
        syncFormNamedProperties(this._wrap(id) as HTMLElement);
      }
    }
  }

  _installWindowNamedProperty(name: string): void {
    const property = String(name);
    if (!property || this.#windowNamedProperties.has(property)) {
      return;
    }

    const windowObject = this.defaultView as unknown as Record<PropertyKey, unknown>;
    if (property in windowObject) {
      return;
    }

    Object.defineProperty(windowObject, property, {
      configurable: true,
      enumerable: false,
      get: () => this.#windowNamedElementValue(property),
      set: (value: unknown) => {
        this.#windowNamedProperties.delete(property);
        Object.defineProperty(windowObject, property, {
          configurable: true,
          enumerable: true,
          writable: true,
          value
        });
      }
    });
    this.#windowNamedProperties.add(property);
  }

  #resetWindowNamedProperties(): void {
    const windowObject = this.defaultView as unknown as Record<PropertyKey, unknown>;
    for (const property of this.#windowNamedProperties) {
      delete windowObject[property];
    }
    this.#windowNamedProperties.clear();
  }

  #windowNamedElementValue(name: string): Element | NativeNodeList<Element> | undefined {
    const ids = this.#elementIdsByIdValue(name);
    if (ids.length === 0) {
      return undefined;
    }
    if (ids.length === 1) {
      return this._wrap(ids[0]) as Element;
    }
    return new NativeNodeList(this, () => this.#elementIdsByIdValue(name), ids);
  }

  #elementIdsByIdValue(name: string): readonly NodeId[] {
    const indexed = this._native.elementsById(name);
    if (indexed.length === 0) {
      return [];
    }
    if (indexed.length === 1) {
      return this._native.isConnected(indexed[0]) ? indexed : [];
    }

    const candidates = new Set(indexed);
    return this._native
      .documentOrderIds(this.#documentNodeId)
      .filter((id) => candidates.has(id) && this._native.nodeType(id) === Node.ELEMENT_NODE);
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

  _localNameFor(id: NodeId, nodeName: string): string {
    return this.#localNames.get(id) ?? nodeName.toLowerCase();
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
                ? createSVGElementWrapper(this, id, knownNodeName)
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
                  ? createSVGElementWrapper(this, id, nodeName)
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
        clone.setAttribute(attribute.name, attribute.value ?? "");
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

function adoptWrapperIdentity(document: Document, source: Node, adopted: Node): void {
  const sourceChildren = [...source.childNodes];
  const adoptedChildren = [...adopted.childNodes];
  const mutableSource = source as unknown as { _document: Document; _id: NodeId };
  mutableSource._document = document;
  mutableSource._id = adopted._nativeId;
  document._storeWrapper(adopted._nativeId, source);
  for (let index = 0; index < sourceChildren.length; index++) {
    const sourceChild = sourceChildren[index];
    const adoptedChild = adoptedChildren[index];
    if (sourceChild && adoptedChild) {
      adoptWrapperIdentity(document, sourceChild, adoptedChild);
    }
  }
}

function createHTMLElementWrapper(document: Document, id: NodeId, nodeName: string): HTMLElement {
  const customElement = createCustomElementWrapper(document, id, nodeName);
  if (customElement) {
    return customElement;
  }
  switch (nodeName) {
    case "A":
      return new HTMLAnchorElement(document, id, nodeName);
    case "AREA":
      return new HTMLAreaElement(document, id, nodeName);
    case "AUDIO":
      return new HTMLAudioElement(document, id, nodeName);
    case "BASE":
      return new HTMLBaseElement(document, id, nodeName);
    case "BLOCKQUOTE":
    case "Q":
      return new HTMLQuoteElement(document, id, nodeName);
    case "BUTTON":
      return new HTMLButtonElement(document, id, nodeName);
    case "CANVAS":
      return new HTMLCanvasElement(document, id, nodeName);
    case "CAPTION":
      return new HTMLTableCaptionElement(document, id, nodeName);
    case "COL":
    case "COLGROUP":
      return new HTMLTableColElement(document, id, nodeName);
    case "DATA":
      return new HTMLDataElement(document, id, nodeName);
    case "DATALIST":
      return new HTMLDataListElement(document, id, nodeName);
    case "DEL":
    case "INS":
      return new HTMLModElement(document, id, nodeName);
    case "DIALOG":
      return new HTMLDialogElement(document, id, nodeName);
    case "EMBED":
      return new HTMLEmbedElement(document, id, nodeName);
    case "FIELDSET":
      return new HTMLFieldSetElement(document, id, nodeName);
    case "FORM":
      return new HTMLFormElement(document, id, nodeName);
    case "HTML":
      return new HTMLHtmlElement(document, id, nodeName);
    case "BODY":
      return new HTMLBodyElement(document, id, nodeName);
    case "IMG":
      return new HTMLImageElement(document, id, nodeName);
    case "IFRAME":
      return new HTMLIFrameElement(document, id, nodeName);
    case "INPUT":
      return new HTMLInputElement(document, id, nodeName);
    case "LEGEND":
      return new HTMLLegendElement(document, id, nodeName);
    case "LI":
      return new HTMLLIElement(document, id, nodeName);
    case "LINK":
      return new HTMLLinkElement(document, id, nodeName);
    case "MAP":
      return new HTMLMapElement(document, id, nodeName);
    case "META":
      return new HTMLMetaElement(document, id, nodeName);
    case "METER":
      return new HTMLMeterElement(document, id, nodeName);
    case "OBJECT":
      return new HTMLObjectElement(document, id, nodeName);
    case "OL":
      return new HTMLOListElement(document, id, nodeName);
    case "OPTGROUP":
      return new HTMLOptGroupElement(document, id, nodeName);
    case "OPTION":
      return new HTMLOptionElement(document, id, nodeName);
    case "OUTPUT":
      return new HTMLOutputElement(document, id, nodeName);
    case "PROGRESS":
      return new HTMLProgressElement(document, id, nodeName);
    case "SCRIPT":
      return new HTMLScriptElement(document, id, nodeName);
    case "SELECT":
      return new HTMLSelectElement(document, id, nodeName);
    case "SLOT":
      return new HTMLSlotElement(document, id, nodeName);
    case "SOURCE":
      return new HTMLSourceElement(document, id, nodeName);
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
    case "TIME":
      return new HTMLTimeElement(document, id, nodeName);
    case "TITLE":
      return new HTMLTitleElement(document, id, nodeName);
    case "TRACK":
      return new HTMLTrackElement(document, id, nodeName);
    case "TR":
      return new HTMLTableRowElement(document, id, nodeName);
    case "TEXTAREA":
      return new HTMLTextAreaElement(document, id, nodeName);
    case "VIDEO":
      return new HTMLVideoElement(document, id, nodeName);
    default:
      return isKnownHTMLElementName(nodeName) || nodeName.includes("-")
        ? new HTMLElement(document, id, nodeName)
        : new HTMLUnknownElement(document, id, nodeName);
  }
}

function createCustomElementWrapper(
  document: Document,
  id: NodeId,
  nodeName: string
): HTMLElement | null {
  const localName = asciiLowercase(nodeName);
  if (!localName.includes("-") || !document._hasCustomElementDefinitions()) {
    return null;
  }
  const definition = document.defaultView.customElements._definitionFor(localName);
  if (!definition || definition.extends !== undefined) {
    return null;
  }
  return constructCustomElement(document, id, nodeName, definition);
}

function constructCustomElement(
  document: Document,
  id: NodeId,
  nodeName: string,
  definition: CustomElementDefinition
): HTMLElement {
  const previousConstruction = customElementConstruction;
  customElementConstruction = {
    document,
    id,
    nodeName
  };
  try {
    const element = new definition.constructor();
    document._storeWrapper(id, element);
    return element;
  } finally {
    customElementConstruction = previousConstruction;
  }
}

function createSVGElementWrapper(document: Document, id: NodeId, nodeName: string): SVGElement {
  if (nodeName === "style") {
    return new SVGStyleElement(document, id, nodeName);
  }
  if (nodeName === "script") {
    return new SVGScriptElement(document, id, nodeName);
  }
  return new SVGElement(document, id, nodeName);
}

function asciiLowercase(value: unknown): string {
  return String(value).replace(/[A-Z]/g, (character) => character.toLowerCase());
}

function isKnownHTMLElementName(nodeName: string): boolean {
  return KNOWN_HTML_ELEMENT_NAMES.has(nodeName);
}

const KNOWN_HTML_ELEMENT_NAMES = new Set([
  "A",
  "ABBR",
  "ADDRESS",
  "AREA",
  "ARTICLE",
  "ASIDE",
  "AUDIO",
  "B",
  "BASE",
  "BDI",
  "BDO",
  "BLOCKQUOTE",
  "BODY",
  "BR",
  "BUTTON",
  "CANVAS",
  "CAPTION",
  "CITE",
  "CODE",
  "COL",
  "COLGROUP",
  "DATA",
  "DATALIST",
  "DD",
  "DEL",
  "DETAILS",
  "DFN",
  "DIALOG",
  "DIV",
  "DL",
  "DT",
  "EM",
  "EMBED",
  "FIELDSET",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "FORM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEAD",
  "HEADER",
  "HGROUP",
  "HR",
  "HTML",
  "I",
  "IFRAME",
  "IMG",
  "INPUT",
  "INS",
  "KBD",
  "LABEL",
  "LEGEND",
  "LI",
  "LINK",
  "MAIN",
  "MAP",
  "MARK",
  "MENU",
  "META",
  "METER",
  "NAV",
  "NOSCRIPT",
  "OBJECT",
  "OL",
  "OPTGROUP",
  "OPTION",
  "OUTPUT",
  "P",
  "PICTURE",
  "PRE",
  "PROGRESS",
  "Q",
  "RP",
  "RT",
  "RUBY",
  "S",
  "SAMP",
  "SCRIPT",
  "SEARCH",
  "SECTION",
  "SELECT",
  "SLOT",
  "SMALL",
  "SOURCE",
  "SPAN",
  "STRONG",
  "STYLE",
  "SUB",
  "SUMMARY",
  "SUP",
  "TABLE",
  "TBODY",
  "TD",
  "TEMPLATE",
  "TEXTAREA",
  "TFOOT",
  "TH",
  "THEAD",
  "TIME",
  "TITLE",
  "TR",
  "TRACK",
  "U",
  "UL",
  "VAR",
  "VIDEO",
  "WBR"
]);

export class Element extends Node {
  #classList: DOMTokenList | null = null;
  #dataset: DOMStringMap | null = null;
  #localName: string | null = null;
  #shadowRoot: ShadowRoot | null = null;
  #style: CSSStyleDeclaration | null = null;
  #scrollLeft = 0;
  #scrollTop = 0;

  get children(): NativeNodeList<Element> {
    flushPendingElementInit(this);
    return new NativeNodeList(this._document, this._document._native.elementChildren(this._id));
  }

  get childElementCount(): number {
    flushPendingElementInit(this);
    return this._document._native.childElementCount(this._id);
  }

  get firstElementChild(): Element | null {
    flushPendingElementInit(this);
    const id = this._document._native.firstElementChild(this._id);
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  get lastElementChild(): Element | null {
    flushPendingElementInit(this);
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
    const tagName = (this as Record<symbol, unknown>)[elementTagNameSymbol];
    if (typeof tagName === "string") {
      return tagName;
    }
    return this.nodeName;
  }

  get localName(): string {
    this.#localName ??= this._document._localNameFor(this._id, this.nodeName);
    return this.#localName;
  }

  get namespaceURI(): string {
    const namespaceURI = (this as Record<symbol, unknown>)[elementNamespaceURISymbol];
    if (typeof namespaceURI === "string") {
      return namespaceURI;
    }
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
      throw new TypeError('Shadow root mode must be "open" or "closed".');
    }
    const root = new ShadowRoot(
      this._document,
      this._document._native.createDocumentFragment(),
      this,
      init
    );
    this._document._storeWrapper(root._nativeId, root);
    this.#shadowRoot = root;
    Object.defineProperty(this, elementShadowRootSymbol, {
      configurable: true,
      value: root
    });
    return root;
  }

  focus(): void {
    focusElement(this);
  }

  blur(): void {
    blurElement(this);
  }

  get innerHTML(): string {
    flushPendingElementInit(this);
    return this._document._native.serializeChildren(this._id);
  }

  set innerHTML(html: string) {
    flushPendingElementInit(this);
    const hasObservers = hasMutationObservers();
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (!hasObservers && !hasCustomElements) {
      this._document._native.setInnerHtml(this._id, html);
      this._document._bumpMutationVersion();
      if (this.isConnected) {
        this._document._installWindowNamedPropertiesForSubtree(this);
      }
      return;
    }

    const removedNodes = [...this.childNodes];
    this._document._native.setInnerHtml(this._id, html);
    this._document._bumpMutationVersion();
    if (this.isConnected) {
      this._document._installWindowNamedPropertiesForSubtree(this);
    }
    const addedNodes = [...this.childNodes];
    if (hasCustomElements && this.isConnected) {
      for (const removedNode of removedNodes) {
        notifyCustomElementDisconnected(removedNode);
      }
      for (const addedNode of addedNodes) {
        notifyCustomElementConnected(addedNode);
      }
    }
    if (hasObservers) {
      notifyMutation({
        type: "childList",
        target: this,
        addedNodes,
        removedNodes,
        attributeName: null,
        oldValue: null
      });
    }
  }

  getInnerHTML(_options?: { includeShadowRoots?: boolean }): string {
    return this.innerHTML;
  }

  getHTML(_options?: { serializableShadowRoots?: boolean; shadowRoots?: ShadowRoot[] }): string {
    return this.innerHTML;
  }

  get outerHTML(): string {
    flushPendingElementInit(this);
    return this._document._native.serializeNode(this._id);
  }

  set outerHTML(html: string) {
    flushPendingElementInit(this);
    const parentId = this._document._native.parentNode(this._id);
    if (parentId == null) {
      return;
    }
    if (!hasMutationObservers() && !this._document._hasCustomElementDefinitions()) {
      if (this._document._native.replaceWithHtmlFragment(this._id, html, "div")) {
        this._document._bumpMutationVersion();
        const parent = this._document._wrap(parentId);
        if (parent.isConnected) {
          this._document._installWindowNamedPropertiesForSubtree(parent);
        }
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

  get slot(): string {
    return this.getAttribute("slot") ?? "";
  }

  set slot(value: string) {
    this.setAttribute("slot", String(value));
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

  set classList(value: string | DOMTokenList) {
    this.className = String(value);
  }

  get role(): string | null {
    return this.getAttribute("role");
  }

  set role(value: string | null) {
    if (value === null) {
      this.removeAttribute("role");
      return;
    }
    this.setAttribute("role", String(value));
  }

  get dataset(): DOMStringMap {
    this.#dataset ??= createDataset(this);
    return this.#dataset;
  }

  get style(): CSSStyleDeclaration {
    this.#style ??= new CSSStyleDeclaration(this.getAttribute("style") ?? "", this);
    return this.#style;
  }

  set style(value: string | CSSStyleDeclaration) {
    const cssText = value == null ? "" : String(value);
    this.style.cssText = cssText;
    if (cssText === "") {
      this.setAttribute("style", "");
    }
  }

  get clientWidth(): number {
    return elementBox(this).width;
  }

  get clientHeight(): number {
    return elementBox(this).height;
  }

  get clientLeft(): number {
    return 0;
  }

  get clientTop(): number {
    return 0;
  }

  get scrollWidth(): number {
    return this.clientWidth;
  }

  get scrollHeight(): number {
    return this.clientHeight;
  }

  get scrollLeft(): number {
    return this.#scrollLeft;
  }

  set scrollLeft(value: number) {
    this.#scrollLeft = normalizeScrollValue(value);
  }

  get scrollTop(): number {
    return this.#scrollTop;
  }

  set scrollTop(value: number) {
    this.#scrollTop = normalizeScrollValue(value);
  }

  get offsetWidth(): number {
    return elementBox(this).width;
  }

  get offsetHeight(): number {
    return elementBox(this).height;
  }

  get offsetLeft(): number {
    return 0;
  }

  get offsetTop(): number {
    return 0;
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
    const shouldSyncFormNames =
      this instanceof HTMLElement &&
      isFormAssociatedElement(this) &&
      (normalizedName === "id" || normalizedName === "name");
    const stringValue = String(value);
    if (this instanceof HTMLElement && this.localName === "iframe" && normalizedName === "sandbox") {
      reportInvalidIframeSandboxFlags(this, stringValue);
    }
    const slotSnapshot =
      normalizedName === "slot"
        ? slotChangeSnapshotForSlottable(this)
        : this instanceof HTMLSlotElement && normalizedName === "name"
          ? slotChangeSnapshotForSlot(this)
          : null;
    const shouldSyncWindowName = normalizedName === "id" && stringValue !== "";
    const hasObservers = hasMutationObservers();
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (!suppressedAttributeNodeSync.has(this)) {
      const inferredNamespace = inferredAttributeNamespace(normalizedName);
      if (inferredNamespace !== null || elementAttributeNodes.has(this)) {
        setStoredAttributeNode(this, normalizedName, inferredNamespace, stringValue);
      }
    }
    if (!hasObservers && !hasCustomElements) {
      if (canDeferElementInit(this)) {
        setPendingElementAttribute(this, normalizedName, stringValue);
        this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
        this._document._bumpMutationVersion();
        notifySlotChanges(slotSnapshot);
        return;
      }
      flushPendingElementInit(this);
      this._document._native.setAttribute(this._id, normalizedName, stringValue);
      this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
      this._document._bumpMutationVersion();
      if (shouldSyncWindowName && this.isConnected) {
        this._document._installWindowNamedProperty(stringValue);
      }
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this);
      }
      notifySlotChanges(slotSnapshot);
      return;
    }

    flushPendingElementInit(this);
    const oldValue = this.getAttribute(normalizedName);
    this._document._native.setAttribute(this._id, normalizedName, stringValue);
    this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
    this._document._bumpMutationVersion();
    if (shouldSyncWindowName && this.isConnected) {
      this._document._installWindowNamedProperty(stringValue);
    }
    if (shouldSyncFormNames) {
      syncAssociatedFormNamedProperties(this);
    }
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
    notifySlotChanges(slotSnapshot);
  }

  getAttribute(name: string): string | null {
    const normalizedName = this.#normalizeAttributeName(name);
    const pendingValue = pendingElementAttribute(this, normalizedName);
    return pendingValue === undefined
      ? this._document._native.getAttribute(this._id, normalizedName)
      : pendingValue;
  }

  #syncStyleObjectFromAttribute(name: string, value: string | null): void {
    const cssText = value ?? "";
    if (name === "style" && this.#style && this.#style.cssText !== cssText) {
      this.#style._setCssTextFromAttribute(cssText);
    }
  }

  getAttributeNS(namespaceURI: string | null, localName: string): string | null {
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    const normalizedLocalName =
      normalizedNamespace === null ? this.#normalizeAttributeName(localName) : String(localName);
    const stored = storedAttributeNode(this, normalizedNamespace, normalizedLocalName);
    if (stored) {
      return stored[attrValueSymbol];
    }
    return normalizedNamespace === null ? this.getAttribute(normalizedLocalName) : null;
  }

  setAttributeNS(namespaceURI: string | null, qualifiedName: string, value: string): void {
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    const normalizedName =
      normalizedNamespace === null ? this.#normalizeAttributeName(qualifiedName) : String(qualifiedName);
    const previousNullNamespaceValue =
      normalizedNamespace === null ? null : this.getAttribute(normalizedName);
    const storedAttributes = elementAttributeNodes.get(this);
    const hasStoredNonNullNamespaceAttribute =
      normalizedNamespace !== null &&
      [...(storedAttributes?.values() ?? [])].some(
        (attribute) => attribute.name === normalizedName && attribute.namespaceURI !== null
      );
    const shouldPreserveNullNamespaceAttribute =
      normalizedNamespace !== null &&
      previousNullNamespaceValue !== null &&
      (storedAttributeNode(this, null, normalizedName) !== null ||
        !hasStoredNonNullNamespaceAttribute);
    if (
      shouldPreserveNullNamespaceAttribute &&
      storedAttributeNode(this, null, normalizedName) === null
    ) {
      setStoredAttributeNode(this, normalizedName, null, previousNullNamespaceValue);
    }
    setStoredAttributeNode(this, normalizedName, normalizedNamespace, String(value));
    if (normalizedNamespace !== null) {
      flushPendingElementInit(this);
      this._document._native.setAttribute(this._id, normalizedName, String(value));
      if (shouldPreserveNullNamespaceAttribute && previousNullNamespaceValue !== null) {
        this._document._native.setAttribute(this._id, normalizedName, previousNullNamespaceValue);
      }
      this._document._bumpMutationVersion();
      return;
    }
    suppressedAttributeNodeSync.add(this);
    try {
      this.setAttribute(normalizedName, value);
      if (shouldPreserveNullNamespaceAttribute && previousNullNamespaceValue !== null) {
        this.setAttribute(normalizedName, previousNullNamespaceValue);
      }
    } finally {
      suppressedAttributeNodeSync.delete(this);
    }
  }

  removeAttributeNS(namespaceURI: string | null, localName: string): void {
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    const normalizedLocalName =
      normalizedNamespace === null ? this.#normalizeAttributeName(localName) : String(localName);
    const stored = storedAttributeNode(this, normalizedNamespace, normalizedLocalName);
    if (stored) {
      detachStoredAttributeNode(this, normalizedNamespace, normalizedLocalName);
      suppressedAttributeNodeSync.add(this);
      try {
        this.removeAttribute(stored.name);
      } finally {
        suppressedAttributeNodeSync.delete(this);
      }
      return;
    }
    if (normalizedNamespace === null) {
      this.removeAttribute(normalizedLocalName);
    }
  }

  hasAttributeNS(namespaceURI: string | null, localName: string): boolean {
    return this.getAttributeNS(namespaceURI, localName) !== null;
  }

  getAttributeNode(name: string): Attr | null {
    const normalizedName = this.#normalizeAttributeName(name);
    return attrForElement(this, normalizedName);
  }

  getAttributeNodeNS(namespaceURI: string | null, localName: string): Attr | null {
    return attrForElement(this, String(localName), namespaceURI);
  }

  setAttributeNode(attribute: Attr): Attr | null {
    return this.setAttributeNodeNS(attribute);
  }

  setAttributeNodeNS(attribute: Attr): Attr | null {
    if (!(attribute instanceof Attr)) {
      throw new TypeError(
        "Failed to execute 'setAttributeNode' on 'Element': parameter 1 is not of type 'Attr'."
      );
    }
    const previous = this.getAttributeNodeNS(attribute.namespaceURI, attribute.localName);
    const key = attributeNodeKey(attribute.namespaceURI, attribute.localName);
    const nextValue = attribute.value ?? "";
    if (attribute.ownerElement && attribute.ownerElement !== this) {
      attribute.ownerElement.removeAttributeNode(attribute);
    }
    attribute[attrValueSymbol] = nextValue;
    attribute[attrOwnerElementSymbol] = this;
    storedAttributeNodesFor(this).set(key, attribute);
    this.setAttributeNS(attribute.namespaceURI, attribute.name, nextValue);
    if (previous && previous !== attribute) {
      previous[attrOwnerElementSymbol] = null;
    }
    return previous === attribute ? null : previous;
  }

  removeAttributeNode(attribute: Attr): Attr {
    if (!(attribute instanceof Attr)) {
      throw new TypeError(
        "Failed to execute 'removeAttributeNode' on 'Element': parameter 1 is not of type 'Attr'."
      );
    }
    const current = this.getAttributeNodeNS(attribute.namespaceURI, attribute.localName);
    if (!current) {
      throw new DOMException("The node is not an attribute of this element.", "NotFoundError");
    }
    this.removeAttributeNS(attribute.namespaceURI, attribute.localName);
    detachStoredAttributeNode(this, attribute.namespaceURI, attribute.localName);
    current[attrOwnerElementSymbol] = null;
    return current;
  }

  hasAttribute(name: string): boolean {
    return this.getAttribute(name) !== null;
  }

  hasAttributes(): boolean {
    return this.getAttributeNames().length > 0;
  }

  getAttributeNames(): string[] {
    const names = this._document._native.attributeNames(this._id);
    const pendingInit = pendingElementInits.get(this);
    const nextNames =
      !pendingInit || pendingInit.attributes.size === 0
        ? [...names]
        : names.filter((name) => pendingInit.attributes.get(name) !== null);
    if (pendingInit) {
      for (const [name, value] of pendingInit.attributes) {
        if (value !== null && !nextNames.includes(name)) {
          nextNames.push(name);
        }
      }
    }
    const storedAttributes = elementAttributeNodes.get(this);
    if (!storedAttributes || storedAttributes.size === 0) {
      return nextNames;
    }
    const hiddenNativeNames = new Set<string>();
    for (const attribute of storedAttributes.values()) {
      hiddenNativeNames.add(attribute.name);
      if (this.namespaceURI === HTML_NAMESPACE) {
        hiddenNativeNames.add(attribute.name.toLowerCase());
      }
    }
    const nativeNames = nextNames.filter((name) => !hiddenNativeNames.has(name));
    for (const attribute of storedAttributes.values()) {
      nativeNames.push(attribute.name);
    }
    return nativeNames;
  }

  get attributes(): NamedNodeMap {
    const storedByName = new Map<string, Attr[]>();
    for (const attribute of elementAttributeNodes.get(this)?.values() ?? []) {
      const attributes = storedByName.get(attribute.name);
      if (attributes) {
        attributes.push(attribute);
      } else {
        storedByName.set(attribute.name, [attribute]);
      }
    }
    const attributes = this.getAttributeNames()
      .map((name) => storedByName.get(name)?.shift() ?? attrForElement(this, name))
      .filter((attribute): attribute is Attr => attribute !== null);
    return new NamedNodeMap(attributes, this);
  }

  matches(selector: string): boolean {
    try {
      flushPendingElementInit(this);
      return this._document._matchesSelector(this._id, normalizeSelectorInput(selector));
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
    const shouldSyncFormNames =
      this instanceof HTMLElement &&
      isFormAssociatedElement(this) &&
      (normalizedName === "id" || normalizedName === "name" || normalizedName === "form");
    const oldValue = this.getAttribute(normalizedName);
    if (oldValue === null) {
      return;
    }
    const slotSnapshot =
      normalizedName === "slot"
        ? slotChangeSnapshotForSlottable(this)
        : this instanceof HTMLSlotElement && normalizedName === "name"
          ? slotChangeSnapshotForSlot(this)
          : null;
    if (!suppressedAttributeNodeSync.has(this)) {
      detachStoredAttributeNodesByName(this, normalizedName);
    }
    if (!hasMutationObservers() && !this._document._hasCustomElementDefinitions()) {
      if (canDeferElementInit(this)) {
        setPendingElementAttribute(this, normalizedName, null);
        this.#syncStyleObjectFromAttribute(normalizedName, null);
        this._document._bumpMutationVersion();
        if (shouldSyncFormNames) {
          syncAssociatedFormNamedProperties(this);
        }
        notifySlotChanges(slotSnapshot);
        return;
      }
      flushPendingElementInit(this);
      this._document._native.removeAttribute(this._id, normalizedName);
      this.#syncStyleObjectFromAttribute(normalizedName, null);
      this._document._bumpMutationVersion();
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this);
      }
      notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
      notifySlotChanges(slotSnapshot);
      return;
    }
    flushPendingElementInit(this);
    if (!hasMutationObservers()) {
      this._document._native.removeAttribute(this._id, normalizedName);
      this.#syncStyleObjectFromAttribute(normalizedName, null);
      this._document._bumpMutationVersion();
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this);
      }
      notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
      notifySlotChanges(slotSnapshot);
      return;
    }

    this._document._native.removeAttribute(this._id, normalizedName);
    this.#syncStyleObjectFromAttribute(normalizedName, null);
    this._document._bumpMutationVersion();
    if (shouldSyncFormNames) {
      syncAssociatedFormNamedProperties(this);
    }
    notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
    notifyMutation({
      type: "attributes",
      target: this,
      addedNodes: [],
      removedNodes: [],
      attributeName: normalizedName,
      oldValue
    });
    notifySlotChanges(slotSnapshot);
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
    flushPendingElementInit(this);
    const id = this._document._querySelector(this._id, normalizeSelectorInput(selector));
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    flushPendingElementInit(this);
    return new NativeNodeList(
      this._document,
      this._document._querySelectorAll(this._id, normalizeSelectorInput(selector))
    );
  }

  closest(selector: string): Element | null {
    try {
      flushPendingElementInit(this);
      const id = this._document._closest(this._id, normalizeSelectorInput(selector));
      return id == null ? null : (this._document._wrap(id) as Element);
    } catch {
      return null;
    }
  }

  getElementsByTagName(tagName: string): NativeNodeList<Element> {
    return this.querySelectorAll(tagName);
  }

  getElementsByTagNameNS(_namespaceURI: string | null, localName: string): NativeNodeList<Element> {
    return this.querySelectorAll(localName === "*" ? "*" : localName);
  }

  getElementsByClassName(classNames: string): NativeNodeList<Element> {
    flushPendingElementInit(this);
    return new NativeNodeList(
      this._document,
      this._document._elementsByClassName(this._id, String(classNames))
    );
  }

  insertAdjacentElement(position: string, element: Element): Element | null {
    return this.#insertAdjacentNode(position, element) ? element : null;
  }

  insertAdjacentHTML(position: string, html: string): void {
    flushPendingElementInit(this);
    if (!hasMutationObservers() && !this._document._hasCustomElementDefinitions()) {
      const normalized = position.toLowerCase();
      let moved = false;
      let installRootId: NodeId | null = null;
      switch (normalized) {
        case "beforebegin": {
          const parentId = this._document._native.parentNode(this._id);
          if (parentId != null) {
            moved = this._document._native.insertHtmlFragment(parentId, this._id, html, "div");
            installRootId = parentId;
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
          installRootId = this._id;
          break;
        case "beforeend":
          moved = this._document._native.insertHtmlFragment(this._id, null, html, "div");
          installRootId = this._id;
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
            installRootId = parentId;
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
        if (installRootId != null) {
          const installRoot = this._document._wrap(installRootId);
          if (installRoot.isConnected) {
            this._document._installWindowNamedPropertiesForSubtree(installRoot);
          }
        }
      }
      return;
    }
    this.#insertAdjacentNode(position, fragmentFromHtml(this._document, html));
  }

  insertAdjacentText(position: string, data: string): void {
    const text = String(data);
    if (text === "") {
      return;
    }
    this.#insertAdjacentNode(position, this._document.createTextNode(text));
  }

  scroll(options?: ScrollToOptions): void;
  scroll(x: number, y: number): void;
  scroll(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this, "scroll", first, second, false);
  }

  scrollTo(options?: ScrollToOptions): void;
  scrollTo(x: number, y: number): void;
  scrollTo(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this, "scrollTo", first, second, false);
  }

  scrollBy(options?: ScrollToOptions): void;
  scrollBy(x: number, y: number): void;
  scrollBy(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this, "scrollBy", first, second, true);
  }

  setPointerCapture(pointerId: number): void {
    let captured = pointerCaptureIds.get(this);
    if (!captured) {
      captured = new Set();
      pointerCaptureIds.set(this, captured);
    }
    captured.add(Number(pointerId));
  }

  hasPointerCapture(pointerId: number): boolean {
    return pointerCaptureIds.get(this)?.has(Number(pointerId)) ?? false;
  }

  releasePointerCapture(pointerId: number): void {
    pointerCaptureIds.get(this)?.delete(Number(pointerId));
  }

  toString(): string {
    return this.outerHTML;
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

const pointerCaptureIds = new WeakMap<Element, Set<number>>();

function normalizeScrollValue(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function applyElementScroll(
  element: Element,
  functionName: "scroll" | "scrollBy" | "scrollTo",
  first: number | ScrollToOptions | undefined,
  second: number | undefined,
  relative: boolean
): void {
  const options = parseScrollArguments(functionName, first, second);
  const commit = () => {
    if (options.left !== undefined) {
      element.scrollLeft = relative
        ? element.scrollLeft + normalizeScrollValue(options.left)
        : normalizeScrollValue(options.left);
    }
    if (options.top !== undefined) {
      element.scrollTop = relative
        ? element.scrollTop + normalizeScrollValue(options.top)
        : normalizeScrollValue(options.top);
    }
  };
  if (options.behavior === "smooth") {
    hostSetTimeout(commit, 0);
    return;
  }
  commit();
}

function parseScrollArguments(
  functionName: "scroll" | "scrollBy" | "scrollTo",
  first: number | ScrollToOptions | undefined,
  second: number | undefined
): { behavior?: ScrollBehavior; left?: number; top?: number } {
  if (first === undefined) {
    return {};
  }
  if (typeof first === "object" && first !== null) {
    return {
      behavior: first.behavior,
      left: first.left,
      top: first.top
    };
  }
  if (second === undefined) {
    throw new TypeError(
      `Failed to execute '${functionName}' on 'Element': The provided value is not of type 'ScrollToOptions'.`
    );
  }
  return {
    left: first,
    top: second
  };
}

function elementBox(element: Element): {
  left: number;
  top: number;
  width: number;
  height: number;
} {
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
  return computedStyleFor(element).display;
}

function inlineStyleFor(element: Element): CSSStyleDeclaration {
  return new CSSStyleDeclaration(element.getAttribute("style") ?? "");
}

function computedStyleFor(element: Element): CSSStyleDeclaration {
  const style = new CSSStyleDeclaration();
  for (const sheet of element.ownerDocument?.styleSheets ?? []) {
    applyStyleSheetRules(style, sheet, element);
  }
  const inlineStyle = element.getAttribute("style");
  if (inlineStyle) {
    appendCssText(style, inlineStyle);
  }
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

function applyStyleSheetRules(
  target: CSSStyleDeclaration,
  sheet: CSSStyleSheet,
  element: Element
): void {
  for (const rule of sheet.cssRules) {
    if (rule instanceof CSSStyleRule) {
      try {
        if (element.matches(rule.selectorText)) {
          appendCssText(target, rule.style.cssText);
        }
      } catch {
        continue;
      }
    } else if (rule instanceof CSSMediaRule) {
      applyStyleRules(target, rule.cssRules, element);
    }
  }
}

function applyStyleRules(
  target: CSSStyleDeclaration,
  rules: readonly CSSRule[],
  element: Element
): void {
  for (const rule of rules) {
    if (rule instanceof CSSStyleRule) {
      try {
        if (element.matches(rule.selectorText)) {
          appendCssText(target, rule.style.cssText);
        }
      } catch {
        continue;
      }
    } else if (rule instanceof CSSMediaRule) {
      applyStyleRules(target, rule.cssRules, element);
    }
  }
}

function renderedInnerText(element: HTMLElement): string {
  if (!element.isConnected) {
    return element.textContent;
  }
  const parts: string[] = [];
  collectRenderedInnerText(element, "", parts, true);
  return parts.join("").replace(/^\n+|\n+$/g, "");
}

function collectRenderedInnerText(
  node: Node,
  inheritedTextTransform: string,
  parts: string[],
  isRoot = false
): boolean {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = applyTextTransform(node.textContent, inheritedTextTransform);
    if (text === "") {
      return false;
    }
    parts.push(text);
    return true;
  }

  if (!(node instanceof Element)) {
    let produced = false;
    for (const child of node.childNodes) {
      produced = collectRenderedInnerText(child, inheritedTextTransform, parts) || produced;
    }
    return produced;
  }

  if (
    node.localName === "script" ||
    node.localName === "style" ||
    node.localName === "svg" ||
    node instanceof SVGElement
  ) {
    return false;
  }

  const style = computedStyleFor(node);
  if (style.display === "none" || style.visibility === "hidden") {
    return false;
  }

  const display = style.display || defaultDisplayFor(node.localName);
  const isBlock = !isRoot && isInnerTextBlockDisplay(display);
  const textTransform = style.getPropertyValue("text-transform") || inheritedTextTransform;
  if (isBlock && hasRenderedInnerText(parts)) {
    appendInnerTextLineBreak(parts);
  }

  let produced = false;
  for (const child of node.childNodes) {
    produced = collectRenderedInnerText(child, textTransform, parts) || produced;
  }

  if (isBlock && produced) {
    appendInnerTextLineBreak(parts);
  }
  return produced;
}

function hasRenderedInnerText(parts: readonly string[]): boolean {
  return parts.some((part) => part !== "\n" && part !== "");
}

function appendInnerTextLineBreak(parts: string[]): void {
  if (parts.length > 0 && !parts[parts.length - 1].endsWith("\n")) {
    parts.push("\n");
  }
}

function isInnerTextBlockDisplay(display: string): boolean {
  return (
    display === "block" ||
    display === "flex" ||
    display === "grid" ||
    display === "list-item" ||
    display === "table" ||
    display === "table-row" ||
    display === "table-cell"
  );
}

function applyTextTransform(text: string, transform: string): string {
  switch (transform) {
    case "uppercase":
      return text.toUpperCase();
    case "lowercase":
      return text.toLowerCase();
    case "capitalize":
      return text.replace(
        /(^|[\t\n\f\r ])([^\t\n\f\r ])/g,
        (_match, prefix: string, char: string) => `${prefix}${char.toUpperCase()}`
      );
    default:
      return text;
  }
}

function appendCssText(target: CSSStyleDeclaration, cssText: string): void {
  target.cssText = [target.cssText, cssText].filter(Boolean).join(" ");
}

function pixelValue(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseNonNegativeInteger(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function serializeNonNegativeNumber(value: unknown, fallback = 0): string {
  const number = Number(value);
  return String(Number.isFinite(number) && number >= 0 ? number : fallback);
}

function resolveElementUrl(element: Element, value: string): string {
  if (!value) {
    return "";
  }
  const base = element.ownerDocument?.URL ?? "about:blank";
  if (base.startsWith("about:") || base.startsWith("data:")) {
    try {
      return new URL(value).href;
    } catch {
      // Relative URLs cannot be resolved against about:blank or data: URLs.
    }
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

function documentTitleTextContent(title: Node): string {
  const text = directTextNodeContent(title);
  if (
    title instanceof HTMLElement &&
    !htmlElementState.get(title)?.titleRawTextContent &&
    title.childNodes.length === 1 &&
    /<\/?[A-Za-z]/.test(text)
  ) {
    return stripElementMarkupContent(text) ?? text;
  }
  return text;
}

function titleTextContent(title: Node): string {
  return directTextNodeContent(title);
}

function directTextNodeContent(node: Node): string {
  return [...node.childNodes]
    .filter((child) => child.nodeType === Node.TEXT_NODE)
    .map((child) => child.textContent)
    .join("");
}

const RAW_TEXT_VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);

function stripElementMarkupContent(value: string): string | null {
  let output = "";
  let depth = 0;
  let sawElementMarkup = false;
  let index = 0;

  while (index < value.length) {
    if (value[index] !== "<") {
      if (depth === 0) {
        output += value[index];
      }
      index++;
      continue;
    }

    const end = value.indexOf(">", index + 1);
    if (end === -1) {
      if (depth === 0) {
        output += value[index];
      }
      index++;
      continue;
    }

    const markup = value.slice(index, end + 1);
    const closing = /^<\s*\/\s*([A-Za-z][\w:-]*)[^>]*>$/.exec(markup);
    if (closing) {
      sawElementMarkup = true;
      depth = Math.max(0, depth - 1);
      index = end + 1;
      continue;
    }

    const opening = /^<\s*([A-Za-z][\w:-]*)\b[^>]*>$/.exec(markup);
    if (opening) {
      sawElementMarkup = true;
      const tagName = opening[1].toLowerCase();
      if (!/\/\s*>$/.test(markup) && !RAW_TEXT_VOID_TAGS.has(tagName)) {
        depth++;
      }
      index = end + 1;
      continue;
    }

    if (depth === 0) {
      output += markup;
    }
    index = end + 1;
  }

  return sawElementMarkup ? output : null;
}

export class SVGElement extends Element {
  static SVG_CHANNEL_UNKNOWN = 0;
  static SVG_CHANNEL_R = 1;
  static SVG_CHANNEL_G = 2;
  static SVG_CHANNEL_B = 3;
  static SVG_CHANNEL_A = 4;
  static SVG_EDGEMODE_UNKNOWN = 0;
  static SVG_EDGEMODE_DUPLICATE = 1;
  static SVG_EDGEMODE_WRAP = 2;
  static SVG_EDGEMODE_NONE = 3;
  static SVG_FEBLEND_MODE_UNKNOWN = 0;
  static SVG_FEBLEND_MODE_NORMAL = 1;
  static SVG_FEBLEND_MODE_MULTIPLY = 2;
  static SVG_FEBLEND_MODE_SCREEN = 3;
  static SVG_FEBLEND_MODE_DARKEN = 4;
  static SVG_FEBLEND_MODE_LIGHTEN = 5;
  static SVG_FEBLEND_MODE_OVERLAY = 6;
  static SVG_FEBLEND_MODE_COLOR_DODGE = 7;
  static SVG_FEBLEND_MODE_COLOR_BURN = 8;
  static SVG_FEBLEND_MODE_HARD_LIGHT = 9;
  static SVG_FEBLEND_MODE_SOFT_LIGHT = 10;
  static SVG_FEBLEND_MODE_DIFFERENCE = 11;
  static SVG_FEBLEND_MODE_EXCLUSION = 12;
  static SVG_FEBLEND_MODE_HUE = 13;
  static SVG_FEBLEND_MODE_SATURATION = 14;
  static SVG_FEBLEND_MODE_COLOR = 15;
  static SVG_FEBLEND_MODE_LUMINOSITY = 16;
  static SVG_FEBLEND_TYPE_UNKNOWN = 0;
  static SVG_FEBLEND_TYPE_MATRIX = 1;
  static SVG_FEBLEND_TYPE_SATURATE = 2;
  static SVG_FEBLEND_TYPE_HUEROTATE = 3;
  static SVG_FEBLEND_TYPE_LUMINANCETOALPHA = 4;
  static SVG_FECOMPONENTTRANSFER_TYPE_UNKNOWN = 0;
  static SVG_FECOMPONENTTRANSFER_TYPE_IDENTITY = 1;
  static SVG_FECOMPONENTTRANSFER_TYPE_TABLE = 2;
  static SVG_FECOMPONENTTRANSFER_TYPE_DISCRETE = 3;
  static SVG_FECOMPONENTTRANSFER_TYPE_LINEAR = 4;
  static SVG_FECOMPONENTTRANSFER_TYPE_GAMMA = 5;
  static SVG_FECOMPOSITE_OPERATOR_UNKNOWN = 0;
  static SVG_FECOMPOSITE_OPERATOR_OVER = 1;
  static SVG_FECOMPOSITE_OPERATOR_IN = 2;
  static SVG_FECOMPOSITE_OPERATOR_OUT = 3;
  static SVG_FECOMPOSITE_OPERATOR_ATOP = 4;
  static SVG_FECOMPOSITE_OPERATOR_XOR = 5;
  static SVG_FECOMPOSITE_OPERATOR_ARITHMETIC = 6;
  static SVG_MARKERUNITS_UNKNOWN = 0;
  static SVG_MARKERUNITS_USERSPACEONUSE = 1;
  static SVG_MARKERUNITS_STROKEWIDTH = 2;
  static SVG_MARKER_ORIENT_UNKNOWN = 0;
  static SVG_MARKER_ORIENT_AUTO = 1;
  static SVG_MARKER_ORIENT_ANGLE = 2;
  static LENGTHADJUST_UNKNOWN = 0;
  static LENGTHADJUST_SPACING = 1;
  static LENGTHADJUST_SPACINGANDGLYPHS = 2;
  static SVG_MORPHOLOGY_OPERATOR_UNKNOWN = 0;
  static SVG_MORPHOLOGY_OPERATOR_ERODE = 1;
  static SVG_MORPHOLOGY_OPERATOR_DILATE = 2;
  static SVG_SPREADMETHOD_UNKNOWN = 0;
  static SVG_SPREADMETHOD_PAD = 1;
  static SVG_SPREADMETHOD_REFLECT = 2;
  static SVG_SPREADMETHOD_REPEAT = 3;
  static SVG_STITCHTYPE_UNKNOWN = 0;
  static SVG_STITCHTYPE_STITCH = 1;
  static SVG_STITCHTYPE_NOSTITCH = 2;
  static SVG_TURBULENCE_TYPE_UNKNOWN = 0;
  static SVG_TURBULENCE_TYPE_FRACTALNOISE = 1;
  static SVG_TURBULENCE_TYPE_TURBULENCE = 2;
}

export class SVGStyleElement extends SVGElement {
  #disabled = false;
  #sheet: CSSStyleSheet | null = null;
  #sheetText = "";

  get [Symbol.toStringTag](): string {
    return "SVGStyleElement";
  }

  get media(): string {
    return this.getAttribute("media") ?? "all";
  }

  set media(value: string) {
    this.setAttribute("media", String(value));
  }

  get type(): string {
    return this.getAttribute("type") ?? "text/css";
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }

  get title(): string {
    return this.getAttribute("title") ?? "";
  }

  set title(value: string) {
    this.setAttribute("title", String(value));
  }

  get disabled(): boolean {
    return this.#disabled;
  }

  set disabled(value: boolean) {
    this.#disabled = Boolean(value);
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

export class SVGScriptElement extends SVGElement {
  get [Symbol.toStringTag](): string {
    return "SVGScriptElement";
  }

  get type(): string {
    return this.getAttribute("type") ?? "";
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }
}

installSVGElementAccessors(SVGElement.prototype);

export class MathMLElement extends Element {}

interface HTMLElementState {
  checked?: boolean | null;
  customValidityMessage?: string;
  files?: FileList;
  height?: number;
  indeterminate?: boolean;
  popoverTargetElement?: HTMLElement | null;
  returnValue?: string;
  selected?: boolean | null;
  selectedIndex?: number | null;
  selectionDirection?: SelectionDirection;
  selectionEnd?: number;
  selectionStart?: number;
  selectionValueLength?: number;
  styleDisabled?: boolean;
  titleRawTextContent?: boolean;
  value?: string | null;
  width?: number;
}

type SelectionDirection = "backward" | "forward" | "none";

const htmlElementState = new WeakMap<HTMLElement, HTMLElementState>();

function getHTMLElementState(element: HTMLElement): HTMLElementState {
  let state = htmlElementState.get(element);
  if (!state) {
    state = {};
    htmlElementState.set(element, state);
  }
  return state;
}

function htmlElementToStringTag(localName: string): string | null {
  const mapped = HTML_TO_STRING_TAGS.get(localName);
  if (mapped) {
    return mapped;
  }
  if (/^[a-z][a-z0-9]*$/.test(localName)) {
    return `HTML${localName[0].toUpperCase()}${localName.slice(1)}Element`;
  }
  return null;
}

const HTML_TO_STRING_TAGS = new Map<string, string>([
  ["a", "HTMLAnchorElement"],
  ["area", "HTMLAreaElement"],
  ["audio", "HTMLAudioElement"],
  ["blockquote", "HTMLQuoteElement"],
  ["body", "HTMLBodyElement"],
  ["br", "HTMLBRElement"],
  ["button", "HTMLButtonElement"],
  ["canvas", "HTMLCanvasElement"],
  ["caption", "HTMLTableCaptionElement"],
  ["col", "HTMLTableColElement"],
  ["colgroup", "HTMLTableColElement"],
  ["data", "HTMLDataElement"],
  ["datalist", "HTMLDataListElement"],
  ["del", "HTMLModElement"],
  ["details", "HTMLDetailsElement"],
  ["dialog", "HTMLDialogElement"],
  ["dir", "HTMLDirectoryElement"],
  ["div", "HTMLDivElement"],
  ["fieldset", "HTMLFieldSetElement"],
  ["font", "HTMLFontElement"],
  ["form", "HTMLFormElement"],
  ["frame", "HTMLFrameElement"],
  ["frameset", "HTMLFrameSetElement"],
  ["h1", "HTMLHeadingElement"],
  ["h2", "HTMLHeadingElement"],
  ["h3", "HTMLHeadingElement"],
  ["h4", "HTMLHeadingElement"],
  ["h5", "HTMLHeadingElement"],
  ["h6", "HTMLHeadingElement"],
  ["head", "HTMLHeadElement"],
  ["hr", "HTMLHRElement"],
  ["html", "HTMLHtmlElement"],
  ["iframe", "HTMLIFrameElement"],
  ["img", "HTMLImageElement"],
  ["input", "HTMLInputElement"],
  ["ins", "HTMLModElement"],
  ["label", "HTMLLabelElement"],
  ["legend", "HTMLLegendElement"],
  ["li", "HTMLLIElement"],
  ["link", "HTMLLinkElement"],
  ["map", "HTMLMapElement"],
  ["marquee", "HTMLMarqueeElement"],
  ["menu", "HTMLMenuElement"],
  ["meta", "HTMLMetaElement"],
  ["meter", "HTMLMeterElement"],
  ["object", "HTMLObjectElement"],
  ["ol", "HTMLOListElement"],
  ["optgroup", "HTMLOptGroupElement"],
  ["option", "HTMLOptionElement"],
  ["output", "HTMLOutputElement"],
  ["p", "HTMLParagraphElement"],
  ["param", "HTMLParamElement"],
  ["picture", "HTMLPictureElement"],
  ["pre", "HTMLPreElement"],
  ["progress", "HTMLProgressElement"],
  ["q", "HTMLQuoteElement"],
  ["script", "HTMLScriptElement"],
  ["select", "HTMLSelectElement"],
  ["slot", "HTMLSlotElement"],
  ["source", "HTMLSourceElement"],
  ["span", "HTMLSpanElement"],
  ["style", "HTMLStyleElement"],
  ["table", "HTMLTableElement"],
  ["tbody", "HTMLTableSectionElement"],
  ["td", "HTMLTableCellElement"],
  ["template", "HTMLTemplateElement"],
  ["textarea", "HTMLTextAreaElement"],
  ["tfoot", "HTMLTableSectionElement"],
  ["th", "HTMLTableCellElement"],
  ["thead", "HTMLTableSectionElement"],
  ["time", "HTMLTimeElement"],
  ["title", "HTMLTitleElement"],
  ["tr", "HTMLTableRowElement"],
  ["track", "HTMLTrackElement"],
  ["ul", "HTMLUListElement"],
  ["video", "HTMLVideoElement"]
]);

function copyHTMLElementState(source: Node, clone: Node): void {
  if (!(source instanceof HTMLElement) || !(clone instanceof HTMLElement)) {
    return;
  }
  const state = htmlElementState.get(source);
  if (!state) {
    return;
  }
  htmlElementState.set(clone, {
    ...state,
    files: state.files ? new FileList(...state.files) : undefined
  });
}

function copyCloneState(source: Node, clone: Node, deep: boolean): void {
  copyHTMLElementState(source, clone);
  copyElementCloneState(source, clone, deep);
  if (!deep) {
    return;
  }
  const sourceChildren = [...source.childNodes];
  const cloneChildren = [...clone.childNodes];
  for (let index = 0; index < sourceChildren.length; index++) {
    const sourceChild = sourceChildren[index];
    const cloneChild = cloneChildren[index];
    if (sourceChild && cloneChild) {
      copyCloneState(sourceChild, cloneChild, true);
    }
  }
}

function copyElementCloneState(source: Node, clone: Node, deep: boolean): void {
  if (!(source instanceof Element) || !(clone instanceof Element)) {
    return;
  }
  copyElementSymbolProperty(source, clone, elementTagNameSymbol);
  copyElementSymbolProperty(source, clone, elementNamespaceURISymbol);
  const sourceShadowRoot = (source as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
  if (!(sourceShadowRoot instanceof ShadowRoot)) {
    return;
  }
  const existingCloneShadowRoot = (clone as unknown as Record<symbol, unknown>)[
    elementShadowRootSymbol
  ];
  let cloneShadowRoot: ShadowRoot;
  if (existingCloneShadowRoot instanceof ShadowRoot) {
    cloneShadowRoot = existingCloneShadowRoot;
  } else {
    cloneShadowRoot = clone.attachShadow({
      mode: sourceShadowRoot.mode,
      clonable: sourceShadowRoot.clonable,
      delegatesFocus: sourceShadowRoot.delegatesFocus,
      serializable: sourceShadowRoot.serializable,
      slotAssignment: sourceShadowRoot.slotAssignment
    } as ShadowRootInit & {
      clonable?: boolean;
      serializable?: boolean;
      slotAssignment?: "manual" | "named";
    });
  }
  if (!deep || !sourceShadowRoot.clonable) {
    return;
  }
  cloneShadowRoot.textContent = "";
  for (const child of sourceShadowRoot.childNodes) {
    cloneShadowRoot.appendChild(child.cloneNode(true));
  }
}

function copyElementSymbolProperty(source: Element, clone: Element, symbol: symbol): void {
  const descriptor = Object.getOwnPropertyDescriptor(source, symbol);
  if (!descriptor) {
    return;
  }
  Object.defineProperty(clone, symbol, descriptor);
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

  get [Symbol.toStringTag](): string {
    return htmlElementToStringTag(this.localName) ?? this.constructor.name;
  }

  get innerText(): string {
    return renderedInnerText(this);
  }

  set innerText(value: string) {
    this.textContent = String(value);
  }

  get accessKey(): string {
    return this.getAttribute("accesskey") ?? "";
  }

  set accessKey(value: string) {
    this.setAttribute("accesskey", String(value));
  }

  get contentEditable(): string {
    const value = (this.getAttribute("contenteditable") ?? "inherit").toLowerCase();
    return isValidContentEditableValue(value) ? value : "inherit";
  }

  set contentEditable(value: string) {
    const normalized = String(value).toLowerCase();
    if (!isValidContentEditableValue(normalized)) {
      throw new SyntaxError(
        `Failed to set the 'contentEditable' property on 'HTMLElement': The value provided ('${String(
          value
        )}') is not one of 'true', 'false', 'plaintext-only', or 'inherit'.`
      );
    }
    this.setAttribute("contenteditable", normalized);
  }

  get isContentEditable(): boolean {
    const value = this.contentEditable;
    if (value === "true" || value === "plaintext-only") {
      return true;
    }
    if (value === "false") {
      return false;
    }
    const parent = this.parentElement;
    return parent instanceof HTMLElement ? parent.isContentEditable : false;
  }

  get dir(): string {
    return this.getAttribute("dir") ?? "";
  }

  set dir(value: string) {
    this.setAttribute("dir", String(value));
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

  get inert(): boolean {
    return this.hasAttribute("inert");
  }

  set inert(value: boolean) {
    this.#toggleBooleanAttribute("inert", value);
  }

  get lang(): string {
    return this.getAttribute("lang") ?? "";
  }

  set lang(value: string) {
    this.setAttribute("lang", String(value));
  }

  get title(): string {
    return this.getAttribute("title") ?? "";
  }

  set title(value: string) {
    this.setAttribute("title", String(value));
  }

  get popover(): string | null {
    const value = this.getAttribute("popover");
    if (value === null) {
      return null;
    }
    if (value === "" || value === "auto") {
      return "auto";
    }
    return value === "manual" ? "manual" : "manual";
  }

  set popover(value: string | null) {
    if (value === null) {
      this.removeAttribute("popover");
      return;
    }
    this.setAttribute("popover", String(value));
  }

  get popoverTargetElement(): HTMLElement | null {
    return htmlElementState.get(this)?.popoverTargetElement ?? null;
  }

  set popoverTargetElement(value: HTMLElement | null) {
    if (value !== null && !(value instanceof HTMLElement)) {
      throw new TypeError(
        "Failed to set the 'popoverTargetElement' property on 'HTMLInputElement': Failed to convert value to 'Element'."
      );
    }
    getHTMLElementState(this).popoverTargetElement = value;
  }

  get popoverTargetAction(): string {
    const value = this.getAttribute("popovertargetaction");
    return value === "hide" || value === "show" || value === "toggle" ? value : "toggle";
  }

  set popoverTargetAction(value: string) {
    this.setAttribute("popovertargetaction", String(value));
  }

  get open(): boolean {
    return this.hasAttribute("open");
  }

  set open(value: boolean) {
    const wasOpen = this.open;
    this.#toggleBooleanAttribute("open", value);
    if (this.localName === "details" && wasOpen !== this.open) {
      this.dispatchEvent(new Event("toggle"));
    }
  }

  get returnValue(): string {
    return htmlElementState.get(this)?.returnValue ?? "";
  }

  set returnValue(value: string) {
    getHTMLElementState(this).returnValue = String(value);
  }

  show(): void {
    this.open = true;
  }

  showModal(): void {
    this.open = true;
  }

  close(returnValue?: string): void {
    this.returnValue = returnValue === undefined ? "" : String(returnValue);
    if (!this.open) {
      return;
    }
    this.open = false;
    if (this.localName === "dialog") {
      this.dispatchEvent(new Event("close"));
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

  get autocomplete(): string {
    return this.getAttribute("autocomplete") ?? "";
  }

  set autocomplete(value: string) {
    this.setAttribute("autocomplete", String(value));
  }

  get autofocus(): boolean {
    return this.hasAttribute("autofocus");
  }

  set autofocus(value: boolean) {
    this.#toggleBooleanAttribute("autofocus", value);
  }

  get htmlFor(): string {
    return this.getAttribute("for") ?? "";
  }

  set htmlFor(value: string) {
    this.setAttribute("for", String(value));
  }

  get formAction(): string {
    const value = this.getAttribute("formaction");
    if (value === null) {
      return this.ownerDocument?.URL ?? "";
    }
    const base = this.ownerDocument?.URL ?? "about:blank";
    try {
      return new globalThis.URL(value, base).href;
    } catch {
      return base.startsWith("about:") ? "" : value;
    }
  }

  set formAction(value: string) {
    this.setAttribute("formaction", String(value));
  }

  get formEnctype(): string {
    return this.getAttribute("formenctype") ?? "";
  }

  set formEnctype(value: string) {
    this.setAttribute("formenctype", String(value));
  }

  get formMethod(): string {
    return this.getAttribute("formmethod") ?? "";
  }

  set formMethod(value: string) {
    this.setAttribute("formmethod", String(value));
  }

  get formNoValidate(): boolean {
    return this.hasAttribute("formnovalidate");
  }

  set formNoValidate(value: boolean) {
    this.#toggleBooleanAttribute("formnovalidate", value);
  }

  get formTarget(): string {
    return this.getAttribute("formtarget") ?? "";
  }

  set formTarget(value: string) {
    this.setAttribute("formtarget", String(value));
  }

  get inputMode(): string {
    return this.getAttribute("inputmode") ?? "";
  }

  set inputMode(value: string) {
    this.setAttribute("inputmode", String(value));
  }

  get min(): string {
    return this.getAttribute("min") ?? "";
  }

  set min(value: string) {
    this.setAttribute("min", String(value));
  }

  get max(): string {
    return this.getAttribute("max") ?? "";
  }

  set max(value: string) {
    this.setAttribute("max", String(value));
  }

  get minLength(): number {
    return parseReflectedInteger(this.getAttribute("minlength"), -1);
  }

  set minLength(value: number) {
    this.setAttribute("minlength", String(normalizeReflectedInteger(value, 0)));
  }

  get maxLength(): number {
    return parseReflectedInteger(this.getAttribute("maxlength"), -1);
  }

  set maxLength(value: number) {
    this.setAttribute("maxlength", String(normalizeReflectedInteger(value, 0)));
  }

  get tabIndex(): number {
    return parseReflectedInteger(this.getAttribute("tabindex"), defaultTabIndexFor(this));
  }

  set tabIndex(value: number) {
    this.setAttribute("tabindex", String(normalizeReflectedInteger(value, 0)));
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
    if (this.localName === "input") {
      if (this.type.toLowerCase() === "file") {
        const file = getHTMLElementState(this).files?.[0];
        const name =
          typeof file === "object" && file !== null ? (file as { name?: unknown }).name : "";
        return typeof name === "string" && name ? `/fake/path/${name}` : "";
      }
      const stateValue = htmlElementState.get(this)?.value;
      if (stateValue !== undefined && stateValue !== null) {
        return stateValue;
      }
      const type = this.type.toLowerCase();
      if ((type === "checkbox" || type === "radio") && !this.hasAttribute("value")) {
        return "on";
      }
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
    if (this.localName === "option") {
      this.setAttribute("value", nextValue);
      return;
    }
    if (this.localName === "input") {
      const type = this.type.toLowerCase();
      if (isAttributeBackedInputType(type)) {
        this.setAttribute("value", nextValue);
        return;
      }
      if (type === "file") {
        if (nextValue !== "") {
          throw new DOMException(
            'Input elements of type "file" may only programmatically set the value to empty string.',
            "InvalidStateError"
          );
        }
        getHTMLElementState(this).files = new FileList();
        return;
      }
      if (type === "email") {
        getHTMLElementState(this).value = this.multiple
          ? nextValue
              .split(",")
              .map((part) => part.trim())
              .join(",")
          : nextValue.trim();
        setSelectionToEnd(this);
        return;
      }
      if (type === "url") {
        getHTMLElementState(this).value = nextValue.trim().replace(/[\r\n]/g, "");
        setSelectionToEnd(this);
        return;
      }
      if (isTextSelectionInputType(type)) {
        getHTMLElementState(this).value = nextValue.replace(/[\r\n]/g, "");
        setSelectionToEnd(this);
        return;
      }
      if (type === "color") {
        getHTMLElementState(this).value = /^#[\da-f]{6}$/i.test(nextValue) ? nextValue : "#000000";
        return;
      }
      if (type === "range") {
        getHTMLElementState(this).value = sanitizeInputValue(this, nextValue);
        return;
      }
      if (["date", "datetime-local", "month", "number", "time", "week"].includes(type)) {
        getHTMLElementState(this).value = sanitizeInputValue(this, nextValue);
        return;
      }
    }
    getHTMLElementState(this).value = nextValue;
    if (isTextSelectionElement(this)) {
      setSelectionToEnd(this);
    }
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
    const checked = Boolean(value);
    getHTMLElementState(this).checked = checked;
    if (checked && this.localName === "input" && this.type.toLowerCase() === "radio") {
      for (const radio of radioGroupElementsFor(this)) {
        if (radio !== this) {
          getHTMLElementState(radio).checked = false;
        }
      }
    }
  }

  get defaultChecked(): boolean {
    return this.hasAttribute("checked");
  }

  set defaultChecked(value: boolean) {
    this.#toggleBooleanAttribute("checked", value);
  }

  get indeterminate(): boolean {
    return htmlElementState.get(this)?.indeterminate ?? false;
  }

  set indeterminate(value: boolean) {
    getHTMLElementState(this).indeterminate = Boolean(value);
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
    const explicit = optionExplicitSelected(this);
    if (explicit) {
      return true;
    }
    if (htmlElementState.get(this)?.selected === false) {
      return false;
    }
    if (this.localName !== "option") {
      return false;
    }
    const select = this.closest("select");
    if (!(select instanceof HTMLElement) || select.multiple) {
      return false;
    }
    const options = optionElementsFor(select);
    if (options.some((option) => optionExplicitSelected(option))) {
      return false;
    }
    if (htmlElementState.get(select)?.selectedIndex === -1) {
      return false;
    }
    return options[0] === this;
  }

  set selected(value: boolean) {
    const selected = Boolean(value);
    getHTMLElementState(this).selected = selected;
    if (this.localName === "option") {
      syncOwnerSelectAfterOptionSelected(this, selected);
    }
  }

  get selectedIndex(): number {
    const options = [...(this.options ?? [])];
    if (options.length === 0) {
      return -1;
    }
    const selectedIndex = options.findIndex((option) => optionExplicitSelected(option));
    if (selectedIndex !== -1) {
      return selectedIndex;
    }
    return htmlElementState.get(this)?.selectedIndex === -1 ? -1 : 0;
  }

  set selectedIndex(value: number) {
    const selectedIndex = Number(value);
    if (!Number.isFinite(selectedIndex)) {
      return;
    }
    const options = [...(this.options ?? [])];
    if (selectedIndex < 0 || selectedIndex >= options.length) {
      getHTMLElementState(this).selectedIndex = -1;
      options.forEach((option) => {
        option.selected = false;
      });
      return;
    }
    getHTMLElementState(this).selectedIndex = selectedIndex;
    options.forEach((option, index) => {
      option.selected = index === selectedIndex;
    });
  }

  get options(): NativeNodeList<HTMLElement> | undefined {
    if (this.localName !== "select") {
      return undefined;
    }
    flushPendingElementInit(this);
    const list = new NativeNodeList(
      this._document,
      this._document._native.optionElementIds(this._id)
    ) as NativeNodeList<HTMLElement> & { selectedIndex: number };
    Object.defineProperty(list, "selectedIndex", {
      configurable: true,
      enumerable: false,
      get: () => this.selectedIndex,
      set: (value: number) => {
        this.selectedIndex = value;
      }
    });
    Object.defineProperty(list, "add", {
      configurable: true,
      enumerable: false,
      value: (element: HTMLElement, before?: HTMLElement | number | null) => {
        (this as unknown as HTMLSelectElement).add(element, before);
      }
    });
    Object.defineProperty(list, "remove", {
      configurable: true,
      enumerable: false,
      value: (index: number) => {
        (this as unknown as HTMLSelectElement).remove(index);
      }
    });
    return list;
  }

  get selectedOptions(): NativeNodeList<HTMLElement> | undefined {
    if (this.localName !== "select") {
      return undefined;
    }
    const options = optionElementsFor(this);
    const selected = this.multiple
      ? options.filter((option) => option.selected)
      : options.filter((option) => option.selected).slice(0, 1);
    return new NativeNodeList(
      this._document,
      selected.map((option) => option._nativeId)
    );
  }

  get text(): string {
    return this.textContent;
  }

  set text(value: string) {
    this.textContent = String(value);
  }

  get selectionStart(): number | null {
    if (!isTextSelectionElement(this)) {
      return null;
    }
    syncSelectionForCurrentValue(this);
    return clampSelectionOffset(htmlElementState.get(this)?.selectionStart, this.value.length);
  }

  set selectionStart(value: number | null) {
    if (!isTextSelectionElement(this)) {
      return;
    }
    const state = getHTMLElementState(this);
    const start = clampSelectionOffset(value, this.value.length);
    const end = clampSelectionOffset(state.selectionEnd, this.value.length);
    state.selectionStart = start;
    state.selectionEnd = Math.max(start, end);
    state.selectionValueLength = this.value.length;
  }

  get selectionEnd(): number | null {
    if (!isTextSelectionElement(this)) {
      return null;
    }
    syncSelectionForCurrentValue(this);
    return clampSelectionOffset(htmlElementState.get(this)?.selectionEnd, this.value.length);
  }

  set selectionEnd(value: number | null) {
    if (!isTextSelectionElement(this)) {
      return;
    }
    const state = getHTMLElementState(this);
    const end = clampSelectionOffset(value, this.value.length);
    const start = clampSelectionOffset(state.selectionStart, this.value.length);
    state.selectionEnd = end;
    state.selectionStart = Math.min(start, end);
    state.selectionValueLength = this.value.length;
  }

  get selectionDirection(): SelectionDirection | null {
    return isTextSelectionElement(this)
      ? (htmlElementState.get(this)?.selectionDirection ?? "none")
      : null;
  }

  set selectionDirection(value: SelectionDirection | null) {
    if (!isTextSelectionElement(this)) {
      return;
    }
    getHTMLElementState(this).selectionDirection =
      value === "backward" || value === "forward" ? value : "none";
  }

  select(): void {
    if (!isTextSelectionElement(this)) {
      return;
    }
    this.setSelectionRange(0, this.value.length, "none");
  }

  setSelectionRange(
    start: number,
    end: number,
    direction: SelectionDirection | null = "none"
  ): void {
    if (!isTextSelectionElement(this)) {
      return;
    }
    const state = getHTMLElementState(this);
    state.selectionStart = clampSelectionOffset(start, this.value.length);
    state.selectionEnd = clampSelectionOffset(end, this.value.length);
    if (state.selectionEnd < state.selectionStart) {
      state.selectionStart = state.selectionEnd;
    }
    state.selectionDirection =
      direction === "backward" || direction === "forward" ? direction : "none";
    state.selectionValueLength = this.value.length;
    this.dispatchEvent(new Event("select", { bubbles: true }));
  }

  setRangeText(
    replacement: string,
    start: number = this.selectionStart ?? 0,
    end: number = this.selectionEnd ?? 0,
    selectionMode: "end" | "preserve" | "select" | "start" = "preserve"
  ): void {
    if (!isTextSelectionElement(this)) {
      return;
    }
    const value = this.value;
    const normalizedStart = clampSelectionOffset(start, value.length);
    const normalizedEnd = clampSelectionOffset(end, value.length);
    const rangeStart = Math.min(normalizedStart, normalizedEnd);
    const rangeEnd = Math.max(normalizedStart, normalizedEnd);
    const oldSelectionStart = this.selectionStart ?? value.length;
    const oldSelectionEnd = this.selectionEnd ?? value.length;
    const nextValue = `${value.slice(0, rangeStart)}${String(replacement)}${value.slice(rangeEnd)}`;
    const replacementEnd = rangeStart + String(replacement).length;
    const delta = nextValue.length - value.length;

    this.value = nextValue;

    switch (selectionMode) {
      case "select":
        this.setSelectionRange(rangeStart, nextValue.length, "none");
        break;
      case "start":
        this.setSelectionRange(rangeStart, rangeStart, "none");
        break;
      case "end":
        this.setSelectionRange(nextValue.length, nextValue.length, "none");
        break;
      default:
        this.setSelectionRange(
          oldSelectionStart > rangeEnd ? oldSelectionStart + delta : replacementEnd,
          oldSelectionEnd > rangeEnd ? oldSelectionEnd + delta : replacementEnd,
          "none"
        );
        break;
    }
  }

  get valueAsDate(): Date | null {
    if (this.localName !== "input") {
      return null;
    }
    return inputValueAsDate(this.type.toLowerCase(), this.value);
  }

  set valueAsDate(value: Date | null) {
    if (this.localName !== "input") {
      return;
    }
    const type = this.type.toLowerCase();
    const serialized = inputDateToValue(type, value);
    if (serialized === undefined) {
      throw new DOMException(
        "Failed to set the 'valueAsDate' property on 'HTMLInputElement': This input element does not support Date values.",
        "InvalidStateError"
      );
    }
    this.value = serialized;
  }

  get valueAsNumber(): number {
    if (this.localName !== "input") {
      return Number.NaN;
    }
    return inputValueAsNumber(this.type.toLowerCase(), this.value, this);
  }

  set valueAsNumber(value: number) {
    if (this.localName !== "input") {
      return;
    }
    const number = Number(value);
    const type = this.type.toLowerCase();
    const serialized = inputNumberToValue(type, number, this);
    if (serialized === null) {
      throw new DOMException(
        "Failed to set the 'valueAsNumber' property on 'HTMLInputElement': This input element does not support Number values.",
        "InvalidStateError"
      );
    }
    this.value = serialized;
  }

  stepUp(increment = 1): void {
    stepInputValue(this, increment, 1);
  }

  stepDown(increment = 1): void {
    stepInputValue(this, increment, -1);
  }

  get form(): HTMLElement | null {
    if (this.localName === "label") {
      const controlForm = this.control?.form ?? null;
      if (controlForm) {
        return controlForm;
      }
      const form = this.closest("form");
      return form instanceof HTMLElement ? form : null;
    }
    if (!isFormAssociatedElement(this)) {
      return null;
    }
    const formId = this.getAttribute("form");
    if (formId) {
      if (!this.isConnected) {
        return null;
      }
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
    flushPendingElementInit(this);
    const ids = this._document._native.formControlIds(this._id);
    syncFormNamedProperties(this, ids);
    return new NativeNodeList(
      this._document,
      () => this._document._native.formControlIds(this._id),
      ids,
      { namedItemMode: "radio" }
    );
  }

  get control(): HTMLElement | null {
    if (this.localName !== "label") {
      return null;
    }
    flushPendingElementInit(this);
    const id = this._document._native.labelControlId(this._id);
    return id == null ? null : (this._document._wrap(id) as HTMLElement);
  }

  get labels(): NativeNodeList<HTMLElement> | undefined {
    if (!isLabelableElement(this)) {
      return undefined;
    }
    flushPendingElementInit(this);
    return new NativeNodeList(this._document, this._document._native.labelIdsForControl(this._id));
  }

  get validity(): ValidityState | undefined {
    if (!hasValidityState(this)) {
      return undefined;
    }
    return new ValidityState({
      customError: (htmlElementState.get(this)?.customValidityMessage ?? "") !== "",
      patternMismatch: this.#isPatternMismatch(),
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
    if (!hasValidityState(this)) {
      return undefined;
    }
    return !isBarredFromConstraintValidation(this);
  }

  setCustomValidity(message: string): void {
    getHTMLElementState(this).customValidityMessage = String(message);
  }

  checkValidity(): boolean {
    if (this.localName === "form") {
      let valid = true;
      const checkedRadioGroups = new Set<string>();
      for (const element of this.elements ?? []) {
        if (
          element.localName === "input" &&
          element.type.toLowerCase() === "radio" &&
          element.hasAttribute("required")
        ) {
          const groupName = element.name || `__radio_${element._nativeId}`;
          if (checkedRadioGroups.has(groupName)) {
            continue;
          }
          checkedRadioGroups.add(groupName);
          const group = radioGroupElementsFor(element);
          const groupValid = group.some((radio) => radio.checked);
          if (!groupValid) {
            element.dispatchEvent(new Event("invalid", { bubbles: true, cancelable: true }));
            valid = false;
          }
          continue;
        }
        valid = element.checkValidity() && valid;
      }
      return valid;
    }
    if (!hasValidityState(this)) {
      return true;
    }
    if (isBarredFromConstraintValidation(this)) {
      return true;
    }
    const valid = this.validity?.valid ?? true;
    if (!valid) {
      this.dispatchEvent(new Event("invalid", { bubbles: true, cancelable: true }));
    }
    return valid;
  }

  reportValidity(): boolean {
    return this.checkValidity();
  }

  dispatchEvent(event: Event): boolean {
    if (
      event.type !== "click" ||
      this.localName !== "input" ||
      !["checkbox", "radio"].includes(this.type.toLowerCase())
    ) {
      const result = super.dispatchEvent(event);
      if (result && event.type === "click") {
        activateLabelControlForClick(this);
        activateDetailsForClick(this);
        activateFormControlForClick(this);
      }
      return result;
    }

    const type = this.type.toLowerCase();
    const group =
      type === "radio"
        ? radioGroupElementsFor(this).map((radio) => [radio, radio.checked] as const)
        : [];
    const previousChecked = this.checked;
    const previousIndeterminate = this.indeterminate;
    if (type === "checkbox") {
      this.checked = !this.checked;
    } else {
      this.checked = true;
    }
    this.indeterminate = false;
    const result = super.dispatchEvent(event);
    if (!result) {
      if (type === "radio") {
        for (const [radio, checked] of group) {
          getHTMLElementState(radio).checked = checked;
        }
      } else {
        getHTMLElementState(this).checked = previousChecked;
      }
      this.indeterminate = previousIndeterminate;
    }
    if (result && this.checked !== previousChecked && this.isConnected) {
      super.dispatchEvent(new Event("input", { bubbles: true }));
      super.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return result;
  }

  click(): void {
    this.dispatchEvent(
      new PointerEvent("click", { bubbles: true, cancelable: true, composed: true })
    );
  }

  submit(): void {
    this.requestSubmit();
  }

  requestSubmit(submitter: HTMLElement | null = null): void {
    if (this.localName !== "form") {
      return;
    }
    const effectiveSubmitter = submitter ?? this;
    const skipsValidation = this.hasAttribute("novalidate") || Boolean(submitter?.formNoValidate);
    if (!skipsValidation && !this.checkValidity()) {
      return;
    }
    const event = new SubmitEvent("submit", {
      bubbles: true,
      cancelable: true,
      submitter: effectiveSubmitter
    });
    if (!this.dispatchEvent(event)) {
      return;
    }
    if ((this.getAttribute("method") ?? "get").toLowerCase() === "dialog") {
      const dialog = this.closest("dialog") as HTMLElement | null;
      dialog?.close(submitter?.value ?? "");
      return;
    }
    submitFormToLocation(this, submitter);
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
    focusElement(this);
  }

  blur(): void {
    blurElement(this);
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
      return;
    }
    if (this.localName === "output") {
      this.value = this.defaultValue;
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

  #isPatternMismatch(): boolean {
    if (this.localName !== "input" || this.value === "") {
      return false;
    }
    const pattern = this.getAttribute("pattern");
    if (!pattern) {
      return false;
    }
    try {
      return !new RegExp(`^(?:${pattern})$`, "u").test(this.value);
    } catch {
      return false;
    }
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

function focusElement(element: Element): void {
  const document = element.ownerDocument;
  if (!document || !isConnectedForFocus(element)) {
    return;
  }
  if (
    (element instanceof HTMLElement && isDisabledFormElement(element)) ||
    isInertElement(element)
  ) {
    return;
  }

  const previous = document._activeElementRaw();
  if (previous === element) {
    return;
  }
  const relatedTarget = previous && isConnectedForFocus(previous) ? previous : null;
  if (previous && !isConnectedForFocus(previous)) {
    document._setActiveElement(null);
  }
  if (relatedTarget) {
    blurFocusedElement(relatedTarget, element);
  }

  document._setActiveElement(element);
  element.dispatchEvent(new FocusEvent("focus", { composed: true, relatedTarget }));
  element.dispatchEvent(
    new FocusEvent("focusin", { bubbles: true, composed: true, relatedTarget })
  );
}

function blurElement(element: Element): void {
  const document = element.ownerDocument;
  if (!document || document._activeElementRaw() !== element) {
    return;
  }
  if (!isConnectedForFocus(element)) {
    document._setActiveElement(null);
    return;
  }
  blurFocusedElement(element, null);
}

function blurFocusedElement(element: Element, relatedTarget: Element | null): void {
  element.ownerDocument?._setActiveElement(null);
  element.dispatchEvent(new FocusEvent("blur", { composed: true, relatedTarget }));
  element.dispatchEvent(
    new FocusEvent("focusout", { bubbles: true, composed: true, relatedTarget })
  );
}

function isConnectedForFocus(element: Element): boolean {
  if (element.isConnected) {
    return true;
  }
  const root = element.getRootNode();
  return root instanceof ShadowRoot && isConnectedForFocus(root.host);
}

function documentActiveElement(element: Element): Element {
  let active = element;
  let root = active.getRootNode();
  while (root instanceof ShadowRoot) {
    active = root.host;
    root = active.getRootNode();
  }
  return active;
}

function parseReflectedInteger(value: string | null, fallback: number): number {
  if (value === null) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function isValidContentEditableValue(value: string): boolean {
  return value === "true" || value === "false" || value === "plaintext-only" || value === "inherit";
}

function defaultTabIndexFor(element: HTMLElement): number {
  if (
    ["button", "input", "select", "textarea"].includes(element.localName) ||
    element.localName === "iframe" ||
    element.localName === "area" ||
    element.localName === "audio" ||
    element.localName === "object" ||
    element.localName === "a" ||
    element.localName === "video"
  ) {
    return 0;
  }
  return -1;
}

const validIframeSandboxFlags = new Set([
  "allow-downloads",
  "allow-forms",
  "allow-modals",
  "allow-orientation-lock",
  "allow-pointer-lock",
  "allow-popups",
  "allow-popups-to-escape-sandbox",
  "allow-presentation",
  "allow-same-origin",
  "allow-scripts",
  "allow-storage-access-by-user-activation",
  "allow-top-navigation",
  "allow-top-navigation-by-user-activation",
  "allow-top-navigation-to-custom-protocols"
]);

function reportInvalidIframeSandboxFlags(element: HTMLElement, value: string): void {
  const invalid = Array.from(new Set(value.split(/\s+/).filter(Boolean))).filter(
    (flag) => !validIframeSandboxFlags.has(flag)
  );
  if (invalid.length === 0) {
    return;
  }
  const quoted = invalid.map((flag) => `'${flag}'`).join(", ");
  const description =
    invalid.length === 1 ? `${quoted} is an invalid sandbox flag.` : `${quoted} are invalid sandbox flags.`;
  const printer = element.ownerDocument?.defaultView.happyDOM.virtualConsolePrinter;
  printer?._clear();
  printer?._write(`Error while parsing the 'sandbox' attribute: ${description}\n`);
}

function isInertElement(element: Element): boolean {
  let current: Element | null = element;
  while (current) {
    if (current instanceof HTMLElement && current.inert) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

function normalizeReflectedInteger(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

function isAttributeBackedInputType(type: string): boolean {
  return ["button", "checkbox", "hidden", "image", "radio", "reset", "submit"].includes(type);
}

function isTextSelectionInputType(type: string): boolean {
  return ["password", "search", "tel", "text", "url"].includes(type);
}

function isTextSelectionElement(element: HTMLElement): boolean {
  if (element.localName === "textarea") {
    return true;
  }
  return element.localName === "input" && isTextSelectionInputType(element.type.toLowerCase());
}

function clampSelectionOffset(value: unknown, length: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return length;
  }
  return Math.max(0, Math.min(Math.trunc(parsed), length));
}

function setSelectionToEnd(element: HTMLElement): void {
  const state = getHTMLElementState(element);
  const length = element.value.length;
  state.selectionStart = length;
  state.selectionEnd = length;
  state.selectionDirection = "none";
  state.selectionValueLength = length;
}

function syncSelectionForCurrentValue(element: HTMLElement): void {
  const state = getHTMLElementState(element);
  const previousLength = state.selectionValueLength;
  const length = element.value.length;
  if (
    previousLength !== undefined &&
    previousLength !== length &&
    state.selectionStart === previousLength &&
    state.selectionEnd === previousLength &&
    state.selectionDirection === "none"
  ) {
    state.selectionStart = length;
    state.selectionEnd = length;
    state.selectionValueLength = length;
  }
}

function sanitizeRangeValue(element: HTMLElement, value: string): string {
  const min = Number.parseFloat(element.min);
  const max = Number.parseFloat(element.max);
  const fallbackMin = Number.isFinite(min) ? min : 0;
  const fallbackMax = Number.isFinite(max) ? max : 100;
  const midpoint = fallbackMin + (fallbackMax - fallbackMin) / 2;
  const parsed = Number.parseFloat(value);
  const number = Number.isFinite(parsed) ? parsed : midpoint;
  return String(Math.min(fallbackMax, Math.max(fallbackMin, number)));
}

export function sanitizeInputValue(element: HTMLElement, value: string): string {
  const type = element.type.toLowerCase();
  const nextValue = value === null ? "" : String(value);
  switch (type) {
    case "number":
      return nextValue === "" || isValidNumberValue(nextValue) ? nextValue : "";
    case "range":
      return sanitizeRangeValue(element, nextValue);
    case "date":
      return isValidDateValue(nextValue) ? nextValue : "";
    case "datetime-local":
      return normalizeDateTimeLocalValue(nextValue);
    case "month":
      return sanitizeMonthValue(element, nextValue);
    case "time":
      return normalizeTimeValue(nextValue);
    case "week":
      return sanitizeWeekValue(element, nextValue);
    default:
      return nextValue;
  }
}

function inputValueAsNumber(type: string, value: string, element: HTMLElement): number {
  if (value === "" && type !== "range") {
    return Number.NaN;
  }
  switch (type) {
    case "number":
    case "range": {
      const number = Number(value || sanitizeRangeValue(element, ""));
      return Number.isFinite(number) ? number : Number.NaN;
    }
    case "date":
      return dateValueAsNumber(value);
    case "datetime-local":
      return dateTimeLocalValueAsNumber(value);
    case "month":
      return monthValueAsNumber(value);
    case "time":
      return timeValueAsNumber(value);
    case "week":
      return weekValueAsNumber(value);
    default:
      return Number.NaN;
  }
}

function inputNumberToValue(type: string, value: number, element: HTMLElement): string | null {
  const supported = ["date", "datetime-local", "month", "number", "range", "time", "week"];
  if (!supported.includes(type)) {
    return null;
  }
  if (!Number.isFinite(value)) {
    return type === "range" ? sanitizeRangeValue(element, "") : "";
  }
  switch (type) {
    case "date":
      return new Date(value).toISOString().slice(0, 10);
    case "datetime-local":
      return new Date(value).toISOString().slice(0, 16);
    case "month": {
      const year = 1970 + Math.floor(value / 12);
      const month = (value % 12) + 1;
      return `${year}-${String(month).padStart(2, "0")}`;
    }
    case "time":
      return numberToTimeValue(value);
    case "week":
      return numberToWeekValue(value);
    default:
      return String(value);
  }
}

function stepInputValue(element: HTMLElement, increment: number, direction: 1 | -1): void {
  if (element.localName !== "input") {
    return;
  }
  const type = element.type.toLowerCase();
  if (type !== "number" && type !== "range") {
    throw new DOMException("This form element is not steppable.");
  }

  const normalizedIncrement = Number(increment);
  if (!Number.isFinite(normalizedIncrement) || normalizedIncrement === 0) {
    return;
  }

  const step = inputStepValue(element);
  const min = Number.parseFloat(element.min);
  const max = Number.parseFloat(element.max);
  const base = Number.isFinite(min) ? min : 0;
  const current = Number.parseFloat(element.value);
  const value = Number.isFinite(current) ? current : 0;
  const offset = (value - base) / step;
  const aligned = isNearlyInteger(offset);
  let wholeIncrement = Math.trunc(Math.abs(normalizedIncrement));
  if (wholeIncrement === 0) {
    return;
  }
  if (value < 0 && Number.isFinite(min) && min < 0) {
    wholeIncrement = 1;
  }

  let nextIndex =
    direction === 1
      ? Math.ceil(offset - FLOAT_EPSILON) + (aligned ? wholeIncrement : wholeIncrement - 1)
      : Math.floor(offset + FLOAT_EPSILON) - (aligned ? wholeIncrement : wholeIncrement - 1);

  if (Number.isFinite(max)) {
    nextIndex = Math.min(nextIndex, Math.floor((max - base) / step + FLOAT_EPSILON));
  }
  if (Number.isFinite(min)) {
    nextIndex = Math.max(nextIndex, Math.ceil((min - base) / step - FLOAT_EPSILON));
  }

  element.value = serializeSteppedNumber(base + nextIndex * step);
}

const FLOAT_EPSILON = 1e-10;

function inputStepValue(element: HTMLElement): number {
  const step = Number.parseFloat(element.getAttribute("step") ?? "");
  return Number.isFinite(step) && step > 0 ? step : 1;
}

function isNearlyInteger(value: number): boolean {
  return Math.abs(value - Math.round(value)) < FLOAT_EPSILON;
}

function serializeSteppedNumber(value: number): string {
  return String(Number(value.toFixed(12)));
}

function inputValueAsDate(type: string, value: string): Date | null {
  if (value === "") {
    return null;
  }
  switch (type) {
    case "date": {
      const number = dateValueAsNumber(value);
      return Number.isNaN(number) ? null : new Date(number);
    }
    case "month": {
      const number = monthValueAsNumber(value);
      if (Number.isNaN(number)) {
        return null;
      }
      const year = 1970 + Math.floor(number / 12);
      const month = (number % 12) + 1;
      return new Date(Date.UTC(year, month - 1, 1));
    }
    case "time": {
      const number = timeValueAsNumber(value);
      return Number.isNaN(number) ? null : new Date(number);
    }
    case "week": {
      const number = weekValueAsNumber(value);
      return Number.isNaN(number) ? null : new Date(number);
    }
    default:
      return null;
  }
}

function inputDateToValue(type: string, value: Date | null): string | undefined {
  if (!["date", "month", "time", "week"].includes(type)) {
    return undefined;
  }
  if (value === null) {
    return "";
  }
  if (typeof value !== "object") {
    throw new TypeError(
      "Failed to set the 'valueAsDate' property on 'HTMLInputElement': Failed to convert value to 'object'."
    );
  }
  if (!(value instanceof Date)) {
    throw new TypeError(
      "Failed to set the 'valueAsDate' property on 'HTMLInputElement': The provided value is not a Date."
    );
  }
  switch (type) {
    case "date":
      return value.toISOString().slice(0, 10);
    case "month":
      return value.toISOString().slice(0, 7);
    case "time":
      return numberToTimeValue(
        value.getUTCHours() * 3_600_000 +
          value.getUTCMinutes() * 60_000 +
          value.getUTCSeconds() * 1000 +
          value.getUTCMilliseconds()
      );
    case "week":
      return numberToWeekValue(value.getTime());
    default:
      return undefined;
  }
}

function dateValueAsNumber(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function dateTimeLocalValueAsNumber(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
    value
  );
  if (!match) {
    return Number.NaN;
  }
  return Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6] ?? 0),
    Number((match[7] ?? "").padEnd(3, "0"))
  );
}

function monthValueAsNumber(value: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  return (Number(match[1]) - 1970) * 12 + Number(match[2]) - 1;
}

function timeValueAsNumber(value: string): number {
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  return (
    Number(match[1]) * 60 * 60 * 1000 +
    Number(match[2]) * 60 * 1000 +
    Number(match[3] ?? 0) * 1000 +
    Number((match[4] ?? "").padEnd(3, "0"))
  );
}

function weekValueAsNumber(value: string): number {
  const match = /^(\d{4})-W(\d{2})$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  return isoWeekStart(Number(match[1]), Number(match[2])).getTime();
}

function numberToTimeValue(value: number): string {
  const hours = Math.floor(value / 3_600_000);
  const minutes = Math.floor((value % 3_600_000) / 60_000);
  const seconds = Math.floor((value % 60_000) / 1000);
  const milliseconds = Math.floor(value % 1000);
  const base = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  if (milliseconds > 0) {
    return `${base}:${String(seconds).padStart(2, "0")}.${String(milliseconds).padStart(3, "0").replace(/0+$/, "")}`;
  }
  return seconds > 0 ? `${base}:${String(seconds).padStart(2, "0")}` : base;
}

function numberToWeekValue(value: number): string {
  const date = new Date(value);
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function isoWeekStart(year: number, week: number): Date {
  const fourthOfJanuary = new Date(Date.UTC(year, 0, 4));
  const day = fourthOfJanuary.getUTCDay() || 7;
  const monday = new Date(fourthOfJanuary);
  monday.setUTCDate(fourthOfJanuary.getUTCDate() - day + 1 + (week - 1) * 7);
  return monday;
}

export function inputDateIsoWeek(date: Date): string {
  return numberToWeekValue(date.getTime());
}

export function inputIsoWeekDate(value: string): Date {
  const match = /^(\d{4})-W(\d{2})$/.exec(value);
  if (!match) {
    return new Date(Number.NaN);
  }
  const date = isoWeekStart(Number(match[1]), Number(match[2]));
  return inputDateIsoWeek(date) === value ? date : new Date(Number.NaN);
}

function isValidDateValue(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function normalizeDateTimeLocalValue(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/.exec(value);
  if (!match || !isValidDateValue(match[1])) {
    return "";
  }
  const time = normalizeTimeValue(match[2]);
  return time ? `${match[1]}T${time}` : "";
}

function sanitizeMonthValue(element: HTMLElement, value: string): string {
  const number = validMonthValueAsNumber(value);
  if (Number.isNaN(number)) {
    return "";
  }
  const min = validMonthValueAsNumber(element.min);
  if (!Number.isNaN(min) && number < min) {
    return "";
  }
  const max = validMonthValueAsNumber(element.max);
  if (!Number.isNaN(max) && number > max) {
    return "";
  }
  return value;
}

function validMonthValueAsNumber(value: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1 || month < 1 || month > 12) {
    return Number.NaN;
  }
  return (year - 1970) * 12 + month - 1;
}

function normalizeTimeValue(value: string): string {
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value);
  if (!match) {
    return "";
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0);
  if (hours > 23 || minutes > 59 || seconds > 59) {
    return "";
  }
  const base = `${match[1]}:${match[2]}`;
  if (match[3] === undefined) {
    return base;
  }
  const fraction = (match[4] ?? "").replace(/0+$/, "");
  if (seconds === 0 && fraction === "") {
    return base;
  }
  const withSeconds = `${base}:${match[3]}`;
  return fraction ? `${withSeconds}.${fraction}` : withSeconds;
}

function sanitizeWeekValue(element: HTMLElement, value: string): string {
  const date = inputIsoWeekDate(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  if (element.min && value < element.min) {
    return "";
  }
  if (element.max && value > element.max) {
    return "";
  }
  return value;
}

function syncOwnerSelectAfterOptionSelected(option: HTMLElement, selected: boolean): void {
  const select = option.closest("select");
  if (!(select instanceof HTMLElement)) {
    return;
  }
  if (!selected) {
    return;
  }
  const options = [...(select.options ?? [])];
  const selectedIndex = options.indexOf(option);
  getHTMLElementState(select).selectedIndex = selectedIndex;
  if (!select.multiple) {
    for (const sibling of options) {
      if (sibling !== option) {
        getHTMLElementState(sibling).selected = false;
      }
    }
  }
}

function optionElementsFor(select: HTMLElement): HTMLElement[] {
  const document = select.ownerDocument;
  if (!document) {
    return [];
  }
  flushPendingElementInit(select);
  return document._native
    .optionElementIds(select._nativeId)
    .map((id) => document._wrap(id) as HTMLElement);
}

function optionExplicitSelected(option: HTMLElement): boolean {
  return htmlElementState.get(option)?.selected ?? option.hasAttribute("selected");
}

export class HTMLButtonElement extends HTMLElement {
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get type(): string {
    const type = this.getAttribute("type") ?? "submit";
    return ["button", "menu", "reset", "submit"].includes(type) ? type : "submit";
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }

  get value(): string {
    return this.getAttribute("value") ?? "";
  }

  set value(value: string) {
    this.setAttribute("value", String(value));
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
    return "";
  }

  toBlob(callback: (blob: Blob | null) => void, _type?: string, _quality?: unknown): void {
    callback(new Blob([]));
  }

  captureStream(frameRate = 60): MediaStream {
    return new MediaStream([new CanvasCaptureMediaStreamTrack(ILLEGAL_CONSTRUCTOR_SYMBOL, this, frameRate)]);
  }

  transferControlToOffscreen(): OffscreenCanvas {
    return new OffscreenCanvas(this.width, this.height);
  }
}

export class OffscreenCanvas {
  constructor(
    public width: number,
    public height: number
  ) {}

  getContext(_contextId: string, ..._arguments_: unknown[]): null {
    return null;
  }

  convertToBlob(_options: { type?: string; quality?: number } = {}): Promise<Blob> {
    return Promise.resolve(new Blob([]));
  }

  transferToImageBitmap(): ImageBitmap {
    return new ImageBitmap(this.width, this.height);
  }
}

export class ImageBitmap {
  constructor(
    public readonly width: number,
    public readonly height: number
  ) {}

  close(): void {}
}

export class HTMLDataListElement extends HTMLElement {
  get options(): NativeNodeList<HTMLOptionElement> {
    flushPendingElementInit(this);
    return new NativeNodeList(this._document, () =>
      this._document._native.optionElementIds(this._id)
    ) as NativeNodeList<HTMLOptionElement>;
  }
}

export class HTMLDialogElement extends HTMLElement {}

const manuallyAssignedSlot = new WeakMap<Node, HTMLSlotElement>();

type SlotChangeSnapshot = Map<HTMLSlotElement, Node[]>;

function slotChangeSnapshotForHost(host: Node, changedNode?: Node): SlotChangeSnapshot | null {
  if (changedNode instanceof Comment || !(host instanceof Element) || !host.isConnected) {
    return null;
  }
  const shadowRoot = (host as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
  if (!(shadowRoot instanceof ShadowRoot)) {
    return null;
  }
  return slotSnapshot(shadowRoot);
}

function slotChangeSnapshotForSlottable(node: Node): SlotChangeSnapshot | null {
  return node.parentNode ? slotChangeSnapshotForHost(node.parentNode, node) : null;
}

function slotChangeSnapshotForSlot(slot: HTMLSlotElement): SlotChangeSnapshot | null {
  const root = slot.getRootNode();
  if (!(root instanceof ShadowRoot) || !root.host.isConnected) {
    return null;
  }
  return new Map([[slot, slot.assignedNodes()]]);
}

function slotSnapshot(root: ShadowRoot): SlotChangeSnapshot {
  const snapshot: SlotChangeSnapshot = new Map();
  for (const slot of root.querySelectorAll("slot")) {
    if (slot instanceof HTMLSlotElement) {
      snapshot.set(slot, slot.assignedNodes());
    }
  }
  return snapshot;
}

function notifySlotChanges(snapshot: SlotChangeSnapshot | null): void {
  if (!snapshot) {
    return;
  }
  for (const [slot, before] of snapshot) {
    if (!sameNodeList(before, slot.assignedNodes())) {
      dispatchSlotChange(slot);
    }
  }
}

function notifyConnectedSlotChanges(node: Node): void {
  if (!(node instanceof Element) || !node.isConnected) {
    return;
  }
  const shadowRoot = (node as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
  if (!(shadowRoot instanceof ShadowRoot)) {
    return;
  }
  for (const slot of shadowRoot.querySelectorAll("slot")) {
    if (
      slot instanceof HTMLSlotElement &&
      slot.assignedNodes().some((assigned) => !(assigned instanceof Comment))
    ) {
      dispatchSlotChange(slot);
    }
  }
}

function sameNodeList(left: Node[], right: Node[]): boolean {
  return left.length === right.length && left.every((node, index) => node === right[index]);
}

function dispatchSlotChange(slot: HTMLSlotElement): void {
  slot.dispatchEvent(new Event("slotchange", { bubbles: true }));
}

export class HTMLSlotElement extends HTMLElement {
  #manualAssignedNodes: Node[] = [];

  get name(): string {
    return this.getAttribute("name") ?? "";
  }

  set name(value: string) {
    this.setAttribute("name", String(value));
  }

  assign(...nodes: Node[]): void {
    for (const node of this.#manualAssignedNodes) {
      if (manuallyAssignedSlot.get(node) === this) {
        manuallyAssignedSlot.delete(node);
      }
    }
    this.#manualAssignedNodes = nodes;
    for (const node of nodes) {
      manuallyAssignedSlot.set(node, this);
    }
  }

  assignedNodes(options: { flatten?: boolean } = {}): Node[] {
    const nodes = this.#manualAssignedNodes.length > 0 ? this.#manualNodes() : this.#namedNodes();
    if (!options.flatten) {
      return nodes;
    }
    return nodes.flatMap((node) =>
      node instanceof HTMLSlotElement ? node.assignedNodes({ flatten: true }) : [node]
    );
  }

  assignedElements(options: { flatten?: boolean } = {}): Element[] {
    return this.assignedNodes(options).filter((node): node is Element => node instanceof Element);
  }

  #manualNodes(): Node[] {
    const host = this.#host();
    if (!host) {
      return [];
    }
    return this.#manualAssignedNodes.filter(
      (node) => node.parentNode === host && manuallyAssignedSlot.get(node) === this
    );
  }

  #namedNodes(): Node[] {
    const host = this.#host();
    if (!host) {
      return [];
    }
    const root = this.getRootNode();
    if (root instanceof ShadowRoot && root.slotAssignment === "manual") {
      return [];
    }
    const name = this.name;
    return Array.from(host.childNodes).filter((node) => {
      if (node instanceof Element) {
        return (node.getAttribute("slot") ?? "") === name;
      }
      return name === "";
    });
  }

  #host(): Element | null {
    const root = this.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  }
}

export class HTMLFieldSetElement extends HTMLElement {
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get elements(): NativeNodeList<HTMLElement> {
    flushPendingElementInit(this);
    return new NativeNodeList(
      this._document,
      this._document._querySelectorAll(
        this._id,
        "button,fieldset,input,object,output,select,textarea"
      )
    ) as NativeNodeList<HTMLElement>;
  }

  get type(): string {
    return "fieldset";
  }
}

export class HTMLFormElement extends HTMLElement {
  get acceptCharset(): string {
    return this.getAttribute("acceptcharset") ?? "";
  }

  set acceptCharset(value: string) {
    this.setAttribute("acceptcharset", String(value));
  }

  get action(): string {
    const value = this.getAttribute("action");
    if (value === null) {
      return this.ownerDocument?.URL ?? "";
    }
    const base = this.ownerDocument?.URL ?? "about:blank";
    try {
      return new globalThis.URL(value, base).href;
    } catch {
      return base.startsWith("about:") ? "" : value;
    }
  }

  set action(value: string) {
    this.setAttribute("action", String(value));
  }

  get encoding(): string {
    return this.getAttribute("encoding") ?? "";
  }

  set encoding(value: string) {
    this.setAttribute("encoding", String(value));
  }

  get enctype(): string {
    return this.getAttribute("enctype") ?? "";
  }

  set enctype(value: string) {
    this.setAttribute("enctype", String(value));
  }

  get length(): number {
    return this.elements?.length ?? 0;
  }

  get method(): string {
    return this.getAttribute("method") ?? "get";
  }

  set method(value: string) {
    this.setAttribute("method", String(value));
  }

  get noValidate(): boolean {
    return this.hasAttribute("novalidate");
  }

  set noValidate(value: boolean) {
    toggleBooleanAttribute(this, "novalidate", value);
  }

  get target(): string {
    return this.getAttribute("target") ?? "";
  }

  set target(value: string) {
    this.setAttribute("target", String(value));
  }
}

export class HTMLLegendElement extends HTMLElement {
  get form(): HTMLElement | null {
    const fieldset = this.parentElement;
    if (!(fieldset instanceof HTMLElement) || fieldset.localName !== "fieldset") {
      return null;
    }
    return fieldset.form;
  }
}

export class HTMLHtmlElement extends HTMLElement {}

export class HTMLBodyElement extends HTMLElement {}

export class HTMLUnknownElement extends HTMLElement {}

export class HTMLBaseElement extends HTMLElement {
  get href(): string {
    return resolveElementUrl(this, this.getAttribute("href") ?? this.ownerDocument?.URL ?? "");
  }

  set href(value: string) {
    this.setAttribute("href", String(value));
  }

  get target(): string {
    return this.getAttribute("target") ?? "";
  }

  set target(value: string) {
    this.setAttribute("target", String(value));
  }
}

export class HTMLAnchorElement extends HTMLElement {
  #relList: DOMTokenList | null = null;

  get [Symbol.toStringTag](): string {
    return "HTMLAnchorElement";
  }

  get download(): string {
    return this.getAttribute("download") ?? "";
  }

  set download(value: string) {
    this.setAttribute("download", String(value));
  }

  get href(): string {
    return resolveElementUrl(this, this.getAttribute("href") ?? "");
  }

  set href(value: string) {
    this.setAttribute("href", String(value));
  }

  get hreflang(): string {
    return this.getAttribute("hreflang") ?? "";
  }

  set hreflang(value: string) {
    this.setAttribute("hreflang", String(value));
  }

  get ping(): string {
    return this.getAttribute("ping") ?? "";
  }

  set ping(value: string) {
    this.setAttribute("ping", String(value));
  }

  get referrerPolicy(): string {
    return this.getAttribute("referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    this.setAttribute("referrerpolicy", String(value));
  }

  get rel(): string {
    return this.getAttribute("rel") ?? "";
  }

  set rel(value: string) {
    this.setAttribute("rel", String(value));
  }

  get relList(): DOMTokenList {
    this.#relList ??= new DOMTokenList(this, "rel");
    return this.#relList;
  }

  set relList(value: string | DOMTokenList) {
    this.rel = String(value);
  }

  get target(): string {
    return this.getAttribute("target") ?? "";
  }

  set target(value: string) {
    this.setAttribute("target", String(value));
  }

  get type(): string {
    return this.getAttribute("type") ?? "";
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }

  get origin(): string {
    return this.#url()?.origin ?? "";
  }

  get protocol(): string {
    return this.#url()?.protocol ?? ":";
  }

  set protocol(value: string) {
    this.#mutateUrl((url) => {
      url.protocol = String(value);
    });
  }

  get username(): string {
    return this.#url()?.username ?? "";
  }

  set username(value: string) {
    this.#mutateUrl((url) => {
      url.username = String(value);
    });
  }

  get password(): string {
    return this.#url()?.password ?? "";
  }

  set password(value: string) {
    this.#mutateUrl((url) => {
      url.password = String(value);
    });
  }

  get host(): string {
    return this.#url()?.host ?? "";
  }

  set host(value: string) {
    this.#mutateUrl((url) => {
      url.host = String(value);
    });
  }

  get hostname(): string {
    return this.#url()?.hostname ?? "";
  }

  set hostname(value: string) {
    this.#mutateUrl((url) => {
      url.hostname = String(value);
    });
  }

  get port(): string {
    return this.#url()?.port ?? "";
  }

  set port(value: string) {
    this.#mutateUrl((url) => {
      url.port = String(value);
    });
  }

  get pathname(): string {
    return this.#url()?.pathname ?? "";
  }

  set pathname(value: string) {
    this.#mutateUrl((url) => {
      url.pathname = String(value);
    });
  }

  get search(): string {
    return this.#url()?.search ?? "";
  }

  set search(value: string) {
    this.#mutateUrl((url) => {
      url.search = String(value);
    });
  }

  get hash(): string {
    return this.#url()?.hash ?? "";
  }

  set hash(value: string) {
    this.#mutateUrl((url) => {
      url.hash = String(value);
    });
  }

  toString(): string {
    return this.href;
  }

  #url(): globalThis.URL | null {
    const href = this.getAttribute("href");
    if (!href) {
      return null;
    }
    try {
      return new globalThis.URL(href, this.ownerDocument?.URL ?? "about:blank");
    } catch {
      return null;
    }
  }

  #mutateUrl(mutator: (url: globalThis.URL) => void): void {
    const url = this.#url();
    if (!url) {
      return;
    }
    mutator(url);
    this.href = url.href;
  }
}

export class HTMLAreaElement extends HTMLAnchorElement {
  get [Symbol.toStringTag](): string {
    return "HTMLAreaElement";
  }

  get alt(): string {
    return this.getAttribute("alt") ?? "";
  }

  set alt(value: string) {
    this.setAttribute("alt", String(value));
  }

  get coords(): string {
    return this.getAttribute("coords") ?? "";
  }

  set coords(value: string) {
    this.setAttribute("coords", String(value));
  }

  get shape(): string {
    return this.getAttribute("shape") ?? "";
  }

  set shape(value: string) {
    this.setAttribute("shape", String(value));
  }
}

export class HTMLIFrameElement extends HTMLElement {
  #contentWindow: Window | null = null;
  #sandbox: DOMTokenList | null = null;

  get allow(): string {
    return this.getAttribute("allow") ?? "";
  }

  set allow(value: string) {
    this.setAttribute("allow", String(value));
  }

  get height(): string {
    return this.getAttribute("height") ?? "";
  }

  set height(value: string) {
    this.setAttribute("height", String(value));
  }

  get width(): string {
    return this.getAttribute("width") ?? "";
  }

  set width(value: string) {
    this.setAttribute("width", String(value));
  }

  get name(): string {
    return this.getAttribute("name") ?? "";
  }

  set name(value: string) {
    this.setAttribute("name", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, this.getAttribute("src") ?? "");
  }

  set src(value: string) {
    this.setAttribute("src", String(value));
    this.#contentWindow = null;
  }

  get sandbox(): DOMTokenList {
    this.#sandbox ??= new DOMTokenList(this, "sandbox");
    return this.#sandbox;
  }

  set sandbox(value: string | DOMTokenList) {
    this.setAttribute("sandbox", String(value));
  }

  get srcdoc(): string {
    return this.getAttribute("srcdoc") ?? "";
  }

  set srcdoc(value: string) {
    this.setAttribute("srcdoc", String(value));
    this.#contentWindow = null;
  }

  get contentWindow(): Window | null {
    if (!this.isConnected) {
      return null;
    }
    this.#contentWindow ??= new Window(this.srcdoc || "", this.src || "about:blank");
    return this.#contentWindow;
  }

  get contentDocument(): Document | null {
    return this.contentWindow?.document ?? null;
  }
}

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

  get useMap(): string {
    return this.getAttribute("useMap") ?? "";
  }

  set useMap(value: string) {
    this.setAttribute("useMap", String(value));
  }

  get isMap(): boolean {
    return this.hasAttribute("isMap");
  }

  set isMap(value: boolean) {
    toggleBooleanAttribute(this, "isMap", value);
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
    const value = this.getAttribute("loading");
    return value === "eager" || value === "lazy" ? value : "auto";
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

  get x(): number {
    return 0;
  }

  get y(): number {
    return 0;
  }

  decode(): Promise<void> {
    return Promise.resolve();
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

function createAudioConstructor(document: Document): new (src?: string) => HTMLAudioElement {
  const AudioConstructor = function Audio(src?: string): HTMLAudioElement {
    const element = document.createElement("audio") as HTMLAudioElement;
    Object.setPrototypeOf(element, AudioConstructor.prototype);
    if (src !== undefined) {
      element.src = src;
    }
    return element;
  } as unknown as new (src?: string) => HTMLAudioElement;

  Object.setPrototypeOf(AudioConstructor.prototype, HTMLAudioElement.prototype);
  Object.defineProperty(AudioConstructor.prototype, "constructor", {
    configurable: true,
    value: AudioConstructor,
    writable: true
  });
  return AudioConstructor;
}

function assertIllegalConstructor(symbol: symbol | undefined): void {
  if (symbol !== ILLEGAL_CONSTRUCTOR_SYMBOL) {
    throw new TypeError("Illegal constructor");
  }
}

function defineSymbolValue(target: object, symbol: symbol, value: unknown): void {
  Object.defineProperty(target, symbol, {
    configurable: true,
    value,
    writable: true
  });
}

function mediaTimeRange(): TimeRanges {
  return new TimeRanges(ILLEGAL_CONSTRUCTOR_SYMBOL);
}

function mediaNumber(value: unknown, property: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new TypeError(
      `Failed to set the '${property}' property on 'HTMLMediaElement': The provided double value is non-finite.`
    );
  }
  return number;
}

function mediaEvent(type: string): Event {
  return new Event(type, { bubbles: false, cancelable: false });
}

export class TimeRanges {
  constructor(symbol?: symbol) {
    assertIllegalConstructor(symbol);
  }

  get length(): number {
    return 0;
  }

  get [Symbol.toStringTag](): string {
    return "TimeRanges";
  }

  start(_index: number): number {
    return 0;
  }

  end(_index: number): number {
    return 0;
  }

  toString(): string {
    return "[object TimeRanges]";
  }

  toLocaleString(): string {
    return "[object TimeRanges]";
  }
}

export class RemotePlayback extends EventTarget {
  get state(): string {
    return "disconnected";
  }

  watchAvailability(): Promise<void> {
    return Promise.resolve();
  }

  cancelWatchAvailability(): void {}

  prompt(): Promise<void> {
    return Promise.resolve();
  }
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

  readonly NETWORK_EMPTY = HTMLMediaElement.NETWORK_EMPTY;
  readonly NETWORK_IDLE = HTMLMediaElement.NETWORK_IDLE;
  readonly NETWORK_LOADING = HTMLMediaElement.NETWORK_LOADING;
  readonly NETWORK_NO_SOURCE = HTMLMediaElement.NETWORK_NO_SOURCE;
  readonly HAVE_NOTHING = HTMLMediaElement.HAVE_NOTHING;
  readonly HAVE_METADATA = HTMLMediaElement.HAVE_METADATA;
  readonly HAVE_CURRENT_DATA = HTMLMediaElement.HAVE_CURRENT_DATA;
  readonly HAVE_FUTURE_DATA = HTMLMediaElement.HAVE_FUTURE_DATA;
  readonly HAVE_ENOUGH_DATA = HTMLMediaElement.HAVE_ENOUGH_DATA;

  #controlsList: DOMTokenList | null = null;
  #currentTime = 0;
  #defaultMutedPreserve = false;
  #defaultPlaybackRate = 1;
  #mediaKeys: unknown = null;
  #muted: boolean | null = null;
  #paused = true;
  #playbackRate = 1;
  #preservesPitch = true;
  #remote: RemotePlayback | null = null;
  #sinkId = "";
  #srcObject: MediaStream | null = null;
  #textTracks: TextTrack[] = [];
  #volume = 1;

  get buffered(): TimeRanges {
    return mediaTimeRange();
  }

  get duration(): number {
    return NaN;
  }

  get error(): null {
    return null;
  }

  get ended(): boolean {
    return false;
  }

  get networkState(): number {
    return HTMLMediaElement.NETWORK_EMPTY;
  }

  get readyState(): number {
    return HTMLMediaElement.HAVE_NOTHING;
  }

  get remote(): RemotePlayback {
    this.#remote ??= new RemotePlayback();
    return this.#remote;
  }

  get seeking(): boolean {
    return false;
  }

  get seekable(): TimeRanges {
    return mediaTimeRange();
  }

  get played(): TimeRanges {
    return mediaTimeRange();
  }

  get sinkId(): string {
    return this.#sinkId;
  }

  get autoplay(): boolean {
    return this.hasAttribute("autoplay");
  }

  set autoplay(value: boolean) {
    toggleBooleanAttribute(this, "autoplay", value);
  }

  get controls(): boolean {
    return this.hasAttribute("controls");
  }

  set controls(value: boolean) {
    toggleBooleanAttribute(this, "controls", value);
  }

  get loop(): boolean {
    return this.hasAttribute("loop");
  }

  set loop(value: boolean) {
    toggleBooleanAttribute(this, "loop", value);
  }

  get preload(): string {
    return this.getAttribute("preload") ?? "";
  }

  set preload(value: string) {
    this.setAttribute("preload", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, this.getAttribute("src") ?? "");
  }

  set src(value: string) {
    const serialized = String(value);
    this.setAttribute("src", serialized);
    if (serialized) {
      this.dispatchEvent(mediaEvent("canplay"));
    }
  }

  get controlsList(): DOMTokenList {
    this.#controlsList ??= new DOMTokenList(this, "controlslist");
    return this.#controlsList;
  }

  set controlsList(value: string | DOMTokenList) {
    this.setAttribute("controlslist", String(value));
  }

  get mediaKeys(): unknown {
    return this.#mediaKeys;
  }

  get muted(): boolean {
    return this.#muted ?? this.hasAttribute("muted");
  }

  set muted(value: boolean) {
    this.#muted = Boolean(value);
    if (this.#muted) {
      this.setAttribute("muted", "");
    } else if (!this.#defaultMutedPreserve) {
      this.removeAttribute("muted");
    }
  }

  get defaultMuted(): boolean {
    return this.hasAttribute("muted");
  }

  set defaultMuted(value: boolean) {
    this.#defaultMutedPreserve = Boolean(value);
    toggleBooleanAttribute(this, "muted", this.#defaultMutedPreserve);
  }

  get disableRemotePlayback(): boolean {
    return this.hasAttribute("disableremoteplayback");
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
    this.#srcObject = value;
  }

  get textTracks(): TextTrackList {
    const elementTracks = Array.from(this.querySelectorAll("track"), (track) =>
      track instanceof HTMLTrackElement ? track.track : null
    );
    return new TextTrackList(
      ILLEGAL_CONSTRUCTOR_SYMBOL,
      [...this.#textTracks, ...elementTracks.filter((track): track is TextTrack => track !== null)]
    );
  }

  get currentSrc(): string {
    if (this.src) {
      return this.src;
    }
    const source = this.querySelector("source");
    return source instanceof HTMLSourceElement ? source.src : "";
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
    if (!this.hasAttribute("crossorigin")) {
      return null;
    }
    return this.getAttribute("crossorigin") === "use-credentials" ? "use-credentials" : "anonymous";
  }

  set crossOrigin(value: string | null) {
    if (value === null) {
      this.removeAttribute("crossorigin");
    } else {
      this.setAttribute("crossorigin", String(value));
    }
  }

  get currentTime(): number {
    return this.#currentTime;
  }

  set currentTime(value: number) {
    this.#currentTime = mediaNumber(value, "currentTime");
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
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'addTextTrack' on 'HTMLMediaElement': 1 argument required, but only 0 present."
      );
    }
    const normalizedKind = String(kind);
    if (!VALID_TRACK_KINDS.has(normalizedKind)) {
      throw new TypeError(
        `Failed to execute 'addTextTrack' on 'HTMLMediaElement': The provided value '${normalizedKind}' is not a valid enum value of type TextTrackKind.`
      );
    }
    const track = new TextTrack(ILLEGAL_CONSTRUCTOR_SYMBOL);
    defineSymbolValue(track, KIND_SYMBOL, normalizedKind);
    defineSymbolValue(track, LABEL_SYMBOL, String(label));
    defineSymbolValue(track, LANGUAGE_SYMBOL, String(language));
    this.#textTracks.push(track);
    return track;
  }

  pause(): void {
    if (this.#paused) {
      return;
    }
    this.#paused = true;
    this.dispatchEvent(mediaEvent("pause"));
  }

  play(): Promise<void> {
    if (!this.#paused) {
      return Promise.resolve();
    }
    this.#paused = false;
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
    this.dispatchEvent(mediaEvent("emptied"));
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

export class HTMLAudioElement extends HTMLMediaElement {}

export class HTMLVideoElement extends HTMLMediaElement {
  get height(): number {
    return parseNonNegativeInteger(this.getAttribute("height"), 0);
  }

  set height(value: number) {
    this.setAttribute("height", serializeNonNegativeNumber(value));
  }

  get width(): number {
    return parseNonNegativeInteger(this.getAttribute("width"), 0);
  }

  set width(value: number) {
    this.setAttribute("width", serializeNonNegativeNumber(value));
  }

  get videoHeight(): number {
    return 0;
  }

  get videoWidth(): number {
    return 0;
  }

  get poster(): string {
    return resolveElementUrl(this, this.getAttribute("poster") ?? "");
  }

  set poster(value: string) {
    this.setAttribute("poster", String(value));
  }

  get playsInline(): boolean {
    return this.hasAttribute("playsinline");
  }

  set playsInline(value: boolean) {
    toggleBooleanAttribute(this, "playsinline", value);
  }
}

export class HTMLSourceElement extends HTMLElement {
  get height(): number {
    return parseNonNegativeInteger(this.getAttribute("height"), 0);
  }

  set height(value: number) {
    this.setAttribute("height", serializeNonNegativeNumber(value));
  }

  get media(): string {
    return this.getAttribute("media") ?? "";
  }

  set media(value: string) {
    this.setAttribute("media", String(value));
  }

  get sizes(): string {
    return this.getAttribute("sizes") ?? "";
  }

  set sizes(value: string) {
    this.setAttribute("sizes", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, this.getAttribute("src") ?? "");
  }

  set src(value: string) {
    this.setAttribute("src", String(value));
  }

  get srcset(): string {
    return this.getAttribute("srcset") ?? "";
  }

  set srcset(value: string) {
    this.setAttribute("srcset", String(value));
  }

  get type(): string {
    return this.getAttribute("type") ?? "";
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }

  get width(): number {
    return parseNonNegativeInteger(this.getAttribute("width"), 0);
  }

  set width(value: number) {
    this.setAttribute("width", serializeNonNegativeNumber(value));
  }
}

const VALID_TRACK_KINDS = new Set([
  "subtitles",
  "captions",
  "descriptions",
  "chapters",
  "metadata"
]);

function normalizeTrackKind(value: string | null): string {
  if (value === null) {
    return "subtitles";
  }
  return VALID_TRACK_KINDS.has(value) ? value : "metadata";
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
    if (kindOrElement instanceof HTMLTrackElement) {
      this.#trackElement = kindOrElement;
      this.#kind = "subtitles";
      this.#label = "";
      this.#language = "";
      return;
    }
    if (typeof kindOrElement === "symbol") {
      assertIllegalConstructor(kindOrElement);
      this.#trackElement = null;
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
    return this.#trackElement?.kind ?? normalizeTrackKind(symbolString(this, KIND_SYMBOL) ?? this.#kind);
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
    return this.mode === "showing"
      ? new TextTrackCueList(ILLEGAL_CONSTRUCTOR_SYMBOL, this.#cues)
      : null;
  }

  get activeCues(): TextTrackCueList | null {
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

function symbolString(target: object, symbol: symbol): string | null {
  const value = (target as Record<symbol, unknown>)[symbol];
  return value === undefined ? null : String(value);
}

function numericProxyIndex(property: string | symbol): number | null {
  if (typeof property !== "string" || property === "") {
    return null;
  }
  const index = Number(property);
  return Number.isInteger(index) && index >= 0 && String(index) === property ? index : null;
}

export class TextTrackList extends EventTarget {
  [index: number]: TextTrack | undefined;
  readonly #items: TextTrack[];

  constructor(symbol?: symbol, items: TextTrack[] = []) {
    super();
    assertIllegalConstructor(symbol);
    this.#items = items;
    return new Proxy(this, {
      get(target, property, receiver) {
        const index = numericProxyIndex(property);
        if (index !== null) {
          return target.#items[index];
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
      has(target, property) {
        const index = numericProxyIndex(property);
        return index !== null ? index < target.#items.length : Reflect.has(target, property);
      },
      ownKeys(target) {
        return [...target.#items.map((_, index) => String(index)), ...Reflect.ownKeys(target)];
      },
      getOwnPropertyDescriptor(target, property) {
        const index = numericProxyIndex(property);
        if (index !== null && index < target.#items.length) {
          return {
            configurable: true,
            enumerable: true,
            value: target.#items[index]
          };
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      }
    });
  }

  get length(): number {
    return this.#items.length;
  }

  get [Symbol.toStringTag](): string {
    return "TextTrackList";
  }

  getTrackById(id: string): TextTrack | null {
    return this.#items.find((track) => track.id === String(id)) ?? null;
  }

  [Symbol.iterator](): IterableIterator<TextTrack> {
    return this.#items[Symbol.iterator]();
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
    fragment.appendChild(document.createTextNode(this.text));
    return fragment;
  }
}

function defaultMediaCapabilities(): Record<string, unknown> {
  return {
    aspectRatio: {
      max: 300,
      min: 0.006666666666666667
    },
    deviceId: "",
    facingMode: [],
    frameRate: {
      max: 60,
      min: 0
    },
    height: {
      max: 150,
      min: 1
    },
    resizeMode: ["none", "crop-and-scale"],
    width: {
      max: 300,
      min: 1
    }
  };
}

function defaultMediaSettings(): Record<string, unknown> {
  return {
    deviceId: "",
    frameRate: 60,
    resizeMode: "none"
  };
}

function clonePlainValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => clonePlainValue(item)) as T;
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      output[key] = clonePlainValue(nested);
    }
    return output as T;
  }
  return value;
}

function mergePlainObject(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(source)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      target[key] &&
      typeof target[key] === "object" &&
      !Array.isArray(target[key])
    ) {
      mergePlainObject(target[key] as Record<string, unknown>, value as Record<string, unknown>);
    } else {
      target[key] = clonePlainValue(value);
    }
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

  readonly NONE = HTMLTrackElement.NONE;
  readonly LOADING = HTMLTrackElement.LOADING;
  readonly LOADED = HTMLTrackElement.LOADED;
  readonly ERROR = HTMLTrackElement.ERROR;
  #track: TextTrack | null = null;

  get kind(): string {
    return normalizeTrackKind(this.getAttribute("kind"));
  }

  set kind(value: string) {
    this.setAttribute("kind", normalizeTrackKind(String(value)));
  }

  get src(): string {
    return resolveElementUrl(this, this.getAttribute("src") ?? "");
  }

  set src(value: string) {
    this.setAttribute("src", String(value));
  }

  get srclang(): string {
    return this.getAttribute("srclang") ?? "";
  }

  set srclang(value: string) {
    this.setAttribute("srclang", String(value));
  }

  get label(): string {
    return this.getAttribute("label") ?? "";
  }

  set label(value: string) {
    this.setAttribute("label", String(value));
  }

  get default(): boolean {
    return this.hasAttribute("default");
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

export class HTMLEmbedElement extends HTMLElement {
  get height(): string {
    return this.getAttribute("height") ?? "";
  }

  set height(value: string) {
    this.setAttribute("height", String(value));
  }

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

  get width(): string {
    return this.getAttribute("width") ?? "";
  }

  set width(value: string) {
    this.setAttribute("width", String(value));
  }
}

export class HTMLObjectElement extends HTMLElement {
  get contentDocument(): null {
    return null;
  }

  get contentWindow(): null {
    return null;
  }

  get data(): string {
    return resolveElementUrl(this, this.getAttribute("data") ?? "");
  }

  set data(value: string) {
    this.setAttribute("data", String(value));
  }

  get height(): string {
    return this.getAttribute("height") ?? "";
  }

  set height(value: string) {
    this.setAttribute("height", String(value));
  }

  get type(): string {
    return this.getAttribute("type") ?? "";
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }

  get width(): string {
    return this.getAttribute("width") ?? "";
  }

  set width(value: string) {
    this.setAttribute("width", String(value));
  }
}

export class HTMLMetaElement extends HTMLElement {
  get content(): string {
    return this.getAttribute("content") ?? "";
  }

  set content(value: string) {
    this.setAttribute("content", String(value));
  }

  get httpEquiv(): string {
    return this.getAttribute("http-equiv") ?? "";
  }

  set httpEquiv(value: string) {
    this.setAttribute("http-equiv", String(value));
  }

  get scheme(): string {
    return this.getAttribute("scheme") ?? "";
  }

  set scheme(value: string) {
    this.setAttribute("scheme", String(value));
  }
}

export class HTMLDataElement extends HTMLElement {
  get value(): string {
    return this.getAttribute("value") ?? "";
  }

  set value(value: string) {
    this.setAttribute("value", String(value));
  }
}

export class HTMLTimeElement extends HTMLElement {
  get dateTime(): string {
    return this.getAttribute("datetime") ?? "";
  }

  set dateTime(value: string) {
    this.setAttribute("datetime", String(value));
  }
}

export class HTMLTitleElement extends HTMLElement {
  get text(): string {
    return titleTextContent(this);
  }

  set text(value: string) {
    this.textContent = String(value);
  }

  get textContent(): string {
    return super.textContent;
  }

  set textContent(value: string) {
    getHTMLElementState(this).titleRawTextContent = true;
    super.textContent = String(value);
  }

  get innerHTML(): string {
    return super.innerHTML;
  }

  set innerHTML(html: string) {
    this.textContent = String(html);
  }
}

export class HTMLModElement extends HTMLElement {
  get cite(): string {
    return resolveElementUrl(this, this.getAttribute("cite") ?? "");
  }

  set cite(value: string) {
    this.setAttribute("cite", String(value));
  }

  get dateTime(): string {
    return this.getAttribute("datetime") ?? "";
  }

  set dateTime(value: string) {
    this.setAttribute("datetime", String(value));
  }
}

export class HTMLQuoteElement extends HTMLElement {
  get cite(): string {
    return resolveElementUrl(this, this.getAttribute("cite") ?? "");
  }

  set cite(value: string) {
    this.setAttribute("cite", String(value));
  }
}

export class HTMLMapElement extends HTMLElement {
  get areas(): NativeNodeList<HTMLAreaElement> {
    return new NativeNodeList(this._document, () =>
      this._document._querySelectorAll(this._id, "area")
    ) as NativeNodeList<HTMLAreaElement>;
  }
}

export class HTMLOListElement extends HTMLElement {
  get reversed(): boolean {
    return this.hasAttribute("reversed");
  }

  set reversed(value: boolean) {
    toggleBooleanAttribute(this, "reversed", value);
  }

  get start(): number {
    return parseReflectedInteger(this.getAttribute("start"), 1);
  }

  set start(value: number) {
    this.setAttribute("start", String(normalizeReflectedInteger(value, 0)));
  }
}

export class HTMLLIElement extends HTMLElement {}

Object.defineProperty(HTMLLIElement.prototype, "value", {
  configurable: true,
  enumerable: true,
  get(this: HTMLElement): number {
    return parseReflectedInteger(this.getAttribute("value"), 0);
  },
  set(this: HTMLElement, value: unknown): void {
    this.setAttribute("value", String(normalizeReflectedInteger(value, 0)));
  }
});

export class HTMLLinkElement extends HTMLElement {
  #disabled: boolean | undefined;
  #relList: DOMTokenList | null = null;

  get href(): string {
    return resolveElementUrl(this, this.getAttribute("href") ?? "");
  }

  set href(value: string) {
    this.setAttribute("href", String(value));
  }

  get hreflang(): string {
    return this.getAttribute("hreflang") ?? "";
  }

  set hreflang(value: string) {
    this.setAttribute("hreflang", String(value));
  }

  get rel(): string {
    return this.getAttribute("rel") ?? "";
  }

  set rel(value: string) {
    this.setAttribute("rel", String(value));
  }

  get relList(): DOMTokenList {
    this.#relList ??= new DOMTokenList(this, "rel", ["stylesheet", "modulepreload", "preload"]);
    return this.#relList;
  }

  set relList(value: string | DOMTokenList) {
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
  static supports(type: string): boolean {
    return ["classic", "module", "importmap"].includes(String(type));
  }

  #blocking: DOMTokenList | null = null;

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

  get blocking(): DOMTokenList {
    this.#blocking ??= new DOMTokenList(this, "blocking");
    return this.#blocking;
  }

  set blocking(value: string | DOMTokenList) {
    this.setAttribute("blocking", String(value));
  }

  get fetchPriority(): string {
    const value = this.getAttribute("fetchpriority");
    return value === "high" || value === "low" || value === "normal" || value === "auto"
      ? value
      : "auto";
  }

  set fetchPriority(value: string) {
    this.setAttribute("fetchpriority", String(value));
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
    const value = this.getAttribute("referrerpolicy");
    return value && VALID_REFERRER_POLICIES.has(value) ? value : "";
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

export class HTMLTableCaptionElement extends HTMLElement {}

export class HTMLTableColElement extends HTMLElement {}

export class HTMLTableElement extends HTMLElement {
  get caption(): HTMLTableCaptionElement | null {
    return this.querySelector("caption") as HTMLTableCaptionElement | null;
  }

  set caption(value: HTMLTableCaptionElement | null) {
    if (value !== null && !(value instanceof HTMLTableCaptionElement)) {
      throw new TypeError(
        "Failed to set the 'caption' property on 'HTMLTableElement': Failed to convert value to 'HTMLTableCaptionElement'."
      );
    }
    this.caption?.remove();
    if (value) {
      this.insertBefore(value, this.firstChild);
    }
  }

  get tHead(): HTMLTableSectionElement | null {
    return this.querySelector("thead") as HTMLTableSectionElement | null;
  }

  set tHead(value: HTMLTableSectionElement | null) {
    this.#setSection("tHead", "thead", value, ["caption", "colgroup"]);
  }

  get tFoot(): HTMLTableSectionElement | null {
    return this.querySelector("tfoot") as HTMLTableSectionElement | null;
  }

  set tFoot(value: HTMLTableSectionElement | null) {
    this.#setSection("tFoot", "tfoot", value, ["caption", "colgroup", "thead"]);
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
    const existing = this.tHead;
    if (existing) {
      return existing;
    }
    const section = this._document.createElement("thead") as HTMLTableSectionElement;
    this.tHead = section;
    return section;
  }

  deleteTHead(): void {
    this.tHead?.remove();
  }

  createTFoot(): HTMLTableSectionElement {
    const existing = this.tFoot;
    if (existing) {
      return existing;
    }
    const section = this._document.createElement("tfoot") as HTMLTableSectionElement;
    this.tFoot = section;
    return section;
  }

  deleteTFoot(): void {
    this.tFoot?.remove();
  }

  createTBody(): HTMLTableSectionElement {
    const body = this._document.createElement("tbody") as HTMLTableSectionElement;
    const bodies = [...this.tBodies];
    const lastBody = bodies[bodies.length - 1];
    if (lastBody?.nextSibling) {
      this.insertBefore(body, lastBody.nextSibling);
    } else {
      this.appendChild(body);
    }
    return body;
  }

  createCaption(): HTMLTableCaptionElement {
    const existing = this.caption;
    if (existing) {
      return existing;
    }
    const caption = this._document.createElement("caption") as HTMLTableCaptionElement;
    this.caption = caption;
    return caption;
  }

  deleteCaption(): void {
    this.caption?.remove();
  }

  insertRow(index = -1): HTMLTableRowElement {
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, true, {
      context: "HTMLTableElement",
      collection: "rows",
      deleteCollection: "rows in the table",
      method: "insertRow"
    });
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
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'deleteRow' on 'HTMLTableElement': 1 argument required, but only 0 present."
      );
    }
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, false, {
      context: "HTMLTableElement",
      collection: "rows",
      deleteCollection: "rows in the table",
      method: "deleteRow"
    });
    rows[normalizedIndex]?.remove();
  }

  #setSection(
    property: "tFoot" | "tHead",
    localName: "tfoot" | "thead",
    value: HTMLTableSectionElement | null,
    skipLocalNames: readonly string[]
  ): void {
    if (
      value !== null &&
      (!(value instanceof HTMLTableSectionElement) || value.localName !== localName)
    ) {
      throw new TypeError(
        `Failed to set the '${property}' property on 'HTMLTableElement': Failed to convert value to 'HTMLTableSectionElement'.`
      );
    }
    const current = localName === "thead" ? this.tHead : this.tFoot;
    current?.remove();
    if (!value) {
      return;
    }
    const reference =
      [...this.children].find(
        (child) => child instanceof HTMLElement && !skipLocalNames.includes(child.localName)
      ) ?? null;
    this.insertBefore(value, reference);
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
    const normalizedIndex = normalizeTableIndex(index, rows.length, true, {
      context: "HTMLTableSectionElement",
      collection: "rows",
      deleteCollection: "rows in the table",
      method: "insertRow"
    });
    const row = this._document.createElement("tr") as HTMLTableRowElement;
    if (normalizedIndex === rows.length) {
      this.appendChild(row);
      return row;
    }
    this.insertBefore(row, rows[normalizedIndex]);
    return row;
  }

  deleteRow(index: number): void {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'deleteRow' on 'HTMLTableSectionElement': 1 argument required, but only 0 present."
      );
    }
    const rows = [...this.rows];
    const normalizedIndex = normalizeTableIndex(index, rows.length, false, {
      context: "HTMLTableSectionElement",
      collection: "rows",
      deleteCollection: "rows in the table",
      method: "deleteRow"
    });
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
    const normalizedIndex = normalizeTableIndex(index, cells.length, true, {
      context: "HTMLTableRowElement",
      collection: "cells",
      deleteCollection: "cells in the row",
      method: "insertCell"
    });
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
    const normalizedIndex = normalizeTableIndex(index, cells.length, false, {
      context: "HTMLTableRowElement",
      collection: "cells",
      deleteCollection: "cells in the row",
      method: "deleteCell"
    });
    cells[normalizedIndex]?.remove();
  }
}

export class HTMLTableCellElement extends HTMLElement {
  get abbr(): string {
    return this.getAttribute("abbr") ?? "";
  }

  set abbr(value: string) {
    this.setAttribute("abbr", String(value));
  }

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

  get headers(): string {
    return this.getAttribute("headers") ?? "";
  }

  set headers(value: string) {
    this.setAttribute("headers", String(value));
  }

  get scope(): string {
    return this.getAttribute("scope") ?? "";
  }

  set scope(value: string) {
    this.setAttribute("scope", String(value));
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

function normalizeTableIndex(
  index: number,
  length: number,
  allowAppend: boolean,
  options: {
    collection: string;
    context: string;
    deleteCollection: string;
    method: string;
  }
): number {
  const normalizedIndex = Number(index);
  if (!Number.isFinite(normalizedIndex)) {
    return allowAppend ? length : length - 1;
  }
  const integerIndex = Math.trunc(normalizedIndex);
  if (integerIndex === -1) {
    return allowAppend ? length : length - 1;
  }
  if (integerIndex < -1) {
    throw new DOMException(
      `Failed to execute '${options.method}' on '${options.context}': The index provided (${integerIndex}) is less than -1.`,
      "IndexSizeError"
    );
  }
  if (integerIndex > length || (!allowAppend && integerIndex === length)) {
    const collection = allowAppend ? options.collection : options.deleteCollection;
    throw new DOMException(
      `Failed to execute '${options.method}' on '${options.context}': The index provided (${integerIndex}) is greater than the number of ${collection} (${length}).`,
      "IndexSizeError"
    );
  }
  return integerIndex;
}

function customElementDefinitionFor(element: Element): CustomElementDefinition | undefined {
  const registry = element.ownerDocument?.defaultView.customElements;
  return typeof registry?._definitionFor === "function"
    ? registry._definitionFor(element.localName)
    : undefined;
}

const pendingCustomElementUpgrades = new WeakMap<HTMLElement, () => void>();

function queueCustomElementUpgradesInSubtree(node: Node): void {
  queueCustomElementUpgrade(node);
  for (const child of node.childNodes) {
    queueCustomElementUpgradesInSubtree(child);
  }
}

function queueCustomElementUpgrade(node: Node): void {
  if (!(node instanceof HTMLElement) || !node.isConnected || !node.localName.includes("-")) {
    return;
  }
  const registry = node.ownerDocument?.defaultView.customElements;
  if (
    typeof registry?._definitionFor !== "function" ||
    typeof registry?._enqueueUpgrade !== "function"
  ) {
    return;
  }
  const existingDefinition = registry._definitionFor(node.localName);
  if (existingDefinition) {
    if (node instanceof existingDefinition.constructor) {
      return;
    }
    upgradeCustomElement(node);
    return;
  }
  if (pendingCustomElementUpgrades.has(node)) {
    return;
  }
  const callback = () => upgradeCustomElement(node);
  pendingCustomElementUpgrades.set(node, callback);
  registry._enqueueUpgrade(node.localName, callback);
}

function cancelCustomElementUpgradesInSubtree(node: Node): void {
  cancelCustomElementUpgrade(node);
  for (const child of node.childNodes) {
    cancelCustomElementUpgradesInSubtree(child);
  }
}

function cancelCustomElementUpgrade(node: Node): void {
  if (!(node instanceof HTMLElement)) {
    return;
  }
  const callback = pendingCustomElementUpgrades.get(node);
  if (!callback) {
    return;
  }
  pendingCustomElementUpgrades.delete(node);
  const registry = node.ownerDocument?.defaultView.customElements;
  if (typeof registry?._cancelUpgrade === "function") {
    registry._cancelUpgrade(node.localName, callback);
  }
}

function upgradeCustomElement(element: HTMLElement): void {
  pendingCustomElementUpgrades.delete(element);
  if (!element.isConnected) {
    return;
  }
  const definition = customElementDefinitionFor(element);
  if (!definition || definition.extends !== undefined) {
    return;
  }
  const upgraded = constructCustomElement(
    element.ownerDocument!,
    element._nativeId,
    element.nodeName,
    definition
  );
  transferUpgradedElementState(element, upgraded);
  notifyCustomElementConnected(upgraded);
}

function transferUpgradedElementState(source: HTMLElement, target: HTMLElement): void {
  copyHTMLElementState(source, target);
  const attributes = elementAttributeNodes.get(source);
  if (attributes) {
    elementAttributeNodes.set(target, attributes);
    for (const attribute of attributes.values()) {
      attribute[attrOwnerElementSymbol] = target;
    }
  }
  for (const key of Reflect.ownKeys(source)) {
    const descriptor = Object.getOwnPropertyDescriptor(source, key);
    if (descriptor?.configurable) {
      Object.defineProperty(target, key, descriptor);
    }
  }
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
    const callback = customElementDefinitionFor(node)?.connectedCallback;
    if (typeof callback === "function") {
      callback.call(node as HTMLElement);
    }
  }
  for (const child of node.childNodes) {
    notifyCustomElementConnected(child);
  }
}

function notifyCustomElementDisconnected(node: Node): void {
  if (node instanceof Element) {
    const callback = customElementDefinitionFor(node)?.disconnectedCallback;
    if (typeof callback === "function") {
      callback.call(node as HTMLElement);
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
  const callback = definition.attributeChangedCallback;
  if (typeof callback === "function") {
    callback.call(element as HTMLElement, name, oldValue, newValue);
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

  getInnerHTML(_options?: { includeShadowRoots?: boolean }): string {
    return this.innerHTML;
  }

  getHTML(_options?: { serializableShadowRoots?: boolean; shadowRoots?: ShadowRoot[] }): string {
    return this.innerHTML;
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

export class HTMLMeterElement extends HTMLElement {}

export class HTMLProgressElement extends HTMLElement {}

type NumericElement = Element & {
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
};

const METER_ATTRIBUTE_DEFAULTS: Record<string, number> = {
  high: 1,
  low: 0,
  max: 1,
  min: 0,
  optimum: 0.5,
  value: 0
};

function finiteReflectedDouble(elementName: string, propertyName: string, value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new TypeError(
      `Failed to set the '${propertyName}' property on '${elementName}': The provided double value is non-finite.`
    );
  }
  return number;
}

function parseMeterAttribute(element: NumericElement, name: string): number {
  const parsed = Number.parseFloat(element.getAttribute(name) ?? "");
  if (!Number.isFinite(parsed)) {
    return METER_ATTRIBUTE_DEFAULTS[name] ?? 0;
  }
  return Math.min(1, Math.max(0, parsed));
}

function parseProgressMax(element: NumericElement): number {
  const parsed = Number.parseFloat(element.getAttribute("max") ?? "");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function parseProgressValue(element: NumericElement): number {
  const parsed = Number.parseFloat(element.getAttribute("value") ?? "");
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

const meterDescriptors: PropertyDescriptorMap = {};
for (const property of Object.keys(METER_ATTRIBUTE_DEFAULTS)) {
  meterDescriptors[property] = {
    configurable: true,
    enumerable: true,
    get(this: NumericElement): number {
      return parseMeterAttribute(this, property);
    },
    set(this: NumericElement, value: unknown): void {
      const number = finiteReflectedDouble("HTMLMeterElement", property, value);
      this.setAttribute(property, String(Math.min(1, Math.max(0, number))));
    }
  };
}
Object.defineProperties(HTMLMeterElement.prototype, meterDescriptors);

Object.defineProperties(HTMLProgressElement.prototype, {
  max: {
    configurable: true,
    enumerable: true,
    get(this: NumericElement): number {
      return parseProgressMax(this);
    },
    set(this: NumericElement, value: unknown): void {
      const number = finiteReflectedDouble("HTMLProgressElement", "max", value);
      this.setAttribute("max", String(number >= 0 ? number : 1));
    }
  },
  position: {
    configurable: true,
    enumerable: true,
    get(this: NumericElement): number {
      if (!this.hasAttribute("value")) {
        return -1;
      }
      return parseProgressValue(this) / parseProgressMax(this);
    }
  },
  value: {
    configurable: true,
    enumerable: true,
    get(this: NumericElement): number {
      return parseProgressValue(this);
    },
    set(this: NumericElement, value: unknown): void {
      const number = finiteReflectedDouble("HTMLProgressElement", "value", value);
      this.setAttribute("value", String(number >= 0 ? number : 0));
    }
  }
});

export class HTMLInputElement extends HTMLElement {
  get accept(): string {
    return this.getAttribute("accept") ?? "";
  }

  set accept(value: string) {
    this.setAttribute("accept", String(value));
  }

  get alt(): string {
    return this.getAttribute("alt") ?? "";
  }

  set alt(value: string) {
    this.setAttribute("alt", String(value));
  }

  get files(): FileList {
    const state = getHTMLElementState(this);
    state.files ??= new FileList();
    return state.files;
  }

  get list(): HTMLElement | null {
    const id = this.getAttribute("list");
    if (!id) {
      return null;
    }
    const root = this.getRootNode();
    if (root instanceof Document || root instanceof DocumentFragment) {
      const candidate = root.getElementById(id);
      return candidate instanceof HTMLElement && candidate.localName === "datalist"
        ? candidate
        : null;
    }
    const candidate = this.ownerDocument?.getElementById(id);
    return candidate instanceof HTMLElement && candidate.localName === "datalist"
      ? candidate
      : null;
  }

  get type(): string {
    const type = (this.getAttribute("type") ?? "text").toLowerCase();
    return VALID_INPUT_TYPES.has(type) ? type : "text";
  }

  set type(value: string) {
    this.setAttribute("type", String(value));
  }

  get allowdirs(): string {
    return this.getAttribute("allowdirs") ?? "";
  }

  set allowdirs(value: string) {
    this.setAttribute("allowdirs", String(value));
  }

  get height(): number {
    return htmlElementState.get(this)?.height ?? 0;
  }

  set height(value: number) {
    const number = Number(value);
    getHTMLElementState(this).height = Number.isFinite(number) ? Math.max(0, number) : 0;
    this.setAttribute("height", String(value));
  }

  get pattern(): string {
    return this.getAttribute("pattern") ?? "";
  }

  set pattern(value: string) {
    this.setAttribute("pattern", String(value));
  }

  get size(): number {
    return parseNonNegativeInteger(this.getAttribute("size"), 20);
  }

  set size(value: number) {
    const number = Number(value);
    this.setAttribute("size", String(Number.isFinite(number) && number >= 0 ? number : 20));
  }

  get src(): string {
    return this.getAttribute("src") ?? "";
  }

  set src(value: string) {
    this.setAttribute("src", String(value));
  }

  get step(): string {
    return this.getAttribute("step") ?? "";
  }

  set step(value: string) {
    this.setAttribute("step", String(value));
  }

  get width(): number {
    return htmlElementState.get(this)?.width ?? 0;
  }

  set width(value: number) {
    const number = Number(value);
    getHTMLElementState(this).width = Number.isFinite(number) ? Math.max(0, number) : 0;
    this.setAttribute("width", String(value));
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

const VALID_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "date",
  "datetime-local",
  "email",
  "file",
  "hidden",
  "image",
  "month",
  "number",
  "password",
  "radio",
  "range",
  "reset",
  "search",
  "submit",
  "tel",
  "text",
  "time",
  "url",
  "week"
]);

const VALID_REFERRER_POLICIES = new Set([
  "no-referrer",
  "no-referrer-when-downgrade",
  "same-origin",
  "origin",
  "strict-origin",
  "origin-when-cross-origin",
  "strict-origin-when-cross-origin",
  "unsafe-url"
]);

export class HTMLOptGroupElement extends HTMLElement {
  get disabled(): boolean {
    return this.hasAttribute("disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get label(): string {
    return this.getAttribute("label") ?? "";
  }

  set label(value: string) {
    this.setAttribute("label", String(value));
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

export class HTMLOutputElement extends HTMLElement {
  get type(): string {
    return "output";
  }

  get defaultValue(): string {
    return this.getAttribute("value") ?? "";
  }

  set defaultValue(value: string) {
    this.setAttribute("value", String(value));
  }

  get value(): string {
    return this.textContent;
  }

  set value(value: string) {
    this.textContent = String(value);
  }
}

export class HTMLSelectElement extends HTMLElement {
  add(element: HTMLElement, before?: HTMLElement | number | null): void {
    if (before === undefined || before === null) {
      this.appendChild(element);
      return;
    }
    const reference = typeof before === "number" ? (this.options?.item(before) ?? null) : before;
    if (reference && ![...(this.options ?? [])].includes(reference)) {
      throw new DOMException(
        "The element before which to insert is not a child of this select.",
        "NotFoundError"
      );
    }
    this.insertBefore(element, reference);
  }

  item(index: number): HTMLElement | null {
    return this.options?.item(index) ?? null;
  }

  get length(): number {
    return this.options?.length ?? 0;
  }

  remove(index?: number): void {
    if (index === undefined) {
      super.remove();
      return;
    }
    this.options?.item(index)?.remove();
  }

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
    return htmlElementState.get(this)?.styleDisabled ?? false;
  }

  set disabled(value: boolean) {
    getHTMLElementState(this).styleDisabled = Boolean(value);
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
  get cols(): string {
    return this.getAttribute("cols") ?? "";
  }

  set cols(value: string) {
    this.setAttribute("cols", String(value));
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

  get rows(): string {
    return this.getAttribute("rows") ?? "";
  }

  set rows(value: string) {
    this.setAttribute("rows", String(value));
  }

  get textContent(): string {
    return super.textContent;
  }

  set textContent(value: string) {
    super.textContent = String(value);
    setSelectionToEnd(this);
  }
}

installIndexedCollectionAccessors(HTMLSelectElement.prototype, function selectOptions() {
  return this.options;
});
installIndexedCollectionAccessors(HTMLFormElement.prototype, function formElements() {
  return this.elements;
});

function installIndexedCollectionAccessors(
  prototype: HTMLElement,
  collectionFor: (this: HTMLElement) => NativeNodeList<HTMLElement> | undefined
): void {
  for (let index = 0; index < 256; index += 1) {
    Object.defineProperty(prototype, String(index), {
      configurable: true,
      enumerable: false,
      get(this: HTMLElement): HTMLElement | null {
        return collectionFor.call(this)?.item(index) ?? null;
      }
    });
  }
}

function toggleBooleanAttribute(element: Element, name: string, value: boolean): void {
  if (value) {
    element.setAttribute(name, "");
  } else {
    element.removeAttribute(name);
  }
}

function radioGroupElementsFor(input: HTMLElement): HTMLElement[] {
  const form = input.form;
  const name = input.name;
  const document = input.ownerDocument;
  const candidates = form
    ? [...(form.elements ?? [])]
    : name
      ? [...(document?.getElementsByName(name) ?? [])]
      : [...(document?.querySelectorAll('input[type="radio"]') ?? [])];
  return candidates.filter(
    (element): element is HTMLElement =>
      element instanceof HTMLElement &&
      element.localName === "input" &&
      element.type.toLowerCase() === "radio" &&
      element.name === name &&
      element.form === form
  );
}

function activateLabelControlForClick(target: HTMLElement): void {
  const label = target.localName === "label" ? target : target.closest("label");
  if (!(label instanceof HTMLElement)) {
    return;
  }
  const control = label.control;
  if (!(control instanceof HTMLElement) || control === target || control.contains(target)) {
    return;
  }
  control.click();
}

function activateDetailsForClick(target: HTMLElement): void {
  const summary = target.localName === "summary" ? target : target.closest("summary");
  if (!(summary instanceof HTMLElement)) {
    return;
  }
  const details = summary.parentElement;
  if (!(details instanceof HTMLElement) || details.localName !== "details") {
    return;
  }
  details.open = !details.open;
}

function activateFormControlForClick(target: HTMLElement): void {
  if (target.localName !== "button" && target.localName !== "input") {
    return;
  }
  const type = target.type.toLowerCase();
  if (type !== "submit" && type !== "image" && type !== "reset") {
    return;
  }
  const form = target.form;
  if (!(form instanceof HTMLElement)) {
    return;
  }
  if (type === "reset") {
    form.reset();
    return;
  }
  form.requestSubmit(target);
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

function submitFormToLocation(form: HTMLElement, submitter: HTMLElement | null): void {
  const method = (submitter?.formMethod || form.getAttribute("method") || "get").toLowerCase();
  if (method !== "get") {
    return;
  }
  const action =
    submitter?.getAttribute("formaction") ||
    form.getAttribute("action") ||
    form.ownerDocument?.URL ||
    "";
  if (!action) {
    return;
  }
  let url: URL;
  try {
    url = new URL(action, form.ownerDocument?.URL ?? "about:blank");
  } catch {
    return;
  }
  url.search = "";
  for (const [name, value] of successfulFormEntries(form, submitter)) {
    url.searchParams.append(name, value);
  }
  const window = form.ownerDocument?.defaultView;
  if (window) {
    window.location.href = url.href;
  }
}

function successfulFormEntries(
  form: HTMLElement,
  submitter: HTMLElement | null
): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const control of form.elements ?? []) {
    if (!isSuccessfulFormControl(control, submitter)) {
      continue;
    }
    if (control.localName === "select") {
      for (const option of control.selectedOptions ?? []) {
        entries.push([control.name, option.value]);
      }
      continue;
    }
    entries.push([control.name, control.value]);
  }
  if (
    submitter &&
    submitter.form === form &&
    submitter.name &&
    ![...(form.elements ?? [])].includes(submitter) &&
    isSubmitButton(submitter)
  ) {
    entries.push([submitter.name, submitter.value]);
  }
  return entries;
}

function isSuccessfulFormControl(control: HTMLElement, submitter: HTMLElement | null): boolean {
  if (!control.name || isDisabledFormElement(control)) {
    return false;
  }
  const type = control.type.toLowerCase();
  if (control.localName === "button" || (control.localName === "input" && isSubmitButton(control))) {
    return control === submitter && control.value !== "";
  }
  if (control.localName === "input" && ["button", "reset"].includes(type)) {
    return false;
  }
  if (control.localName === "input" && ["checkbox", "radio"].includes(type)) {
    return control.checked;
  }
  return true;
}

function isSubmitButton(element: HTMLElement): boolean {
  if (element.localName === "button") {
    return element.type === "submit";
  }
  return element.localName === "input" && ["submit", "image"].includes(element.type.toLowerCase());
}

function isBarredFromConstraintValidation(element: HTMLElement): boolean {
  if (isDisabledFormElement(element) || element.readOnly) {
    return true;
  }
  const type = element.type.toLowerCase();
  return (
    element.localName === "fieldset" ||
    element.localName === "object" ||
    element.localName === "output" ||
    (element.localName === "input" && ["hidden", "reset", "button"].includes(type)) ||
    (element.localName === "button" && ["reset", "button"].includes(type))
  );
}

function hasValidityState(element: Element): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    ["button", "fieldset", "input", "object", "output", "select", "textarea"].includes(
      element.localName
    )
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

const formNamedProperties = new WeakMap<HTMLElement, Set<string>>();

function syncAssociatedFormNamedProperties(element: HTMLElement): void {
  const form = element.form;
  if (form instanceof HTMLElement) {
    syncFormNamedProperties(form);
  }
}

function syncFormNamedProperties(form: HTMLElement, ids?: readonly NodeId[]): void {
  if (form.localName !== "form") {
    return;
  }
  const controls =
    ids ?? form.ownerDocument?._native.formControlIds(form._nativeId as NodeId) ?? [];
  const previousNames = formNamedProperties.get(form) ?? new Set<string>();
  const nextNames = new Set<string>();
  const document = form.ownerDocument;
  if (!document) {
    return;
  }
  for (const id of controls) {
    const control = document._wrap(id);
    if (!(control instanceof HTMLElement)) {
      continue;
    }
    for (const name of [control.name, control.id]) {
      if (
        name &&
        !isNodeListIndex(name, Number.MAX_SAFE_INTEGER) &&
        (!(name in form) || previousNames.has(name))
      ) {
        nextNames.add(name);
      }
    }
  }

  for (const name of previousNames) {
    if (!nextNames.has(name)) {
      delete (form as unknown as Record<string, unknown>)[name];
    }
  }

  for (const name of nextNames) {
    if (previousNames.has(name)) {
      continue;
    }
    Object.defineProperty(form, name, {
      configurable: true,
      enumerable: false,
      get(this: HTMLElement): HTMLElement | HTMLElement[] | undefined {
        return this.elements?.namedItem(name) ?? undefined;
      }
    });
  }
  formNamedProperties.set(form, nextNames);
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

function isValidXmlName(value: string): boolean {
  return /^[A-Za-z_:][A-Za-z0-9_.:-]*$/.test(value);
}

function normalizeCharacterDataOffset(data: string, offset: number): number {
  const normalized = Math.trunc(Number(offset));
  if (!Number.isFinite(normalized) || normalized < 0 || normalized > data.length) {
    throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
  }
  return normalized;
}

function normalizeCharacterDataCount(count: number): number {
  const normalized = Math.trunc(Number(count));
  if (!Number.isFinite(normalized) || normalized < 0) {
    throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
  }
  return normalized;
}

function substringCharacterData(data: string, offset: number, count: number): string {
  const start = normalizeCharacterDataOffset(data, offset);
  const normalizedCount = normalizeCharacterDataCount(count);
  return data.slice(start, start + normalizedCount);
}

export class Text extends Node {
  constructor(document: Document, id: NodeId, nodeName?: string | null);
  constructor(data?: string);
  constructor(
    documentOrData: Document | string = "",
    id?: NodeId,
    nodeName: string | null = "#text"
  ) {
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
    this.nodeValue = String(value);
    const parent = this.parentElement;
    if (parent instanceof HTMLTextAreaElement) {
      setSelectionToEnd(parent);
    }
  }

  get length(): number {
    return this.data.length;
  }

  get wholeText(): string {
    let text = this.data;
    let previous = this.previousSibling;
    while (previous?.nodeType === Node.TEXT_NODE) {
      text = `${previous.textContent}${text}`;
      previous = previous.previousSibling;
    }
    let next = this.nextSibling;
    while (next?.nodeType === Node.TEXT_NODE) {
      text += next.textContent;
      next = next.nextSibling;
    }
    return text;
  }

  appendData(data: string): void {
    this.data += String(data);
  }

  deleteData(offset: number, count: number): void {
    this.replaceData(offset, count, "");
  }

  insertData(offset: number, data: string): void {
    this.replaceData(offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    const start = normalizeCharacterDataOffset(this.data, offset);
    const normalizedCount = normalizeCharacterDataCount(count);
    this.data = `${this.data.slice(0, start)}${String(data)}${this.data.slice(
      start + normalizedCount
    )}`;
  }

  substringData(offset: number, count: number): string {
    return substringCharacterData(this.data, offset, count);
  }

  splitText(offset: number): Text {
    const start = normalizeCharacterDataOffset(this.data, offset);
    const nextData = this.data.slice(start);
    this.data = this.data.slice(0, start);
    const nextText = this._document.createTextNode(nextData);
    this.parentNode?.insertBefore(nextText, this.nextSibling);
    return nextText;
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
    this.nodeValue = String(value);
  }

  get length(): number {
    return this.data.length;
  }

  appendData(data: string): void {
    this.data += String(data);
  }

  deleteData(offset: number, count: number): void {
    this.replaceData(offset, count, "");
  }

  insertData(offset: number, data: string): void {
    this.replaceData(offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    const start = normalizeCharacterDataOffset(this.data, offset);
    const normalizedCount = normalizeCharacterDataCount(count);
    this.data = `${this.data.slice(0, start)}${String(data)}${this.data.slice(
      start + normalizedCount
    )}`;
  }

  substringData(offset: number, count: number): string {
    return substringCharacterData(this.data, offset, count);
  }
}

export class ProcessingInstruction extends Node {
  constructor(document: Document, id: NodeId, nodeName?: string | null);
  constructor(target?: string, data?: string);
  constructor(
    documentOrTarget: Document | string = "",
    idOrData?: NodeId | string,
    nodeName: string | null = null
  ) {
    if (documentOrTarget instanceof Document && typeof idOrData === "number") {
      super(documentOrTarget, idOrData, nodeName);
      return;
    }
    const document = activeDocument();
    const target = String(documentOrTarget ?? "");
    const data = String(idOrData ?? "");
    if (!isValidXmlName(target)) {
      throw new DOMException(
        `Failed to execute 'createProcessingInstruction' on 'Document': The target provided ('${target}') is not a valid name.`
      );
    }
    if (data.includes("?>")) {
      throw new DOMException(
        `Failed to execute 'createProcessingInstruction' on 'Document': The data provided ('?>') contains '?>'`
      );
    }
    super(document, document._native.createComment(data), target);
  }

  get nodeType(): number {
    return Node.PROCESSING_INSTRUCTION_NODE;
  }

  get target(): string {
    return this.nodeName;
  }

  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    this.nodeValue = String(value);
  }

  get length(): number {
    return this.data.length;
  }

  appendData(data: string): void {
    this.data += String(data);
  }

  deleteData(offset: number, count: number): void {
    this.replaceData(offset, count, "");
  }

  insertData(offset: number, data: string): void {
    this.replaceData(offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    const start = normalizeCharacterDataOffset(this.data, offset);
    const normalizedCount = normalizeCharacterDataCount(count);
    this.data = `${this.data.slice(0, start)}${String(data)}${this.data.slice(
      start + normalizedCount
    )}`;
  }

  substringData(offset: number, count: number): string {
    return substringCharacterData(this.data, offset, count);
  }

  cloneNode(): ProcessingInstruction {
    return this._document.createProcessingInstruction(this.target, this.data);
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
      const wasConnected = this.isConnected;
      const previousChildren = wasConnected ? [...this.childNodes] : [];
      this._document._native.setInnerHtml(this._id, html);
      this._document._bumpMutationVersion();
      for (const child of previousChildren) {
        notifyCustomElementDisconnected(child);
      }
      if (wasConnected) {
        for (const child of this.childNodes) {
          notifyCustomElementConnected(child);
        }
      }
      return;
    }
    while (this.firstChild) {
      this.removeChild(this.firstChild);
    }
    this.appendChild(fragmentFromHtml(this._document, html));
  }

  querySelector(selector: string): Element | null {
    const id = this._document._querySelector(this._id, normalizeSelectorInput(selector));
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    return new NativeNodeList(
      this._document,
      this._document._querySelectorAll(this._id, normalizeSelectorInput(selector))
    );
  }

  getElementById(id: string): Element | null {
    const nativeId = this._document._native.elementById(this._id, String(id));
    return nativeId == null ? null : (this._document._wrap(nativeId) as Element);
  }
}

export class ShadowRoot extends DocumentFragment {
  readonly clonable: boolean;
  readonly delegatesFocus: boolean;
  readonly host: Element;
  readonly mode: "open" | "closed";
  readonly serializable: boolean;
  readonly slotAssignment: "manual" | "named";
  #adoptedStyleSheets: CSSStyleSheet[] = [];

  constructor(document: Document, id: NodeId, host: Element, init: ShadowRootInit) {
    super(document, id, "#document-fragment");
    const options = init as ShadowRootInit & {
      clonable?: boolean;
      delegateFocus?: boolean;
      serializable?: boolean;
      slotAssignment?: "manual" | "named";
    };
    this.host = host;
    this.mode = init.mode;
    this.clonable = Boolean(options.clonable);
    this.delegatesFocus = Boolean(init.delegatesFocus ?? options.delegateFocus);
    this.serializable = Boolean(options.serializable);
    this.slotAssignment = options.slotAssignment === "manual" ? "manual" : "named";
  }

  get adoptedStyleSheets(): CSSStyleSheet[] {
    return this.#adoptedStyleSheets;
  }

  set adoptedStyleSheets(value: CSSStyleSheet[]) {
    this.#adoptedStyleSheets = Array.isArray(value) ? [...value] : [];
  }

  get isConnected(): boolean {
    return this.host.isConnected;
  }

  get activeElement(): Element | null {
    if (!this.host.isConnected) {
      return null;
    }
    const active = this._document._activeElementRaw();
    if (!active) {
      return null;
    }
    if (this.contains(active)) {
      return active;
    }
    for (const child of this.querySelectorAll("*")) {
      const nested = (child as unknown as Record<symbol, unknown>)[Symbol.for("shadowRoot")];
      if (nested instanceof ShadowRoot && nested.contains(active)) {
        return child;
      }
    }
    return null;
  }

  get fullscreenElement(): null {
    return null;
  }

  get pictureInPictureElement(): null {
    return null;
  }

  get pointerLockElement(): null {
    return null;
  }

  getAnimations(): [] {
    return [];
  }

  setHTMLUnsafe(html: string): void {
    this.innerHTML = String(html);
  }

  toString(): string {
    return this.innerHTML;
  }

  cloneNode(deep = false): ShadowRoot {
    const clone = new ShadowRoot(
      this._document,
      this._document._native.createDocumentFragment(),
      this.host,
      {
        mode: this.mode,
        clonable: this.clonable,
        delegatesFocus: this.delegatesFocus,
        serializable: this.serializable,
        slotAssignment: this.slotAssignment
      } as ShadowRootInit & {
        clonable?: boolean;
        serializable?: boolean;
        slotAssignment?: "manual" | "named";
      }
    );
    this._document._storeWrapper(clone._nativeId, clone);
    if (deep) {
      for (const child of this.childNodes) {
        clone.appendChild(child.cloneNode(true));
      }
    }
    return clone;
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
    const order = nativeDocumentOrder(root, whatToShow);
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
      typeof this.filter === "function" ? this.filter(node) : this.filter.acceptNode(node);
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
    const order = nativeDocumentOrder(root, whatToShow);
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
      typeof this.filter === "function" ? this.filter(node) : this.filter.acceptNode(node);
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

type NativeNodeListNamedItemMode = "none" | "first" | "radio";

interface NativeNodeListOptions {
  namedItemMode?: NativeNodeListNamedItemMode;
}

export class NativeNodeList<T extends Node = Node> {
  readonly #document: Document;
  readonly #ids: readonly NodeId[] | (() => readonly NodeId[]);
  readonly #namedItemMode: NativeNodeListNamedItemMode;
  #proxy: NativeNodeList<T> | null = null;
  #cachedIds: readonly NodeId[] | null = null;
  #cachedVersion = -1;

  constructor(
    document: Document,
    ids: readonly NodeId[] | (() => readonly NodeId[]),
    initialIds?: readonly NodeId[],
    options?: NativeNodeListOptions
  ) {
    this.#document = document;
    this.#ids = ids;
    this.#namedItemMode = options?.namedItemMode ?? "first";
    if (typeof ids === "function" && initialIds) {
      this.#cachedIds = initialIds;
      this.#cachedVersion = document._mutationVersion();
    }
    const proxy = new Proxy(this, {
      get(target, property): unknown {
        if (typeof property === "string" && isNodeListIndex(property, target.length)) {
          return target.item(Number(property));
        }
        if (
          target.#namedItemMode !== "none" &&
          typeof property === "string" &&
          !Reflect.has(target, property)
        ) {
          const namedItem = target.namedItem(property);
          if (namedItem !== null) {
            return namedItem;
          }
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
    this.#proxy = proxy as NativeNodeList<T>;
    return proxy;
  }

  get length(): number {
    return this.#currentIds().length;
  }

  item(index: number): T | null {
    const id = this.#currentIds()[index];
    return id == null ? null : (this.#document._wrap(id) as T);
  }

  namedItem(name: string): T | T[] | null {
    if (this.#namedItemMode === "none") {
      return null;
    }
    const matches: T[] = [];
    for (let index = 0; index < this.length; index += 1) {
      const item = this.item(index);
      if (
        item instanceof Element &&
        (item.id === name || (item instanceof HTMLElement && item.name === name))
      ) {
        matches.push(item);
      }
    }
    if (matches.length === 0) {
      return null;
    }
    if (matches.length === 1 || this.#namedItemMode === "first") {
      return matches[0];
    }
    return createRadioNodeList(matches);
  }

  forEach(
    callback: (value: T, index: number, list: NativeNodeList<T>) => void,
    thisArg?: unknown
  ): void {
    const receiver = thisArg ?? this.#document.defaultView;
    const list = this.#proxy ?? this;
    for (let index = 0; index < this.length; index++) {
      const value = this.item(index);
      if (value) {
        callback.call(receiver, value, index, list);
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

  #currentIds(): readonly NodeId[] {
    if (typeof this.#ids !== "function") {
      return this.#ids;
    }
    const version = this.#document._mutationVersion();
    if (this.#cachedVersion !== version) {
      this.#cachedIds = this.#ids();
      this.#cachedVersion = version;
    }
    return this.#cachedIds ?? [];
  }
}

function createRadioNodeList<T extends Node>(items: T[]): T[] {
  Object.defineProperty(items, "value", {
    configurable: true,
    enumerable: false,
    get(): string {
      const checked = items.find(
        (item): item is T & HTMLElement => item instanceof HTMLElement && item.checked
      );
      const selected = checked ?? (items[0] instanceof HTMLElement ? items[0] : null);
      return selected?.value ?? "";
    },
    set(value: string): void {
      for (const item of items) {
        if (item instanceof HTMLElement && item.value === String(value)) {
          item.checked = true;
          return;
        }
      }
    }
  });
  return items;
}

function isNodeListIndex(property: string, length: number): boolean {
  if (!/^(0|[1-9]\d*)$/.test(property)) {
    return false;
  }
  const index = Number(property);
  return Number.isSafeInteger(index) && index >= 0 && index < length;
}
