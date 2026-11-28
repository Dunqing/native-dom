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
  MediaList,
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
} from "@native-dom/runtime";

const installedGlobals = new Map<string, { exists: boolean; value: unknown }>();

const additionalWindowGlobalNames = [
  "Audio",
  "AudioProcessingEvent",
  "BroadcastChannel",
  "CanvasCaptureMediaStreamTrack",
  "DOMPoint",
  "DOMPointReadOnly",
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
  "MediaList",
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
   * Lay documents out with the native layout engine (a binding built with the `layout`
   * feature): real geometry, hit testing and scrolling. Off by default.
   */
  layout?: boolean;
}

export function register(options: RegisterOptions = {}): Window {
  // A doctype keeps the test document in standards mode, as app pages are
  // (docs/design/defaults.md).
  const window = new Window({
    html: "<!DOCTYPE html>",
    url: "http://localhost:3000",
    layout: options.layout === true
  });
  installGlobal("window", window);
  installGlobal("GLOBAL", window.GLOBAL);
  installGlobal("root", window.root);
  installGlobal("document", window.document);
  installGlobal("Node", Node);
  installGlobal("CharacterData", CharacterData);
  installGlobal("Element", Element);
  installGlobal("Attr", Attr);
  installGlobal("DocumentType", DocumentType);
  installGlobal("Event", Event);
  installGlobal("EventTarget", EventTarget);
  installGlobal("AnimationEvent", AnimationEvent);
  installGlobal("BeforeUnloadEvent", BeforeUnloadEvent);
  installGlobal("BlobEvent", BlobEvent);
  installGlobal("Clipboard", Clipboard);
  installGlobal("ClipboardEvent", ClipboardEvent);
  installGlobal("ClipboardItem", ClipboardItem);
  installGlobal("CloseEvent", CloseEvent);
  installGlobal("CompositionEvent", CompositionEvent);
  installGlobal("CustomElementRegistry", CustomElementRegistry);
  installGlobal("CustomStateSet", CustomStateSet);
  installGlobal("CustomEvent", CustomEvent);
  installGlobal("CanvasGradient", CanvasGradient);
  installGlobal("CanvasPattern", CanvasPattern);
  installGlobal("CanvasRenderingContext2D", CanvasRenderingContext2D);
  installGlobal("DataTransfer", DataTransfer);
  installGlobal("DataTransferItem", DataTransferItem);
  installGlobal("DataTransferItemList", DataTransferItemList);
  installGlobal("FileReader", window.FileReader);
  installGlobal("FileList", FileList);
  installGlobal("UIEvent", UIEvent);
  installGlobal("WheelEvent", WheelEvent);
  installGlobal("DragEvent", DragEvent);
  installGlobal("KeyboardEvent", KeyboardEvent);
  installGlobal("InputEvent", InputEvent);
  installGlobal("ImageData", ImageData);
  installGlobal("BeforeInputEvent", BeforeInputEvent);
  installGlobal("MutationEvent", MutationEvent);
  installGlobal("FocusEvent", FocusEvent);
  installGlobal("SubmitEvent", SubmitEvent);
  installGlobal("ErrorEvent", ErrorEvent);
  installGlobal("HashChangeEvent", HashChangeEvent);
  installGlobal("MessageEvent", MessageEvent);
  installGlobal("PointerEvent", PointerEvent);
  installGlobal("PopStateEvent", PopStateEvent);
  installGlobal("ProgressEvent", ProgressEvent);
  installGlobal("PageTransitionEvent", PageTransitionEvent);
  installGlobal("StorageEvent", StorageEvent);
  installGlobal("TextMetrics", TextMetrics);
  installGlobal("TextEvent", TextEvent);
  installGlobal("TimeEvent", TimeEvent);
  installGlobal("Touch", Touch);
  installGlobal("TouchEvent", TouchEvent);
  installGlobal("TrackEvent", TrackEvent);
  installGlobal("TransitionEvent", TransitionEvent);
  installGlobal("WebGLContextEvent", WebGLContextEvent);
  installGlobal("ResizeObserver", ResizeObserver);
  installGlobal("ResizeObserverEntry", ResizeObserverEntry);
  installGlobal("ResizeObserverSize", ResizeObserverSize);
  installGlobal("IntersectionObserver", IntersectionObserver);
  installGlobal("IntersectionObserverEntry", IntersectionObserverEntry);
  installGlobal("Selection", Selection);
  installGlobal("ShadowRoot", ShadowRoot);
  installGlobal("DOMException", DOMException);
  installGlobal("DOMMatrix", DOMMatrix);
  installGlobal("DOMMatrixReadOnly", DOMMatrixReadOnly);
  installGlobal("DOMRect", DOMRect);
  installGlobal("DOMRectList", DOMRectList);
  installGlobal("DOMRectReadOnly", DOMRectReadOnly);
  installGlobal("MutationObserver", MutationObserver);
  installGlobal("MutationRecord", MutationRecord);
  installGlobal("DOMTokenList", DOMTokenList);
  installGlobal("CSS", CSS);
  installGlobal("CSSConditionRule", CSSConditionRule);
  installGlobal("CSSContainerRule", CSSContainerRule);
  installGlobal("CSSFontFaceRule", CSSFontFaceRule);
  installGlobal("CSSGroupingRule", CSSGroupingRule);
  installGlobal("CSSKeyframeRule", CSSKeyframeRule);
  installGlobal("CSSKeyframesRule", CSSKeyframesRule);
  installGlobal("CSSKeywordValue", CSSKeywordValue);
  installGlobal("CSSMediaRule", CSSMediaRule);
  installGlobal("CSSRule", CSSRule);
  installGlobal("CSSStyleDeclaration", CSSStyleDeclaration);
  installGlobal("CSSStyleRule", CSSStyleRule);
  installGlobal("CSSStyleSheet", CSSStyleSheet);
  installGlobal("CSSStyleValue", CSSStyleValue);
  installGlobal("CSSSupportsRule", CSSSupportsRule);
  installGlobal("CSSUnitValue", CSSUnitValue);
  installGlobal("CSSScopeRule", CSSScopeRule);
  installGlobal("MediaList", MediaList);
  installGlobal("StylePropertyMap", StylePropertyMap);
  installGlobal("StylePropertyMapReadOnly", StylePropertyMapReadOnly);
  installGlobal("ElementInternals", ElementInternals);
  installGlobal("getComputedStyle", window.getComputedStyle.bind(window));
  installGlobal("getSelection", window.getSelection.bind(window));
  installGlobal("matchMedia", window.matchMedia.bind(window));
  installGlobal("setTimeout", window.setTimeout.bind(window));
  installGlobal("clearTimeout", window.clearTimeout.bind(window));
  installGlobal("setInterval", window.setInterval.bind(window));
  installGlobal("clearInterval", window.clearInterval.bind(window));
  installGlobal("queueMicrotask", window.queueMicrotask.bind(window));
  installGlobal("requestAnimationFrame", window.requestAnimationFrame.bind(window));
  installGlobal("cancelAnimationFrame", window.cancelAnimationFrame.bind(window));
  installGlobal("requestIdleCallback", window.requestIdleCallback.bind(window));
  installGlobal("cancelIdleCallback", window.cancelIdleCallback.bind(window));
  installGlobal("IdleDeadline", window.IdleDeadline);
  installGlobal("visualViewport", window.visualViewport);
  installGlobal("VisualViewport", window.VisualViewport);
  installGlobal("CDATASection", window.CDATASection);
  installGlobal("Animation", window.Animation);
  installGlobal("AnimationEffect", window.AnimationEffect);
  installGlobal("AnimationPlaybackEvent", window.AnimationPlaybackEvent);
  installGlobal("AnimationTimeline", window.AnimationTimeline);
  installGlobal("DocumentTimeline", window.DocumentTimeline);
  installGlobal("KeyframeEffect", window.KeyframeEffect);
  installGlobal("self", window.self);
  installGlobal("location", window.location);
  installGlobal("history", window.history);
  installGlobal("navigator", window.navigator);
  installGlobal("screen", window.screen);
  installGlobal("localStorage", window.localStorage);
  installGlobal("sessionStorage", window.sessionStorage);
  installGlobal("innerWidth", window.innerWidth);
  installGlobal("innerHeight", window.innerHeight);
  installGlobal("outerWidth", window.outerWidth);
  installGlobal("outerHeight", window.outerHeight);
  installGlobal("devicePixelRatio", window.devicePixelRatio);
  installGlobal("FormData", FormData);
  installGlobal("Storage", Storage);
  installGlobal("Location", Location);
  installGlobal("History", History);
  installGlobal("Navigator", Navigator);
  installGlobal("Screen", Screen);
  installGlobal("ScreenDetailed", ScreenDetailed);
  installGlobal("ScreenDetails", ScreenDetails);
  installGlobal("ScreenOrientation", ScreenOrientation);
  installGlobal("Permissions", Permissions);
  installGlobal("PermissionStatus", PermissionStatus);
  installGlobal("Plugin", Plugin);
  installGlobal("PluginArray", PluginArray);
  installGlobal("MimeType", MimeType);
  installGlobal("MimeTypeArray", MimeTypeArray);
  installGlobal("MediaQueryList", MediaQueryList);
  installGlobal("MediaQueryListEvent", MediaQueryListEvent);
  installGlobal("NamedNodeMap", NamedNodeMap);
  installGlobal("NodeFilter", NodeFilter);
  installGlobal("NodeIterator", NodeIterator);
  installGlobal("Range", Range);
  installGlobal("StaticRange", StaticRange);
  installGlobal("TreeWalker", TreeWalker);
  installGlobal("ValidityState", ValidityState);
  installGlobal("HTMLElement", HTMLElement);
  installGlobal("HTMLHtmlElement", HTMLHtmlElement);
  installGlobal("HTMLBodyElement", HTMLBodyElement);
  installGlobal("SVGElement", SVGElement);
  installGlobal("SVGSVGElement", SVGSVGElement);
  installGlobal("SVGPathElement", SVGPathElement);
  installGlobal("MathMLElement", MathMLElement);
  installGlobal("HTMLCollection", window.HTMLCollection);
  installGlobal("NodeList", window.NodeList);
  installGlobal("RadioNodeList", RadioNodeList);
  installGlobal("DocumentFragment", window.DocumentFragment);
  installGlobal("HTMLButtonElement", HTMLButtonElement);
  installGlobal("HTMLCanvasElement", HTMLCanvasElement);
  installGlobal("HTMLFormElement", HTMLFormElement);
  installGlobal("HTMLIFrameElement", window.HTMLIFrameElement);
  installGlobal("HTMLInputElement", HTMLInputElement);
  installGlobal("HTMLOptionElement", HTMLOptionElement);
  installGlobal("HTMLSelectElement", HTMLSelectElement);
  installGlobal("HTMLTemplateElement", HTMLTemplateElement);
  installGlobal("HTMLTextAreaElement", HTMLTextAreaElement);
  installGlobal("MouseEvent", MouseEvent);
  installGlobal("Document", Document);
  installGlobal("DOMParser", window.DOMParser);
  installGlobal("Text", Text);
  installGlobal("Comment", Comment);
  const windowRecord = window as unknown as Record<string, unknown>;
  for (const name of additionalWindowGlobalNames) {
    installGlobal(name, windowRecord[name]);
  }
  installGlobal("XMLSerializer", XMLSerializer);
  return window;
}

export function unregister(): void {
  for (const name of nativeDomGlobalNames) {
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
