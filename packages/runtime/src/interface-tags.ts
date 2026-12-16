// Gives each interface a window exposes a Symbol.toStringTag naming it, as Web
// IDL does, so Object.prototype.toString reports "[object TreeWalker]" rather
// than "[object Object]". A prototype is tagged only when its current tag is
// wrong, so dynamic tags, such as EventTarget's (the nearest interface's name) or an
// element's local name, keep working for subclasses.
//
// Most interfaces are module-level classes shared by every window, so the
// first window tags them, from the lists below: finding them on the window
// (reading its ~430 interface names and each prototype's current tag) took
// about 2 ms per test file. interface-tags.test.ts checks the lists against the
// window and prints them when they no longer match. A few interfaces are made
// per window (DOMParser, DocumentFragment, FileReader, XMLHttpRequest, ...):
// every window checks those.
import { EventTarget, noteExposedInterface } from "./events/event.js";
import { realmSharedValue } from "./realm-shared.js";

/** The interfaces whose prototypes the first window gives a tag. */
export const taggedInterfaceNames: readonly string[] = [
  "CSSConditionRule",
  "CSSContainerRule",
  "CSSFontFaceRule",
  "CSSGroupingRule",
  "CSSImportRule",
  "CSSKeyframeRule",
  "CSSKeyframesRule",
  "CSSKeywordValue",
  "CSSLayerBlockRule",
  "CSSLayerStatementRule",
  "CSSMediaRule",
  "CSSNamespaceRule",
  "CSSNestedDeclarations",
  "CSSPropertyRule",
  "CSSRule",
  "CSSScopeRule",
  "CSSStartingStyleRule",
  "CSSStyleDeclaration",
  "CSSStyleRule",
  "CSSStyleSheet",
  "CSSStyleValue",
  "CSSSupportsRule",
  "CSSUnitValue",
  "CanvasGradient",
  "CanvasPattern",
  "CanvasRenderingContext2D",
  "CaretPosition",
  "Clipboard",
  "ClipboardItem",
  "CustomElementRegistry",
  "CustomStateSet",
  "DOMMatrix",
  "DOMMatrixReadOnly",
  "DOMParser",
  "DOMPoint",
  "DOMPointReadOnly",
  "DOMQuad",
  "DOMRect",
  "DOMRectList",
  "DOMRectReadOnly",
  "DOMStringList",
  "DOMTokenList",
  "DataTransfer",
  "DataTransferItem",
  "DataTransferItemList",
  "ElementInternals",
  "FileList",
  "FormData",
  "HTMLAudioElement",
  "HTMLBRElement",
  "HTMLBaseElement",
  "HTMLBodyElement",
  "HTMLButtonElement",
  "HTMLCanvasElement",
  "HTMLDListElement",
  "HTMLDataElement",
  "HTMLDataListElement",
  "HTMLDirectoryElement",
  "HTMLDivElement",
  "HTMLEmbedElement",
  "HTMLFieldSetElement",
  "HTMLFontElement",
  "HTMLFormElement",
  "HTMLFrameElement",
  "HTMLFrameSetElement",
  "HTMLHRElement",
  "HTMLHeadElement",
  "HTMLHeadingElement",
  "HTMLHtmlElement",
  "HTMLIFrameElement",
  "HTMLImageElement",
  "HTMLInputElement",
  "HTMLLIElement",
  "HTMLLabelElement",
  "HTMLLegendElement",
  "HTMLLinkElement",
  "HTMLMapElement",
  "HTMLMarqueeElement",
  "HTMLMediaElement",
  "HTMLMenuElement",
  "HTMLMetaElement",
  "HTMLMeterElement",
  "HTMLModElement",
  "HTMLOListElement",
  "HTMLObjectElement",
  "HTMLOptGroupElement",
  "HTMLOptionElement",
  "HTMLOutputElement",
  "HTMLParagraphElement",
  "HTMLParamElement",
  "HTMLPictureElement",
  "HTMLPreElement",
  "HTMLProgressElement",
  "HTMLQuoteElement",
  "HTMLScriptElement",
  "HTMLSelectElement",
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
  "HTMLTemplateElement",
  "HTMLTextAreaElement",
  "HTMLTimeElement",
  "HTMLTitleElement",
  "HTMLTrackElement",
  "HTMLUListElement",
  "HTMLUnknownElement",
  "HTMLVideoElement",
  "History",
  "ImageBitmap",
  "ImageData",
  "IntersectionObserver",
  "IntersectionObserverEntry",
  "Location",
  "MediaList",
  "MimeType",
  "MimeTypeArray",
  "MutationObserver",
  "MutationRecord",
  "Navigator",
  "NodeIterator",
  "OffscreenCanvas",
  "Path2D",
  "PerformanceObserverEntryList",
  "Permissions",
  "Plugin",
  "PluginArray",
  "PromiseRejectionEvent",
  "Range",
  "ResizeObserver",
  "ResizeObserverEntry",
  "ResizeObserverSize",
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
  "SVGLength",
  "SVGLengthList",
  "SVGMatrix",
  "SVGNumber",
  "SVGNumberList",
  "SVGPoint",
  "SVGPointList",
  "SVGPreserveAspectRatio",
  "SVGRect",
  "SVGStringList",
  "SVGTransform",
  "SVGTransformList",
  "SVGUnitTypes",
  "Selection",
  "StaticRange",
  "Storage",
  "StylePropertyMap",
  "StylePropertyMapReadOnly",
  "StyleSheet",
  "TextMetrics",
  "TextTrackCueList",
  "Touch",
  "TreeWalker",
  "ValidityState",
  "XMLSerializer"
];

/** The EventTarget interfaces the first window exposes, for EventTarget's tag. */
export const exposedEventTargetNames: readonly string[] = [
  "Animation",
  "Attr",
  "CDATASection",
  "CSSAnimation",
  "CSSTransition",
  "CanvasCaptureMediaStreamTrack",
  "CharacterData",
  "Comment",
  "Document",
  "DocumentFragment",
  "DocumentType",
  "Element",
  "FileReader",
  "HTMLAnchorElement",
  "HTMLAreaElement",
  "HTMLAudioElement",
  "HTMLBRElement",
  "HTMLBaseElement",
  "HTMLBodyElement",
  "HTMLButtonElement",
  "HTMLCanvasElement",
  "HTMLDListElement",
  "HTMLDataElement",
  "HTMLDataListElement",
  "HTMLDetailsElement",
  "HTMLDialogElement",
  "HTMLDirectoryElement",
  "HTMLDivElement",
  "HTMLElement",
  "HTMLEmbedElement",
  "HTMLFieldSetElement",
  "HTMLFontElement",
  "HTMLFormElement",
  "HTMLFrameElement",
  "HTMLFrameSetElement",
  "HTMLHRElement",
  "HTMLHeadElement",
  "HTMLHeadingElement",
  "HTMLHtmlElement",
  "HTMLIFrameElement",
  "HTMLImageElement",
  "HTMLInputElement",
  "HTMLLIElement",
  "HTMLLabelElement",
  "HTMLLegendElement",
  "HTMLLinkElement",
  "HTMLMapElement",
  "HTMLMarqueeElement",
  "HTMLMediaElement",
  "HTMLMenuElement",
  "HTMLMetaElement",
  "HTMLMeterElement",
  "HTMLModElement",
  "HTMLOListElement",
  "HTMLObjectElement",
  "HTMLOptGroupElement",
  "HTMLOptionElement",
  "HTMLOutputElement",
  "HTMLParagraphElement",
  "HTMLParamElement",
  "HTMLPictureElement",
  "HTMLPreElement",
  "HTMLProgressElement",
  "HTMLQuoteElement",
  "HTMLScriptElement",
  "HTMLSelectElement",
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
  "HTMLTemplateElement",
  "HTMLTextAreaElement",
  "HTMLTimeElement",
  "HTMLTitleElement",
  "HTMLTrackElement",
  "HTMLUListElement",
  "HTMLUnknownElement",
  "HTMLVideoElement",
  "MathMLElement",
  "MediaQueryList",
  "MediaStream",
  "MediaStreamTrack",
  "Node",
  "PermissionStatus",
  "ProcessingInstruction",
  "RemotePlayback",
  "SVGAElement",
  "SVGAnimateElement",
  "SVGAnimateMotionElement",
  "SVGAnimateTransformElement",
  "SVGAnimationElement",
  "SVGCircleElement",
  "SVGClipPathElement",
  "SVGComponentTransferFunctionElement",
  "SVGDefsElement",
  "SVGDescElement",
  "SVGElement",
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
  "SVGMPathElement",
  "SVGMarkerElement",
  "SVGMaskElement",
  "SVGMetadataElement",
  "SVGPathElement",
  "SVGPatternElement",
  "SVGPolygonElement",
  "SVGPolylineElement",
  "SVGRadialGradientElement",
  "SVGRectElement",
  "SVGSVGElement",
  "SVGScriptElement",
  "SVGSetElement",
  "SVGStopElement",
  "SVGStyleElement",
  "SVGSwitchElement",
  "SVGSymbolElement",
  "SVGTSpanElement",
  "SVGTextContentElement",
  "SVGTextElement",
  "SVGTextPathElement",
  "SVGTextPositioningElement",
  "SVGTitleElement",
  "SVGUseElement",
  "SVGViewElement",
  "Screen",
  "ScreenDetailed",
  "ScreenDetails",
  "ScreenOrientation",
  "ShadowRoot",
  "Text",
  "TextTrack",
  "TextTrackCue",
  "TextTrackList",
  "VTTCue",
  "VisualViewport",
  "Window",
  "XMLHttpRequest",
  "XMLHttpRequestEventTarget",
  "XMLHttpRequestUpload"
];

/** The interfaces each window makes its own (and legacy factories, which aren't tagged). */
export const perWindowInterfaceNames: readonly string[] = [
  "Audio",
  "DOMParser",
  "DocumentFragment",
  "FileReader",
  "Image",
  "Option",
  "XMLHttpRequest"
];

let firstWindowTagged = false;

export function installInterfaceTags(window: object): void {
  const own = window as Record<string, unknown>;
  if (firstWindowTagged) {
    for (const name of perWindowInterfaceNames) {
      tagInterface(name, own[name]);
    }
    return;
  }
  firstWindowTagged = true;
  for (const name of exposedEventTargetNames) {
    noteExposedInterface(name);
  }
  // A realm's first window has the same classes under the same names as the first window of
  // the worker's first realm (the same runtime script, before any test code), so it tags the
  // names that one checked. Checking all 175 again took 0.39 ms of each realm's setup (t778,
  // Node 22.23.5, 50 µs CPU profile of setupVM).
  const names = realmSharedValue("taggedInterfaceNames", () =>
    // Only the runtime's own class: never a host class a window might take instead.
    taggedInterfaceNames.filter((name) => isInterfaceClass(name, own[name]))
  );
  for (const name of names) {
    const value = own[name];
    if (typeof value === "function") {
      Object.defineProperty((value as { prototype: object }).prototype, Symbol.toStringTag, {
        configurable: true,
        value: name
      });
    }
  }
}

// Whether `value` is the class of the interface `name`. Legacy factories (Image, Audio,
// Option) share another interface's prototype; aliases (GamepadEvent = Event) name
// another class.
function isInterfaceClass(
  name: string,
  value: unknown
): value is { name: string; prototype: object } {
  if (typeof value !== "function") {
    return false;
  }
  const prototype = (value as { prototype?: unknown }).prototype;
  return (
    typeof prototype === "object" &&
    prototype !== null &&
    (prototype as { constructor?: unknown }).constructor === value &&
    sameInterfaceName(value as { name: string }, name)
  );
}

function tagInterface(name: string, value: unknown): void {
  if (!isInterfaceClass(name, value)) {
    return;
  }
  const prototype = value.prototype;
  if (prototype instanceof EventTarget) {
    noteExposedInterface(name);
  }
  let current: string | undefined;
  try {
    current = Object.prototype.toString.call(prototype);
  } catch {
    // A tag getter that needs an instance.
  }
  if (current !== `[object ${name}]`) {
    Object.defineProperty(prototype, Symbol.toStringTag, { configurable: true, value: name });
  }
}

// Per-window classes carry a "Window" prefix, such as WindowDocumentFragment.
function sameInterfaceName(constructor: { name: string }, name: string): boolean {
  return constructor.name === name || constructor.name === `Window${name}`;
}
