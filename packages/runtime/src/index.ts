// The package's exports. The DOM core (dom/, window/, html/html-element.ts) loads before the
// element modules below, which extend its classes as they load. Modules import a base class
// they extend from its module, and every other DOM class from this file, using it only
// inside functions, so a base class always loads before its subclasses
// (docs/design/code-structure.md, "Migration").
import "./load-order.js";
export { Attr, NamedNodeMap } from "./attribute-nodes.js";
export { type DOMStringMap, DOMTokenList } from "./attributes.js";
export { HTMLCollection, NativeNodeList, RadioNodeList } from "./collections.js";
export {
  CSS,
  CSSConditionRule,
  CSSContainerRule,
  CSSFontFaceRule,
  CSSGroupingRule,
  CSSImportRule,
  CSSKeyframeRule,
  CSSKeyframesRule,
  CSSKeywordValue,
  CSSLayerBlockRule,
  CSSLayerStatementRule,
  CSSMediaRule,
  CSSRule,
  CSSScopeRule,
  CSSStyleDeclaration,
  CSSStyleRule,
  CSSStyleSheet,
  CSSStyleValue,
  CSSSupportsRule,
  CSSUnitValue,
  MediaList,
  StylePropertyMap,
  StylePropertyMapReadOnly
} from "./css.js";
export {
  type CustomElementConstructor,
  type CustomElementDefinition,
  CustomElementRegistry
} from "./custom-elements.js";
export { DOMImplementation, DOMParser, XMLSerializer } from "./document-io.js";
export { DOMException } from "./errors.js";
export { CustomStateSet, ElementInternals } from "./element-internals.js";
export { FormData, type FormDataEntryValue } from "./form-data.js";
export { FileReader } from "./file-reader.js";
export {
  type AddEventListenerOptions,
  AnimationEvent,
  type AnimationEventInit,
  BeforeInputEvent,
  type BeforeInputEventInit,
  BeforeUnloadEvent,
  type BeforeUnloadEventInit,
  BlobEvent,
  type BlobEventInit,
  ClipboardEvent,
  type ClipboardEventInit,
  CloseEvent,
  type CloseEventInit,
  CompositionEvent,
  type CompositionEventInit,
  CustomEvent,
  type CustomEventInit,
  DragEvent,
  type DragEventInit,
  ErrorEvent,
  type ErrorEventInit,
  Event,
  type EventInit,
  type EventListenerCallback,
  type EventListenerOptions,
  type EventModifierInit,
  EventTarget,
  FocusEvent,
  type FocusEventInit,
  FormDataEvent,
  HashChangeEvent,
  type HashChangeEventInit,
  InputEvent,
  type InputEventInit,
  KeyboardEvent,
  type KeyboardEventInit,
  MediaQueryList,
  MediaQueryListEvent,
  MessageEvent,
  type MessageEventInit,
  MouseEvent,
  type MouseEventInit,
  MutationEvent,
  type MutationEventInit,
  PageTransitionEvent,
  type PageTransitionEventInit,
  PointerEvent,
  type PointerEventInit,
  PopStateEvent,
  type PopStateEventInit,
  ProgressEvent,
  type ProgressEventInit,
  PromiseRejectionEvent,
  type PromiseRejectionEventInit,
  StorageEvent,
  type StorageEventInit,
  SubmitEvent,
  type SubmitEventInit,
  TextEvent,
  type TextEventInit,
  TimeEvent,
  type TimeEventInit,
  Touch,
  TouchEvent,
  type TouchEventInit,
  type TouchInit,
  TrackEvent,
  type TrackEventInit,
  TransitionEvent,
  type TransitionEventInit,
  UIEvent,
  type UIEventInit,
  WebGLContextEvent,
  type WebGLContextEventInit,
  WheelEvent,
  type WheelEventInit
} from "./events.js";
export { VisualViewport } from "./visual-viewport.js";
export {
  Animation,
  AnimationEffect,
  AnimationPlaybackEvent,
  AnimationTimeline,
  CSSAnimation,
  CSSTransition,
  DocumentTimeline,
  KeyframeEffect
} from "./animations.js";
export {
  DOMPoint,
  type DOMPointInit,
  DOMPointReadOnly,
  DOMRect,
  type DOMRectInit,
  DOMRectList,
  DOMRectReadOnly,
  ValidityState
} from "./geometry.js";
export { DOMMatrix, type DOMMatrixInit, DOMMatrixReadOnly } from "./dom-matrix.js";
export { Blob, File } from "./file.js";
export { History } from "./history.js";
export {
  CommandEvent,
  type CommandEventInit,
  ToggleEvent,
  type ToggleEventInit
} from "./top-layer.js";
export { RemotePlayback, TimeRanges } from "./media-primitives.js";
export {
  MutationObserver,
  type MutationObserverInit,
  MutationRecord,
  type MutationRecordType
} from "./mutation.js";
export {
  IntersectionObserver,
  type IntersectionObserverCallback,
  IntersectionObserverEntry,
  type IntersectionObserverInit,
  ResizeObserver,
  type ResizeObserverCallback,
  ResizeObserverEntry,
  ResizeObserverSize
} from "./observers.js";
export { Range, Selection, StaticRange } from "./range.js";
export {
  Clipboard,
  ClipboardItem,
  DataTransfer,
  DataTransferItem,
  DataTransferItemList,
  FileList,
  Location,
  MimeType,
  MimeTypeArray,
  Navigator,
  PermissionNameEnum,
  Permissions,
  PermissionStatus,
  Plugin,
  PluginArray,
  Screen,
  ScreenDetailed,
  ScreenDetails,
  ScreenOrientation,
  Storage,
  URL
} from "./platform.js";
export { NodeFilter, type NodeFilterCallback, NodeIterator, TreeWalker } from "./traversal.js";
export {
  VirtualConsole,
  VirtualConsoleLogLevelEnum,
  VirtualConsoleLogTypeEnum,
  VirtualConsolePrinter
} from "./virtual-console.js";
export type { HappyDOMDetachedWindowAPI, WindowOptions } from "./window-options.js";
export {
  XMLHttpRequest,
  XMLHttpRequestEventTarget,
  XMLHttpRequestUpload
} from "./xml-http-request.js";
export {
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
  SVGLengthList,
  SVGMatrix,
  SVGNumber,
  SVGNumberList,
  SVGPoint,
  SVGPointList,
  SVGPreserveAspectRatio,
  SVGPreserveAspectRatioAlignEnum,
  SVGPreserveAspectRatioMeetOrSliceEnum,
  SVGRect,
  SVGStringList,
  SVGTransform,
  SVGTransformList,
  SVGUnitTypes
} from "./svg.js";
export { IdleDeadline } from "./window/window-support.js";
export { Window } from "./window/window.js";
export { Node } from "./dom/node.js";
export { Document, HTMLDocument, XMLDocument } from "./dom/document.js";
export { Element, type ScrollIntoViewOptions } from "./dom/element.js";
export { HTMLElement } from "./html/html-element.js";
export {
  CDATASection,
  CharacterData,
  Comment,
  ProcessingInstruction,
  Text
} from "./dom/character-data.js";
export { DocumentType } from "./dom/document-type.js";
export { DocumentFragment } from "./dom/document-fragment.js";
export { ShadowRoot, type ShadowRootInit } from "./dom/shadow-root.js";
export {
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
  SVGViewElement
} from "./svg/elements.js";
export { MathMLElement } from "./mathml/elements.js";
export {
  HTMLBaseElement,
  HTMLHeadElement,
  HTMLHtmlElement,
  HTMLLinkElement,
  HTMLMetaElement,
  HTMLStyleElement,
  HTMLTitleElement
} from "./html/document-metadata.js";
export { HTMLBodyElement, HTMLHeadingElement, HTMLUnknownElement } from "./html/sections.js";
export {
  HTMLDivElement,
  HTMLDListElement,
  HTMLHRElement,
  HTMLLIElement,
  HTMLMenuElement,
  HTMLOListElement,
  HTMLParagraphElement,
  HTMLPreElement,
  HTMLUListElement
} from "./html/grouping.js";
export {
  HTMLAnchorElement,
  HTMLBRElement,
  HTMLDataElement,
  HTMLModElement,
  HTMLQuoteElement,
  HTMLSpanElement,
  HTMLTimeElement
} from "./html/text-level.js";
export {
  HTMLAreaElement,
  HTMLEmbedElement,
  HTMLIFrameElement,
  HTMLImageElement,
  HTMLMapElement,
  HTMLObjectElement,
  HTMLParamElement,
  HTMLPictureElement
} from "./html/embedded.js";
export {
  CanvasCaptureMediaStreamTrack,
  HTMLAudioElement,
  HTMLMediaElement,
  HTMLSourceElement,
  HTMLTrackElement,
  HTMLVideoElement,
  MediaStream,
  MediaStreamTrack,
  TextTrack,
  TextTrackCue,
  TextTrackCueList,
  TextTrackList,
  VTTCue
} from "./html/media.js";
export {
  CanvasGradient,
  CanvasPattern,
  CanvasRenderingContext2D,
  HTMLCanvasElement,
  ImageBitmap,
  ImageData,
  OffscreenCanvas,
  TextMetrics
} from "./html/canvas.js";
export {
  HTMLTableCaptionElement,
  HTMLTableCellElement,
  HTMLTableColElement,
  HTMLTableElement,
  HTMLTableRowElement,
  HTMLTableSectionElement
} from "./html/table.js";
export {
  HTMLButtonElement,
  HTMLDataListElement,
  HTMLFieldSetElement,
  HTMLFormElement,
  HTMLInputElement,
  HTMLLabelElement,
  HTMLLegendElement,
  HTMLMeterElement,
  HTMLOptGroupElement,
  HTMLOptionElement,
  HTMLOutputElement,
  HTMLProgressElement,
  HTMLSelectElement,
  HTMLTextAreaElement
} from "./html/forms.js";
export { HTMLDetailsElement, HTMLDialogElement } from "./html/dialog-popover.js";
export { HTMLScriptElement, HTMLSlotElement, HTMLTemplateElement } from "./html/scripting.js";
export {
  HTMLDirectoryElement,
  HTMLFontElement,
  HTMLFrameElement,
  HTMLFrameSetElement,
  HTMLMarqueeElement
} from "./html/obsolete.js";
import "./html/legacy-reflection.js";
