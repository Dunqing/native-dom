// The package's exports. The DOM core (dom/, window/, html/html-element.ts) loads before the
// element modules below, which extend its classes as they load. Modules import a base class
// they extend from its module, and every other DOM class from this file, using it only
// inside functions, so a base class always loads before its subclasses
// (docs/design/architecture.md, "Where code lives").
export { Attr, NamedNodeMap } from "./attribute-nodes.js";
export { DOMStringMap, DOMTokenList } from "./attributes.js";
export { HTMLCollection, NativeNodeList, RadioNodeList } from "./collections.js";
export { CSS } from "./css/css-namespace.js";
export {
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
} from "./css/cssom.js";
export {
  CSSKeywordValue,
  CSSStyleValue,
  CSSUnitValue,
  StylePropertyMap,
  StylePropertyMapReadOnly
} from "./css/typed-om.js";
export { CSSStyleDeclaration } from "./css/style-declaration.js";
export {
  type CustomElementConstructor,
  type CustomElementDefinition,
  CustomElementRegistry
} from "./custom-elements.js";
export { DOMImplementation, DOMParser, XMLSerializer } from "./document-io.js";
export { DOMException } from "./errors.js";
export { CustomStateSet, ElementInternals } from "./element-internals.js";
export { FormData, type FormDataEntryValue } from "./platform/form-data.js";
export { FileReader } from "./platform/file-reader.js";
export {
  type AddEventListenerOptions,
  type AnimationEventInit,
  type BeforeInputEventInit,
  type BeforeUnloadEventInit,
  type BlobEventInit,
  type ClipboardEventInit,
  type CloseEventInit,
  type CompositionEventInit,
  type CustomEventInit,
  type DragEventInit,
  ErrorEvent,
  type ErrorEventInit,
  Event,
  type EventInit,
  type EventListenerCallback,
  type EventListenerOptions,
  type EventModifierInit,
  EventTarget,
  type FocusEventInit,
  type HashChangeEventInit,
  type InputEventInit,
  type KeyboardEventInit,
  type MessageEventInit,
  type MouseEventInit,
  type MutationEventInit,
  type PageTransitionEventInit,
  type PointerEventInit,
  type PopStateEventInit,
  type ProgressEventInit,
  PromiseRejectionEvent,
  type PromiseRejectionEventInit,
  type StorageEventInit,
  type SubmitEventInit,
  type TextEventInit,
  type TimeEventInit,
  type TouchEventInit,
  type TouchInit,
  type TrackEventInit,
  type TransitionEventInit,
  type UIEventInit,
  type WebGLContextEventInit,
  type WheelEventInit
} from "./events/event.js";
export {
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
} from "./events/event-types.js";
export {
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
} from "./events/ui-events.js";
export { MediaQueryList, MediaQueryListEvent } from "./events/media-query-list.js";
export { VisualViewport } from "./layout/visual-viewport.js";
export {
  Animation,
  AnimationEffect,
  AnimationPlaybackEvent,
  AnimationTimeline,
  CSSAnimation,
  CSSTransition,
  DocumentTimeline,
  KeyframeEffect
} from "./animations/animations.js";
export {
  DOMPoint,
  type DOMPointInit,
  DOMPointReadOnly,
  DOMQuad,
  type DOMQuadInit,
  DOMRect,
  type DOMRectInit,
  DOMRectList,
  DOMRectReadOnly,
  ValidityState
} from "./layout/geometry.js";
export { DOMMatrix, type DOMMatrixInit, DOMMatrixReadOnly } from "./layout/dom-matrix.js";
export { Blob, File } from "./platform/file.js";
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
} from "./layout/observers.js";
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
} from "./platform/platform.js";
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
} from "./platform/xml-http-request.js";
export {
  SVGAngle,
  SVGAnimatedAngle,
  SVGAnimatedRect,
  SVGPoint,
  SVGPointList,
  SVGRect,
  SVGUnitTypes
} from "./svg/coordinates.js";
export {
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
} from "./svg/values.js";
export {
  SVGAnimatedPreserveAspectRatio,
  SVGAnimatedTransformList,
  SVGMatrix,
  SVGPreserveAspectRatio,
  SVGPreserveAspectRatioAlignEnum,
  SVGPreserveAspectRatioMeetOrSliceEnum,
  SVGTransform,
  SVGTransformList
} from "./svg/transforms.js";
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
  Path2D,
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
