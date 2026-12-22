// Window.
import { AbortController } from "../events/abort-controller.js";
import { abortImageLoads } from "../html/image-loading.js";
import { Attr, NamedNodeMap } from "../attribute-nodes.js";
import { DOMStringMap, DOMTokenList } from "../attributes.js";
import { HTMLCollection, NativeNodeList, RadioNodeList } from "../collections.js";
import { CSS } from "../css/css-namespace.js";
import {
  CSSConditionRule,
  CSSContainerRule,
  CSSFontFaceRule,
  CSSGroupingRule,
  CSSImportRule,
  CSSKeyframeRule,
  CSSKeyframesRule,
  CSSLayerBlockRule,
  CSSLayerStatementRule,
  CSSMediaRule,
  CSSRule,
  CSSScopeRule,
  CSSStyleRule,
  CSSStyleSheet,
  CSSSupportsRule,
  CSSNamespaceRule,
  CSSNestedDeclarations,
  CSSPropertyRule,
  CSSRuleList,
  CSSStartingStyleRule,
  MediaList,
  StyleSheet,
  StyleSheetList
} from "../css/cssom.js";
import {
  CSSKeywordValue,
  CSSStyleValue,
  CSSUnitValue,
  StylePropertyMap,
  StylePropertyMapReadOnly
} from "../css/typed-om.js";
import { CSSStyleDeclaration, enableComputedDeclarations } from "../css/style-declaration.js";
import { CustomElementRegistry } from "../custom-elements.js";
import { setWindowInternals } from "../window-reset.js";
import { noteWindowCreated } from "../character-data-utils.js";
import {
  createDOMParserConstructor,
  DOMImplementation,
  type DOMParser,
  XMLSerializer
} from "../document-io.js";
import { FontFace, FontFaceSet } from "../css/font-loading.js";
import { Highlight, HighlightRegistry } from "../css/highlight.js";
import {
  AbstractRange,
  BarProp,
  External,
  extendAbstractRange,
  TouchList,
  windowBarPropDescriptors,
  windowExternal
} from "./window-members.js";
import {
  TrustedHTML,
  TrustedScript,
  TrustedScriptURL,
  TrustedTypePolicy,
  TrustedTypePolicyFactory,
  trustedTypesOf
} from "./trusted-types.js";
import { DOMException } from "../errors.js";
import { CustomStateSet, ElementInternals } from "../element-internals.js";
import { FormData } from "../platform/form-data.js";
import { createFileReaderConstructor, type FileReader } from "../platform/file-reader.js";
import {
  AnimationEvent,
  BeforeUnloadEvent,
  BlobEvent,
  CloseEvent,
  CustomEvent,
  HashChangeEvent,
  MessageEvent,
  PageTransitionEvent,
  PopStateEvent,
  StorageEvent,
  TransitionEvent
} from "../events/event-types.js";
import {
  BeforeInputEvent,
  ClipboardEvent,
  CompositionEvent,
  DragEvent,
  FocusEvent,
  FormDataEvent,
  InputEvent,
  KeyboardEvent,
  MouseEvent,
  MutationEvent,
  PointerEvent,
  ProgressEvent,
  SubmitEvent,
  TextEvent,
  TimeEvent,
  Touch,
  TouchEvent,
  TrackEvent,
  UIEvent,
  WebGLContextEvent,
  WheelEvent
} from "../events/ui-events.js";
import {
  defineEventHandlerAttributes,
  ErrorEvent,
  Event,
  EventTarget,
  noteReturnedPromise,
  PromiseRejectionEvent,
  reportException,
  reportUncaughtErrorsToHost,
  trustedEvent,
  type WheelEventInit as RuntimeWheelEventInit
} from "../events/event.js";
import {
  keyboardActive,
  pointerActivePress,
  pointerActiveRelease,
  pointerHover,
  spaceActivates
} from "../events/active-state.js";
import { MediaQueryList, MediaQueryListEvent } from "../events/media-query-list.js";
import { pointerCaptureChange, type PointerCaptureChange } from "../events/pointer-capture.js";
import { VisualViewport } from "../layout/visual-viewport.js";
import {
  applyElementScroll,
  hasPendingScrollWork,
  nativeScrolling,
  runScrollSteps,
  scrollForWheel
} from "../layout/scrolling.js";
import {
  Animation,
  AnimationEffect,
  AnimationPlaybackEvent,
  AnimationTimeline,
  CSSAnimation,
  CSSTransition,
  DocumentTimeline,
  documentTimeline,
  KeyframeEffect,
  releaseDocumentAnimations
} from "../animations/animations.js";
import {
  DOMPoint,
  DOMPointReadOnly,
  DOMQuad,
  DOMRect,
  DOMRectList,
  DOMRectReadOnly,
  ValidityState
} from "../layout/geometry.js";
import { DOMMatrix, DOMMatrixReadOnly } from "../layout/dom-matrix.js";
import { Blob, File } from "../platform/file.js";
import { bindLocationHistory, History } from "../history.js";
import {
  focusWindow,
  notePointerPress,
  noteUserKeyboardInput,
  sequentialFocusNavigation
} from "../html-interaction.js";
import {
  type ClipboardCommand,
  type EditInputType,
  selectAll,
  userClipboard,
  userEdit,
  userFilled,
  userHistory
} from "../editing/editing.js";
import { CommandEvent, lightDismiss, noteUserActivation, ToggleEvent } from "../top-layer.js";
import {
  HAPPY_DOM_API,
  USER_EVENT_SYMBOL,
  USER_INPUT_SYMBOL,
  USER_WHEEL_SYMBOL
} from "../internal-symbols.js";
import {
  createAudioConstructor,
  createImageConstructor,
  createOptionConstructor
} from "../media-helpers.js";
import { RemotePlayback, TimeRanges } from "../media-primitives.js";
import {
  disconnectMutationObserversForDocument,
  MutationObserver,
  MutationRecord
} from "../mutation.js";
import {
  hasPendingObservationSteps,
  IntersectionObserver,
  IntersectionObserverEntry,
  ResizeObserver,
  ResizeObserverEntry,
  releaseLayoutObservers,
  ResizeObserverSize,
  runWindowObservationSteps
} from "../layout/observers.js";
import { hitGeometryOf, layoutGenerationOf, usedStyleValue } from "../layout/layout.js";
import { CaretPosition, Range, Selection, StaticRange } from "../range.js";
import {
  computedStyleFor,
  disposeDocumentRendering,
  pinDocumentTime,
  releaseDocumentTime,
  runAnimationFrameSteps,
  updateFrameStyle,
  syncStyloMediaSettings,
  mediaDeviceOf,
  styloMediaMatches,
  styloMediaText
} from "../layout/rendering.js";
import {
  Clipboard,
  clipboardEntries,
  ClipboardItem,
  DataTransfer,
  DataTransferItem,
  DataTransferItemList,
  DOMStringList,
  FileList,
  installNavigatorProfile,
  Location,
  locationHref,
  MimeType,
  MimeTypeArray,
  navigateLocation,
  Navigator,
  navigatorClipboard,
  Permissions,
  PermissionStatus,
  Plugin,
  PluginArray,
  Screen,
  ScreenDetailed,
  ScreenDetails,
  ScreenOrientation,
  inheritsCreatorOrigin,
  setClipboardEntries,
  Storage,
  URL
} from "../platform/platform.js";
import { NodeFilter, NodeIterator, TreeWalker } from "../traversal.js";
import { installInterfaceTags } from "../interface-tags.js";
import { fixProcessBrowser, navigatorProfiles } from "../profile/browser.js";
import { windowLazyProperties } from "../host-globals.js";
import {
  createFetchFunction,
  createHappyDOMApi,
  createVirtualConsole,
  type HappyDOMDetachedWindowAPI,
  normalizeWindowOptions,
  type ServedFileResolver,
  type WindowOptions
} from "../window-options.js";
import {
  createXMLHttpRequestConstructor,
  type XMLHttpRequest,
  XMLHttpRequestEventTarget,
  XMLHttpRequestUpload
} from "../platform/xml-http-request.js";
import {
  SVGAngle,
  SVGAnimatedAngle,
  SVGAnimatedRect,
  SVGPoint,
  SVGPointList,
  SVGRect,
  SVGUnitTypes
} from "../svg/coordinates.js";
import {
  SVGAnimatedBoolean,
  SVGAnimatedEnumeration,
  SVGAnimatedInteger,
  SVGAnimatedLength,
  SVGAnimatedLengthList,
  SVGAnimatedNumber,
  SVGAnimatedNumberList,
  SVGAnimatedString,
  SVGLength,
  SVGLengthList,
  SVGNumber,
  SVGNumberList,
  SVGStringList
} from "../svg/values.js";
import {
  SVGAnimatedPreserveAspectRatio,
  SVGAnimatedTransformList,
  SVGMatrix,
  SVGPreserveAspectRatio,
  SVGTransform,
  SVGTransformList
} from "../svg/transforms.js";
import { notifyWindowClosed, notifyWindowCreated } from "../code-cache-hook.js";
import {
  CanvasCaptureMediaStreamTrack,
  CanvasGradient,
  CanvasPattern,
  CanvasRenderingContext2D,
  HTMLAnchorElement,
  HTMLAreaElement,
  HTMLAudioElement,
  HTMLBaseElement,
  HTMLBodyElement,
  HTMLBRElement,
  HTMLButtonElement,
  HTMLCanvasElement,
  HTMLDataElement,
  HTMLDataListElement,
  HTMLDetailsElement,
  HTMLDialogElement,
  HTMLDirectoryElement,
  HTMLDivElement,
  HTMLDListElement,
  HTMLEmbedElement,
  HTMLFieldSetElement,
  HTMLFontElement,
  HTMLFormElement,
  HTMLFrameElement,
  HTMLFrameSetElement,
  HTMLHeadElement,
  HTMLHeadingElement,
  HTMLHRElement,
  HTMLHtmlElement,
  HTMLIFrameElement,
  HTMLImageElement,
  HTMLInputElement,
  HTMLLabelElement,
  HTMLLegendElement,
  HTMLLIElement,
  HTMLLinkElement,
  HTMLMapElement,
  HTMLMarqueeElement,
  HTMLMediaElement,
  HTMLMenuElement,
  HTMLMetaElement,
  HTMLMeterElement,
  HTMLModElement,
  HTMLObjectElement,
  HTMLOListElement,
  HTMLOptGroupElement,
  HTMLOptionElement,
  HTMLOutputElement,
  HTMLParagraphElement,
  HTMLParamElement,
  HTMLPictureElement,
  HTMLPreElement,
  HTMLProgressElement,
  HTMLQuoteElement,
  HTMLScriptElement,
  HTMLSelectElement,
  HTMLSlotElement,
  HTMLSourceElement,
  HTMLSpanElement,
  HTMLStyleElement,
  HTMLTableCaptionElement,
  HTMLTableCellElement,
  HTMLTableColElement,
  HTMLTableElement,
  HTMLTableRowElement,
  HTMLTableSectionElement,
  HTMLTemplateElement,
  HTMLTextAreaElement,
  HTMLTimeElement,
  HTMLTitleElement,
  HTMLTrackElement,
  HTMLUListElement,
  HTMLUnknownElement,
  HTMLVideoElement,
  ImageBitmap,
  ImageData,
  MathMLElement,
  MediaStream,
  MediaStreamTrack,
  OffscreenCanvas,
  Path2D,
  SVGAElement,
  SVGAnimateElement,
  SVGAnimateMotionElement,
  SVGAnimateTransformElement,
  SVGAnimationElement,
  SVGCircleElement,
  SVGClipPathElement,
  SVGComponentTransferFunctionElement,
  SVGDefsElement,
  SVGDescElement,
  SVGElement,
  SVGEllipseElement,
  SVGFEBlendElement,
  SVGFEColorMatrixElement,
  SVGFEComponentTransferElement,
  SVGFECompositeElement,
  SVGFEConvolveMatrixElement,
  SVGFEDiffuseLightingElement,
  SVGFEDisplacementMapElement,
  SVGFEDistantLightElement,
  SVGFEDropShadowElement,
  SVGFEFloodElement,
  SVGFEFuncAElement,
  SVGFEFuncBElement,
  SVGFEFuncGElement,
  SVGFEFuncRElement,
  SVGFEGaussianBlurElement,
  SVGFEImageElement,
  SVGFEMergeElement,
  SVGFEMergeNodeElement,
  SVGFEMorphologyElement,
  SVGFEOffsetElement,
  SVGFEPointLightElement,
  SVGFESpecularLightingElement,
  SVGFESpotLightElement,
  SVGFETileElement,
  SVGFETurbulenceElement,
  SVGFilterElement,
  SVGForeignObjectElement,
  SVGGElement,
  SVGGeometryElement,
  SVGGradientElement,
  SVGGraphicsElement,
  SVGImageElement,
  SVGLinearGradientElement,
  SVGLineElement,
  SVGMarkerElement,
  SVGMaskElement,
  SVGMetadataElement,
  SVGMPathElement,
  SVGPathElement,
  SVGPatternElement,
  SVGPolygonElement,
  SVGPolylineElement,
  SVGRadialGradientElement,
  SVGRectElement,
  SVGScriptElement,
  SVGSetElement,
  SVGStopElement,
  SVGStyleElement,
  SVGSVGElement,
  SVGSwitchElement,
  SVGSymbolElement,
  SVGTextContentElement,
  SVGTextElement,
  SVGTextPathElement,
  SVGTextPositioningElement,
  SVGTitleElement,
  SVGTSpanElement,
  SVGUseElement,
  SVGViewElement,
  TextMetrics,
  TextTrack,
  TextTrackCue,
  TextTrackCueList,
  TextTrackList,
  VTTCue
} from "../index.js";
import {
  hostClearInterval,
  hostClearTimeout,
  hostQueueMicrotask,
  afterMicrotaskCheckpoint,
  hostScheduleTask,
  hostSetImmediate,
  hostSetInterval,
  hostSetTimeout,
  idleClearTimeout,
  idleScheduleTask,
  idleSetTimeout,
  isHostTimerCall,
  type TimerHandle,
  timerId
} from "./host-timers.js";
import { evaluateScriptSymbol, isThenable, requireArguments } from "../dom/node-helpers.js";
import {
  chromiumPseudoEltWithoutColon,
  createDocumentFragmentConstructor,
  IdleDeadline,
  type IdleRequestCallback,
  type IdleRequestOptions,
  parseWindowOpenFeatures,
  PerformanceObserverEntryList,
  resolveWindowOpenUrl,
  windowAtob,
  windowBtoa,
  windowEventDescriptor,
  windowViewportDescriptors
} from "./window-support.js";
import { Node } from "../dom/node.js";
import { Document } from "../dom/document.js";
import { Element } from "../dom/element.js";
import { HTMLElement, simulatedClick } from "../html/html-element.js";
import {
  CDATASection,
  CharacterData,
  Comment,
  ProcessingInstruction,
  Text
} from "../dom/character-data.js";
import { DocumentType } from "../dom/document-type.js";
import { DocumentFragment } from "../dom/document-fragment.js";
import { ShadowRoot } from "../dom/shadow-root.js";
import { structuredClone } from "./structured-clone.js";

// getComputedStyle's declarations read computed styles and used values from here.
enableComputedDeclarations(computedStyleFor, usedStyleValue);

// The arguments of a callback that takes none; the spread call never exposes the array.
const NO_ARGUMENTS: readonly unknown[] = [];

/**
 * Browser mode's hover update for its resting mouse, run at the start of each frame: given
 * whether a frame's layout changed since the last update, the boundary events to dispatch
 * (one per step), or null for none.
 */
export type StationaryPointerUpdate = (layoutChanged: boolean) => Iterator<void> | null;

export class Window extends EventTarget {
  #animationFrameHandle = 0;
  /** The named properties objects of environment globals (`_installNamedPropertiesObject`). */
  #namedPropertiesObjects: Set<{
    add(name: string): void;
    remove(name: string): void;
    reset(): void;
  }> | null = null;
  /** Callbacks waiting for the next animation frame, by handle, in request order. */
  readonly #animationFrames = new Map<number, (time: number) => void>();
  #cancelAnimationFrameTask: (() => void) | null = null;
  /**
   * `#timeoutCount` when the pending frame was scheduled on the next macrotask, or -1 when
   * no frame is pending or it waits for a delay (a smooth scroll's next step).
   */
  #frameTaskTimeoutCount = -1;
  /** Browser mode's resting mouse (StationaryPointerUpdate), while it has a position. */
  #stationaryPointer: StationaryPointerUpdate | null = null;
  /** The layout generation at the end of the last frame, for #stationaryPointer. */
  #stationaryPointerGeneration: number | undefined = undefined;
  /** The hit-test geometry and viewport scroll then (hitGeometryOf). */
  #stationaryPointerGeometry: number | undefined = undefined;
  #stationaryPointerScrollX = 0;
  #stationaryPointerScrollY = 0;
  /** A frame's layout changed since the last hover update: the next frame re-hit-tests. */
  #stationaryPointerLayoutChanged = false;
  /** How many timeouts this window has set, to order frames after earlier timeouts. */
  #timeoutCount = 0;
  #idleCallbackHandle = 0;
  /** Idle callbacks waiting for the next idle period, by handle, in request order. */
  readonly #idleCallbacks = new Map<
    number,
    { callback: IdleRequestCallback; cancelTimeout: (() => void) | null }
  >();
  #cancelIdlePeriodTask: (() => void) | null = null;
  #idlePeriodAfterFrame = false;
  // Documents whose focused element the next rendering step checks (queueFocusFixup).
  readonly #focusFixups = new Set<Document>();
  // Pending timers by id: a handle, its id and the id as a string all name the same timer.
  readonly #timeouts = new Map<number, TimerHandle>();
  readonly #intervals = new Map<number, TimerHandle>();
  readonly #nodeTimers: boolean;
  /** Whether img elements load their sources (window-options.ts, imageLoadingOption). */
  readonly _loadsImages: boolean;
  /**
   * Maps a URL on the dev server's origin to the file it serves (window-options.ts,
   * servedFileOption). Frames and opened windows share their creator's.
   */
  _servedFile: ServedFileResolver | null;
  readonly #asyncTasks = new Set<Promise<unknown>>();
  #waitUntilCompletePromise: Promise<void> | null = null;
  #closed = false;
  readonly #selection: Selection;
  /** The URL and viewport the window started with, which `resetWindow` restores. */
  readonly #initialState: { url: string; width: number; height: number };
  #document!: Document;
  #location!: Location;
  // Own accessors from Window.#unforgeables.
  declare readonly document: Document;
  declare readonly window: Window;
  declare readonly top: Window;
  declare readonly location: Location;
  // An accessor from windowMemberDescriptors.
  declare readonly origin: string;
  readonly Window = Window;
  readonly self = this;
  readonly globalThis = this;
  readonly global = (globalThis as Record<string, unknown>).global;
  readonly GLOBAL = (globalThis as Record<string, unknown>).GLOBAL;
  readonly root = (globalThis as Record<string, unknown>).root;
  readonly parent = this;
  readonly frames = this;
  // Accessors from windowMemberDescriptors and `_installChildFrameIndices`.
  declare readonly length: number;
  readonly [index: number]: Window;
  readonly opener: Window | null = null;
  /** The iframe showing this window, for a frame an iframe made; null for a top-level one. */
  _frameOwner: HTMLIFrameElement | null = null;
  /** Whether this frame's about:blank, about:srcdoc or blob: document has its parent's origin. */
  _inheritsOrigin = false;
  name = "";
  readonly history: History;
  readonly [HAPPY_DOM_API]: HappyDOMDetachedWindowAPI;
  /** Whether this window's documents use native layout (the `layout` option). */
  _nativeLayout: boolean;
  readonly Image: new (width?: number, height?: number) => HTMLImageElement;
  readonly Audio: new (src?: string) => HTMLAudioElement;
  readonly Option: new (
    text?: string,
    value?: string,
    defaultSelected?: boolean,
    selected?: boolean
  ) => HTMLOptionElement;
  readonly console: typeof globalThis.console;
  readonly navigator: Navigator;
  readonly screen: Screen;
  readonly localStorage = new Storage();
  readonly sessionStorage = new Storage();
  readonly URL = URL;
  readonly URLSearchParams = globalThis.URLSearchParams;
  readonly Blob = Blob;
  readonly File = File;
  readonly FileReader: typeof FileReader;
  readonly XMLHttpRequest: typeof XMLHttpRequest;
  readonly XMLHttpRequestEventTarget = XMLHttpRequestEventTarget;
  readonly XMLHttpRequestUpload = XMLHttpRequestUpload;
  // Host classes Node loads on first access: own accessors until read (host-globals.ts).
  declare readonly Headers: typeof globalThis.Headers;
  declare readonly Request: typeof globalThis.Request;
  declare readonly Response: typeof globalThis.Response;
  readonly AbortController = AbortController;
  readonly AbortSignal = globalThis.AbortSignal;
  readonly fetch: typeof globalThis.fetch;
  readonly Object = globalThis.Object;
  readonly Function = globalThis.Function;
  readonly Boolean = globalThis.Boolean;
  readonly Number = globalThis.Number;
  readonly String = globalThis.String;
  readonly Symbol = globalThis.Symbol;
  readonly BigInt = globalThis.BigInt;
  readonly Error = globalThis.Error;
  readonly EvalError = globalThis.EvalError;
  readonly RangeError = globalThis.RangeError;
  readonly ReferenceError = globalThis.ReferenceError;
  readonly SyntaxError = globalThis.SyntaxError;
  readonly TypeError = globalThis.TypeError;
  readonly URIError = globalThis.URIError;
  readonly AggregateError = globalThis.AggregateError;
  readonly Array = globalThis.Array;
  readonly ArrayBuffer = globalThis.ArrayBuffer;
  readonly DataView = globalThis.DataView;
  readonly Int8Array = globalThis.Int8Array;
  readonly Int16Array = globalThis.Int16Array;
  readonly Int32Array = globalThis.Int32Array;
  readonly Uint8Array = globalThis.Uint8Array;
  readonly Uint8ClampedArray = globalThis.Uint8ClampedArray;
  readonly Uint16Array = globalThis.Uint16Array;
  readonly Uint32Array = globalThis.Uint32Array;
  readonly Float32Array = globalThis.Float32Array;
  readonly Float64Array = globalThis.Float64Array;
  readonly BigInt64Array = globalThis.BigInt64Array;
  readonly BigUint64Array = globalThis.BigUint64Array;
  readonly Date = globalThis.Date;
  readonly RegExp = globalThis.RegExp;
  readonly Promise = globalThis.Promise;
  readonly Map = globalThis.Map;
  readonly Set = globalThis.Set;
  readonly WeakMap = globalThis.WeakMap;
  readonly WeakSet = globalThis.WeakSet;
  readonly Math = globalThis.Math;
  readonly JSON = globalThis.JSON;
  readonly Reflect = globalThis.Reflect;
  readonly Intl = globalThis.Intl;
  readonly Buffer = globalThis.Buffer;
  readonly PerformanceObserver = globalThis.PerformanceObserver;
  readonly PerformanceEntry = globalThis.PerformanceEntry;
  readonly PerformanceObserverEntryList = PerformanceObserverEntryList;
  readonly performance = globalThis.performance;
  declare readonly crypto: typeof globalThis.crypto;
  declare readonly BroadcastChannel: typeof globalThis.BroadcastChannel;
  declare readonly MessageChannel: typeof globalThis.MessageChannel;
  declare readonly MessagePort: typeof globalThis.MessagePort;
  declare readonly WebSocket: typeof globalThis.WebSocket;
  readonly TextEncoder = globalThis.TextEncoder;
  readonly TextDecoder = globalThis.TextDecoder;
  declare readonly ReadableStream: typeof globalThis.ReadableStream;
  declare readonly WritableStream: typeof globalThis.WritableStream;
  declare readonly TransformStream: typeof globalThis.TransformStream;
  readonly atob = windowAtob;
  readonly btoa = windowBtoa;
  readonly eval = globalThis.eval;
  readonly parseInt = globalThis.parseInt;
  readonly parseFloat = globalThis.parseFloat;
  readonly isNaN = globalThis.isNaN;
  readonly isFinite = globalThis.isFinite;
  readonly encodeURI = globalThis.encodeURI;
  readonly encodeURIComponent = globalThis.encodeURIComponent;
  readonly decodeURI = globalThis.decodeURI;
  readonly decodeURIComponent = globalThis.decodeURIComponent;
  readonly escape = globalThis.escape;
  readonly unescape = globalThis.unescape;
  readonly customElements = new CustomElementRegistry();
  declare innerWidth: number;
  declare innerHeight: number;
  /** The viewport size, which innerWidth and innerHeight report. */
  _viewportWidth: number;
  _viewportHeight: number;
  outerWidth: number;
  outerHeight: number;
  devicePixelRatio = 1;
  screenLeft = 0;
  screenX = 0;
  screenTop = 0;
  screenY = 0;
  readonly Attr = Attr;
  readonly FormData = FormData;
  readonly Storage = Storage;
  readonly Node = Node;
  readonly Element = Element;
  readonly ElementInternals = ElementInternals;
  readonly CustomStateSet = CustomStateSet;
  readonly HTMLElement = HTMLElement;
  readonly HTMLUnknownElement = HTMLUnknownElement;
  readonly HTMLHtmlElement = HTMLHtmlElement;
  readonly HTMLBodyElement = HTMLBodyElement;
  readonly HTMLBRElement = HTMLBRElement;
  readonly HTMLDataListElement = HTMLDataListElement;
  readonly HTMLDetailsElement = HTMLDetailsElement;
  readonly HTMLDialogElement = HTMLDialogElement;
  readonly HTMLDivElement = HTMLDivElement;
  readonly HTMLHeadElement = HTMLHeadElement;
  readonly HTMLHeadingElement = HTMLHeadingElement;
  readonly HTMLHRElement = HTMLHRElement;
  readonly SVGElement = SVGElement;
  readonly SVGSVGElement = SVGSVGElement;
  readonly SVGTextContentElement = SVGTextContentElement;
  readonly SVGAElement = SVGAElement;
  readonly SVGPathElement = SVGPathElement;
  readonly SVGStyleElement = SVGStyleElement;
  readonly SVGScriptElement = SVGScriptElement;
  readonly SVGAnimateElement = SVGAnimateElement;
  readonly SVGAnimateMotionElement = SVGAnimateMotionElement;
  readonly SVGAnimateTransformElement = SVGAnimateTransformElement;
  readonly SVGAnimationElement = SVGAnimationElement;
  readonly SVGCircleElement = SVGCircleElement;
  readonly SVGClipPathElement = SVGClipPathElement;
  readonly SVGComponentTransferFunctionElement = SVGComponentTransferFunctionElement;
  readonly SVGDefsElement = SVGDefsElement;
  readonly SVGDescElement = SVGDescElement;
  readonly SVGEllipseElement = SVGEllipseElement;
  readonly SVGFEBlendElement = SVGFEBlendElement;
  readonly SVGFEColorMatrixElement = SVGFEColorMatrixElement;
  readonly SVGFEComponentTransferElement = SVGFEComponentTransferElement;
  readonly SVGFECompositeElement = SVGFECompositeElement;
  readonly SVGFEConvolveMatrixElement = SVGFEConvolveMatrixElement;
  readonly SVGFEDiffuseLightingElement = SVGFEDiffuseLightingElement;
  readonly SVGFEDisplacementMapElement = SVGFEDisplacementMapElement;
  readonly SVGFEDistantLightElement = SVGFEDistantLightElement;
  readonly SVGFEDropShadowElement = SVGFEDropShadowElement;
  readonly SVGFEFloodElement = SVGFEFloodElement;
  readonly SVGFEFuncAElement = SVGFEFuncAElement;
  readonly SVGFEFuncBElement = SVGFEFuncBElement;
  readonly SVGFEFuncGElement = SVGFEFuncGElement;
  readonly SVGFEFuncRElement = SVGFEFuncRElement;
  readonly SVGFEGaussianBlurElement = SVGFEGaussianBlurElement;
  readonly SVGFEImageElement = SVGFEImageElement;
  readonly SVGFEMergeElement = SVGFEMergeElement;
  readonly SVGFEMergeNodeElement = SVGFEMergeNodeElement;
  readonly SVGFEMorphologyElement = SVGFEMorphologyElement;
  readonly SVGFEOffsetElement = SVGFEOffsetElement;
  readonly SVGFEPointLightElement = SVGFEPointLightElement;
  readonly SVGFESpecularLightingElement = SVGFESpecularLightingElement;
  readonly SVGFESpotLightElement = SVGFESpotLightElement;
  readonly SVGFETileElement = SVGFETileElement;
  readonly SVGFETurbulenceElement = SVGFETurbulenceElement;
  readonly SVGFilterElement = SVGFilterElement;
  readonly SVGForeignObjectElement = SVGForeignObjectElement;
  readonly SVGGElement = SVGGElement;
  readonly SVGGeometryElement = SVGGeometryElement;
  readonly SVGGradientElement = SVGGradientElement;
  readonly SVGGraphicsElement = SVGGraphicsElement;
  readonly SVGImageElement = SVGImageElement;
  readonly SVGLineElement = SVGLineElement;
  readonly SVGLinearGradientElement = SVGLinearGradientElement;
  readonly SVGMPathElement = SVGMPathElement;
  readonly SVGMarkerElement = SVGMarkerElement;
  readonly SVGMaskElement = SVGMaskElement;
  readonly SVGMetadataElement = SVGMetadataElement;
  readonly SVGPatternElement = SVGPatternElement;
  readonly SVGPolygonElement = SVGPolygonElement;
  readonly SVGPolylineElement = SVGPolylineElement;
  readonly SVGRadialGradientElement = SVGRadialGradientElement;
  readonly SVGRectElement = SVGRectElement;
  readonly SVGSetElement = SVGSetElement;
  readonly SVGStopElement = SVGStopElement;
  readonly SVGSwitchElement = SVGSwitchElement;
  readonly SVGSymbolElement = SVGSymbolElement;
  readonly SVGTSpanElement = SVGTSpanElement;
  readonly SVGTextElement = SVGTextElement;
  readonly SVGTextPathElement = SVGTextPathElement;
  readonly SVGTextPositioningElement = SVGTextPositioningElement;
  readonly SVGTitleElement = SVGTitleElement;
  readonly SVGUseElement = SVGUseElement;
  readonly SVGViewElement = SVGViewElement;
  readonly SVGAngle = SVGAngle;
  readonly SVGUnitTypes = SVGUnitTypes;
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
  readonly SVGLengthList = SVGLengthList;
  readonly DOMMatrix = DOMMatrix;
  readonly DOMMatrixReadOnly = DOMMatrixReadOnly;
  // Chromium's legacy alias of DOMMatrix.
  readonly WebKitCSSMatrix = DOMMatrix;
  readonly SVGMatrix = SVGMatrix;
  readonly SVGNumber = SVGNumber;
  readonly SVGNumberList = SVGNumberList;
  readonly SVGPoint = SVGPoint;
  readonly SVGPointList = SVGPointList;
  readonly SVGPreserveAspectRatio = SVGPreserveAspectRatio;
  readonly SVGRect = SVGRect;
  readonly SVGStringList = SVGStringList;
  readonly SVGTransform = SVGTransform;
  readonly SVGTransformList = SVGTransformList;
  readonly MathMLElement = MathMLElement;
  readonly DocumentFragment: typeof DocumentFragment;
  readonly ShadowRoot = ShadowRoot;
  readonly HTMLAnchorElement = HTMLAnchorElement;
  readonly HTMLAreaElement = HTMLAreaElement;
  readonly HTMLBaseElement = HTMLBaseElement;
  readonly HTMLButtonElement = HTMLButtonElement;
  readonly HTMLCanvasElement = HTMLCanvasElement;
  readonly CanvasGradient = CanvasGradient;
  readonly CanvasPattern = CanvasPattern;
  readonly CanvasRenderingContext2D = CanvasRenderingContext2D;
  readonly ImageData = ImageData;
  readonly TextMetrics = TextMetrics;
  readonly HTMLDataElement = HTMLDataElement;
  readonly HTMLDListElement = HTMLDListElement;
  readonly HTMLFormElement = HTMLFormElement;
  readonly HTMLEmbedElement = HTMLEmbedElement;
  readonly HTMLFieldSetElement = HTMLFieldSetElement;
  readonly HTMLFormControlCollection = HTMLCollection;
  readonly HTMLIFrameElement = HTMLIFrameElement;
  readonly HTMLImageElement = HTMLImageElement;
  readonly HTMLMediaElement = HTMLMediaElement;
  readonly HTMLAudioElement = HTMLAudioElement;
  readonly HTMLVideoElement = HTMLVideoElement;
  readonly HTMLInputElement = HTMLInputElement;
  readonly HTMLLabelElement = HTMLLabelElement;
  readonly HTMLLegendElement = HTMLLegendElement;
  readonly HTMLLIElement = HTMLLIElement;
  readonly HTMLLinkElement = HTMLLinkElement;
  readonly HTMLMapElement = HTMLMapElement;
  readonly HTMLMetaElement = HTMLMetaElement;
  readonly HTMLModElement = HTMLModElement;
  readonly HTMLMenuElement = HTMLMenuElement;
  readonly HTMLDirectoryElement = HTMLDirectoryElement;
  readonly HTMLFontElement = HTMLFontElement;
  readonly HTMLFrameElement = HTMLFrameElement;
  readonly HTMLFrameSetElement = HTMLFrameSetElement;
  readonly HTMLMarqueeElement = HTMLMarqueeElement;
  readonly HTMLMeterElement = HTMLMeterElement;
  readonly HTMLObjectElement = HTMLObjectElement;
  readonly HTMLOListElement = HTMLOListElement;
  readonly HTMLOptGroupElement = HTMLOptGroupElement;
  readonly HTMLOptionElement = HTMLOptionElement;
  readonly HTMLOptionsCollection = HTMLCollection;
  readonly HTMLOutputElement = HTMLOutputElement;
  readonly HTMLParagraphElement = HTMLParagraphElement;
  readonly HTMLParamElement = HTMLParamElement;
  readonly HTMLPictureElement = HTMLPictureElement;
  readonly HTMLPreElement = HTMLPreElement;
  readonly HTMLProgressElement = HTMLProgressElement;
  readonly HTMLQuoteElement = HTMLQuoteElement;
  readonly HTMLScriptElement = HTMLScriptElement;
  readonly HTMLSelectElement = HTMLSelectElement;
  readonly HTMLSlotElement = HTMLSlotElement;
  readonly HTMLSourceElement = HTMLSourceElement;
  readonly HTMLStyleElement = HTMLStyleElement;
  readonly HTMLSpanElement = HTMLSpanElement;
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
  readonly HTMLUListElement = HTMLUListElement;
  readonly HTMLCollection = HTMLCollection;
  readonly NodeList = NativeNodeList;
  readonly RadioNodeList = RadioNodeList;
  readonly Document = Document;
  readonly HTMLDocument = Document;
  readonly XMLDocument = Document;
  readonly CharacterData = CharacterData;
  readonly Text = Text;
  readonly Comment = Comment;
  readonly ProcessingInstruction = ProcessingInstruction;
  readonly DOMParser: typeof DOMParser;
  readonly DocumentType = DocumentType;
  readonly DOMRect = DOMRect;
  readonly DOMRectList = DOMRectList;
  readonly DOMRectReadOnly = DOMRectReadOnly;
  readonly DOMPoint = DOMPoint;
  readonly DOMPointReadOnly = DOMPointReadOnly;
  readonly DOMQuad = DOMQuad;
  readonly EventTarget = EventTarget;
  readonly Event = Event;
  readonly AudioProcessingEvent = Event;
  readonly CSSFontFaceLoadEvent = Event;
  readonly DeviceLightEvent = Event;
  readonly DeviceMotionEvent = Event;
  readonly DeviceOrientationEvent = Event;
  readonly DeviceProximityEvent = Event;
  readonly DOMTransactionEvent = Event;
  readonly EditingBeforeInputEvent = Event;
  readonly FetchEvent = Event;
  readonly GamepadEvent = Event;
  readonly IDBVersionChangeEvent = Event;
  readonly MediaStreamEvent = Event;
  readonly OfflineAudioCompletionEvent = Event;
  readonly OverconstrainedError = Event;
  readonly PaymentRequestUpdateEvent = Event;
  readonly RelatedEvent = Event;
  readonly RTCDataChannelEvent = Event;
  readonly RTCIdentityErrorEvent = Event;
  readonly RTCIdentityEvent = Event;
  readonly RTCPeerConnectionIceEvent = Event;
  readonly SensorEvent = Event;
  readonly SVGEvent = Event;
  readonly SVGZoomEvent = Event;
  readonly UserProximityEvent = Event;
  readonly BeforeInputEvent = BeforeInputEvent;
  readonly BeforeUnloadEvent = BeforeUnloadEvent;
  readonly BlobEvent = BlobEvent;
  readonly ErrorEvent = ErrorEvent;
  readonly PromiseRejectionEvent = PromiseRejectionEvent;
  readonly CloseEvent = CloseEvent;
  readonly AnimationEvent = AnimationEvent;
  readonly CompositionEvent = CompositionEvent;
  readonly CustomEvent = CustomEvent;
  readonly HashChangeEvent = HashChangeEvent;
  readonly UIEvent = UIEvent;
  readonly MouseEvent = MouseEvent;
  readonly DragEvent = DragEvent;
  readonly WheelEvent = WheelEvent;
  readonly PointerEvent = PointerEvent;
  readonly KeyboardEvent = KeyboardEvent;
  readonly MessageEvent = MessageEvent;
  readonly InputEvent = InputEvent;
  readonly MutationEvent = MutationEvent;
  readonly FocusEvent = FocusEvent;
  readonly ProgressEvent = ProgressEvent;
  readonly SubmitEvent = SubmitEvent;
  readonly FormDataEvent = FormDataEvent;
  readonly PopStateEvent = PopStateEvent;
  readonly PageTransitionEvent = PageTransitionEvent;
  readonly StorageEvent = StorageEvent;
  readonly ClipboardEvent = ClipboardEvent;
  readonly TextEvent = TextEvent;
  readonly TimeEvent = TimeEvent;
  readonly Touch = Touch;
  readonly TouchEvent = TouchEvent;
  readonly TrackEvent = TrackEvent;
  readonly TransitionEvent = TransitionEvent;
  readonly WebGLContextEvent = WebGLContextEvent;
  readonly MediaStream = MediaStream;
  readonly MediaStreamTrack = MediaStreamTrack;
  readonly CanvasCaptureMediaStreamTrack = CanvasCaptureMediaStreamTrack;
  readonly ImageBitmap = ImageBitmap;
  readonly OffscreenCanvas = OffscreenCanvas;
  readonly Path2D = Path2D;
  readonly RemotePlayback = RemotePlayback;
  readonly TimeRanges = TimeRanges;
  readonly TextTrack = TextTrack;
  readonly TextTrackCue = TextTrackCue;
  readonly TextTrackCueList = TextTrackCueList;
  readonly TextTrackList = TextTrackList;
  readonly VTTCue = VTTCue;
  readonly ResizeObserver = ResizeObserver;
  readonly IdleDeadline = IdleDeadline;
  readonly VisualViewport = VisualViewport;
  readonly CDATASection = CDATASection;
  readonly Animation = Animation;
  readonly AnimationEffect = AnimationEffect;
  readonly AnimationPlaybackEvent = AnimationPlaybackEvent;
  readonly ToggleEvent = ToggleEvent;
  readonly CommandEvent = CommandEvent;
  readonly AnimationTimeline = AnimationTimeline;
  readonly CSSAnimation = CSSAnimation;
  readonly CSSTransition = CSSTransition;
  readonly DocumentTimeline = DocumentTimeline;
  readonly KeyframeEffect = KeyframeEffect;
  #visualViewport: VisualViewport | null = null;

  get visualViewport(): VisualViewport {
    this.#visualViewport ??= new VisualViewport(this);
    return this.#visualViewport;
  }
  readonly ResizeObserverEntry = ResizeObserverEntry;
  readonly ResizeObserverSize = ResizeObserverSize;
  readonly IntersectionObserver = IntersectionObserver;
  readonly IntersectionObserverEntry = IntersectionObserverEntry;
  readonly Selection = Selection;
  readonly DataTransfer = DataTransfer;
  readonly DataTransferItem = DataTransferItem;
  readonly DataTransferItemList = DataTransferItemList;
  readonly FileList = FileList;
  readonly MutationObserver = MutationObserver;
  readonly MutationRecord = MutationRecord;
  readonly DOMException = DOMException;
  readonly Range = Range;
  readonly StaticRange = StaticRange;
  readonly CaretPosition = CaretPosition;
  readonly TreeWalker = TreeWalker;
  readonly NodeIterator = NodeIterator;
  readonly ValidityState = ValidityState;
  readonly NodeFilter = NodeFilter;
  readonly Location = Location;
  readonly DOMStringList = DOMStringList;
  readonly History = History;
  readonly Navigator = Navigator;
  readonly MimeType = MimeType;
  readonly MimeTypeArray = MimeTypeArray;
  readonly Plugin = Plugin;
  readonly PluginArray = PluginArray;
  readonly Permissions = Permissions;
  readonly PermissionStatus = PermissionStatus;
  readonly Clipboard = Clipboard;
  readonly ClipboardItem = ClipboardItem;
  readonly Screen = Screen;
  readonly ScreenDetailed = ScreenDetailed;
  readonly ScreenDetails = ScreenDetails;
  readonly ScreenOrientation = ScreenOrientation;
  readonly MediaQueryList = MediaQueryList;
  readonly MediaQueryListEvent = MediaQueryListEvent;
  readonly NamedNodeMap = NamedNodeMap;
  readonly DOMStringMap = DOMStringMap;
  readonly DOMTokenList = DOMTokenList;
  readonly XMLSerializer = XMLSerializer;
  readonly CSSStyleDeclaration = CSSStyleDeclaration;
  readonly CSS = CSS;
  readonly CSSConditionRule = CSSConditionRule;
  readonly CSSContainerRule = CSSContainerRule;
  readonly CSSFontFaceRule = CSSFontFaceRule;
  readonly CSSImportRule = CSSImportRule;
  readonly CSSGroupingRule = CSSGroupingRule;
  readonly CSSKeyframeRule = CSSKeyframeRule;
  readonly CSSKeyframesRule = CSSKeyframesRule;
  readonly CSSKeywordValue = CSSKeywordValue;
  readonly CSSRule = CSSRule;
  readonly CSSStyleRule = CSSStyleRule;
  readonly CSSMediaRule = CSSMediaRule;
  readonly CSSScopeRule = CSSScopeRule;
  readonly CSSStyleSheet = CSSStyleSheet;
  readonly CSSStyleValue = CSSStyleValue;
  readonly CSSSupportsRule = CSSSupportsRule;
  readonly CSSLayerBlockRule = CSSLayerBlockRule;
  readonly CSSLayerStatementRule = CSSLayerStatementRule;
  readonly CSSUnitValue = CSSUnitValue;
  readonly MediaList = MediaList;
  readonly CSSNamespaceRule = CSSNamespaceRule;
  readonly CSSNestedDeclarations = CSSNestedDeclarations;
  readonly CSSPropertyRule = CSSPropertyRule;
  readonly CSSRuleList = CSSRuleList;
  readonly CSSStartingStyleRule = CSSStartingStyleRule;
  readonly StyleSheet = StyleSheet;
  readonly StyleSheetList = StyleSheetList;
  readonly StylePropertyMap = StylePropertyMap;
  readonly StylePropertyMapReadOnly = StylePropertyMapReadOnly;
  readonly CustomElementRegistry = CustomElementRegistry;

  // window, document, location and top are [LegacyUnforgeable] (HTML, "The Window
  // object"): own, non-configurable accessors of each window, so code can't redefine or
  // delete them, as in Chromium. Assigning location navigates ([PutForwards=href]).
  static readonly #unforgeables: PropertyDescriptorMap = {
    window: {
      enumerable: true,
      configurable: false,
      get(this: Window) {
        return this;
      }
    },
    document: {
      enumerable: true,
      configurable: false,
      get(this: Window) {
        return this.#document;
      }
    },
    location: {
      enumerable: true,
      configurable: false,
      get(this: Window) {
        return this.#location;
      },
      set(this: Window, value: unknown) {
        this.#location.href = value as string;
      }
    },
    top: {
      enumerable: true,
      configurable: false,
      get(this: Window) {
        return this;
      }
    }
  };

  constructor(html?: string, url?: string);
  constructor(options?: WindowOptions);
  constructor(htmlOrOptions: string | WindowOptions = "", url = "about:blank") {
    super();
    Object.defineProperties(this, Window.#unforgeables);
    // [Global]: the window's operations are its own properties (windowOperations below), so
    // `delete window.requestIdleCallback` removes it, as in Chromium.
    Object.defineProperties(this, windowOperations);
    Object.defineProperties(this, windowMemberDescriptors);
    // window.event is [Replaceable] and, as a [Global] interface's attribute, an own property.
    Object.defineProperty(this, "event", windowEventDescriptor);
    Object.defineProperties(this, windowViewportDescriptors);
    Object.defineProperties(this, windowLazyProperties);
    const options = normalizeWindowOptions(htmlOrOptions, url);
    fixProcessBrowser(options.browser);
    installNavigatorProfile(navigatorProfiles[options.browser]);
    this._nativeLayout = options.layout;
    this.#nodeTimers = options.timers === "node";
    this._loadsImages = options.images;
    this._servedFile =
      frameServedFile ??
      (options.servedFile && sameOriginResolver(options.servedFile, options.url));
    if (options.uncaughtErrors === "host") {
      reportUncaughtErrorsToHost(this);
    }
    this._viewportWidth = options.width;
    this._viewportHeight = options.height;
    this.outerWidth = options.width;
    this.outerHeight = options.height;
    this.navigator = new Navigator({
      sendBeacon: (beaconUrl, data) => {
        void this.fetch(beaconUrl, {
          body: data ?? undefined,
          keepalive: true,
          method: "POST"
        });
        return true;
      },
      userAgent: options.navigatorUserAgent
    });
    this.screen = new Screen(options.width, options.height);
    this.#location = new Location(options.url, this);
    this.history = new History(this.location, this, () => this.document.baseURI);
    bindLocationHistory(this.history);
    this.fetch = createFetchFunction(this.location, options.timers);
    this.#document = new Document(this, options.html);
    noteWindowCreated(this);
    this.customElements._setDocument(this.document);
    this.#selection = new Selection(this.document);
    this.#initialState = { url: this.location.href, width: options.width, height: options.height };
    this.FileReader = createFileReaderConstructor(this);
    this.XMLHttpRequest = createXMLHttpRequestConstructor(this);
    this.DOMParser = createDOMParserConstructor(this);
    this.DocumentFragment = createDocumentFragmentConstructor(this);
    this[HAPPY_DOM_API] = createHappyDOMApi(
      this,
      options,
      () => this.#closeWindow(true),
      () => this.#waitUntilComplete()
    );
    syncStyloMediaSettings(this);
    this.console = options.consoleProvided
      ? options.console
      : createVirtualConsole(this[HAPPY_DOM_API].virtualConsolePrinter);
    this.Image = createImageConstructor(this.document);
    this.Audio = createAudioConstructor(this.document);
    this.Option = createOptionConstructor(this.document);
    Object.defineProperties(this, windowReplaceableProperties);
    installInterfaceTags(this);
    this.document._adoptDeclarativeShadowRoots();
    // The initial markup's elements take their insertion steps as the parser inserts them.
    // (Internal: the public methods can be patched, as the happy-dom compat shim does.)
    const document = this.document;
    document._runInsertionSteps(
      document._finishParsedInsertion(document._documentNodeId(), null, null, options.html ?? "")
    );
    notifyWindowCreated();
  }

  // Timer handles are Node's Timeout objects by default, not the integers browsers
  // return: test environments make these the global timers, and Node code (undici,
  // libraries, test helpers) calls unref(), ref() or refresh() on what they return,
  // as it can under Vitest's jsdom and happy-dom environments (docs/design/environments.md).
  // Browser mode's internal integer-id mode returns integer ids, as Chromium does; Node's
  // Timeout converts to its id, and Node's clearTimeout and clearInterval take it.
  setTimeout(handler: TimerHandler, timeout?: number, ...arguments_: unknown[]): number {
    if (isHostTimerCall(handler)) {
      return hostSetTimeout(handler as () => void, timeout, ...arguments_) as unknown as number;
    }
    const callArgs = arguments.length > 2 ? arguments_ : NO_ARGUMENTS;
    this.#timeoutCount++;
    const timer = hostSetTimeout(() => {
      this.#timeouts.delete(id);
      if (this.#closed) {
        return;
      }
      this.#runTimerHandler(handler, callArgs);
    }, timeout);
    const id = timerId(timer);
    this.#timeouts.set(id, timer);
    return (this.#nodeTimers ? timer : id) as number;
  }

  // As in Chromium, timeouts and intervals share one id pool, so either function clears
  // either kind of timer, and an id converted from a string clears it too.
  clearTimeout(handle?: TimerHandle | number): void {
    this.#clearTimer(handle);
  }

  setInterval(handler: TimerHandler, timeout?: number, ...arguments_: unknown[]): number {
    if (isHostTimerCall(handler)) {
      return hostSetInterval(handler as () => void, timeout, ...arguments_) as unknown as number;
    }
    const callArgs = arguments.length > 2 ? arguments_ : NO_ARGUMENTS;
    const timer = hostSetInterval(() => {
      if (this.#closed) {
        return;
      }
      this.#runTimerHandler(handler, callArgs);
    }, timeout);
    const id = timerId(timer);
    this.#intervals.set(id, timer);
    return (this.#nodeTimers ? timer : id) as number;
  }

  clearInterval(handle?: TimerHandle | number): void {
    this.#clearTimer(handle);
  }

  #clearTimer(handle: unknown): void {
    if (handle === undefined || handle === null) {
      return;
    }
    const id =
      typeof handle === "number" || typeof handle === "string" || typeof handle === "object"
        ? Number(handle)
        : Number.NaN;
    const timer = this.#timeouts.get(id) ?? this.#intervals.get(id);
    if (timer === undefined) {
      // Not a pending window timer: a host timer (see isHostTimerCall) or a stale handle.
      hostClearTimeout(handle as TimerHandle);
      return;
    }
    this.#timeouts.delete(id);
    this.#intervals.delete(id);
    hostClearTimeout(timer);
  }

  // Node's Timeout#close() and [Symbol.dispose]() clear a timer without going through
  // the window's clearTimeout; Node marks such a timer _destroyed.
  #forgetClosedTimers(): void {
    if (!this.#nodeTimers) {
      return;
    }
    for (const timers of [this.#timeouts, this.#intervals]) {
      for (const [id, timer] of timers) {
        if ((timer as { _destroyed?: boolean })._destroyed) {
          timers.delete(id);
        }
      }
    }
  }

  getComputedStyle(element: Element, pseudoElement?: string | null): CSSStyleDeclaration {
    // native-core parses a pseudoElt that starts with a colon. Without one, Chromium
    // still reads the legacy pseudo-element names, unlike the CSSOM spec (see
    // chromiumPseudoEltWithoutColon).
    if (!(element instanceof Element)) {
      throw new TypeError(
        "Failed to execute 'getComputedStyle' on 'Window': parameter 1 is not of type 'Element'."
      );
    }
    let pseudo = pseudoElement == null ? "" : String(pseudoElement);
    if (pseudo !== "" && pseudo.charCodeAt(0) !== 58 /* ":" */) {
      pseudo = chromiumPseudoEltWithoutColon(pseudo);
    }
    return new CSSStyleDeclaration("", null, element, false, pseudo);
  }

  /** Reports `error` as an uncaught exception would be: an error event at the window. */
  reportError(error: unknown): void {
    requireArguments(arguments.length, 1, "reportError", "Window");
    reportException(this, error);
  }

  queueMicrotask(callback: VoidFunction): void {
    hostQueueMicrotask(() => {
      if (this.#closed) {
        return;
      }
      this.#runTimerHandler(callback, NO_ARGUMENTS);
    });
  }

  // There is no display to wait for, so a frame runs on the next macrotask
  // instead of after 16 ms. Frames keep their semantics: every callback
  // requested before a frame starts runs in it with one shared timestamp, and
  // callbacks requested during a frame wait for the next one.
  requestAnimationFrame(callback: (time: number) => void): number {
    if (typeof callback !== "function") {
      throw new TypeError(
        "Failed to execute 'requestAnimationFrame' on 'Window': parameter 1 is not of type 'Function'."
      );
    }
    const id = ++this.#animationFrameHandle;
    if (this.#closed) {
      return id;
    }
    this.#animationFrames.set(id, callback);
    // A frame already scheduled for rendering work (observations, scroll events) before
    // the page set a timeout would run ahead of it. Chromium runs a timeout set before
    // requestAnimationFrame first, so the frame moves behind it.
    if (
      this.#cancelAnimationFrameTask &&
      this.#frameTaskTimeoutCount !== -1 &&
      this.#frameTaskTimeoutCount !== this.#timeoutCount
    ) {
      this.#cancelAnimationFrameTask();
      this.#cancelAnimationFrameTask = null;
    }
    if (!this.#cancelAnimationFrameTask) {
      this.#scheduleFrameTask();
    }
    return id;
  }

  /**
   * Wheel input from automation (the browser-mode shim): fires `wheel` at `target` and,
   * unless it is cancelled, scrolls the way Chromium does for the user's wheel: the event
   * is trusted, as Chromium's is. Events from `dispatchEvent` are untrusted and do not
   * scroll, as in browsers.
   */
  [USER_WHEEL_SYMBOL](target: Element, init: RuntimeWheelEventInit = {}): boolean {
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: this,
      ...init
    });
    const allowed = target.dispatchEvent(trustedEvent(event));
    if (allowed && nativeScrolling(target)) {
      scrollForWheel(target, event.deltaX, event.deltaY, event.deltaMode);
    }
    return allowed;
  }

  /**
   * Input events from automation that stands for the browser's own input (the browser-mode
   * package's actions and its CDP `Input` domain): dispatches `event`, which must not have
   * been dispatched yet, at `target` as trusted, as Chromium dispatches Playwright's and
   * CDP's input.
   */
  [USER_EVENT_SYMBOL](target: EventTarget, event: Event): boolean {
    return target.dispatchEvent(trustedEvent(event));
  }

  /**
   * Key and pointer-press input from automation (the browser-mode shim), which stands for
   * the user's input (its events go through the user-event hook), for the :focus-visible
   * heuristics:
   * a keydown (before dispatching it), a Tab focus move (after it), and a primary press
   * whose mousedown wasn't cancelled, which focuses `focus` (the pressed focusable area,
   * or none to blur) as Chromium's press does. Also the user's Escape keydowns (close
   * requests) and primary pointerdown/pointerup targets (light dismiss), for dialogs and
   * popovers. And the default actions of the user's keys, after their keydown (and
   * keypress) went undisturbed: a text edit with its beforeinput and input events
   * ("edit", returning false when nothing editable has focus), undo and redo
   * ("history"), Ctrl+A ("selectAll"), Tab or Shift+Tab ("tab"), the trusted click a key's
   * default action fires ("click", with click()'s steps), and Ctrl+C, Ctrl+X and
   * Ctrl+V ("clipboard", with the window's own clipboard; resolves when done). And a
   * pointer's pending capture before each of its events ("pointerCapture", with `release`
   * after pointerup), returning which capture events to fire (events/pointer-capture.ts).
   * The mouse target for `:hover` ("pointerHover", null on reset).
   * And `:active` (events/active-state.ts): a pointer button pressed over `target`
   * ("pointerActive"; `target` null for a release), and Space's keydown and keyup default
   * actions on the focused element ("keyActive", returning whether Space activates it).
   */
  [USER_INPUT_SYMBOL](
    input:
      | { type: "keydown"; key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }
      | { type: "tabFocus" }
      | { type: "press"; focus: Element | null; target?: Node | null }
      | { type: "pointerdown" | "pointerup"; target: Element }
      | { type: "edit"; inputType: EditInputType; data?: string | null }
      | { type: "history"; redo: boolean }
      | { type: "selectAll" }
      | { type: "filled"; before: string }
      | { type: "tab"; shift: boolean }
      | { type: "clipboard"; command: ClipboardCommand }
      | { type: "pointerCapture"; pointerId: number; release?: boolean }
      | { type: "pointerHover"; target: Element | null }
      | { type: "stationaryPointer"; update: StationaryPointerUpdate | null; newDocument?: boolean }
      | { type: "pointerMoved" }
      | { type: "pointerActive"; target: Element | null }
      | { type: "keyActive"; target: Element; active: boolean }
      | { type: "click"; target: HTMLElement }
  ): boolean | "canceled" | void | Promise<void> | PointerCaptureChange {
    const document = this.document;
    if (input.type === "pointerHover") return pointerHover(input.target);
    if (input.type === "stationaryPointer") {
      this.#stationaryPointer = input.update;
      this.#stationaryPointerGeneration = undefined;
      this.#stationaryPointerGeometry = undefined;
      this.#stationaryPointerLayoutChanged = false;
      if (input.update !== null) {
        // The current layout is the baseline: a first frame that set it would count it as a
        // change and hit-test once more, catching changes Chromium 158 ignores (t719 Q1: a
        // z-index change). A new file under the resting mouse hit-tests in its first frame;
        // a real move installs the update after its hit test.
        this.#noteStationaryPointerLayout();
        this.#stationaryPointerLayoutChanged = input.newDocument === true;
      }
      document._stationaryPointer = input.update !== null;
      return;
    }
    if (input.type === "pointerMoved") {
      // A real move hit-tests now, before its boundary events: as Chromium 158 cancels a
      // pending fake mouse move then, the layout is the baseline again (t719 Q1).
      if (this.#stationaryPointer !== null) {
        this.#noteStationaryPointerLayout();
        this.#stationaryPointerLayoutChanged = false;
      }
      return;
    }
    if (input.type === "click") {
      simulatedClick(input.target, true);
      return true;
    }
    if (input.type === "pointerActive") {
      if (input.target) pointerActivePress(input.target);
      else pointerActiveRelease(document);
      return;
    }
    if (input.type === "keyActive") {
      if (!spaceActivates(input.target)) return false;
      keyboardActive(input.target, input.active);
      return true;
    }
    if (input.type === "pointerCapture") {
      return pointerCaptureChange(document, input.pointerId, input.release);
    }
    if (input.type === "clipboard") {
      const clipboard = navigatorClipboard(this.navigator);
      const run = (entries: [string, string][]) =>
        userClipboard(document, input.command, entries, (written) =>
          setClipboardEntries(clipboard, written)
        );
      // Only a paste reads the clipboard, whose items may hold promises.
      return input.command === "paste"
        ? clipboardEntries(clipboard).then(run)
        : Promise.resolve(run([]));
    }
    if (input.type === "edit") {
      return userEdit(document, input.inputType, input.data ?? null);
    }
    if (input.type === "history") {
      return userHistory(document, input.redo);
    }
    if (input.type === "filled") {
      userFilled(document, input.before);
      return true;
    }
    if (input.type === "selectAll") {
      selectAll(document);
      return true;
    }
    if (input.type === "tab") {
      sequentialFocusNavigation(document, input.shift);
      return true;
    }
    if (input.type === "keydown") {
      noteUserKeyboardInput(document, input);
      // An Escape keydown is the user's close request once dispatched (afterKeydown).
      noteUserActivation(document, input.key);
    } else if (input.type === "tabFocus") {
      document._noteUserInput("keyboardFocus");
    } else if (input.type === "press") {
      // Whether the press's focus handlers set the focused control's selection.
      return notePointerPress(document, input.focus, input.target);
    } else {
      // The user's primary pointerdown and pointerup, for popover and dialog light dismiss.
      lightDismiss(document, input.type, input.target);
    }
  }

  /**
   * Makes sure a frame runs, for rendering work such as scroll events: on the next macrotask,
   * or after `delay` ms for animations that advance with time (smooth scrolls), so they step
   * at about 60 Hz instead of spinning.
   */
  _scheduleRenderingFrame(delay = 0): void {
    if (this.#closed || this.#cancelAnimationFrameTask) {
      return;
    }
    if (delay === 0) {
      this.#scheduleFrameTask();
      return;
    }
    const handle = hostSetTimeout(() => this.#runAnimationFrame(), delay);
    this.#cancelAnimationFrameTask = () => hostClearTimeout(handle);
    this.#frameTaskTimeoutCount = -1;
  }

  /** Runs runFocusFixup for `document` at the end of the next rendering step. */
  _scheduleFocusFixup(document: Document): void {
    if (this.#closed || this.#focusFixups.has(document)) {
      return;
    }
    this.#focusFixups.add(document);
    this._scheduleRenderingFrame();
  }

  /** Schedules the next frame on the next macrotask. */
  #scheduleFrameTask(): void {
    this.#cancelAnimationFrameTask = hostScheduleTask(() => this.#runAnimationFrame());
    this.#frameTaskTimeoutCount = this.#timeoutCount;
  }

  cancelAnimationFrame(id: number): void {
    if (arguments.length === 0) {
      requireArguments(0, 1, "cancelAnimationFrame", "Window");
    }
    this.#animationFrames.delete(id);
    if (
      this.#animationFrames.size === 0 &&
      this.#cancelAnimationFrameTask &&
      !hasPendingScrollWork(this) &&
      !hasPendingObservationSteps(this) &&
      this.#focusFixups.size === 0 &&
      this.#stationaryPointer === null
    ) {
      this.#cancelAnimationFrameTask();
      this.#cancelAnimationFrameTask = null;
    }
  }

  #runAnimationFrame(): void {
    this.#cancelAnimationFrameTask = null;
    if (this.#closed) {
      return;
    }
    // The step's callbacks all see its time, as in Chromium 158.
    pinDocumentTime(this.document);
    let events: Iterator<void> | null = null;
    try {
      events = this.#stationaryPointerEvents();
    } finally {
      if (events === null) {
        this.#runRenderingSteps();
      }
    }
    if (events !== null) {
      this.#runHoverEvents(events);
    }
  }

  /**
   * Chromium's fake mouse move: at the start of a frame (before the scroll steps and the
   * animation frame callbacks), the mouse resting over the page hit-tests again once the
   * hovered element was removed or a frame's layout changed, and fires the boundary events
   * of the new target. Only browser mode's pointer has a position (`stationaryPointer`
   * input), so other windows skip this. Measured in Chromium 158 (t718).
   */
  #stationaryPointerEvents(): Iterator<void> | null {
    const update = this.#stationaryPointer;
    if (update === null) {
      return null;
    }
    // A scroll since the last frame counts at once: Chromium's hover update comes before
    // the frame's scroll events.
    const layoutChanged = this.#stationaryPointerLayoutChanged || hasPendingScrollWork(this);
    this.#stationaryPointerLayoutChanged = false;
    return update(layoutChanged);
  }

  /**
   * Chromium marks hover dirty when a frame's layout moves, resizes or transforms a box, or
   * the viewport scrolls, for the next frame's fake mouse move; not when the frame only
   * changes `pointer-events`, `visibility` or color (measured in Chromium 158). No frame is
   * asked for here: as in Chromium, the update waits for the next frame something else
   * asks for (a mutation, a callback, a scroll). Layout is lazy here, so each frame lays the
   * page out, as Chromium's does (only a cache check when nothing changed), and compares its
   * hit-test geometry when the layout generation moved. That is at most one layout and one
   * pass over the boxes per frame, and only while browser mode's mouse rests over the page:
   * on 2,000 elements, a frame after a one-element style change went from 1.17 to 31.0 ms,
   * the cost of one getBoundingClientRect after that change, and a frame with no change from
   * 1.09 to 1.10 ms (medians of 5 interleaved runs, release binding). Seven browser-mode
   * suites kept their wall times within run-to-run noise (t718).
   */
  #noteStationaryPointerLayout(): void {
    const root = this.document.documentElement;
    // The generation moves when any box was laid out again, by a mutation or by a CSS
    // animation's frame (which leaves the style version alone); the fingerprint then tells
    // whether hit testing can see the change.
    const generation = root ? layoutGenerationOf(root) : undefined;
    if (generation !== this.#stationaryPointerGeneration) {
      this.#stationaryPointerGeneration = generation;
      const geometry = root ? hitGeometryOf(root) : undefined;
      if (geometry !== this.#stationaryPointerGeometry) {
        this.#stationaryPointerGeometry = geometry;
        this.#stationaryPointerLayoutChanged = true;
      }
    }
    const { scrollX, scrollY } = this;
    if (scrollX !== this.#stationaryPointerScrollX || scrollY !== this.#stationaryPointerScrollY) {
      this.#stationaryPointerScrollX = scrollX;
      this.#stationaryPointerScrollY = scrollY;
      this.#stationaryPointerLayoutChanged = true;
    }
  }

  /** Dispatches the hover update's events, a microtask checkpoint after each, as input. */
  #runHoverEvents(events: Iterator<void>): void {
    let more = false;
    try {
      more = !this.#closed && events.next().done !== true;
    } finally {
      if (more) {
        afterMicrotaskCheckpoint(() => this.#runHoverEvents(events));
      } else {
        this.#runRenderingSteps();
      }
    }
  }

  /** A rendering step after the hover update: scroll steps, animations, callbacks. */
  #runRenderingSteps(): void {
    let handedOff = false;
    try {
      if (this.#closed) {
        return;
      }
      // The scroll steps of the rendering update run before the frame's callbacks.
      runScrollSteps(this);
      if (this.#closed) {
        return;
      }
      // Then CSS animations and transitions update and fire their events, after a
      // microtask checkpoint when that settles a `finished` promise script waits for.
      handedOff = true;
      runAnimationFrameSteps(this.document, () => this.#runAnimationFrameCallbacks());
    } finally {
      if (!handedOff) {
        releaseDocumentTime(this.document);
      }
    }
  }

  /** The animation frame callbacks of a rendering step, and the rest of the step. */
  #runAnimationFrameCallbacks(): void {
    let handedOff = false;
    try {
      if (this.#closed) {
        return;
      }
      if (this.#idlePeriodAfterFrame) {
        this.#idlePeriodAfterFrame = false;
        // After this frame's callbacks, which run synchronously below.
        hostQueueMicrotask(() => {
          this.#cancelIdlePeriodTask ??= idleScheduleTask(() => this.#runIdlePeriod());
        });
      }
      const handles = [...this.#animationFrames.keys()];
      if (handles.length === 0) {
        handedOff = true;
        this.#finishRenderingFrame();
        return;
      }
      // The frame's timestamp is the document timeline's time, as in Chromium.
      const time = documentTimeline(this.document).currentTime ?? this.performance.now();
      // A microtask checkpoint follows each callback, as after any callback a browser runs:
      // promises a callback resolves settle before the next callback.
      const runFrom = (start: number): void => {
        let continued = false;
        try {
          for (let index = start; index < handles.length; index++) {
            const callback = this.#animationFrames.get(handles[index]);
            // Cancelled by an earlier callback of this frame.
            if (!callback) {
              continue;
            }
            this.#animationFrames.delete(handles[index]);
            this.#runTimerHandler(callback, [time]);
            if (this.#closed) {
              return;
            }
            continued = true;
            afterMicrotaskCheckpoint(() => {
              if (!this.#closed) {
                runFrom(index + 1);
              } else {
                releaseDocumentTime(this.document);
              }
            });
            return;
          }
          continued = true;
          this.#finishRenderingFrame();
        } finally {
          if (!continued) {
            releaseDocumentTime(this.document);
          }
        }
      };
      handedOff = true;
      runFrom(0);
    } finally {
      if (!handedOff) {
        releaseDocumentTime(this.document);
      }
    }
  }

  /** The rest of a rendering step, after its animation frame callbacks. */
  #finishRenderingFrame(): void {
    try {
      if (this.#closed) {
        return;
      }
      // Then the style update, before the observation steps.
      updateFrameStyle(this.document);
      // Resize and intersection observations follow the frame's callbacks.
      runWindowObservationSteps(this, this.#invokeObserverCallback);
      // Focus fixup ends the rendering update.
      if (this.#focusFixups.size > 0 && !this.#closed) {
        const documents = [...this.#focusFixups];
        this.#focusFixups.clear();
        for (const document of documents) {
          document._runFocusFixup();
        }
      }
      if (this.#stationaryPointer !== null) {
        this.#noteStationaryPointerLayout();
      }
    } finally {
      releaseDocumentTime(this.document);
    }
  }

  readonly #invokeObserverCallback = (callback: () => void): void => {
    if (!this.#closed) {
      this.#runTimerHandler(callback, NO_ARGUMENTS);
    }
  };

  // An idle period starts on the macrotask after the pending animation
  // frame, as browsers run idle callbacks after rendering. Callbacks
  // requested before the period starts share its 50 ms deadline; callbacks
  // requested during it wait for the next one. With `timeout`, a callback
  // that has not run by then runs with `didTimeout` true. Idle periods use
  // the global timers as they are when requested, so a test's fake timers
  // drive them, as fake-timer libraries drive requestIdleCallback in
  // browsers.
  requestIdleCallback(callback: IdleRequestCallback, options?: IdleRequestOptions): number {
    if (typeof callback !== "function") {
      throw new TypeError(
        "Failed to execute 'requestIdleCallback' on 'Window': parameter 1 is not of type 'Function'."
      );
    }
    const id = ++this.#idleCallbackHandle;
    if (this.#closed) {
      return id;
    }
    const timeout = Math.max(0, Number(options?.timeout ?? 0) || 0);
    let cancelTimeout: (() => void) | null = null;
    if (timeout > 0) {
      const handle = idleSetTimeout(() => {
        const entry = this.#idleCallbacks.get(id);
        if (!entry || this.#closed) {
          return;
        }
        this.#idleCallbacks.delete(id);
        const now = this.performance.now();
        this.#runTimerHandler(entry.callback, [new IdleDeadline(now, true, this.performance)]);
      }, timeout);
      cancelTimeout = () => idleClearTimeout(handle);
    }
    this.#idleCallbacks.set(id, { callback, cancelTimeout });
    this.#cancelIdlePeriodTask ??= idleScheduleTask(() => this.#runIdlePeriod());
    return id;
  }

  cancelIdleCallback(id: number): void {
    const entry = this.#idleCallbacks.get(id);
    if (!entry) {
      return;
    }
    entry.cancelTimeout?.();
    this.#idleCallbacks.delete(id);
    if (this.#idleCallbacks.size === 0 && this.#cancelIdlePeriodTask) {
      this.#cancelIdlePeriodTask();
      this.#cancelIdlePeriodTask = null;
    }
  }

  #runIdlePeriod(): void {
    this.#cancelIdlePeriodTask = null;
    if (this.#closed) {
      return;
    }
    // Wait for an animation frame requested before this period; the frame
    // starts the period when it ends.
    if (this.#cancelAnimationFrameTask) {
      this.#idlePeriodAfterFrame = true;
      return;
    }
    const handles = [...this.#idleCallbacks.keys()];
    const deadline = this.performance.now() + 50;
    for (const handle of handles) {
      const entry = this.#idleCallbacks.get(handle);
      // Cancelled by an earlier callback of this period.
      if (!entry) {
        continue;
      }
      this.#idleCallbacks.delete(handle);
      entry.cancelTimeout?.();
      this.#runTimerHandler(entry.callback, [new IdleDeadline(deadline, false, this.performance)]);
      if (this.#closed) {
        return;
      }
    }
  }

  matchMedia(query: string): MediaQueryList {
    const text = String(query);
    // Evaluated again only when the viewport or the device settings change.
    let width = -1;
    let height = -1;
    let device = -1;
    let matches = false;
    return new MediaQueryList(
      styloMediaText(text),
      () => {
        const current = mediaDeviceOf(this);
        if (
          width !== this._viewportWidth ||
          height !== this._viewportHeight ||
          device !== current
        ) {
          width = this._viewportWidth;
          height = this._viewportHeight;
          device = current;
          matches = styloMediaMatches(text, width, height, device);
        }
        return matches;
      },
      this
    );
  }

  /**
   * Whether `query` matches this window's own viewport and device settings. Style sheet
   * media is evaluated here, never through the script-visible matchMedia, which tests
   * commonly stub: as in Chromium, a stub doesn't change which sheets apply.
   */
  _mediaMatches(query: string): boolean {
    return styloMediaMatches(query, this._viewportWidth, this._viewportHeight, mediaDeviceOf(this));
  }

  get scrollX(): number {
    return this.document.documentElement.scrollLeft;
  }

  // Not this.scrollX: scrollX is [Replaceable], and assigning it doesn't scroll (Chromium).
  get pageXOffset(): number {
    return this.document.documentElement.scrollLeft;
  }

  get scrollY(): number {
    return this.document.documentElement.scrollTop;
  }

  get pageYOffset(): number {
    return this.document.documentElement.scrollTop;
  }

  scroll(options?: ScrollToOptions): void;
  scroll(x: number, y: number): void;
  scroll(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this.document.documentElement, first, second, false);
  }

  scrollTo(options?: ScrollToOptions): void;
  scrollTo(x: number, y: number): void;
  scrollTo(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this.document.documentElement, first, second, false);
  }

  scrollBy(options?: ScrollToOptions): void;
  scrollBy(x: number, y: number): void;
  scrollBy(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this.document.documentElement, first, second, true);
  }

  resizeTo(width: number, height: number): void {
    this[HAPPY_DOM_API].setWindowSize({ width, height });
  }

  resizeBy(width: number, height: number): void {
    this.resizeTo(
      this._viewportWidth + (Number.isFinite(Number(width)) ? Number(width) : 0),
      this._viewportHeight + (Number.isFinite(Number(height)) ? Number(height) : 0)
    );
  }

  open(url = "", target = "_blank", features = ""): Window | null {
    const resolvedUrl = resolveWindowOpenUrl(url, this.location.href);
    const normalizedTarget = target === "" || target === undefined ? "_blank" : String(target);
    if (
      normalizedTarget === "_self" ||
      normalizedTarget === "_top" ||
      normalizedTarget === "_parent"
    ) {
      const targetWindow =
        normalizedTarget === "_top" && this.top !== this
          ? this.top
          : normalizedTarget === "_parent" && this.parent !== this
            ? this.parent
            : this;
      navigateLocation(targetWindow.location, resolvedUrl, "Failed to execute 'open' on 'Window'");
      return targetWindow === this ? null : targetWindow;
    }

    const parsedFeatures = parseWindowOpenFeatures(features);
    const openedWindow = new Window({
      height: parsedFeatures.height ?? this._viewportHeight,
      layout: this._nativeLayout,
      settings: this[HAPPY_DOM_API].settings as WindowOptions["settings"],
      url: resolvedUrl,
      width: parsedFeatures.width ?? this._viewportWidth
    });
    openedWindow._servedFile = this._servedFile;
    if (normalizedTarget !== "_blank") {
      openedWindow.name = normalizedTarget;
    }
    if (!parsedFeatures.noopener) {
      Object.defineProperty(openedWindow, "opener", {
        configurable: true,
        value: this
      });
    }
    return parsedFeatures.noopener ? null : openedWindow;
  }

  postMessage(message: unknown, targetOrigin = "*"): void {
    const expectedOrigin = String(targetOrigin);
    const recipientOrigin = this.location.origin;
    if (expectedOrigin !== "*" && expectedOrigin !== recipientOrigin) {
      throw new DOMException(
        "Failed to execute 'postMessage' on 'Window': The target origin provided ('" +
          expectedOrigin +
          "') does not match the recipient window's origin ('" +
          recipientOrigin +
          "').",
        "SecurityError"
      );
    }

    let data: unknown;
    try {
      data = structuredClone(message);
    } catch {
      throw new DOMException(
        "Failed to execute 'postMessage' on 'Window': The provided message cannot be serialized.",
        "InvalidStateError"
      );
    }

    const event = trustedEvent(
      new MessageEvent("message", {
        data,
        origin: this.location.origin,
        source: this
      })
    );
    this.setTimeout(() => this.dispatchEvent(event), 0);
  }

  getScreenDetails(): Promise<ScreenDetails> {
    return Promise.resolve(
      new ScreenDetails(this.screen.width, this.screen.height, this.devicePixelRatio)
    );
  }

  getSelection(): Selection {
    return this.#selection;
  }

  focus(): void {
    if (!this.#closed) focusWindow(this.document);
  }

  blur(): void {}

  // There is no user to answer simple dialogs, so they return at once with
  // the value browsers give when a dialog is dismissed, as jsdom's do.
  alert(_message?: unknown): void {}

  confirm(_message?: unknown): boolean {
    return false;
  }

  prompt(_message?: unknown, _defaultValue?: unknown): string | null {
    return null;
  }

  // A page with no printer, as a headless browser's: printing returns at once.
  print(): void {}

  get closed(): boolean {
    return this.#closed;
  }

  /**
   * Whether this frame's browsing context is gone: its iframe was removed, shows another
   * document now, or sits in a frame that is gone itself. A top-level window never is.
   * Location and History check it (platform.ts, history.ts).
   */
  _isDetached(): boolean {
    const owner = this._frameOwner;
    if (owner === null) return false;
    if (!owner.isConnected || !owner._showsFrameDocument(this.#document)) return true;
    const parent = frameParent(owner);
    // A frame in a closed window is gone too: Chromium 158's History then throws.
    return parent === null || parent.closed || parent._isDetached();
  }

  /** Whether the document is its frame's initial about:blank one (Location and History). */
  _hasInitialAboutBlank(): boolean {
    return this.#document._isInitialAboutBlank();
  }

  /** Location's navigation to another document ends it. */
  _endInitialAboutBlank(): void {
    this.#document._endInitialAboutBlank();
  }

  /** The origins of the windows this frame is nested in, innermost first (ancestorOrigins). */
  _ancestorOrigins(): string[] {
    const origins: string[] = [];
    let parent = this._frameOwner === null ? null : frameParent(this._frameOwner);
    while (parent !== null) {
      origins.push(parent.origin);
      parent = parent._frameOwner === null ? null : frameParent(parent._frameOwner);
    }
    return origins;
  }

  /**
   * The iframe showing this window when its document is same origin with this window's, as
   * Chromium's frameElement for a caller in either window; null for a top-level window, a
   * removed frame and a cross-origin one. An opaque origin is same origin only with the one
   * it was inherited from.
   */
  get frameElement(): HTMLIFrameElement | null {
    const owner = this._frameOwner;
    if (owner === null || this._isDetached()) return null;
    if (this._inheritsOrigin && hasCreatorOrigin(this)) return owner;
    const origin = this.origin;
    return origin === "null" || origin !== frameParent(owner)?.origin ? null : owner;
  }

  /**
   * Gives `global`, a test environment's global that this window's properties were
   * copied onto, the window's named properties: a named properties object, as the HTML
   * Standard's, between the global and its prototype. It has an accessor for each name an
   * element of the document has as an id or exposed name and for each frame index,
   * added as the document first sees the name and removed when its last element goes
   * (`_removeNamedPropertyName`); the accessor looks the name up when read, so bare
   * identifiers and `global[name]` find elements live, including after renaming.
   * A name no element has isn't on it, so assigning it in strict code throws a
   * ReferenceError, as in Chromium. A Proxy would answer `in` for removed names without
   * the removal, but V8 doesn't call a `has` trap in the global's prototype chain for an assignment
   * to an undeclared name, so every such assignment would create a global. A name the
   * global has itself shadows it, as an own property of the window does. Returns a
   * function that restores the prototype.
   */
  _installNamedPropertiesObject(global: object): () => void {
    const previous = Reflect.getPrototypeOf(global);
    const namedProperties: Record<string, unknown> = Object.create(previous);
    // Chromium's Window inherits its interface tag. On an environment global the
    // named properties object stands between the global and its original prototype.
    Object.defineProperty(namedProperties, Symbol.toStringTag, {
      configurable: true,
      value: "Window"
    });
    // V8 copies a fast-mode prototype's property table on every addition; deleting a
    // property first switches it to dictionary mode, where each name is cheap to add.
    namedProperties.__nativeDomDictionaryMode = true;
    delete namedProperties.__nativeDomDictionaryMode;
    // A window's indexed properties (its child navigables) come before its named ones.
    const named = (key: string): unknown =>
      this._indexedFrame(key) ?? this.document._windowNamedValue(key);
    const add = (name: string): void => {
      if (Object.hasOwn(namedProperties, name)) {
        return;
      }
      Object.defineProperty(namedProperties, name, {
        configurable: true,
        enumerable: false,
        get(this: object): unknown {
          const value = named(name);
          return value !== undefined || previous === null
            ? value
            : Reflect.get(previous, name, this);
        },
        // As the HTML Standard's named properties object, whose named properties are
        // data properties: assigning one gives the receiver its own property.
        set(this: object, value: unknown): void {
          if (named(name) === undefined && previous !== null) {
            Reflect.set(previous, name, value, this);
            return;
          }
          Object.defineProperty(this, name, {
            configurable: true,
            enumerable: true,
            writable: true,
            value
          });
        }
      });
    };
    // The names of the window's document and its frames' indices.
    const reset = (): void => {
      for (const name of Object.getOwnPropertyNames(namedProperties)) {
        delete namedProperties[name];
      }
      for (const name of this.document._windowNamedCandidates()) {
        add(name);
      }
      for (let index = childFrameElements(this).length - 1; index >= 0; index--) {
        add(String(index));
      }
    };
    const remove = (name: string): void => {
      delete namedProperties[name];
    };
    const entry = { add, remove, reset };
    (this.#namedPropertiesObjects ??= new Set()).add(entry);
    reset();
    Reflect.setPrototypeOf(global, namedProperties);
    return () => {
      this.#namedPropertiesObjects?.delete(entry);
      if (Reflect.getPrototypeOf(global) === namedProperties) {
        Reflect.setPrototypeOf(global, previous);
      }
    };
  }

  /**
   * Adds `name`, a name an element of the document now has or an index of a child
   * navigable, to the named properties objects of the environment globals.
   */
  _addNamedPropertyName(name: string): void {
    const objects = this.#namedPropertiesObjects;
    if (objects !== null) {
      for (const { add } of objects) {
        add(name);
      }
    }
  }

  /**
   * Removes `name`, which no element of the document has any more, from the named
   * properties objects of the environment globals.
   */
  _removeNamedPropertyName(name: string): void {
    const objects = this.#namedPropertiesObjects;
    if (objects !== null) {
      for (const { remove } of objects) {
        remove(name);
      }
    }
  }

  /**
   * Sets the named properties objects' names back to those of the window's document, as a
   * document resets its names. A document that isn't the window's (one replaced by
   * navigation) may have added names that nothing else removes.
   */
  _resetNamedPropertyNames(): void {
    const objects = this.#namedPropertiesObjects;
    if (objects !== null) {
      for (const { reset } of objects) {
        reset();
      }
    }
  }

  /**
   * The window of the document-tree child navigable at `index`, as `window[index]` reads it:
   * the `index`th iframe of the document, in tree order, outside shadow trees.
   */
  _childFrame(index: number): Window | undefined {
    return (
      (childFrameElements(this)[index] as HTMLIFrameElement | undefined)?.contentWindow ?? undefined
    );
  }

  /**
   * Gives the window an own accessor for each index of its child navigables, as an iframe
   * inserted into its document adds one. Like named properties, they stay after the frame
   * is removed, and an environment global's named properties object reads indices live.
   */
  _installChildFrameIndices(): void {
    const count = childFrameElements(this).length;
    for (let index = 0; index < count; index++) {
      const descriptor = childFrameIndexDescriptor(index);
      if (Object.getOwnPropertyDescriptor(this, index)?.get !== descriptor.get) {
        Object.defineProperty(this, index, descriptor);
      }
      this._addNamedPropertyName(String(index));
    }
  }

  /**
   * The child navigable's window that `key` names when it is an index below the window's
   * `length`, which comes before a named property of the same name.
   */
  _indexedFrame(key: string): Window | undefined {
    return isFrameIndex(key) ? this._childFrame(Number(key)) : undefined;
  }

  /**
   * Whether the window's own `key` is a named property (an element's id or name), which a
   * named properties object from `_installNamedPropertiesObject` serves instead.
   */
  _isNamedProperty(key: string): boolean {
    return this.document._isWindowNamedProperty(key);
  }

  close(): void {
    this.#closeWindow(true);
  }

  /**
   * Closes the window as its process or worker stops: as `close()`, but leaves the
   * native style and layout engines to the exit, which frees them anyway (Vitest
   * tears environments down only as the worker stops).
   */
  _closeBeforeExit(): void {
    this.#closeWindow(false);
  }

  async #waitUntilComplete(): Promise<void> {
    this.#waitUntilCompletePromise ??= this.#drainAsyncTasks().finally(() => {
      this.#waitUntilCompletePromise = null;
    });
    return this.#waitUntilCompletePromise;
  }

  async #drainAsyncTasks(): Promise<void> {
    let idleTurns = 0;
    for (let iteration = 0; iteration < 200; iteration++) {
      await new Promise<void>((resolve) => {
        hostSetTimeout(resolve, this.#pendingAsyncTaskCount() === 0 ? 0 : 10);
      });
      if (this.#closed) {
        return;
      }
      // Node's setImmediate captured at load, not the global a fake timer or realm replaces.
      await new Promise<void>((resolve) => hostSetImmediate(resolve));
      await Promise.resolve();
      if (this.#pendingAsyncTaskCount() === 0) {
        idleTurns++;
        if (idleTurns >= 100) {
          return;
        }
      } else {
        idleTurns = 0;
      }
    }
  }

  #pendingAsyncTaskCount(): number {
    this.#forgetClosedTimers();
    return (
      this.#timeouts.size +
      this.#intervals.size +
      this.#animationFrames.size +
      (hasPendingScrollWork(this) ? 1 : 0) +
      (hasPendingObservationSteps(this) ? 1 : 0) +
      this.#focusFixups.size +
      this.#asyncTasks.size
    );
  }

  // Chromium reports an exception a callback throws (an `error` event), and leaves a
  // promise the callback returns alone: one that rejects unhandled is reported as
  // an unhandled rejection, and one handled elsewhere isn't reported.
  #runTimerHandler(handler: TimerHandler, arguments_: readonly unknown[]): void {
    let result: unknown;
    try {
      result =
        typeof handler === "function"
          ? arguments_.length === 0
            ? (handler as () => unknown)()
            : handler(...arguments_)
          : globalThis.Function(String(handler)).call(this);
    } catch (error) {
      reportException(this, error);
      return;
    }
    noteReturnedPromise(this, result);
  }

  #trackAsyncTask(value: unknown): void {
    if (!isThenable(value)) {
      return;
    }
    const task = Promise.resolve(value).catch(() => {});
    this.#asyncTasks.add(task);
    void task.finally(() => {
      this.#asyncTasks.delete(task);
    });
  }

  _trackAsyncTask(value: unknown): void {
    this.#trackAsyncTask(value);
  }

  #closeWindow(disposeRendering: boolean): void {
    this.#closed = true;
    releaseDocumentTime(this.document);
    disconnectMutationObserversForDocument(this.document);
    // Observers and animations nobody stopped must not keep the closed window alive.
    releaseLayoutObservers(this.document);
    releaseDocumentAnimations(this.document);
    abortImageLoads(this.document);
    if (disposeRendering) {
      disposeDocumentRendering(this.document);
      freeRemovedTreesAfterClose(this.document);
    }
    for (const timer of this.#timeouts.values()) {
      hostClearTimeout(timer);
    }
    this.#timeouts.clear();
    for (const timer of this.#intervals.values()) {
      hostClearInterval(timer);
    }
    this.#intervals.clear();
    this.#cancelAnimationFrameTask?.();
    this.#cancelAnimationFrameTask = null;
    this.#animationFrames.clear();
    this.#stationaryPointer = null;
    this.#cancelIdlePeriodTask?.();
    this.#cancelIdlePeriodTask = null;
    for (const entry of this.#idleCallbacks.values()) {
      entry.cancelTimeout?.();
    }
    this.#idleCallbacks.clear();
    this.#asyncTasks.clear();
    notifyWindowClosed();
  }

  cancelAsync(): void {
    this.close();
  }

  static {
    setWindowInternals({
      pendingTasks: (window) => {
        window.#forgetClosedTimers();
        return {
          timeouts: window.#timeouts.size,
          intervals: window.#intervals.size,
          animationFrames: window.#animationFrames.size,
          idleCallbacks: window.#idleCallbacks.size,
          asyncTasks: window.#asyncTasks.size
        };
      },
      initialState: (window) => window.#initialState
    });
  }

  [evaluateScriptSymbol](code: string): unknown {
    return this.eval(String(code));
  }
}

/** Takes `name` off Window.prototype, for a window to define as its own. */
function takeWindowMember(name: string): PropertyDescriptor {
  const descriptor = Object.getOwnPropertyDescriptor(Window.prototype, name)!;
  delete (Window.prototype as unknown as Record<string, unknown>)[name];
  return descriptor;
}

// Windows expose their scroll offsets and visualViewport as own accessors, like a browser
// global, and [Replaceable]: assigning one replaces it with a data property, so
// `window.scrollY = 100` works as in Chromium. Every window must install the same getter
// functions: redefining an accessor with a different getter makes V8 convert the object,
// with its ~450 properties, to dictionary mode.
const windowReplaceableProperties: PropertyDescriptorMap = Object.fromEntries(
  ["pageXOffset", "pageYOffset", "scrollX", "scrollY", "visualViewport"].map((name) => [
    name,
    {
      configurable: true,
      enumerable: true,
      get: takeWindowMember(name).get,
      set(this: Window, value: unknown) {
        Object.defineProperty(this, name, {
          configurable: true,
          enumerable: true,
          value,
          writable: true
        });
      }
    }
  ])
);

/** Whether `key` is an index a window's child navigables could have: a canonical integer. */
function isFrameIndex(key: string): boolean {
  const first = key.charCodeAt(0);
  return first >= 48 && first <= 57 && String(Number(key) >>> 0) === key;
}

/** A [Replaceable] attribute's setter: the assigned value replaces it as a data property. */
function replaceableSetter(name: string): (this: object, value: unknown) => void {
  return function (this: object, value: unknown): void {
    Object.defineProperty(this, name, {
      configurable: true,
      enumerable: true,
      value,
      writable: true
    });
  };
}

const windowStatus = new WeakMap<Window, string>();

/** Whether the window's URL is one whose document takes its creator's origin. */
function hasCreatorOrigin(window: Window): boolean {
  return inheritsCreatorOrigin(locationHref(window.location));
}

/** The window whose document holds `owner`, or null for a document without one. */
function frameParent(owner: HTMLIFrameElement): Window | null {
  const document = owner.ownerDocument!;
  return document.defaultView === null ? null : document._associatedWindow;
}

/**
 * The elements of the window's document-tree child navigables, in tree order: its document's
 * iframes outside shadow trees and template contents, as Chromium's `ScopedChildCount`
 * counts them. Frame elements get no browsing context here (see `HTMLFrameElement`).
 */
function childFrameElements(window: Window): ArrayLike<HTMLIFrameElement> {
  return window.document.querySelectorAll(
    "iframe"
  ) as ArrayLike<Element> as ArrayLike<HTMLIFrameElement>;
}

/**
 * The accessor of each child navigable index, shared by every window: `window[0]` reads the
 * first frame's window. Past the window's frames, the index is a name (an element's id).
 */
const childFrameIndexDescriptors: PropertyDescriptor[] = [];

function childFrameIndexDescriptor(index: number): PropertyDescriptor {
  return (childFrameIndexDescriptors[index] ??= {
    configurable: true,
    enumerable: true,
    get(this: object): unknown {
      return this instanceof Window
        ? (this._childFrame(index) ?? this.document._windowNamedValue(String(index)))
        : undefined;
    }
  });
}

extendAbstractRange(Range, StaticRange);

// Members Chromium's window has that keep no state in a window field: own accessors from one
// map, whose accessor pairs live in the windows' shared hidden class, so they cost a window
// no bytes. Interfaces read as themselves and, like the [Replaceable] attributes, become a
// data property when assigned.
const windowMemberDescriptors: PropertyDescriptorMap = {
  ...windowBarPropDescriptors,
  external: {
    configurable: true,
    enumerable: true,
    get(this: Window) {
      return windowExternal(this);
    },
    set: replaceableSetter("external")
  },
  trustedTypes: {
    configurable: true,
    enumerable: true,
    get(this: Window) {
      return trustedTypesOf(this);
    }
  },
  origin: {
    configurable: true,
    enumerable: true,
    get(this: Window) {
      // An about:blank, about:srcdoc or host blob: frame's document has its parent's origin
      // (inheritsCreatorOrigin), while its URL's origin, location.origin, is opaque.
      // native-dom keeps the parent's document when its URL changes, so this reads the
      // parent's origin now, as ancestorOrigins does.
      if (this._inheritsOrigin && hasCreatorOrigin(this)) {
        const parent = frameParent(this._frameOwner!);
        if (parent !== null) return parent.origin;
      }
      return this.location.origin;
    },
    set: replaceableSetter("origin")
  },
  // The number of document-tree child navigables (see `Window._childFrame`).
  length: {
    configurable: true,
    enumerable: true,
    get(this: Window) {
      return childFrameElements(this).length;
    },
    set: replaceableSetter("length")
  },
  status: {
    configurable: true,
    enumerable: true,
    get(this: Window) {
      return windowStatus.get(this) ?? "";
    },
    set(this: Window, value: unknown) {
      windowStatus.set(this, String(value));
    }
  },
  // HTML's potentially trustworthy URLs: https, wss, file, and loopback hosts.
  isSecureContext: {
    configurable: true,
    enumerable: true,
    get(this: Window) {
      const { protocol, hostname } = this.location;
      return (
        protocol === "https:" ||
        protocol === "wss:" ||
        protocol === "file:" ||
        protocol === "about:" ||
        hostname === "localhost" ||
        hostname.endsWith(".localhost") ||
        hostname === "127.0.0.1" ||
        hostname === "[::1]"
      );
    }
  },
  crossOriginIsolated: {
    configurable: true,
    enumerable: true,
    get() {
      return false;
    }
  },
  ...Object.fromEntries(
    Object.entries({
      AbstractRange,
      BarProp,
      DOMImplementation,
      External,
      FontFace,
      FontFaceSet,
      Highlight,
      HighlightRegistry,
      TouchList,
      TrustedHTML,
      TrustedScript,
      TrustedScriptURL,
      TrustedTypePolicy,
      TrustedTypePolicyFactory
    }).map(([name, value]) => [
      name,
      {
        configurable: true,
        enumerable: false,
        get: () => value,
        set: replaceableSetter(name)
      }
    ])
  )
};

// WebIDL's [Global]: Window's operations are own properties of each window (configurable,
// writable, enumerable), not Window.prototype's, as in Chromium. EventTarget's methods stay
// on EventTarget.prototype. One map of the same functions for every window keeps windows
// on a shared hidden class.
export const windowOperations: PropertyDescriptorMap = Object.fromEntries(
  Object.getOwnPropertyNames(Window.prototype)
    .filter(
      (name) =>
        name !== "constructor" &&
        !name.startsWith("_") &&
        typeof Object.getOwnPropertyDescriptor(Window.prototype, name)!.value === "function"
    )
    .map((name) => [name, { ...takeWindowMember(name), enumerable: true }])
);
// The host's structuredClone with the geometry interfaces serializable, as the window's own
// operation.
windowOperations.structuredClone = {
  configurable: true,
  enumerable: true,
  writable: true,
  value: structuredClone
};

defineEventHandlerAttributes(Window.prototype, [
  "abort",
  "afterprint",
  "animationcancel",
  "animationend",
  "animationiteration",
  "animationstart",
  "appinstalled",
  "auxclick",
  "beforeinput",
  "beforeinstallprompt",
  "beforematch",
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
  "contentvisibilityautostatechange",
  "contextlost",
  "contextmenu",
  "contextrestored",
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
  "formdata",
  "gamepadconnected",
  "gamepaddisconnected",
  "gotpointercapture",
  "hashchange",
  "input",
  "installresult",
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
  "message",
  "messageerror",
  "mousedown",
  "mouseenter",
  "mouseleave",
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
  "selectionchange",
  "selectstart",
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
  "volumechange",
  "waiting",
  "webkitanimationend",
  "webkitanimationiteration",
  "webkitanimationstart",
  "webkittransitionend",
  "wheel"
]);

// The resolver a frame's window takes from its parent's (constructFrameWindow).
let frameServedFile: ServedFileResolver | null = null;

/**
 * Runs `create` with `servedFile` as the resolver of the windows it constructs. A frame's
 * window parses its srcdoc markup in the constructor, so a `<link>` in that markup needs the
 * parent's resolver before the constructor returns.
 */
export function constructFrameWindow<T>(servedFile: ServedFileResolver | null, create: () => T): T {
  const previous = frameServedFile;
  frameServedFile = servedFile;
  try {
    return create();
  } finally {
    frameServedFile = previous;
  }
}

/**
 * The served-file resolver for URLs on the origin of the window's initial URL, the dev server's.
 * Frames and opened windows reuse it, so an about:blank or srcdoc frame, whose own origin is
 * opaque, loads the server's style sheets too.
 */
function sameOriginResolver(resolver: ServedFileResolver, url: string): ServedFileResolver | null {
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return null;
  }
  if (origin === "null") {
    return null;
  }
  return (target) => {
    try {
      return new URL(target).origin === origin ? resolver(target) : null;
    } catch {
      return null;
    }
  };
}

/**
 * Lets a closed window's document free the trees its file removed. A removed tree's wrappers
 * stay strong until a sweep, which runs every 4,096 new wrappers, and its nodes are freed at
 * the next node-creating call, so neither came once the file ended: its rendered and
 * unmounted trees kept their native memory for as long as anything kept the file's context
 * (Jest keeps a few per worker: docs/design/performance.md, "Closing a window"). So closing
 * groups those wrappers now and again after every release of pins (the static lists naming
 * a tree are collected later), and the store frees each tree once its wrappers are collected
 * (`freeAfterClose`). This only runs freeing's own steps sooner: what script reaches stays,
 * so the document stays usable after a Jest teardown (docs/design/memory.md, "Freeing
 * removed nodes"). Vitest's `_closeBeforeExit()` skips it, as the worker exits next.
 */
function freeRemovedTreesAfterClose(document: Document): void {
  const native = document._native as { freeAfterClose?(): number };
  if (native.freeAfterClose === undefined) {
    return;
  }
  // Weakly: the process-wide registry of static lists' pins (`pinHolders`) holds the
  // document's TreeLinks until a collected list's cleanup runs, so a strong reference here
  // kept every closed window that made a static list, and with it a Jest context, through
  // one more major GC (40 closed windows: 0 collected at the first forced GC, 39 with this).
  const target = new WeakRef(document);
  const sweep = (): void => target.deref()?._sweepDetachedWrappers();
  document._links.afterReleasePins = sweep;
  // Freeing first: a removed tree whose root has no wrapper reaches the sweep's list only
  // when a reclaim finds wrapped nodes in it.
  native.freeAfterClose();
  sweep();
}
