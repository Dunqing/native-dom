import {
  AnimationEvent,
  Attr,
  BeforeInputEvent,
  BeforeUnloadEvent,
  BlobEvent,
  CharacterData,
  Clipboard,
  ClipboardEvent,
  ClipboardItem,
  CloseEvent,
  Comment,
  CompositionEvent,
  CSS,
  CSSConditionRule,
  CSSContainerRule,
  CSSFontFaceRule,
  CSSGroupingRule,
  CSSKeyframeRule,
  CSSKeyframesRule,
  CSSKeywordValue,
  CSSMediaRule,
  CSSRule,
  CSSStyleDeclaration,
  CSSStyleRule,
  CSSStyleSheet,
  CSSStyleValue,
  CSSSupportsRule,
  CSSUnitValue,
  CSSScopeRule,
  CSSNamespaceRule,
  CSSNestedDeclarations,
  CSSPropertyRule,
  CSSRuleList,
  CSSStartingStyleRule,
  MediaList,
  StyleSheet,
  StyleSheetList,
  CanvasGradient,
  CanvasPattern,
  CanvasRenderingContext2D,
  CustomEvent,
  CustomElementRegistry,
  CustomStateSet,
  DataTransfer,
  DataTransferItem,
  DataTransferItemList,
  Document,
  DocumentType,
  DOMException,
  DOMMatrix,
  DOMMatrixReadOnly,
  DOMRect,
  DOMRectList,
  DOMRectReadOnly,
  DOMTokenList,
  DragEvent,
  Element,
  ElementInternals,
  Event,
  EventTarget,
  ErrorEvent,
  PromiseRejectionEvent,
  FileList,
  FocusEvent,
  FormData,
  HashChangeEvent,
  HTMLBodyElement,
  HTMLButtonElement,
  HTMLCanvasElement,
  HTMLFormElement,
  HTMLElement,
  HTMLHtmlElement,
  HTMLInputElement,
  HTMLOptionElement,
  HTMLSelectElement,
  HTMLTemplateElement,
  HTMLTextAreaElement,
  History,
  ImageData,
  InputEvent,
  IntersectionObserver,
  IntersectionObserverEntry,
  KeyboardEvent,
  Location,
  MathMLElement,
  MimeType,
  MimeTypeArray,
  MediaQueryList,
  MediaQueryListEvent,
  MessageEvent,
  MutationObserver,
  MutationEvent,
  MutationRecord,
  MouseEvent,
  NamedNodeMap,
  Navigator,
  Node,
  NodeFilter,
  NodeIterator,
  PageTransitionEvent,
  Permissions,
  PermissionStatus,
  Plugin,
  PluginArray,
  PointerEvent,
  PopStateEvent,
  ProgressEvent,
  Range,
  StaticRange,
  RadioNodeList,
  ResizeObserver,
  ResizeObserverEntry,
  ResizeObserverSize,
  Screen,
  ScreenDetailed,
  ScreenDetails,
  ScreenOrientation,
  Selection,
  ShadowRoot,
  Storage,
  StylePropertyMap,
  StylePropertyMapReadOnly,
  StorageEvent,
  SubmitEvent,
  TextEvent,
  TimeEvent,
  SVGElement,
  SVGPathElement,
  SVGSVGElement,
  Text,
  TextMetrics,
  Touch,
  TouchEvent,
  TrackEvent,
  TreeWalker,
  TransitionEvent,
  UIEvent,
  ValidityState,
  WebGLContextEvent,
  Window,
  WheelEvent,
  XMLSerializer
} from "./index.js";
import { Blob, File } from "./platform/file.js";
import { checkLayoutBinding } from "./layout/layout.js";
import { noteWindowInstalled } from "./character-data-utils.js";
import { checkBooleanOption, checkBrowserOption, checkOptionNames } from "./errors.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "./internal-symbols.js";

const installedGlobals = new Map<string, { exists: boolean; value: unknown }>();

const additionalWindowGlobalNames = [
  "Audio",
  "AudioProcessingEvent",
  "BroadcastChannel",
  "CanvasCaptureMediaStreamTrack",
  "DOMPoint",
  "DOMPointReadOnly",
  "DOMQuad",
  "WebKitCSSMatrix",
  "HTMLBRElement",
  "HTMLAnchorElement",
  "HTMLAreaElement",
  "HTMLAudioElement",
  "HTMLBaseElement",
  "HTMLDListElement",
  "HTMLDataElement",
  "HTMLDataListElement",
  "HTMLDetailsElement",
  "HTMLDialogElement",
  "HTMLDivElement",
  "HTMLDocument",
  "HTMLEmbedElement",
  "HTMLFieldSetElement",
  "HTMLFormControlCollection",
  "HTMLHRElement",
  "HTMLHeadElement",
  "HTMLHeadingElement",
  "HTMLImageElement",
  "HTMLLIElement",
  "HTMLLabelElement",
  "HTMLLegendElement",
  "HTMLLinkElement",
  "HTMLMapElement",
  "HTMLMenuElement",
  "HTMLMediaElement",
  "HTMLMetaElement",
  "HTMLMeterElement",
  "HTMLModElement",
  "HTMLOListElement",
  "HTMLObjectElement",
  "HTMLOptGroupElement",
  "HTMLOptionsCollection",
  "HTMLOutputElement",
  "HTMLParagraphElement",
  "HTMLParamElement",
  "HTMLPictureElement",
  "HTMLPreElement",
  "HTMLProgressElement",
  "HTMLQuoteElement",
  "HTMLScriptElement",
  "HTMLSlotElement",
  "HTMLSourceElement",
  "HTMLSpanElement",
  "HTMLStyleElement",
  "HTMLTableCaptionElement",
  "HTMLTableCellElement",
  "HTMLTableColElement",
  "HTMLTableElement",
  "HTMLTableRowElement",
  "HTMLTableSectionElement",
  "HTMLTimeElement",
  "HTMLTitleElement",
  "HTMLTrackElement",
  "HTMLUListElement",
  "HTMLUnknownElement",
  "HTMLVideoElement",
  "Image",
  "ImageBitmap",
  "CSSFontFaceLoadEvent",
  "DeviceLightEvent",
  "DeviceMotionEvent",
  "DeviceOrientationEvent",
  "DeviceProximityEvent",
  "DOMTransactionEvent",
  "EditingBeforeInputEvent",
  "FetchEvent",
  "GamepadEvent",
  "IDBVersionChangeEvent",
  "MediaStream",
  "MediaStreamEvent",
  "MediaStreamTrack",
  "MessageChannel",
  "MessagePort",
  "OffscreenCanvas",
  "OfflineAudioCompletionEvent",
  "OverconstrainedError",
  "PaymentRequestUpdateEvent",
  "PerformanceEntry",
  "PerformanceObserver",
  "PerformanceObserverEntryList",
  "ProcessingInstruction",
  "RemotePlayback",
  "RelatedEvent",
  "RTCDataChannelEvent",
  "RTCIdentityErrorEvent",
  "RTCIdentityEvent",
  "RTCPeerConnectionIceEvent",
  "SensorEvent",
  "SVGAngle",
  "SVGAnimatedAngle",
  "SVGAnimatedBoolean",
  "SVGAnimatedEnumeration",
  "SVGAnimatedInteger",
  "SVGAnimatedLength",
  "SVGAnimatedLengthList",
  "SVGAnimatedNumber",
  "SVGAnimatedNumberList",
  "SVGAnimatedPreserveAspectRatio",
  "SVGAnimatedRect",
  "SVGAnimatedString",
  "SVGAnimatedTransformList",
  "SVGEvent",
  "SVGAnimateElement",
  "SVGAnimateMotionElement",
  "SVGAnimateTransformElement",
  "SVGAnimationElement",
  "SVGCircleElement",
  "SVGClipPathElement",
  "SVGComponentTransferFunctionElement",
  "SVGDefsElement",
  "SVGDescElement",
  "SVGEllipseElement",
  "SVGFEBlendElement",
  "SVGFEColorMatrixElement",
  "SVGFEComponentTransferElement",
  "SVGFECompositeElement",
  "SVGFEConvolveMatrixElement",
  "SVGFEDiffuseLightingElement",
  "SVGFEDisplacementMapElement",
  "SVGFEDistantLightElement",
  "SVGFEDropShadowElement",
  "SVGFEFloodElement",
  "SVGFEFuncAElement",
  "SVGFEFuncBElement",
  "SVGFEFuncGElement",
  "SVGFEFuncRElement",
  "SVGFEGaussianBlurElement",
  "SVGFEImageElement",
  "SVGFEMergeElement",
  "SVGFEMergeNodeElement",
  "SVGFEMorphologyElement",
  "SVGFEOffsetElement",
  "SVGFEPointLightElement",
  "SVGFESpecularLightingElement",
  "SVGFESpotLightElement",
  "SVGFETileElement",
  "SVGFETurbulenceElement",
  "SVGFilterElement",
  "SVGForeignObjectElement",
  "SVGGElement",
  "SVGGeometryElement",
  "SVGGradientElement",
  "SVGGraphicsElement",
  "SVGImageElement",
  "SVGLineElement",
  "SVGLinearGradientElement",
  "SVGLength",
  "SVGLengthList",
  "SVGMPathElement",
  "SVGMarkerElement",
  "SVGMaskElement",
  "SVGMetadataElement",
  "SVGMatrix",
  "SVGNumber",
  "SVGNumberList",
  "SVGPatternElement",
  "SVGPoint",
  "SVGPointList",
  "SVGPolygonElement",
  "SVGPolylineElement",
  "SVGPreserveAspectRatio",
  "SVGRadialGradientElement",
  "SVGRect",
  "SVGRectElement",
  "SVGScriptElement",
  "SVGSetElement",
  "SVGStringList",
  "SVGStopElement",
  "SVGStyleElement",
  "SVGSwitchElement",
  "SVGSymbolElement",
  "SVGTextElement",
  "SVGTextPathElement",
  "SVGTextPositioningElement",
  "SVGTitleElement",
  "SVGTransform",
  "SVGTransformList",
  "SVGZoomEvent",
  "SVGTSpanElement",
  "SVGUseElement",
  "SVGViewElement",
  "TextTrack",
  "TextTrackCue",
  "TextTrackCueList",
  "TextTrackList",
  "TimeRanges",
  "UserProximityEvent",
  "VTTCue",
  "WebSocket",
  "XMLDocument",
  "XMLHttpRequest",
  "XMLHttpRequestEventTarget",
  "XMLHttpRequestUpload"
] as const;

export const nativeDomGlobalNames = [
  "window",
  "GLOBAL",
  "root",
  "document",
  "Node",
  "CharacterData",
  "Element",
  "Attr",
  "DocumentType",
  "Event",
  "EventTarget",
  "AnimationEvent",
  "BeforeInputEvent",
  "BeforeUnloadEvent",
  "BlobEvent",
  "Clipboard",
  "ClipboardEvent",
  "ClipboardItem",
  "CloseEvent",
  "CompositionEvent",
  "CustomElementRegistry",
  "CustomStateSet",
  "CustomEvent",
  "CanvasGradient",
  "CanvasPattern",
  "CanvasRenderingContext2D",
  "DataTransfer",
  "DataTransferItem",
  "DataTransferItemList",
  "FileReader",
  "FileList",
  "UIEvent",
  "WheelEvent",
  "DragEvent",
  "KeyboardEvent",
  "InputEvent",
  "ImageData",
  "MutationEvent",
  "FocusEvent",
  "SubmitEvent",
  "ErrorEvent",
  "PromiseRejectionEvent",
  "HashChangeEvent",
  "MessageEvent",
  "PointerEvent",
  "PopStateEvent",
  "ProgressEvent",
  "PageTransitionEvent",
  "StorageEvent",
  "TextMetrics",
  "TextEvent",
  "TimeEvent",
  "Touch",
  "TouchEvent",
  "TrackEvent",
  "TransitionEvent",
  "WebGLContextEvent",
  "ResizeObserver",
  "ResizeObserverEntry",
  "ResizeObserverSize",
  "IntersectionObserver",
  "IntersectionObserverEntry",
  "Selection",
  "ShadowRoot",
  "DOMException",
  "DOMMatrix",
  "DOMMatrixReadOnly",
  "DOMRect",
  "DOMRectList",
  "DOMRectReadOnly",
  "DOMStringMap",
  "DOMTokenList",
  "MutationObserver",
  "MutationRecord",
  "CSS",
  "CSSConditionRule",
  "CSSContainerRule",
  "CSSFontFaceRule",
  "CSSGroupingRule",
  "CSSKeyframeRule",
  "CSSKeyframesRule",
  "CSSKeywordValue",
  "CSSMediaRule",
  "CSSRule",
  "CSSStyleDeclaration",
  "CSSStyleRule",
  "CSSStyleSheet",
  "CSSStyleValue",
  "CSSSupportsRule",
  "CSSUnitValue",
  "CSSScopeRule",
  "CSSNamespaceRule",
  "CSSNestedDeclarations",
  "CSSPropertyRule",
  "CSSRuleList",
  "CSSStartingStyleRule",
  "MediaList",
  "StyleSheet",
  "StyleSheetList",
  "StylePropertyMap",
  "StylePropertyMapReadOnly",
  "ElementInternals",
  "getComputedStyle",
  "getSelection",
  "matchMedia",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "requestIdleCallback",
  "cancelIdleCallback",
  "IdleDeadline",
  "visualViewport",
  "VisualViewport",
  "CDATASection",
  "Animation",
  "AnimationEffect",
  "AnimationPlaybackEvent",
  "AnimationTimeline",
  "DocumentTimeline",
  "KeyframeEffect",
  "ToggleEvent",
  "CommandEvent",
  "self",
  "location",
  "history",
  "navigator",
  "screen",
  "localStorage",
  "sessionStorage",
  "innerWidth",
  "innerHeight",
  "outerWidth",
  "outerHeight",
  "devicePixelRatio",
  "Blob",
  "File",
  "FormData",
  "Storage",
  "Location",
  "History",
  "Navigator",
  "Screen",
  "ScreenDetailed",
  "ScreenDetails",
  "ScreenOrientation",
  "Permissions",
  "PermissionStatus",
  "Plugin",
  "PluginArray",
  "MimeType",
  "MimeTypeArray",
  "MediaQueryList",
  "MediaQueryListEvent",
  "NamedNodeMap",
  "NodeFilter",
  "NodeIterator",
  "Range",
  "StaticRange",
  "TreeWalker",
  "ValidityState",
  "HTMLElement",
  "HTMLHtmlElement",
  "HTMLBodyElement",
  "SVGElement",
  "SVGSVGElement",
  "SVGPathElement",
  "MathMLElement",
  "HTMLCollection",
  "NodeList",
  "RadioNodeList",
  "DocumentFragment",
  "HTMLButtonElement",
  "HTMLCanvasElement",
  "HTMLFormElement",
  "HTMLIFrameElement",
  "HTMLInputElement",
  "HTMLOptionElement",
  "HTMLSelectElement",
  "HTMLTemplateElement",
  "HTMLTextAreaElement",
  "MouseEvent",
  "Document",
  "DOMParser",
  "Text",
  "Comment",
  ...additionalWindowGlobalNames,
  "XMLSerializer"
] as const;

export interface RegisterOptions {
  /**
   * The browser to emulate: `"chromium"` (the default); `"firefox"` throws until the
   * Firefox profile exists. Fixed per process (docs/design/browser-profiles.md).
   */
  browser?: "chromium" | "firefox";
  /**
   * Lay documents out with the native layout engine (a binding built with the `layout`
   * feature): real geometry, hit testing and scrolling. Off by default.
   */
  layout?: boolean;
  /** The document's markup. Defaults to `<!DOCTYPE html>`, a standards-mode document. */
  html?: string;
  /** The document's URL. Defaults to `http://localhost:3000`. */
  url?: string;
}

/**
 * Creates a window and the globals `register` installs for it, by name, without
 * installing them. Test environments with their own global object (Jest's) install
 * these on it, and name their own layout setting in `layoutSetting`, for the error
 * thrown when layout is on and the binding was built without it.
 */
export function createWindowGlobals(
  options: RegisterOptions = {},
  layoutSetting: { subject: string; option: string } = {
    subject: "@native-dom/runtime/register: the layout option",
    option: "layout"
  }
): {
  window: Window;
  globals: Map<string, unknown>;
} {
  checkOptionNames(
    options,
    "createWindowGlobals(options)",
    ["browser", "layout", "url", "html"],
    ["timers"]
  );
  checkBooleanOption(options?.layout, "createWindowGlobals(options).layout");
  const browser = checkBrowserOption(options?.browser, "createWindowGlobals(options).browser");
  // A doctype keeps the test document in standards mode, as app pages are
  // (docs/design/defaults.md).
  const window = new Window({
    browser,
    html: options.html ?? "<!DOCTYPE html>",
    url: options.url ?? "http://localhost:3000",
    layout: options.layout === true,
    // Throws for the removed `timers: "window"`, naming the replacement.
    timers: (options as { timers?: "node" }).timers,
    // Uncaught errors fail the test, as under jsdom and happy-dom.
    uncaughtErrors: "host"
  });
  checkLayoutBinding(window, layoutSetting.subject, layoutSetting.option);
  noteWindowInstalled(window);
  const globals = new Map<string, unknown>();
  globals.set("window", window);
  globals.set("GLOBAL", window.GLOBAL);
  globals.set("root", window.root);
  globals.set("document", window.document);
  globals.set("Node", Node);
  globals.set("CharacterData", CharacterData);
  globals.set("Element", Element);
  globals.set("Attr", Attr);
  globals.set("DocumentType", DocumentType);
  globals.set("Event", Event);
  globals.set("EventTarget", EventTarget);
  globals.set("AnimationEvent", AnimationEvent);
  globals.set("BeforeUnloadEvent", BeforeUnloadEvent);
  globals.set("BlobEvent", BlobEvent);
  globals.set("Clipboard", Clipboard);
  globals.set("ClipboardEvent", ClipboardEvent);
  globals.set("ClipboardItem", ClipboardItem);
  globals.set("CloseEvent", CloseEvent);
  globals.set("CompositionEvent", CompositionEvent);
  globals.set("CustomElementRegistry", CustomElementRegistry);
  globals.set("CustomStateSet", CustomStateSet);
  globals.set("CustomEvent", CustomEvent);
  globals.set("CanvasGradient", CanvasGradient);
  globals.set("CanvasPattern", CanvasPattern);
  globals.set("CanvasRenderingContext2D", CanvasRenderingContext2D);
  globals.set("DataTransfer", DataTransfer);
  globals.set("DataTransferItem", DataTransferItem);
  globals.set("DataTransferItemList", DataTransferItemList);
  globals.set("FileReader", window.FileReader);
  globals.set("FileList", FileList);
  globals.set("UIEvent", UIEvent);
  globals.set("WheelEvent", WheelEvent);
  globals.set("DragEvent", DragEvent);
  globals.set("KeyboardEvent", KeyboardEvent);
  globals.set("InputEvent", InputEvent);
  globals.set("ImageData", ImageData);
  globals.set("BeforeInputEvent", BeforeInputEvent);
  globals.set("MutationEvent", MutationEvent);
  globals.set("FocusEvent", FocusEvent);
  globals.set("SubmitEvent", SubmitEvent);
  globals.set("ErrorEvent", ErrorEvent);
  globals.set("PromiseRejectionEvent", PromiseRejectionEvent);
  globals.set("HashChangeEvent", HashChangeEvent);
  globals.set("MessageEvent", MessageEvent);
  globals.set("PointerEvent", PointerEvent);
  globals.set("PopStateEvent", PopStateEvent);
  globals.set("ProgressEvent", ProgressEvent);
  globals.set("PageTransitionEvent", PageTransitionEvent);
  globals.set("StorageEvent", StorageEvent);
  globals.set("TextMetrics", TextMetrics);
  globals.set("TextEvent", TextEvent);
  globals.set("TimeEvent", TimeEvent);
  globals.set("Touch", Touch);
  globals.set("TouchEvent", TouchEvent);
  globals.set("TrackEvent", TrackEvent);
  globals.set("TransitionEvent", TransitionEvent);
  globals.set("WebGLContextEvent", WebGLContextEvent);
  globals.set("ResizeObserver", ResizeObserver);
  globals.set("ResizeObserverEntry", ResizeObserverEntry);
  globals.set("ResizeObserverSize", ResizeObserverSize);
  globals.set("IntersectionObserver", IntersectionObserver);
  globals.set("IntersectionObserverEntry", IntersectionObserverEntry);
  globals.set("Selection", Selection);
  globals.set("ShadowRoot", ShadowRoot);
  globals.set("DOMException", DOMException);
  globals.set("DOMMatrix", DOMMatrix);
  globals.set("DOMMatrixReadOnly", DOMMatrixReadOnly);
  globals.set("DOMRect", DOMRect);
  globals.set("DOMRectList", DOMRectList);
  globals.set("DOMRectReadOnly", DOMRectReadOnly);
  globals.set("MutationObserver", MutationObserver);
  globals.set("MutationRecord", MutationRecord);
  globals.set("DOMStringMap", window.DOMStringMap);
  globals.set("DOMTokenList", DOMTokenList);
  globals.set("CSS", CSS);
  globals.set("CSSConditionRule", CSSConditionRule);
  globals.set("CSSContainerRule", CSSContainerRule);
  globals.set("CSSFontFaceRule", CSSFontFaceRule);
  globals.set("CSSGroupingRule", CSSGroupingRule);
  globals.set("CSSKeyframeRule", CSSKeyframeRule);
  globals.set("CSSKeyframesRule", CSSKeyframesRule);
  globals.set("CSSKeywordValue", CSSKeywordValue);
  globals.set("CSSMediaRule", CSSMediaRule);
  globals.set("CSSRule", CSSRule);
  globals.set("CSSStyleDeclaration", CSSStyleDeclaration);
  globals.set("CSSStyleRule", CSSStyleRule);
  globals.set("CSSStyleSheet", CSSStyleSheet);
  globals.set("CSSStyleValue", CSSStyleValue);
  globals.set("CSSSupportsRule", CSSSupportsRule);
  globals.set("CSSUnitValue", CSSUnitValue);
  globals.set("CSSScopeRule", CSSScopeRule);
  globals.set("CSSNamespaceRule", CSSNamespaceRule);
  globals.set("CSSNestedDeclarations", CSSNestedDeclarations);
  globals.set("CSSPropertyRule", CSSPropertyRule);
  globals.set("CSSRuleList", CSSRuleList);
  globals.set("CSSStartingStyleRule", CSSStartingStyleRule);
  globals.set("MediaList", MediaList);
  globals.set("StyleSheet", StyleSheet);
  globals.set("StyleSheetList", StyleSheetList);
  globals.set("StylePropertyMap", StylePropertyMap);
  globals.set("StylePropertyMapReadOnly", StylePropertyMapReadOnly);
  globals.set("ElementInternals", ElementInternals);
  globals.set("getComputedStyle", window.getComputedStyle.bind(window));
  globals.set("getSelection", window.getSelection.bind(window));
  globals.set("matchMedia", window.matchMedia.bind(window));
  globals.set("setTimeout", window.setTimeout.bind(window));
  globals.set("clearTimeout", window.clearTimeout.bind(window));
  globals.set("setInterval", window.setInterval.bind(window));
  globals.set("clearInterval", window.clearInterval.bind(window));
  globals.set("queueMicrotask", window.queueMicrotask.bind(window));
  globals.set("requestAnimationFrame", window.requestAnimationFrame.bind(window));
  globals.set("cancelAnimationFrame", window.cancelAnimationFrame.bind(window));
  globals.set("requestIdleCallback", window.requestIdleCallback.bind(window));
  globals.set("cancelIdleCallback", window.cancelIdleCallback.bind(window));
  globals.set("IdleDeadline", window.IdleDeadline);
  globals.set("visualViewport", window.visualViewport);
  globals.set("VisualViewport", window.VisualViewport);
  globals.set("CDATASection", window.CDATASection);
  globals.set("Animation", window.Animation);
  globals.set("AnimationEffect", window.AnimationEffect);
  globals.set("AnimationPlaybackEvent", window.AnimationPlaybackEvent);
  globals.set("AnimationTimeline", window.AnimationTimeline);
  globals.set("DocumentTimeline", window.DocumentTimeline);
  globals.set("KeyframeEffect", window.KeyframeEffect);
  globals.set("ToggleEvent", window.ToggleEvent);
  globals.set("CommandEvent", window.CommandEvent);
  globals.set("self", window.self);
  globals.set("location", window.location);
  globals.set("history", window.history);
  globals.set("navigator", window.navigator);
  globals.set("screen", window.screen);
  globals.set("localStorage", window.localStorage);
  globals.set("sessionStorage", window.sessionStorage);
  globals.set("innerWidth", window.innerWidth);
  globals.set("innerHeight", window.innerHeight);
  globals.set("outerWidth", window.outerWidth);
  globals.set("outerHeight", window.outerHeight);
  globals.set("devicePixelRatio", window.devicePixelRatio);
  // The window's, which Node's count as (platform/file.ts): Node's own Blob and File
  // globals would leave FormData and input.files a separate class.
  globals.set("Blob", Blob);
  globals.set("File", File);
  globals.set("FormData", FormData);
  globals.set("Storage", Storage);
  globals.set("Location", Location);
  globals.set("History", History);
  globals.set("Navigator", Navigator);
  globals.set("Screen", Screen);
  globals.set("ScreenDetailed", ScreenDetailed);
  globals.set("ScreenDetails", ScreenDetails);
  globals.set("ScreenOrientation", ScreenOrientation);
  globals.set("Permissions", Permissions);
  globals.set("PermissionStatus", PermissionStatus);
  globals.set("Plugin", Plugin);
  globals.set("PluginArray", PluginArray);
  globals.set("MimeType", MimeType);
  globals.set("MimeTypeArray", MimeTypeArray);
  globals.set("MediaQueryList", MediaQueryList);
  globals.set("MediaQueryListEvent", MediaQueryListEvent);
  globals.set("NamedNodeMap", NamedNodeMap);
  globals.set("NodeFilter", NodeFilter);
  globals.set("NodeIterator", NodeIterator);
  globals.set("Range", Range);
  globals.set("StaticRange", StaticRange);
  globals.set("TreeWalker", TreeWalker);
  globals.set("ValidityState", ValidityState);
  globals.set("HTMLElement", HTMLElement);
  globals.set("HTMLHtmlElement", HTMLHtmlElement);
  globals.set("HTMLBodyElement", HTMLBodyElement);
  globals.set("SVGElement", SVGElement);
  globals.set("SVGSVGElement", SVGSVGElement);
  globals.set("SVGPathElement", SVGPathElement);
  globals.set("MathMLElement", MathMLElement);
  globals.set("HTMLCollection", window.HTMLCollection);
  globals.set("NodeList", window.NodeList);
  globals.set("RadioNodeList", RadioNodeList);
  globals.set("DocumentFragment", window.DocumentFragment);
  globals.set("HTMLButtonElement", HTMLButtonElement);
  globals.set("HTMLCanvasElement", HTMLCanvasElement);
  globals.set("HTMLFormElement", HTMLFormElement);
  globals.set("HTMLIFrameElement", window.HTMLIFrameElement);
  globals.set("HTMLInputElement", HTMLInputElement);
  globals.set("HTMLOptionElement", HTMLOptionElement);
  globals.set("HTMLSelectElement", HTMLSelectElement);
  globals.set("HTMLTemplateElement", HTMLTemplateElement);
  globals.set("HTMLTextAreaElement", HTMLTextAreaElement);
  globals.set("MouseEvent", MouseEvent);
  globals.set("Document", Document);
  globals.set("DOMParser", window.DOMParser);
  globals.set("Text", Text);
  globals.set("Comment", Comment);
  const windowRecord = window as unknown as Record<string, unknown>;
  for (const name of additionalWindowGlobalNames) {
    globals.set(name, windowRecord[name]);
  }
  globals.set("XMLSerializer", XMLSerializer);
  return { window, globals };
}

/**
 * Members a test may assign to under the Vitest and Jest environments, though they are
 * getter-only in Chromium, where the assignment throws in strict code. Test setups mock them
 * by assignment, as jsdom and happy-dom allow: tldraw's `document.fonts = {…}`, Element Web's
 * `document.fullscreenElement = el` and `Object.assign(new InputEvent(…), { dataTransfer })`.
 * The assignment defines the test's value as an own data property of the object assigned to;
 * reads of objects nothing assigned to are unchanged. See docs/design/defaults.md, "Test
 * assignments to read-only members".
 */
const testAssignableMembers: readonly (readonly [object, string])[] = [
  [Document.prototype, "fonts"],
  [Document.prototype, "fullscreenElement"],
  [InputEvent.prototype, "dataTransfer"]
];

let testAssignmentsAllowed = false;

/**
 * Lets `new CanvasRenderingContext2D(canvas)` make a context for `canvas` under the test
 * environments, where Chromium throws Illegal constructor: canvas mocks that patch
 * `getContext` (vitest-canvas-mock, jest-canvas-mock) construct the global
 * `CanvasRenderingContext2D`, which is theirs under jsdom and happy-dom. One function for
 * every window, sharing the runtime's prototype: contexts from `getContext` are instances.
 */
const RuntimeCanvasRenderingContext2D = CanvasRenderingContext2D;
const TestCanvasRenderingContext2D = function CanvasRenderingContext2D(
  this: unknown,
  ...args: unknown[]
): CanvasRenderingContext2D {
  if (new.target === undefined) {
    throw new TypeError(
      "Failed to construct 'CanvasRenderingContext2D': Please use the 'new' operator, this DOM object constructor cannot be called as a function."
    );
  }
  // The function's own name shadows the runtime's class in here.
  return Reflect.construct(
    RuntimeCanvasRenderingContext2D,
    [ILLEGAL_CONSTRUCTOR_SYMBOL, args[0]],
    (new.target as unknown) === TestCanvasRenderingContext2D
      ? RuntimeCanvasRenderingContext2D
      : new.target
  ) as CanvasRenderingContext2D;
} as unknown as typeof CanvasRenderingContext2D;
// As an interface object's: a fixed prototype, which every window's function shares.
Object.defineProperty(TestCanvasRenderingContext2D, "prototype", {
  value: RuntimeCanvasRenderingContext2D.prototype,
  writable: false
});

function testAssignmentSetter(prototype: object, key: string): (value: unknown) => void {
  const name = (prototype as { constructor: { name: string } }).constructor.name;
  return {
    [`set ${key}`](this: unknown, value: unknown) {
      if (this === prototype) {
        // As Chromium: the interface's own prototype isn't an instance.
        throw new TypeError(`Cannot set property ${key} of #<${name}> which has only a getter`);
      }
      if ((typeof this === "object" && this !== null) || typeof this === "function") {
        Object.defineProperty(this, key, {
          value,
          writable: true,
          enumerable: true,
          configurable: true
        });
      }
    }
  }[`set ${key}`];
}

/**
 * For the Vitest and Jest environments only: lets tests assign to the members in
 * {@link testAssignableMembers} and construct `CanvasRenderingContext2D`, as they can under
 * jsdom and happy-dom; `register` and the runtime itself never call it. The setters go on the
 * runtime's shared prototypes, once per process, so every window in the worker takes the
 * assignments from then on. `window` (and `globals`, for an environment that installs those)
 * get the constructible `CanvasRenderingContext2D`, which contexts' `constructor` names too;
 * windows the runtime makes for frames keep the runtime's class.
 */
export function allowTestAssignments(window: Window, globals?: Map<string, unknown>): void {
  if (!testAssignmentsAllowed) {
    const descriptors = testAssignableMembers.map(([prototype, key]) => {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, key);
      if (!descriptor?.get || descriptor.set) {
        throw new Error(`allowTestAssignments: ${key} is not a getter-only accessor`);
      }
      return descriptor;
    });
    testAssignableMembers.forEach(([prototype, key], index) => {
      Object.defineProperty(prototype, key, {
        ...descriptors[index],
        set: testAssignmentSetter(prototype, key)
      });
    });
    Object.defineProperty(RuntimeCanvasRenderingContext2D.prototype, "constructor", {
      value: TestCanvasRenderingContext2D
    });
    testAssignmentsAllowed = true;
  }
  Object.defineProperty(window, "CanvasRenderingContext2D", {
    ...Object.getOwnPropertyDescriptor(window, "CanvasRenderingContext2D"),
    value: TestCanvasRenderingContext2D
  });
  if (globals?.has("CanvasRenderingContext2D")) {
    globals.set("CanvasRenderingContext2D", TestCanvasRenderingContext2D);
  }
}

/**
 * Removes the values tests assigned to {@link testAssignableMembers} on `document`, for a
 * window the next test file reuses, so it reads the runtime's values again.
 */
export function clearTestAssignments(document: object): void {
  for (const [prototype, key] of testAssignableMembers) {
    if (prototype.isPrototypeOf(document) && Object.hasOwn(document, key)) {
      delete (document as Record<string, unknown>)[key];
    }
  }
}

/** Undoes the named properties object the last `register` gave the global. */
let restoreNamedProperties: (() => void) | null = null;

export function register(options: RegisterOptions = {}): Window {
  checkOptionNames(options, "register(options)", ["browser", "layout", "url", "html"], ["timers"]);
  checkBooleanOption(options?.layout, "register(options).layout");
  checkBrowserOption(options?.browser, "register(options).browser");
  const { window, globals } = createWindowGlobals(options);
  for (const [name, value] of globals) {
    if (name === "location") {
      installUnforgeableLocation(globalThis, window);
    } else {
      installGlobal(name, value);
    }
  }
  installRemainingWindowMembers(window, globals);
  // Elements by id or name, as bare identifiers, looked up live through the global's
  // prototype chain.
  restoreNamedProperties?.();
  restoreNamedProperties = window._installNamedPropertiesObject(globalThis);
  return window;
}

export function unregister(): void {
  releaseUnforgeableLocation(globalThis);
  for (const name of [...nativeDomGlobalNames, ...installedWindowMemberNames]) {
    if (name === "location") {
      continue;
    }
    const original = installedGlobals.get(name);
    if (original?.exists) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        writable: true,
        value: original.value
      });
    } else {
      Reflect.deleteProperty(globalThis, name);
    }
  }
  installedGlobals.clear();
  installedWindowMemberNames.clear();
  restoreNamedProperties?.();
  restoreNamedProperties = null;
}

/** The window members `installRemainingWindowMembers` gave the global. */
const installedWindowMemberNames = new Set<string>();

/**
 * Gives the global the rest of the window's members, as a browser's global has them
 * (customElements, addEventListener, postMessage, the event handlers, every interface):
 * methods bound to the window, other members forwarded to it. Node's own globals (fetch,
 * URL, console, ...) stay; `in` doesn't run a lazy global's getter, so this loads none.
 */
function installRemainingWindowMembers(
  window: Window,
  globals: ReadonlyMap<string, unknown>
): void {
  const target = window as unknown as Record<string, unknown>;
  for (
    let proto: object | null = window;
    proto !== null && proto !== Object.prototype;
    proto = Object.getPrototypeOf(proto) as object | null
  ) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (
        globals.has(name) ||
        name === "constructor" ||
        name.startsWith("_") ||
        (name in globalThis && !installedWindowMemberNames.has(name))
      ) {
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(proto, name)!;
      if (typeof descriptor.value === "function") {
        // Interfaces as themselves, operations bound: a bare call has no window `this`.
        const value = descriptor.value as (...args: unknown[]) => unknown;
        recordOriginalGlobal(name);
        Object.defineProperty(globalThis, name, {
          configurable: true,
          writable: true,
          value: /^[A-Z]/.test(name) ? value : value.bind(window)
        });
      } else {
        recordOriginalGlobal(name);
        Object.defineProperty(globalThis, name, {
          configurable: true,
          get: () => target[name],
          set(value: unknown) {
            // A read-only member is replaced on the global, as a [Replaceable] one is.
            if (!Reflect.set(target, name, value)) {
              Object.defineProperty(globalThis, name, {
                configurable: true,
                writable: true,
                value
              });
            }
          }
        });
      }
      installedWindowMemberNames.add(name);
    }
  }
}

function recordOriginalGlobal(name: string): void {
  if (!installedGlobals.has(name)) {
    installedGlobals.set(name, { exists: false, value: undefined });
  }
}

function installGlobal(name: string, value: unknown): void {
  if (!installedGlobals.has(name)) {
    installedGlobals.set(name, {
      exists: name in globalThis,
      value: (globalThis as Record<string, unknown>)[name]
    });
  }
  Object.defineProperty(globalThis, name, {
    configurable: true,
    writable: true,
    value
  });
}

// See docs/design/defaults.md, "Unforgeable location".
interface UnforgeableLocationState {
  window: { location: { href: string } } | null;
}

const unforgeableLocationKey = Symbol.for("@native-dom/runtime:unforgeable-location");

/**
 * Defines `location` on `global` as an own, non-configurable accessor that reads the
 * window's Location, as Chromium's [LegacyUnforgeable] window.location: redefining or
 * deleting it throws in strict code, and assigning it navigates ([PutForwards=href]).
 * A non-configurable property can't be redefined, so a later call on the same global
 * points the existing accessor at its window instead.
 */
export function installUnforgeableLocation(
  global: object,
  window: { location: { href: string } }
): void {
  const existing = unforgeableLocationState(global);
  if (existing) {
    existing.window = window;
    return;
  }
  const state: UnforgeableLocationState = { window };
  Object.defineProperty(global, unforgeableLocationKey, { configurable: true, value: state });
  Object.defineProperty(global, "location", {
    enumerable: true,
    configurable: false,
    get: () => state.window?.location,
    set(value: unknown) {
      if (state.window) {
        state.window.location.href = value as string;
      }
    }
  });
}

/** Detaches the accessor from its window; the global keeps it, reading undefined. */
export function releaseUnforgeableLocation(global: object): void {
  const state = unforgeableLocationState(global);
  if (state) {
    state.window = null;
  }
}

// Own only: a global made with Object.create(globalThis) inherits the realm global's state.
function unforgeableLocationState(global: object): UnforgeableLocationState | undefined {
  return Object.getOwnPropertyDescriptor(global, unforgeableLocationKey)?.value as
    | UnforgeableLocationState
    | undefined;
}
