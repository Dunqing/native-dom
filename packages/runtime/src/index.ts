import { createRequire } from "node:module";
import type {
  NativeDocument as NativeDocumentBinding,
  WindowNamedProperties
} from "@native-dom/native-core";
import {
  LINK_FIRST_CHILD,
  LINK_LAST_CHILD,
  LINK_NEXT_SIBLING,
  LINK_PARENT,
  LINK_PREVIOUS_SIBLING,
  TreeLinks
} from "./tree-links.js";
import { WrapperGroup } from "./wrapper-groups.js";
import {
  Attr,
  NamedNodeMap,
  attrForElement,
  attrOwnerElementSymbol,
  attrValueSymbol,
  attributeNodeKey,
  detachStoredAttributeNode,
  detachStoredAttributeNodesByName,
  elementAttributeNodes,
  inferredAttributeNamespace,
  normalizeAttributeNamespace,
  noteAttributeNodesChanged,
  recordParsedAttributeNamespaces,
  setStoredAttributeNode,
  storedAttributeNode,
  storedAttributeNodesFor,
  suppressedAttributeNodeSync
} from "./attribute-nodes.js";
import { createDataset, DOMTokenList, type DOMStringMap } from "./attributes.js";
import {
  activeDocument,
  isValidXmlName,
  normalizeCharacterDataCount,
  normalizeCharacterDataOffset,
  substringCharacterData
} from "./character-data-utils.js";
import { copyCloneState } from "./clone-state.js";
import {
  HTMLCollection,
  NativeNodeList,
  RadioNodeList,
  isObjectPrototypeMethod
} from "./collections.js";
import {
  compiledSelector,
  querySelectorAllIds,
  querySelectorAllRange,
  type NodeIdRange
} from "./query-results.js";
import {
  CSS,
  CSSConditionRule,
  CSSContainerRule,
  CSSFontFaceRule,
  CSSGroupingRule,
  CSSImportRule,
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
  CSSLayerBlockRule,
  CSSLayerStatementRule,
  MediaList,
  StylePropertyMap,
  StylePropertyMapReadOnly,
  createOwnedStyleSheet,
  setImportedSheetReader,
  cssEscape,
  enableComputedDeclarations,
  isStyleRelevantAttribute,
  observeAdoptedStyleSheets,
  replaceAdoptedStyleSheets
} from "./css.js";
import {
  CustomElementRegistry,
  definitionForConstructor,
  type CustomElementConstructor,
  type CustomElementDefinition
} from "./custom-elements.js";
import {
  cancelCustomElementUpgradesInSubtree,
  constructCustomElementOrReport,
  currentCustomElementConstruction,
  upgradeCustomElementsInSubtree,
  notifyCustomElementAttributeChanged,
  notifyCustomElementConnected,
  notifyCustomElementDisconnected,
  notifyCustomElementReparented,
  runAsMove,
  queueCustomElementUpgradesInSubtree
} from "./custom-element-lifecycle.js";
import {
  customElementSubtreeMayHaveCandidates,
  markCustomElementCandidateSubtree
} from "./custom-element-candidates.js";
import { cookieKey, parseDocumentCookie, type CookieEntry } from "./cookies.js";
import { setWindowInternals } from "./window-reset.js";
import {
  createDOMParserConstructor,
  DOMImplementation,
  DOMParser,
  XMLSerializer
} from "./document-io.js";
import {
  closeUnterminatedSelector,
  normalizeSelectorInput,
  parseNonNegativeInteger,
  resolveElementUrl,
  resolveUrlAgainst,
  serializeNonNegativeNumber
} from "./dom-utils.js";
import {
  adoptNodeIntoDocument,
  adoptWrapperIdentity,
  importNodeIntoDocument
} from "./document-node-helpers.js";
import {
  installAriaElementReferenceProperties,
  type AriaElementReferenceProperty
} from "./aria-element-references.js";
import { DOMException } from "./errors.js";
import {
  elementNamespaceURISymbol,
  elementShadowRootSymbol,
  elementTagNameSymbol
} from "./element-symbols.js";
import {
  ariaPropertyNames,
  attachElementInternals,
  CustomStateSet,
  customElementValidationMessage,
  customElementValidity,
  ElementInternals
} from "./element-internals.js";
import {
  activationTargetFor,
  addFormNamedProperties,
  hasValidityState,
  isBarredFromConstraintValidation,
  isDisabledFormElement,
  isFormAssociatedElement,
  isLabelableElement,
  radioGroupElementsFor,
  setCheckedness,
  isSubmitButton,
  runActivationBehavior,
  submitForm,
  syncAssociatedFormNamedProperties,
  syncFormNamedProperties,
  type FormNamedPropertiesInsertion
} from "./forms.js";
import { FormData } from "./form-data.js";
import { createFileReaderConstructor, FileReader } from "./file-reader.js";
import {
  AnimationEvent,
  BeforeInputEvent,
  BeforeUnloadEvent,
  BlobEvent,
  ClipboardEvent,
  CloseEvent,
  CompositionEvent,
  CustomEvent,
  defineEventHandlerAttributes,
  DragEvent,
  ErrorEvent,
  Event,
  EventTarget,
  FocusEvent,
  FormDataEvent,
  HashChangeEvent,
  InputEvent,
  KeyboardEvent,
  MediaQueryList,
  MediaQueryListEvent,
  MessageEvent,
  MouseEvent,
  MutationEvent,
  PageTransitionEvent,
  PointerEvent,
  PopStateEvent,
  ProgressEvent,
  PromiseRejectionEvent,
  reportException,
  reportUncaughtErrorsToHost,
  noteReturnedPromise,
  StorageEvent,
  SubmitEvent,
  TextEvent,
  TimeEvent,
  Touch,
  TouchEvent,
  TrackEvent,
  TransitionEvent,
  UIEvent,
  WebGLContextEvent,
  WheelEvent,
  windowEvent
} from "./events.js";
import type { WheelEventInit as RuntimeWheelEventInit } from "./events.js";
import { VisualViewport } from "./visual-viewport.js";
import { svgClientRect, svgHitTest } from "./svg-geometry.js";
import {
  hasPendingScrollWork,
  isScrollAnimating,
  nativeScrolling,
  noteScrolled,
  runScrollSteps,
  flatParent,
  scrollElement,
  scrollForWheel,
  scrollIntoView,
  scrollIntoViewIfNeeded
} from "./scrolling.js";
import {
  captureAttributeMethods,
  getAttributeOf,
  hasAttributeOf,
  removeAttributeOf,
  setAttributeOf
} from "./attribute-access.js";
import {
  Animation,
  AnimationEffect,
  AnimationPlaybackEvent,
  AnimationTimeline,
  CSSAnimation,
  CSSTransition,
  DocumentTimeline,
  KeyframeEffect,
  animateElement,
  animationsOf,
  documentTimeline
} from "./animations.js";
import { asciiLowercase } from "./element-names.js";
import { SelectorMatchCache, SelectorResultCache } from "./selector-cache.js";
import {
  DOMPoint,
  DOMPointReadOnly,
  DOMRect,
  DOMRectList,
  DOMRectReadOnly,
  ValidityState,
  type DOMPointInit,
  type DOMRectInit
} from "./geometry.js";
import { DOMMatrix, DOMMatrixReadOnly, type DOMMatrixInit } from "./dom-matrix.js";
import { Blob, File } from "./file.js";
import { History } from "./history.js";
import {
  AUTOCAPITALIZE_INHERITING_ELEMENTS,
  AUTOCAPITALIZE_STATES,
  VALID_INPUT_TYPES,
  VALID_REFERRER_POLICIES
} from "./html-constants.js";
import { fragmentFromHtml } from "./html-fragment.js";
import {
  defineIDLConstants,
  defineReflectedAttributes,
  installHTMLElementIDLAttributes,
  LEGACY_REFLECTED_ATTRIBUTES,
  reflectedKeyword,
  reflectedLong,
  reflectedUnsignedLong,
  toIDLLong,
  unsignedLongAttributeValue
} from "./idl-reflection.js";
import {
  controlStateFlags,
  getHTMLElementState,
  htmlElementState,
  htmlElementToStringTag,
  setSelectorFormState,
  styloDirtyControls,
  type SelectionDirection
} from "./html-state.js";
import {
  blurElement,
  clampSelectionOffset,
  defaultTabIndexFor,
  documentActiveElement,
  focusElement,
  isAttributeBackedInputType,
  isConnectedForFocus,
  isTextSelectionElement,
  isTextSelectionInputType,
  isValidContentEditableValue,
  normalizeReflectedInteger,
  parseReflectedInteger,
  reportInvalidIframeSandboxFlags,
  blurRemovedFocus,
  blurRemovedFocusInChildren,
  blurAfterFocusAttributeChange,
  blurFocusInDisabledFieldset,
  queueFocusFixup,
  runFocusFixup,
  noteInputModality,
  noteUserKeyboardInput,
  notePointerPress,
  sequentialFocusNavigation,
  clearPendingChange,
  type UserFocusInput,
  noteSelectEvent,
  noteSelectionChange,
  updateSelectionAtomically,
  selectionKey,
  setSelectionToEnd,
  syncSelectionForCurrentValue
} from "./html-interaction.js";
import {
  canEdit,
  canRedo,
  canUndo,
  noteSelectionMoved,
  selectAll,
  userClipboard,
  userEdit,
  userHistory,
  type ClipboardCommand,
  type EditInputType
} from "./editing.js";
import {
  afterKeydown,
  closeDialog,
  dialogClosedBy,
  hidePopover,
  lightDismiss,
  noteUserActivation,
  popoverAttributeChanged,
  popoverState,
  popoverTargetElementOf,
  requestCloseDialog,
  buttonCommand,
  CommandEvent,
  commandForElementOf,
  runButtonCommand,
  runPopoverTargetActivation,
  showDialog,
  showPopover,
  ToggleEvent,
  togglePopover
} from "./top-layer.js";
import { installIndexedCollectionAccessors, toggleBooleanAttribute } from "./html-helpers.js";
import {
  inputDateToValue,
  inputNumberToValue,
  inputValueAsDate,
  inputValueAsNumber,
  sanitizeInputValue,
  stepInputValue
} from "./input-values.js";
import {
  sharedHTMLElementMember,
  sharedHTMLElementMembers
} from "./shared-html-element-members.js";
import type { NodeId } from "./node-id.js";
import {
  CAPABILITIES_SYMBOL,
  HAPPY_DOM_API,
  happyDOMApiOf,
  ID_SYMBOL,
  ILLEGAL_CONSTRUCTOR_SYMBOL,
  KIND_SYMBOL,
  LABEL_SYMBOL,
  LANGUAGE_SYMBOL,
  SETTINGS_SYMBOL,
  TRACK_SYMBOL,
  USER_INPUT_SYMBOL,
  USER_WHEEL_SYMBOL
} from "./internal-symbols.js";
import {
  assertIllegalConstructor,
  clonePlainValue,
  createAudioConstructor,
  createImageConstructor,
  createOptionConstructor,
  defaultMediaCapabilities,
  defaultMediaSettings,
  defineSymbolValue,
  isValidTrackKind,
  mediaEvent,
  mediaNumber,
  mediaTimeRange,
  mergePlainObject,
  normalizeTrackKind,
  numericProxyIndex,
  symbolString
} from "./media-helpers.js";
import { RemotePlayback, TimeRanges } from "./media-primitives.js";
import {
  deliverAttributeMutation,
  disconnectMutationObserversForDocument,
  hasMutationObservers,
  mayObserveParentlessNode,
  MutationObserver,
  MutationRecord,
  notifyMutation,
  planAttributeMutation
} from "./mutation.js";
import { installNumericElementAccessors } from "./numeric-elements.js";
import {
  IntersectionObserver,
  IntersectionObserverEntry,
  hasPendingObservationSteps,
  notifyIntersectionObservers,
  notifyResizeObservers,
  runWindowObservationSteps,
  ResizeObserver,
  ResizeObserverEntry,
  ResizeObserverSize
} from "./observers.js";
import {
  ancestorScrollOffset,
  clampScroll,
  hasNativeLayout,
  isInlineBox,
  layoutBoxOf,
  layoutClientSize,
  layoutFragmentsOf,
  layoutHitTest,
  layoutOffset,
  layoutOffsetParent,
  layoutScrollSize,
  pushScrollOffset,
  snapSize,
  usedStyleValue
} from "./layout.js";
import { Range, Selection, StaticRange } from "./range.js";
import {
  applyElementScroll,
  computedStyleFor,
  disposeDocumentRendering,
  elementDisplay,
  normalizeScrollValue,
  noteShadowRootForStyle,
  flushStyloControls,
  noteStyleMutation,
  renderedInnerText,
  runAnimationFrameSteps,
  styloCheckVisibility,
  syncStyloReducedMotion
} from "./rendering.js";
import {
  optionElementsFor,
  optionExplicitSelected,
  optionSelectedness,
  ownerSelectOf,
  selectDisplaySize,
  selectSize,
  selectedIndexOfSingleSelect,
  syncOwnerSelectAfterOptionSelected
} from "./select-options.js";
import {
  clearManualSlotAssignment,
  manualSlotForNode,
  notifyConnectedSlotChanges,
  notifySlotChanges,
  setManualSlotAssignment,
  slotChangeSnapshotForHost,
  slotChangeSnapshotForSlot,
  slotChangeSnapshotForSlottable
} from "./slots.js";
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
import { collectionFromElements, normalizeTableIndex } from "./table-helpers.js";
import {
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
  URL,
  clipboardEntries,
  navigateLocation,
  navigatorClipboard,
  setClipboardEntries
} from "./platform.js";
import {
  appendPendingElementInit,
  canDeferElementInit,
  flushPendingElementInit,
  pendingElementAttribute,
  hasPendingElementInit,
  type PendingElementInit,
  setPendingElementAttribute,
  setPendingElementTextContent
} from "./pending-element-init.js";
import {
  hasPointerCaptureForElement,
  releasePointerCaptureForElement,
  setPointerCaptureForElement
} from "./pointer-capture.js";
import { NodeFilter, NodeIterator, TreeWalker, type NodeFilterCallback } from "./traversal.js";
import { installInterfaceTags } from "./interface-tags.js";
import { windowLazyHostProperties } from "./host-globals.js";
import { documentTitleTextContent, titleTextContent } from "./title-text.js";
import { elementHrefUrl, mutateElementHrefUrl } from "./url-elements.js";
import {
  VirtualConsole,
  VirtualConsoleLogLevelEnum,
  VirtualConsoleLogTypeEnum,
  VirtualConsolePrinter
} from "./virtual-console.js";
import {
  createFetchFunction,
  createHappyDOMApi,
  createVirtualConsole,
  normalizeWindowOptions,
  type HappyDOMDetachedWindowAPI,
  type WindowOptions
} from "./window-options.js";
import {
  createXMLHttpRequestConstructor,
  XMLHttpRequest,
  XMLHttpRequestEventTarget,
  XMLHttpRequestUpload
} from "./xml-http-request.js";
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
  SVGUnitTypes,
  SVGTransformList,
  installSVGElementAccessors
} from "./svg.js";
import { createHTMLElementWrapper, createSVGElementWrapper } from "./wrapper-factory.js";
import { notifyWindowClosed, notifyWindowCreated } from "./code-cache-hook.js";

export {
  Attr,
  AnimationEvent,
  BeforeInputEvent,
  BeforeUnloadEvent,
  BlobEvent,
  ClipboardEvent,
  CompositionEvent,
  CSS,
  CSSConditionRule,
  CSSContainerRule,
  CSSFontFaceRule,
  CSSGroupingRule,
  CSSImportRule,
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
  CSSLayerBlockRule,
  CSSLayerStatementRule,
  MediaList,
  Clipboard,
  ClipboardItem,
  CloseEvent,
  CustomEvent,
  CustomElementRegistry,
  DataTransfer,
  DataTransferItem,
  DataTransferItemList,
  DOMException,
  DOMImplementation,
  DOMParser,
  DOMTokenList,
  DOMMatrix,
  DOMMatrixReadOnly,
  DOMPoint,
  DOMPointReadOnly,
  DOMRect,
  DOMRectList,
  DOMRectReadOnly,
  CustomStateSet,
  DragEvent,
  ElementInternals,
  Event,
  ErrorEvent,
  PromiseRejectionEvent,
  EventTarget,
  Blob,
  File,
  FileList,
  FocusEvent,
  FormDataEvent,
  FormData,
  HashChangeEvent,
  History,
  InputEvent,
  IntersectionObserver,
  IntersectionObserverEntry,
  KeyboardEvent,
  Location,
  MimeType,
  MimeTypeArray,
  PermissionNameEnum,
  MediaQueryList,
  MediaQueryListEvent,
  MessageEvent,
  MouseEvent,
  MutationEvent,
  MutationObserver,
  MutationRecord,
  NamedNodeMap,
  Navigator,
  HTMLCollection,
  NativeNodeList,
  NodeFilter,
  NodeIterator,
  Permissions,
  PermissionStatus,
  Plugin,
  PluginArray,
  PageTransitionEvent,
  PointerEvent,
  PopStateEvent,
  ProgressEvent,
  Range,
  RadioNodeList,
  RemotePlayback,
  ResizeObserver,
  ResizeObserverEntry,
  ResizeObserverSize,
  Screen,
  ScreenDetailed,
  ScreenDetails,
  ScreenOrientation,
  Selection,
  StaticRange,
  Storage,
  StylePropertyMap,
  StylePropertyMapReadOnly,
  StorageEvent,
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
  SVGUnitTypes,
  SVGPreserveAspectRatioAlignEnum,
  SVGPreserveAspectRatioMeetOrSliceEnum,
  SVGRect,
  SVGStringList,
  SVGTransform,
  SVGTransformList,
  SubmitEvent,
  TextEvent,
  TimeRanges,
  TimeEvent,
  Touch,
  TouchEvent,
  TrackEvent,
  TreeWalker,
  TransitionEvent,
  UIEvent,
  ValidityState,
  WebGLContextEvent,
  WheelEvent,
  URL,
  VirtualConsole,
  VirtualConsoleLogLevelEnum,
  VirtualConsoleLogTypeEnum,
  VirtualConsolePrinter,
  type CustomElementConstructor,
  type CustomElementDefinition,
  type DOMPointInit,
  type DOMMatrixInit,
  type DOMRectInit,
  type DOMStringMap,
  XMLSerializer
};

export { FileReader } from "./file-reader.js";
export { VisualViewport } from "./visual-viewport.js";
export {
  CommandEvent,
  type CommandEventInit,
  ToggleEvent,
  type ToggleEventInit
} from "./top-layer.js";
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
  XMLHttpRequest,
  XMLHttpRequestEventTarget,
  XMLHttpRequestUpload
} from "./xml-http-request.js";
export type { FormDataEntryValue } from "./form-data.js";
export type { MutationObserverInit, MutationRecordType } from "./mutation.js";
export type { NodeFilterCallback } from "./traversal.js";
export type { HappyDOMDetachedWindowAPI, WindowOptions } from "./window-options.js";
export type { PromiseRejectionEventInit } from "./events.js";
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
  ErrorEventInit,
  EventInit,
  EventListenerCallback,
  EventListenerOptions,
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
  DragEventInit,
  UIEventInit,
  WebGLContextEventInit,
  WheelEventInit
} from "./events.js";
export type {
  IntersectionObserverCallback,
  IntersectionObserverInit,
  ResizeObserverCallback
} from "./observers.js";

// getComputedStyle's declarations read computed styles and used values from here.
enableComputedDeclarations(computedStyleFor, usedStyleValue);

const require = createRequire(import.meta.url);
const nativeCore = require("@native-dom/native-core") as typeof import("@native-dom/native-core");
const nodeStream = require("node:stream") as typeof import("node:stream");
const { parseHtmlDocumentNative } = nativeCore;
nativeCore.setPatternEvaluator?.(evaluatePattern);
const hostSetTimeout = globalThis.setTimeout.bind(globalThis);
const hostClearTimeout = globalThis.clearTimeout.bind(globalThis);
const hostSetInterval = globalThis.setInterval.bind(globalThis);
const hostClearInterval = globalThis.clearInterval.bind(globalThis);
/** A host timer's integer id: Node's Timeout converts to it, browsers return it. */
function timerId(handle: unknown): number {
  return typeof handle === "number" ? handle : Number(handle);
}

// Host timers are separate from page timers. Node's bundled undici calls the global
// setTimeout and setInterval, which test environments make the window's, and calls
// unref() and refresh() on the Timeout it gets back. undici installed from npm does the
// same, and a suite can make its Agent the global dispatcher, behind the window's fetch
// too. Its timers outlive the window: a closed window skips its timers' callbacks, which
// would stop undici's process-wide timer tick for every later window, and counts them as
// pending work. With integer ids, the window's fetch also runs undici without timers
// (window-options.ts), and this gives integer-unsafe callers such as WebSocket's connect
// timeout and HTTP/2 sessions a Timeout. These are the names of the callbacks undici
// passes, each with the name of the function that schedules it (undici 6 to 8, bundled in
// Node 22 to 26 or from npm; the last four are undici 8's HTTP/2 session timers), so a
// page timer pays one Map lookup. A match is confirmed by the scheduling frame, the first
// caller outside native-dom and outside node_modules packages other than undici (a spy
// around the global): it must be in Node's bundled undici or an npm undici package, or be
// the function undici schedules that callback from, for a copy of undici elsewhere (a
// framework's vendored one). A user callback undici runs (a MockAgent reply, a body
// listener) is the scheduling frame of its own timers, which stay page timers.
const hostTimerSchedulers = new Map([
  ["onTick", "refreshTimeout"],
  ["onParserTimeout", "setTimeout"],
  ["onHttp2SendPing", "connectH2"],
  ["onNoStreamsTimeout", "setNoStreamsTimeout"],
  ["onHttp2ProbeTimeout", "probeHttp2Session"],
  ["onHttp2SessionIdleTimeout", "setHttp2IdleTimeout"]
]);
const hostTimerCallerPrefix = "node:internal/deps/undici/";
// A path (CommonJS) or file URL (ESM) inside an npm undici package, on any platform.
const npmUndiciCallerPattern = /[\\/]node_modules[\\/]undici[\\/]/;
const nodeModulesCallerPattern = /[\\/]node_modules[\\/]/;
const hostTimerStackHolder: { stack?: unknown } = {};

function isHostTimerCall(handler: unknown): boolean {
  const scheduler =
    typeof handler === "function" ? hostTimerSchedulers.get(handler.name) : undefined;
  if (scheduler === undefined) {
    return false;
  }
  const errorConstructor = Error as ErrorConstructor & {
    prepareStackTrace?: (error: Error, frames: NodeJS.CallSite[]) => unknown;
  };
  const prepare = errorConstructor.prepareStackTrace;
  const limit = Error.stackTraceLimit;
  // A few frames: wrappers (a spy) may sit between the window's method and the caller.
  Error.stackTraceLimit = 8;
  errorConstructor.prepareStackTrace = (_, frames) => {
    // The first frame is the window's method, in this file.
    const ownFile = frames[0]?.getFileName();
    for (const frame of frames) {
      const file = frame.getFileName();
      if (file === undefined || file === null || file === ownFile) {
        continue;
      }
      if (
        file.startsWith(hostTimerCallerPrefix) ||
        npmUndiciCallerPattern.test(file) ||
        frame.getFunctionName() === scheduler
      ) {
        return true;
      }
      if (!nodeModulesCallerPattern.test(file)) {
        return false;
      }
    }
    return false;
  };
  try {
    Error.captureStackTrace(hostTimerStackHolder, isHostTimerCall);
    return hostTimerStackHolder.stack === true;
  } finally {
    hostTimerStackHolder.stack = undefined;
    errorConstructor.prepareStackTrace = prepare;
    Error.stackTraceLimit = limit;
  }
}
const hostQueueMicrotask = globalThis.queueMicrotask.bind(globalThis);
const simpleElementNamePattern = /^[a-z][a-z0-9-]*$/i;
const asciiAlphaStartedNamePattern = /^[a-z][^\t\n\f\r \0/>]*$/i;
const otherElementNamePattern = /^[:_\u0080-\u{10ffff}][a-z0-9\-.:_\u0080-\u{10ffff}]*$/iu;

/**
 * Node names of valid, lowercase HTML tag names `createElement` has seen, so a repeated
 * tag skips validation and allocates no uppercase copy. Bounded, as names come from callers.
 */
const htmlNodeNames = new Map<string, string>();

/**
 * Throws the InvalidCharacterError the DOM Standard gives for a name that is not a
 * "valid attribute local name": empty, or containing ASCII whitespace, NUL, "/", "=" or ">".
 */
function validateAttributeName(name: unknown, method: string, interfaceName: string): void {
  const value = typeof name === "string" ? name : String(name);
  let valid = value.length > 0;
  for (let index = 0; valid && index < value.length; index++) {
    const code = value.charCodeAt(index);
    // Letters, digits and "-" in the common case; the rest checked one by one.
    if (code > 0x3e || (code >= 0x30 && code <= 0x39) || code === 0x2d) {
      continue;
    }
    valid = !(
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0c ||
      code === 0x0d ||
      code === 0x20 ||
      code === 0x00 ||
      code === 0x2f ||
      code === 0x3d ||
      code === 0x3e
    );
  }
  if (!valid) {
    throw new DOMException(
      `Failed to execute '${method}' on '${interfaceName}': '${value}' is not a valid attribute name.`,
      "InvalidCharacterError"
    );
  }
}

/** WebIDL's TypeError for a call with fewer than `required` arguments. */
function requireArguments(
  count: number,
  required: number,
  method: string,
  interfaceName: string
): void {
  if (count < required) {
    throw new TypeError(
      `Failed to execute '${method}' on '${interfaceName}': ${required} argument${required === 1 ? "" : "s"} required, but only ${count} present.`
    );
  }
}

/** The DOM Standard's "valid element local name". */
function isValidElementLocalName(name: string): boolean {
  return (
    simpleElementNamePattern.test(name) ||
    asciiAlphaStartedNamePattern.test(name) ||
    otherElementNamePattern.test(name)
  );
}

function hierarchyRequestError(method: string, detail: string): DOMException {
  return new DOMException(
    `Failed to execute '${method}' on 'Node': ${detail}`,
    "HierarchyRequestError"
  );
}

/**
 * The DOM Standard's "ensure pre-insertion validity" of inserting `input`
 * into `parent` before `child`, and with `replaced` set, its variant for
 * replacing `replaced`. It throws the DOMException the standard names, so
 * no mutation starts that the native tree would reject.
 */
function ensurePreInsertionValidity(
  parent: Node,
  input: NodeInput,
  child: Node | null,
  method: string,
  replaced: Node | null
): void {
  const parentType = parent.nodeType;
  if (
    parentType !== Node.DOCUMENT_NODE &&
    parentType !== Node.DOCUMENT_FRAGMENT_NODE &&
    parentType !== Node.ELEMENT_NODE
  ) {
    throw hierarchyRequestError(method, `This node type does not support this method.`);
  }
  if (typeof input === "string") {
    if (parentType === Node.DOCUMENT_NODE) {
      throw hierarchyRequestError(
        method,
        "Nodes of type '#text' may not be inserted inside nodes of type '#document'."
      );
    }
    return;
  }
  if (!(input instanceof Node)) {
    throw new TypeError(
      `Failed to execute '${method}' on 'Node': parameter 1 is not of type 'Node'.`
    );
  }
  const node = input;
  // The node must not be a host-including inclusive ancestor of the parent.
  // Only nodes that can have children can be ancestors, and only in the
  // parent's document. One native call walks up from the parent through its
  // ancestors and the shadow hosts above them, without wrapping any of them.
  if (node === parent) {
    throw hierarchyRequestError(method, "The new child element contains the parent.");
  }
  const nodeType = node.nodeType;
  if (
    nodeType === Node.ELEMENT_NODE ||
    nodeType === Node.DOCUMENT_FRAGMENT_NODE ||
    nodeType === Node.DOCUMENT_NODE
  ) {
    const document = nodeType === Node.DOCUMENT_NODE ? (node as Document) : node.ownerDocument;
    const parentDocument = parentType === Node.DOCUMENT_NODE ? parent : parent.ownerDocument;
    if (
      document !== null &&
      document === parentDocument &&
      (document._links.isHostIncludingInclusiveAncestor(node._nativeId, parent._nativeId) ??
        document._native.hostIncludingContains(node._nativeId, parent._nativeId))
    ) {
      throw hierarchyRequestError(method, "The new child element contains the parent.");
    }
  }
  if (child && child.parentNode !== parent) {
    throw new DOMException(
      `Failed to execute '${method}' on 'Node': The node before which the new node is to be inserted is not a child of this node.`,
      "NotFoundError"
    );
  }
  const type = node.nodeType;
  const isCharacterData =
    type === Node.TEXT_NODE ||
    type === Node.CDATA_SECTION_NODE ||
    type === Node.COMMENT_NODE ||
    type === Node.PROCESSING_INSTRUCTION_NODE;
  if (
    type !== Node.DOCUMENT_FRAGMENT_NODE &&
    type !== Node.DOCUMENT_TYPE_NODE &&
    type !== Node.ELEMENT_NODE &&
    !isCharacterData
  ) {
    throw hierarchyRequestError(
      method,
      `Nodes of type '${node.nodeName}' may not be inserted inside nodes of type '${parent.nodeName}'.`
    );
  }
  const isText = type === Node.TEXT_NODE || type === Node.CDATA_SECTION_NODE;
  if (
    (isText && parentType === Node.DOCUMENT_NODE) ||
    (type === Node.DOCUMENT_TYPE_NODE && parentType !== Node.DOCUMENT_NODE)
  ) {
    throw hierarchyRequestError(
      method,
      `Nodes of type '${node.nodeName}' may not be inserted inside nodes of type '${parent.nodeName}'.`
    );
  }
  if (parentType !== Node.DOCUMENT_NODE) {
    return;
  }
  // A document has at most one element and one doctype, the doctype first.
  const children = Array.from(parent.childNodes).filter((existing) => existing !== replaced);
  const hasElement = children.some((existing) => existing.nodeType === Node.ELEMENT_NODE);
  const hasDoctype = children.some((existing) => existing.nodeType === Node.DOCUMENT_TYPE_NODE);
  const childIndex = child ? Array.prototype.indexOf.call(parent.childNodes, child) : -1;
  const siblings = Array.from(parent.childNodes);
  const doctypeFollowsChild =
    child !== null &&
    siblings.slice(childIndex + 1).some((sibling) => sibling.nodeType === Node.DOCUMENT_TYPE_NODE);
  const elementPrecedesChild =
    child !== null &&
    siblings
      .slice(0, childIndex)
      .some((sibling) => sibling !== replaced && sibling.nodeType === Node.ELEMENT_NODE);
  const childIsDoctype = child?.nodeType === Node.DOCUMENT_TYPE_NODE && child !== replaced;
  const elementRejected = () => hasElement || childIsDoctype || doctypeFollowsChild;
  if (type === Node.DOCUMENT_FRAGMENT_NODE) {
    const fragmentChildren = Array.from(node.childNodes);
    const elements = fragmentChildren.filter((item) => item.nodeType === Node.ELEMENT_NODE).length;
    if (
      elements > 1 ||
      fragmentChildren.some(
        (item) => item.nodeType === Node.TEXT_NODE || item.nodeType === Node.CDATA_SECTION_NODE
      ) ||
      (elements === 1 && elementRejected())
    ) {
      throw hierarchyRequestError(
        method,
        "Only one element and no text can be children of a document."
      );
    }
  } else if (type === Node.ELEMENT_NODE) {
    if (elementRejected()) {
      throw hierarchyRequestError(method, "Only one element on document allowed.");
    }
  } else if (type === Node.DOCUMENT_TYPE_NODE) {
    const doctypeRejected = hasDoctype || elementPrecedesChild || (child === null && hasElement);
    if (doctypeRejected) {
      throw hierarchyRequestError(
        method,
        "Only one doctype on document allowed, before the element."
      );
    }
  }
}

/**
 * The slot `node` is assigned to: for named assignment, the first slot in
 * its parent's shadow tree whose name matches its slot name; for manual
 * assignment, the slot it was assigned to. With `openOnly`, slots in
 * closed shadow trees are not found, as `assignedSlot` requires.
 */
function assignedSlotFor(node: Node, openOnly: boolean): HTMLSlotElement | null {
  if (!(node instanceof Element) && !(node instanceof Text)) {
    return null;
  }
  const parent = node.parentNode;
  const root =
    parent instanceof Element
      ? ((parent as unknown as Record<symbol, ShadowRoot | undefined>)[elementShadowRootSymbol] ??
        null)
      : null;
  if (!root || (openOnly && root.mode !== "open")) {
    return null;
  }
  if (root.slotAssignment === "manual") {
    const slot = manualSlotForNode(node);
    return slot && slot.getRootNode() === root ? slot : null;
  }
  const name = node instanceof Element ? (node.getAttribute("slot") ?? "") : "";
  for (const slot of root.querySelectorAll("slot")) {
    if ((slot as HTMLSlotElement).name === name) {
      return slot as HTMLSlotElement;
    }
  }
  return null;
}

// Idle callbacks follow whatever global timers are installed when they are
// requested, which are fake timers while a test has them on.
function idleSetTimeout(callback: () => void, delay: number): unknown {
  return globalThis.setTimeout(callback, delay);
}
function idleClearTimeout(handle: unknown): void {
  globalThis.clearTimeout(handle as Parameters<typeof globalThis.clearTimeout>[0]);
}
function idleScheduleTask(callback: () => void): () => void {
  const handle = idleSetTimeout(callback, 0);
  return () => idleClearTimeout(handle);
}
/**
 * Runs `callback` on a later macrotask through the host's own timers, so that
 * fake timers installed by tests do not hold it back. A zero-delay timeout
 * rather than setImmediate: Node runs timeouts of equal delay in the order
 * they were set, so a page's `setTimeout(fn, 0)` set before the callback was
 * scheduled still runs first, as it does before an animation frame in
 * browsers.
 */
function hostScheduleTask(callback: () => void): () => void {
  const handle = hostSetTimeout(callback, 0);
  return () => hostClearTimeout(handle);
}
const evaluateScriptSymbol = Symbol.for("evaluateScript");
/** Passed by `Document` to `Node` in place of the document, which it is itself. */
const ownDocument = Symbol("ownDocument") as unknown as Document;
/** IDs of unwrapped event ancestors and the document they belong to. */
const lazyEventPaths = new WeakMap<object, { document: Document; ids: readonly NodeId[] }>();

type NodeInput = Node | string;
type TimerHandle = ReturnType<typeof globalThis.setTimeout>;
interface WindowOpenFeatures {
  height?: number;
  noopener: boolean;
  width?: number;
}
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
/** Stands for "no node" in cached node ids; native ids are never negative. */
const NO_NODE: NodeId = -1;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/";
// `elementNamespaceCode` results 0 to 2; other codes have no entry.
const NATIVE_NAMESPACE_URIS: readonly (string | undefined)[] = [
  HTML_NAMESPACE,
  SVG_NAMESPACE,
  MATHML_NAMESPACE
];
const elementIsValueSymbol = Symbol.for("isValue");
const processingInstructionDataSymbol = Symbol.for("nativeDom.processingInstructionData");
const MATHML_ANNOTATION_XML_HTML_ENCODINGS = new Set(["application/xhtml+xml", "text/html"]);
/**
 * Whether the window's named properties include the element's `name` (the HTML
 * Standard's named objects): HTML embed, form, img and object elements, and frames,
 * whose name is their browsing context's.
 */
function exposesWindowName(element: Element): boolean {
  switch (element.localName) {
    case "embed":
    case "form":
    case "img":
    case "object":
    case "iframe":
    case "frame":
      return element.namespaceURI === HTML_NAMESPACE;
    default:
      return false;
  }
}

/** For each window, the document that installed each of its named-element properties. */
const windowNamedPropertyOwners = new WeakMap<object, Map<string, Document>>();

function parseWindowOpenFeatures(features: unknown): WindowOpenFeatures {
  const parsed: WindowOpenFeatures = { noopener: false };
  for (const part of String(features ?? "").split(",")) {
    const [rawName, rawValue = "yes"] = part.split("=");
    const name = rawName.trim().toLowerCase();
    const value = rawValue.trim().toLowerCase();
    if (!name) {
      continue;
    }
    if (name === "noopener" || name === "noreferrer") {
      parsed.noopener = isEnabledWindowFeature(value);
      continue;
    }
    if (name === "width" || name === "height") {
      const number = Number(value);
      if (Number.isFinite(number)) {
        parsed[name] = number;
      }
    }
  }
  return parsed;
}

function isEnabledWindowFeature(value: string): boolean {
  return value !== "no" && value !== "0" && value !== "false";
}

function resolveWindowOpenUrl(url: unknown, baseUrl: string): string {
  const input = String(url ?? "");
  if (!input) {
    return "about:blank";
  }
  for (const base of [baseUrl, "http://localhost/"]) {
    try {
      return new globalThis.URL(input, base).href;
    } catch {
      // Try the next fallback.
    }
  }
  return input;
}

function parseXmlIntoDocument(document: Document, markup: string): Element | null {
  const stack: Element[] = [];
  const topLevel: Node[] = [];
  // Namespace declarations made by each open element: prefix ("" for the
  // default namespace) to namespace, null when a declaration undeclares it.
  const declarations = new Map<Element, Map<string, string | null>>();
  const lookupNamespace = (
    prefix: string,
    own: Map<string, string | null>
  ): string | null | undefined => {
    if (own.has(prefix)) {
      return own.get(prefix);
    }
    for (let index = stack.length - 1; index >= 0; index--) {
      const scope = declarations.get(stack[index]);
      if (scope?.has(prefix)) {
        return scope.get(prefix);
      }
    }
    return prefix === "xml" ? XML_NAMESPACE : prefix === "" ? null : undefined;
  };
  let root: Element | null = null;
  const tokens =
    String(markup).match(
      /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<\/[^>]+>|<[^>]+>|[^<]+/gi
    ) ?? [];
  const appendNode = (node: Node): void => {
    const parent = stack.at(-1);
    if (parent) {
      // As the HTML standard has XML parsers do, a template's children go in its content.
      (parent instanceof HTMLTemplateElement ? parent.content : parent)._appendChild(node);
    } else {
      topLevel.push(node);
    }
  };

  for (const token of tokens) {
    if (token.startsWith("<!--")) {
      appendNode(document.createComment(token.slice(4, -3)));
      continue;
    }
    if (token.startsWith("<![CDATA[")) {
      appendNode(document._wrap(document._native.createCDATASection(token.slice(9, -3))));
      continue;
    }
    if (token.startsWith("<?")) {
      // The XML declaration describes the document; it is not a node.
      if (!root && /^<\?xml\s/.test(token)) {
        continue;
      }
      const instruction = document.createComment(token.slice(2, -2).trim());
      (instruction as unknown as Record<symbol, string>)[processingInstructionDataSymbol] =
        instruction.textContent;
      appendNode(instruction);
      continue;
    }
    if (/^<!DOCTYPE/i.test(token)) {
      const doctype = parseXmlDoctype(token);
      if (doctype) {
        appendNode(
          document.implementation.createDocumentType(
            doctype.name,
            doctype.publicId,
            doctype.systemId
          )
        );
      }
      continue;
    }
    if (token.startsWith("</")) {
      const closingName = token.slice(2, -1).trim();
      while (stack.length > 0) {
        const current = stack.pop();
        if (current?.nodeName === closingName) {
          break;
        }
      }
      continue;
    }
    if (token.startsWith("<")) {
      const parsed = parseXmlStartTag(token);
      if (!parsed) {
        continue;
      }
      const own = new Map<string, string | null>();
      for (const attribute of parsed.attributes) {
        if (attribute.name === "xmlns" || attribute.name.startsWith("xmlns:")) {
          own.set(attribute.name.slice(6), decodeXmlEntities(attribute.value) || null);
        }
      }
      const [elementPrefix] = splitQualifiedName(parsed.name);
      const namespace = lookupNamespace(elementPrefix ?? "", own) ?? null;
      if (elementPrefix !== null && namespace === null) {
        return null;
      }
      const element = document.createElementNS(namespace, parsed.name);
      for (const attribute of parsed.attributes) {
        const value = decodeXmlEntities(attribute.value);
        const [prefix] = splitQualifiedName(attribute.name);
        if (attribute.name === "xmlns" || prefix === "xmlns") {
          element.setAttributeNS(XMLNS_NAMESPACE, attribute.name, value);
        } else if (prefix !== null) {
          const namespace = lookupNamespace(prefix, own);
          if (!namespace) {
            return null;
          }
          element.setAttributeNS(namespace, attribute.name, value);
        } else {
          element.setAttribute(attribute.name, value);
        }
      }
      appendNode(element);
      root ??= element;
      if (!parsed.selfClosing) {
        if (own.size > 0) {
          declarations.set(element, own);
        }
        stack.push(element);
      }
      continue;
    }
    if (stack.length > 0 && token !== "") {
      appendNode(document.createTextNode(decodeXmlEntities(token)));
    }
  }

  if (root) {
    for (const node of topLevel) {
      document._appendChild(node);
    }
  }
  return root;
}

/** Splits a qualified name into its prefix (null when unprefixed) and local name. */
/**
 * The DOM Standard's "validate and extract" for an element: the namespace
 * (null for ""), prefix and local name of `qualifiedName`, throwing
 * InvalidCharacterError for an invalid prefix or local name and
 * NamespaceError for a prefix the namespace does not allow.
 */
function validateAndExtractElementName(
  namespace: string | null,
  qualifiedName: string,
  method: string
): { namespace: string | null; prefix: string | null; localName: string } {
  const normalizedNamespace = namespace === "" ? null : namespace;
  let [prefix, localName] = splitQualifiedName(qualifiedName);
  const fail = (name: "InvalidCharacterError" | "NamespaceError", detail: string) =>
    new DOMException(`Failed to execute '${method}' on 'Document': ${detail}`, name);
  if (prefix !== null && (prefix === "" || /[\t\n\f\r \0/>]/.test(prefix))) {
    throw fail("InvalidCharacterError", `The prefix '${prefix}' is not valid.`);
  }
  if (!isValidElementLocalName(localName)) {
    throw fail("InvalidCharacterError", `The qualified name '${qualifiedName}' is not valid.`);
  }
  if (prefix !== null && normalizedNamespace === null) {
    throw fail("NamespaceError", "A prefix requires a namespace.");
  }
  if (prefix === "xml" && normalizedNamespace !== XML_NAMESPACE) {
    throw fail("NamespaceError", "The 'xml' prefix requires the XML namespace.");
  }
  const xmlns = qualifiedName === "xmlns" || prefix === "xmlns";
  if (xmlns !== (normalizedNamespace === XMLNS_NAMESPACE)) {
    throw fail(
      "NamespaceError",
      xmlns
        ? "The 'xmlns' name or prefix requires the XMLNS namespace."
        : "The XMLNS namespace requires the 'xmlns' name or prefix."
    );
  }
  localName ??= qualifiedName;
  return { namespace: normalizedNamespace, prefix, localName };
}

const inputTypes = new Set([
  "hidden",
  "text",
  "search",
  "tel",
  "url",
  "email",
  "password",
  "date",
  "month",
  "week",
  "time",
  "datetime-local",
  "number",
  "range",
  "color",
  "checkbox",
  "radio",
  "file",
  "submit",
  "image",
  "reset",
  "button"
]);
// Types the readonly attribute applies to.
const readonlyInputTypes = new Set([
  "text",
  "search",
  "url",
  "tel",
  "email",
  "password",
  "date",
  "month",
  "week",
  "time",
  "datetime-local",
  "number"
]);
const inputValueModeTypes = new Set([
  "text",
  "search",
  "tel",
  "url",
  "email",
  "password",
  "date",
  "month",
  "week",
  "time",
  "datetime-local",
  "number",
  "range",
  "color"
]);

/** The input's type state: its type attribute, ASCII-lowercased, or text. */
function canonicalInputType(input: HTMLElement): string {
  const type = asciiLowercase(getAttributeOf(input, "type") ?? "");
  return inputTypes.has(type) ? type : "text";
}

function inputValueMode(type: string): "value" | "default" | "default/on" | "filename" {
  if (inputValueModeTypes.has(type)) {
    return "value";
  }
  if (type === "checkbox" || type === "radio") {
    return "default/on";
  }
  return type === "file" ? "filename" : "default";
}

/**
 * The HTML Standard's type attribute change steps: the value moves between
 * the value attribute and the element's value as the value mode changes,
 * the new type's value sanitization runs, and a type that newly supports
 * the selection APIs starts with the caret at the beginning.
 */
function applyInputTypeChange(input: HTMLElement, previousType: string): void {
  const type = canonicalInputType(input);
  if (type === previousType) {
    return;
  }
  const state = getHTMLElementState(input);
  const previousMode = inputValueMode(previousType);
  const mode = inputValueMode(type);
  const wasSelectable = isTextSelectionInputType(previousType);
  if (previousMode === "value" && mode !== "value") {
    const value = state.value ?? getAttributeOf(input, "value") ?? "";
    state.value = undefined;
    if (mode !== "filename" && value !== "") {
      setAttributeOf(input, "value", value);
    }
  } else if (mode === "value") {
    // The value follows the value attribute unless it is dirty; either way
    // the new type sanitizes it. A clean value stays clean unless
    // sanitizing changed it.
    const dirty = previousMode === "value" && state.value !== undefined && state.value !== null;
    const raw = dirty ? (state.value as string) : (getAttributeOf(input, "value") ?? "");
    // Re-set the value in place, so an unchanged value keeps its selection.
    if (!dirty) {
      state.value = undefined;
    }
    input.value = raw;
    if (!dirty && state.value === raw) {
      state.value = undefined;
    }
  }
  if (mode === "filename") {
    state.value = undefined;
  }
  if (!wasSelectable && isTextSelectionInputType(type)) {
    state.selectionStart = 0;
    state.selectionEnd = 0;
    state.selectionDirection = "none";
    state.selectionValueLength = input.value.length;
  }
}

function splitQualifiedName(qualifiedName: string): [prefix: string | null, localName: string] {
  const colon = qualifiedName.indexOf(":");
  return colon === -1
    ? [null, qualifiedName]
    : [qualifiedName.slice(0, colon), qualifiedName.slice(colon + 1)];
}

function parseXmlDoctype(
  token: string
): { name: string; publicId: string; systemId: string } | null {
  const match = token.match(
    /^<!DOCTYPE\s+([^\s>]+)(?:\s+PUBLIC\s+"([^"]*)"\s+"([^"]*)"|\s+SYSTEM\s+"([^"]*)")?\s*>$/i
  );
  if (!match) {
    return null;
  }
  return {
    name: match[1],
    publicId: match[2] ?? "",
    systemId: match[3] ?? match[4] ?? ""
  };
}

function parseXmlStartTag(token: string): {
  name: string;
  attributes: Array<{ name: string; value: string }>;
  selfClosing: boolean;
} | null {
  let source = token.slice(1, -1).trim();
  const selfClosing = /\/\s*$/.test(source);
  if (selfClosing) {
    source = source.replace(/\/\s*$/, "").trim();
  }
  const nameMatch = source.match(/^([^\s/>]+)/);
  if (!nameMatch) {
    return null;
  }
  const attributes: Array<{ name: string; value: string }> = [];
  let index = nameMatch[0].length;
  while (index < source.length) {
    while (/\s/.test(source[index] ?? "")) {
      index++;
    }
    if (index >= source.length) {
      break;
    }
    const nameStart = index;
    while (index < source.length && !/[\s=]/.test(source[index])) {
      index++;
    }
    const name = source.slice(nameStart, index);
    while (/\s/.test(source[index] ?? "")) {
      index++;
    }
    let value = "";
    if (source[index] === "=") {
      index++;
      while (/\s/.test(source[index] ?? "")) {
        index++;
      }
      const quote = source[index];
      if (quote === '"' || quote === "'") {
        index++;
        const valueStart = index;
        while (index < source.length && source[index] !== quote) {
          index++;
        }
        value = source.slice(valueStart, index);
        if (source[index] === quote) {
          index++;
        }
      } else {
        const valueStart = index;
        while (index < source.length && !/\s/.test(source[index])) {
          index++;
        }
        value = source.slice(valueStart, index);
      }
    }
    if (name) {
      attributes.push({ name, value });
    }
  }
  return { name: nameMatch[1], attributes, selfClosing };
}

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (entity, body: string) => {
    switch (body) {
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      default:
        if (body.toLowerCase().startsWith("#x")) {
          return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
        }
        if (body.startsWith("#")) {
          return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
        }
        return entity;
    }
  });
}

/** A name that is its own ASCII lowercase, so a node name lowercases back to it. */
const LOWERCASE_ASCII_NAME = /^[a-z0-9-]+$/;

function storeElementIsValue(element: Element, value: unknown): Element {
  if (value !== undefined) {
    Object.defineProperty(element, elementIsValueSymbol, {
      configurable: true,
      value: String(value)
    });
    element.ownerDocument?._native.setIsValue(element._nativeId, String(value));
  }
  return element;
}

/** Whether a selector may contain `:target`, which needs the indicated element synced first. */
function selectorMayMatchTarget(selector: string): boolean {
  return selector.length >= 7 && /:target/i.test(selector);
}

function selectorMayMatchTargetOrDirection(selector: string): boolean {
  return /:(?:target|dir\()/i.test(selector);
}

function invalidSelectorError(
  method: string,
  receiverName: string,
  normalizedSelector: string
): DOMException {
  // Report the selector as written, before its unterminated parts were closed.
  const selector =
    normalizedSelector === lastClosedSelector.closed
      ? lastClosedSelector.written
      : normalizedSelector;
  return new DOMException(
    `Failed to execute '${method}' on '${receiverName}': '${selector}' is not a valid selector.`,
    "SyntaxError"
  );
}

/** The last selector whose unterminated parts were closed, for error messages. */
let lastClosedSelector = { closed: "", written: "" };

/**
 * Selectors as written, closed where they were unterminated, so a repeated selector is
 * looked up instead of scanned again. Bounded, since pages choose the strings.
 */
const closedSelectors = new Map<string, string>();
const CLOSED_SELECTOR_LIMIT = 1024;

function normalizeSelectorForMethod(
  selector: unknown,
  method: string,
  receiverName: string | Element
): string {
  if (typeof selector === "string") {
    const known = closedSelectors.get(selector);
    if (known !== undefined) {
      if (known !== selector) {
        lastClosedSelector = { closed: known, written: selector };
      }
      return known;
    }
  }
  try {
    const written = normalizeSelectorInput(selector);
    const closed = closeUnterminatedSelector(written);
    if (closed !== written) {
      lastClosedSelector = { closed, written };
    }
    if (typeof selector === "string") {
      if (closedSelectors.size >= CLOSED_SELECTOR_LIMIT) {
        closedSelectors.clear();
      }
      closedSelectors.set(selector, closed);
    }
    return closed;
  } catch (error) {
    if (typeof receiverName !== "string") {
      receiverName = selectorReceiverName(receiverName);
    }
    if (error instanceof TypeError) {
      if (method === "matches" && typeof selector === "symbol") {
        throw new SyntaxError(error.message);
      }
      throw new TypeError(`Failed to execute '${method}' on '${receiverName}': ${error.message}`);
    }
    throw error;
  }
}

function selectorReceiverName(element: Element): string {
  return element instanceof HTMLElement
    ? (htmlElementToStringTag(element.localName) ?? element.constructor.name)
    : element.constructor.name;
}

/** The root of `node`, following shadow roots out to their hosts. */
function shadowIncludingRoot(node: Node): Node {
  let root = node.getRootNode();
  while (root instanceof ShadowRoot) {
    root = root.host.getRootNode();
  }
  return root;
}

/** Whether `ancestor` is `node` or an ancestor of it, across shadow hosts. */
function isHostIncludingInclusiveAncestor(ancestor: Node, node: Node): boolean {
  let current: Node | null = node;
  while (current) {
    if (current === ancestor) {
      return true;
    }
    current = current.parentNode ?? (current instanceof ShadowRoot ? current.host : null);
  }
  return false;
}

function doctypeFollows(child: Node): boolean {
  for (let next = child.nextSibling; next; next = next.nextSibling) {
    if (next.nodeType === Node.DOCUMENT_TYPE_NODE) {
      return true;
    }
  }
  return false;
}

/**
 * The childList record for taking `child` out of its current parent, which
 * inserting it elsewhere does first. Read before the move, queued after it.
 */
function removalRecordForMove(child: Node): Parameters<typeof notifyMutation>[0] | null {
  const oldParent = child.parentNode;
  if (!oldParent) {
    return null;
  }
  return {
    type: "childList",
    target: oldParent,
    addedNodes: [],
    removedNodes: [child],
    attributeName: null,
    oldValue: null,
    previousSibling: child.previousSibling,
    nextSibling: child.nextSibling
  };
}

function childListRecord(
  target: Node,
  addedNodes: readonly Node[],
  removedNodes: readonly Node[],
  previousSibling: Node | null,
  nextSibling: Node | null
): Parameters<typeof notifyMutation>[0] {
  return {
    type: "childList",
    target,
    addedNodes,
    removedNodes,
    attributeName: null,
    oldValue: null,
    previousSibling,
    nextSibling
  };
}

function notifyResizeObserversForAttribute(element: Element, name: string): void {
  if (
    name === "style" ||
    name === "hidden" ||
    name === "open" ||
    name === "class" ||
    name === "id"
  ) {
    notifyResizeObservers(element);
  }
}

type ShadowHTMLSerializationOptions = {
  includeShadowRoots?: boolean;
  serializableShadowRoots?: boolean;
  shadowRoots?: ShadowRoot[];
};

// Elements that serialize as void, matching the native serializer.
const HTML_VOID_ELEMENTS = new Set([
  "area",
  "base",
  "basefont",
  "bgsound",
  "br",
  "col",
  "embed",
  "frame",
  "hr",
  "img",
  "input",
  "keygen",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);

function serializeChildHTMLWithShadowRoots(
  parent: Node,
  options: ShadowHTMLSerializationOptions
): string {
  return Array.from(parent.childNodes)
    .map((child) => serializeNodeHTMLWithShadowRoots(child, options))
    .join("");
}

function serializeNodeHTMLWithShadowRoots(
  node: Node,
  options: ShadowHTMLSerializationOptions
): string {
  // The native serializer escapes text by its parent, so raw-text contents stay raw.
  if (!(node instanceof Element)) {
    return node.ownerDocument?._native.serializeNode(node._nativeId) ?? "";
  }
  if (!elementHasSerializableShadowRoot(node, options)) {
    return node.ownerDocument?._native.serializeNode(node._nativeId) ?? "";
  }
  const attributes = node
    .getAttributeNames()
    .map((name) => ` ${name}="${escapeHTMLAttribute(node.getAttribute(name) ?? "")}"`)
    .join("");
  const shadowRoot = serializableShadowRootFor(node, options);
  const shadowHTML = shadowRoot ? serializeShadowRootTemplate(shadowRoot, options) : "";
  const children = Array.from(node.childNodes)
    .map((child) => serializeNodeHTMLWithShadowRoots(child, options))
    .join("");
  if (
    !shadowHTML &&
    !children &&
    node.namespaceURI === HTML_NAMESPACE &&
    HTML_VOID_ELEMENTS.has(node.localName)
  ) {
    return `<${node.localName}${attributes}>`;
  }
  return `<${node.localName}${attributes}>${shadowHTML}${children}</${node.localName}>`;
}

function elementHasSerializableShadowRoot(
  element: Element,
  options: ShadowHTMLSerializationOptions
): boolean {
  if (serializableShadowRootFor(element, options)) {
    return true;
  }
  for (const child of element.children) {
    if (elementHasSerializableShadowRoot(child, options)) {
      return true;
    }
  }
  return false;
}

function serializableShadowRootFor(
  element: Element,
  options: ShadowHTMLSerializationOptions
): ShadowRoot | null {
  const shadowRoot = (element as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
  if (!(shadowRoot instanceof ShadowRoot)) {
    return null;
  }
  if (options.includeShadowRoots) {
    return shadowRoot;
  }
  if (options.serializableShadowRoots && shadowRoot.serializable) {
    return shadowRoot;
  }
  if (Array.isArray(options.shadowRoots) && options.shadowRoots.includes(shadowRoot)) {
    return shadowRoot;
  }
  return null;
}

function serializeShadowRootTemplate(
  shadowRoot: ShadowRoot,
  options: ShadowHTMLSerializationOptions
): string {
  let attributes = ` shadowrootmode="${shadowRoot.mode}"`;
  if (shadowRoot.delegatesFocus) {
    attributes += ' shadowrootdelegatesfocus=""';
  }
  if (shadowRoot.serializable) {
    attributes += ' shadowrootserializable=""';
  }
  if (shadowRoot.clonable) {
    attributes += ' shadowrootclonable=""';
  }
  const children = serializeChildHTMLWithShadowRoots(shadowRoot, options);
  return `<template${attributes}>${children}</template>`;
}

function escapeHTMLAttribute(value: string): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll(" ", "&nbsp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

function throwInvalidBase64(message: string): never {
  throw new DOMException(message, "InvalidCharacterError");
}

function windowAtob(data: unknown): string {
  const value = String(data);
  for (let index = 0; index < value.length; index++) {
    if (value.charCodeAt(index) > 0xff) {
      throwInvalidBase64(
        "Failed to execute 'atob' on 'Window': The string to be decoded contains characters outside of the Latin1 range."
      );
    }
  }
  const normalized = value.replace(/[\t\n\f\r ]/g, "");
  const padding = normalized.match(/=+$/)?.[0].length ?? 0;
  const unpadded = padding > 0 ? normalized.slice(0, -padding) : normalized;
  if (
    normalized.length % 4 === 1 ||
    padding > 2 ||
    unpadded.includes("=") ||
    !/^[A-Za-z0-9+/]*$/.test(unpadded) ||
    (padding > 0 && normalized.length % 4 !== 0)
  ) {
    throwInvalidBase64(
      "Failed to execute 'atob' on 'Window': The string to be decoded is not correctly encoded."
    );
  }
  return globalThis.Buffer.from(normalized, "base64").toString("latin1");
}

function windowBtoa(data: unknown): string {
  const value = String(data);
  for (let index = 0; index < value.length; index++) {
    if (value.charCodeAt(index) > 0xff) {
      throwInvalidBase64(
        "Failed to execute 'btoa' on 'Window': The string to be encoded contains characters outside of the Latin1 range."
      );
    }
  }
  return globalThis.Buffer.from(value, "latin1").toString("base64");
}

/** Evaluates a query that normalizeMediaQuery already normalized. */
function evaluateMediaQuery(normalized: string, window: Window): boolean {
  return (
    Boolean(normalized) &&
    normalized.split(",").some((part) => evaluateMediaQueryPart(part, window))
  );
}

function normalizeMediaQuery(query: string): string {
  let normalized = String(query)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(/\s*:\s*/g, ": ")
    .replace(/\s*(<=|>=|<|>)\s*/g, " $1 ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) {
    return "";
  }
  if (
    !normalized.includes("(") &&
    /^[a-z-]+$/.test(normalized) &&
    !["all", "print", "screen"].includes(normalized)
  ) {
    return "";
  }
  const open = normalized.split("(").length - 1;
  const close = normalized.split(")").length - 1;
  if (open > close) {
    if (!normalized.includes(" and (")) {
      return "not all";
    }
    normalized += ")".repeat(open - close);
  } else if (close > open) {
    return "not all";
  }
  return normalized;
}

function evaluateMediaQueryPart(query: string, window: Window): boolean {
  let normalized = query.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  if (normalized.startsWith("not ")) {
    return !evaluateMediaQueryPart(normalized.slice(4), window);
  }
  const mediaType = normalized.match(/^(only\s+)?([a-z-]+)(\s+and\s+)?/);
  if (mediaType && !mediaType[0].startsWith("(")) {
    if (!mediaTypeMatches(mediaType[2], window)) {
      return false;
    }
    normalized = normalized.slice(mediaType[0].length);
  }
  if (!normalized) {
    return true;
  }
  const conditions = [...normalized.matchAll(/\(([^)]+)\)/g)].map((match) => match[1]);
  if (conditions.length === 0) {
    return false;
  }
  return conditions.every((condition) => evaluateMediaCondition(condition.trim(), window));
}

function evaluateMediaCondition(condition: string, window: Window): boolean {
  const rangeResult = evaluateMediaRangeCondition(condition, window);
  if (rangeResult !== null) {
    return rangeResult;
  }
  const [rawFeature, rawValue = ""] = condition.split(":");
  const feature = rawFeature.trim();
  const value = rawValue.trim();
  switch (feature) {
    case "min-width":
      return !value || window._viewportWidth >= parseMediaLength(value, window, "width");
    case "max-width":
      return !value || window._viewportWidth <= parseMediaLength(value, window, "width");
    case "width":
      return !value || window._viewportWidth === parseMediaLength(value, window, "width");
    case "min-height":
      return !value || window._viewportHeight >= parseMediaLength(value, window, "height");
    case "max-height":
      return !value || window._viewportHeight <= parseMediaLength(value, window, "height");
    case "height":
      return !value || window._viewportHeight === parseMediaLength(value, window, "height");
    case "orientation":
      return (
        !value ||
        value === (window._viewportWidth >= window._viewportHeight ? "landscape" : "portrait")
      );
    case "prefers-color-scheme":
      return !value || value === mediaDeviceSetting(window, "prefersColorScheme", "light");
    case "forced-colors": {
      const forcedColors = mediaDeviceSetting(window, "forcedColors", "none");
      return value ? value === forcedColors : forcedColors !== "none";
    }
    case "prefers-reduced-motion": {
      const reducedMotion = mediaDeviceSetting(window, "prefersReducedMotion", "no-preference");
      return value ? value === reducedMotion : reducedMotion === "reduce";
    }
    case "hover":
      return value ? value === mediaDeviceSetting(window, "hover", "hover") : true;
    case "pointer":
    case "any-pointer":
      return value ? value === mediaDeviceSetting(window, feature, "fine") : true;
    case "display-mode":
      return value ? value === mediaDeviceSetting(window, "displayMode", "browser") : true;
    case "min-aspect-ratio":
      return !value || mediaAspectRatio(window) >= parseMediaRatio(value);
    case "max-aspect-ratio":
      return !value || mediaAspectRatio(window) <= parseMediaRatio(value);
    case "aspect-ratio":
      return !value || mediaAspectRatio(window) === parseMediaRatio(value);
    default:
      return false;
  }
}

function mediaTypeMatches(type: string, window: Window): boolean {
  return type === "all" || type === mediaDeviceSetting(window, "mediaType", "screen");
}

function mediaDeviceSetting(window: Window, key: string, fallback: string): string {
  const device = happyDOMApiOf(window)!.settings.device;
  if (device && typeof device === "object" && key in device) {
    return String((device as Record<string, unknown>)[key]).toLowerCase();
  }
  return fallback;
}

const leftMediaRange = /^(.+?)\s*(<=|<|>=|>)\s*(width|height)(?:\s*(<=|<|>=|>)\s*(.+))?$/;
const rightMediaRange = /^(width|height)\s*(<=|<|>=|>)\s*(.+)$/;

function evaluateMediaRangeCondition(condition: string, window: Window): boolean | null {
  const leftFeature = condition.match(leftMediaRange);
  if (leftFeature) {
    const feature = leftFeature[3] as "width" | "height";
    const actual = mediaFeatureSize(window, feature);
    const left = parseMediaLength(leftFeature[1], window, feature);
    if (!Number.isFinite(left)) {
      return false;
    }
    let matches = compareMediaRange(left, leftFeature[2], actual);
    if (leftFeature[4] && leftFeature[5]) {
      const right = parseMediaLength(leftFeature[5], window, feature);
      matches =
        matches && Number.isFinite(right) && compareMediaRange(actual, leftFeature[4], right);
    }
    return matches;
  }
  const rightFeature = condition.match(rightMediaRange);
  if (rightFeature) {
    const feature = rightFeature[1] as "width" | "height";
    const actual = mediaFeatureSize(window, feature);
    const right = parseMediaLength(rightFeature[3], window, feature);
    return Number.isFinite(right) && compareMediaRange(actual, rightFeature[2], right);
  }
  return null;
}

function compareMediaRange(left: number, operator: string, right: number): boolean {
  switch (operator) {
    case "<":
      return left < right;
    case "<=":
      return left <= right;
    case ">":
      return left > right;
    case ">=":
      return left >= right;
    default:
      return false;
  }
}

function mediaFeatureSize(window: Window, feature: "height" | "width"): number {
  return feature === "width" ? window._viewportWidth : window._viewportHeight;
}

function parseMediaLength(value: string, window: Window, viewportAxis: "height" | "width"): number {
  const match = value.trim().match(/^(-?(?:\d+|\d*\.\d+))(px|rem|em|vw|vh|vmin|vmax)$/);
  if (!match) {
    return Number.NaN;
  }
  const numeric = Number(match[1]);
  switch (match[2]) {
    case "px":
      return numeric;
    case "rem":
    case "em":
      return numeric * mediaRootFontSize(window);
    case "vw":
      return (numeric * window._viewportWidth) / 100;
    case "vh":
      return (numeric * window._viewportHeight) / 100;
    case "vmin":
      return (numeric * Math.min(window._viewportWidth, window._viewportHeight)) / 100;
    case "vmax":
      return (numeric * Math.max(window._viewportWidth, window._viewportHeight)) / 100;
    default:
      return viewportAxis === "width" ? window._viewportWidth : window._viewportHeight;
  }
}

function mediaRootFontSize(window: Window): number {
  if (happyDOMApiOf(window)!.settings.disableComputedStyleRendering) {
    return 16;
  }
  const fontSize = window.document.documentElement.style.fontSize;
  const parsed = fontSize.match(/^(-?(?:\d+|\d*\.\d+))px$/);
  return parsed ? Number(parsed[1]) : 16;
}

function mediaAspectRatio(window: Window): number {
  return window._viewportWidth / window._viewportHeight;
}

function parseMediaRatio(value: string): number {
  const match = value.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (!match) {
    return Number.NaN;
  }
  return Number(match[1]) / Number(match[2]);
}

class PerformanceObserverEntryList {
  constructor() {
    throw new TypeError("Illegal constructor");
  }
}

function createDocumentFragmentConstructor(window: Window): typeof DocumentFragment {
  return class WindowDocumentFragment extends DocumentFragment {
    static [Symbol.hasInstance](value: unknown): boolean {
      return value instanceof DocumentFragment && value.ownerDocument === window.document;
    }

    constructor() {
      const id = window.document._native.createDocumentFragment();
      super(window.document, id);
      window.document._storeWrapper(id, this);
    }
  } as typeof DocumentFragment;
}

type IdleRequestCallback = (deadline: IdleDeadline) => void;
interface IdleRequestOptions {
  timeout?: number;
}

/** The deadline object passed to requestIdleCallback() callbacks. */
export class IdleDeadline {
  readonly #deadline: number;
  readonly #didTimeout: boolean;
  readonly #performance: { now(): number };

  constructor(deadline: number, didTimeout: boolean, performance: { now(): number }) {
    if (arguments.length < 3) {
      throw new TypeError("Illegal constructor");
    }
    this.#deadline = deadline;
    this.#didTimeout = didTimeout;
    this.#performance = performance;
  }

  get didTimeout(): boolean {
    return this.#didTimeout;
  }

  timeRemaining(): number {
    return Math.max(0, this.#deadline - this.#performance.now());
  }

  get [Symbol.toStringTag](): string {
    return "IdleDeadline";
  }
}

const windowEventDescriptor: PropertyDescriptor = {
  configurable: true,
  enumerable: true,
  get: windowEvent,
  set(this: object, value: unknown) {
    Object.defineProperty(this, "event", {
      configurable: true,
      enumerable: true,
      value,
      writable: true
    });
  }
};

// Chromium: the editing commands document.queryCommandSupported() reports (Chrome 158).
const chromiumEditingCommands = new Set(
  [
    "backColor",
    "bold",
    "copy",
    "createLink",
    "cut",
    "defaultParagraphSeparator",
    "delete",
    "findString",
    "fontName",
    "fontSize",
    "fontSizeDelta",
    "foreColor",
    "formatBlock",
    "forwardDelete",
    "hiliteColor",
    "indent",
    "insertHorizontalRule",
    "insertHTML",
    "insertImage",
    "insertLineBreak",
    "insertNewlineInQuotedContent",
    "insertOrderedList",
    "insertParagraph",
    "insertText",
    "insertUnorderedList",
    "italic",
    "justifyCenter",
    "justifyFull",
    "justifyLeft",
    "justifyNone",
    "justifyRight",
    "outdent",
    "pasteAndMatchStyle",
    "print",
    "redo",
    "removeFormat",
    "selectAll",
    "strikethrough",
    "styleWithCSS",
    "subscript",
    "superscript",
    "transpose",
    "underline",
    "undo",
    "unlink",
    "unselect",
    "useCSS"
  ].map((command) => command.toLowerCase())
);

function requireCommandArgument(method: string, argumentCount: number): void {
  if (argumentCount === 0) {
    throw new TypeError(
      `Failed to execute '${method}' on 'Document': 1 argument required, but only 0 present.`
    );
  }
}

// innerWidth and innerHeight report the viewport, which the window keeps in
// _viewportWidth and _viewportHeight. Layout, media queries and the root element's
// client size read those, never the script-visible properties: a test may redefine
// innerWidth with a getter that reads documentElement.clientWidth, which in Chromium
// doesn't call back into the property. Both are [Replaceable]: assigning one replaces
// it with a data property holding the value and leaves the viewport as it is, as in
// Chromium. resizeTo() or the width and height options resize it.
function replaceableViewportDescriptor(
  name: "innerHeight" | "innerWidth",
  read: (window: Window) => number
): PropertyDescriptor {
  return {
    configurable: true,
    enumerable: true,
    get(this: Window) {
      return read(this);
    },
    set(this: Window, value: unknown) {
      Object.defineProperty(this, name, {
        configurable: true,
        enumerable: true,
        value,
        writable: true
      });
    }
  };
}

// Chromium (not the CSSOM spec or WPT): getComputedStyle's pseudoElt without a leading
// colon. One CSS ident, escapes decoded and comments skipped, that names a legacy
// pseudo-element (before, after, first-letter, first-line; ASCII case-insensitive) is
// that pseudo-element. Another ASCII ident, or an argument whose first token isn't an
// ident, means the element itself. A non-ASCII ident, or an ident followed by anything,
// names nothing. Returns the pseudoElt for native-core: "" for the element, "::name"
// for a legacy pseudo-element, and the argument itself (no colon, so native-core reads
// it as naming nothing) otherwise.
function chromiumPseudoEltWithoutColon(text: string): string {
  const length = text.length;
  let i = 0;
  const skipComments = (): void => {
    while (text.charCodeAt(i) === 47 /* / */ && text.charCodeAt(i + 1) === 42 /* * */) {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? length : end + 2;
    }
  };
  const isNameStart = (code: number): boolean =>
    (code >= 97 && code <= 122) ||
    (code >= 65 && code <= 90) ||
    code === 95 ||
    code >= 128 ||
    code === 0;
  const isName = (code: number): boolean =>
    isNameStart(code) || (code >= 48 && code <= 57) || code === 45;
  const isNewline = (code: number): boolean => code === 10 || code === 12 || code === 13;
  // A backslash starts an escape unless a newline follows it (at the end it's U+FFFD).
  const isEscape = (at: number): boolean =>
    text.charCodeAt(at) === 92 /* \ */ && !isNewline(text.charCodeAt(at + 1));
  skipComments();
  const first = text.charCodeAt(i);
  const second = text.charCodeAt(i + 1);
  const startsIdent =
    first === 45 /* - */
      ? isNameStart(second) || second === 45 || isEscape(i + 1)
      : isNameStart(first) || isEscape(i);
  if (!startsIdent) {
    return "";
  }
  let name = "";
  while (i < length) {
    const code = text.charCodeAt(i);
    if (isName(code)) {
      name += code === 0 ? "�" : text[i];
      i++;
    } else if (isEscape(i)) {
      i++;
      let hex = "";
      while (hex.length < 6 && /[0-9a-fA-F]/.test(text[i] ?? "")) {
        hex += text[i++];
      }
      if (hex !== "") {
        const point = Number.parseInt(hex, 16);
        name +=
          point === 0 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)
            ? "�"
            : String.fromCodePoint(point);
        // One whitespace after a hex escape belongs to it (\r\n counts as one).
        const next = text.charCodeAt(i);
        if (next === 13 && text.charCodeAt(i + 1) === 10) {
          i += 2;
        } else if (next === 32 || next === 9 || isNewline(next)) {
          i++;
        }
      } else {
        name += i < length ? String.fromCodePoint(text.codePointAt(i)!) : "�";
        i += i < length && text.codePointAt(i)! > 0xffff ? 2 : 1;
      }
    } else {
      break;
    }
  }
  // An ident followed by "(" is a function token, not an ident.
  if (text.charCodeAt(i) === 40 /* ( */) {
    return "";
  }
  skipComments();
  if (i < length || /[^\0-\x7f]/.test(name)) {
    return text;
  }
  const lower = name.toLowerCase();
  return lower === "before" ||
    lower === "after" ||
    lower === "first-letter" ||
    lower === "first-line"
    ? `::${lower}`
    : "";
}

const windowViewportDescriptors: PropertyDescriptorMap = {
  innerWidth: replaceableViewportDescriptor("innerWidth", (window) => window._viewportWidth),
  innerHeight: replaceableViewportDescriptor("innerHeight", (window) => window._viewportHeight)
};

export class Window extends EventTarget {
  #animationFrameHandle = 0;
  /** Callbacks waiting for the next animation frame, by handle, in request order. */
  readonly #animationFrames = new Map<number, (time: number) => void>();
  #cancelAnimationFrameTask: (() => void) | null = null;
  /**
   * `#timeoutCount` when the pending frame was scheduled on the next macrotask, or -1 when
   * no frame is pending or it waits for a delay (a smooth scroll's next step).
   */
  #frameTaskTimeoutCount = -1;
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
  readonly Window = Window;
  readonly self = this;
  readonly globalThis = this;
  readonly global = (globalThis as Record<string, unknown>).global;
  readonly GLOBAL = (globalThis as Record<string, unknown>).GLOBAL;
  readonly root = (globalThis as Record<string, unknown>).root;
  readonly parent = this;
  readonly frames = this;
  readonly opener: Window | null = null;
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
  readonly AbortController = globalThis.AbortController;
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
  readonly WritableStream = nodeStream.Writable;
  declare readonly ReadableStream: typeof globalThis.ReadableStream;
  readonly TransformStream = nodeStream.Transform;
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
  readonly TreeWalker = TreeWalker;
  readonly NodeIterator = NodeIterator;
  readonly ValidityState = ValidityState;
  readonly NodeFilter = NodeFilter;
  readonly Location = Location;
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
    // window.event is [Replaceable] and, as a [Global] interface's attribute, an own property.
    Object.defineProperty(this, "event", windowEventDescriptor);
    Object.defineProperties(this, windowViewportDescriptors);
    Object.defineProperties(this, windowLazyHostProperties);
    const options = normalizeWindowOptions(htmlOrOptions, url);
    this._nativeLayout = options.layout;
    this.#nodeTimers = options.timers === "node";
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
    this.history = new History(this.location, this);
    this.fetch = createFetchFunction(this.location, options.timers);
    this.#document = new Document(this, options.html);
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
    syncStyloReducedMotion(this);
    this.console = options.consoleProvided
      ? options.console
      : createVirtualConsole(this[HAPPY_DOM_API].virtualConsolePrinter);
    this.Image = createImageConstructor(this.document);
    this.Audio = createAudioConstructor(this.document);
    this.Option = createOptionConstructor(this.document);
    Object.defineProperties(this, windowOwnScrollProperties);
    installInterfaceTags(this);
    this.document._installWindowNamedPropertiesForSubtree(this.document);
    // Style sheet links in the initial markup load as the parser inserts them.
    // (Internal: the public method can be patched, as the happy-dom compat shim does.)
    const document = this.document;
    for (const link of document._elementsByQualifiedName(document._documentNodeId(), "link")) {
      (link as HTMLLinkElement)._processStylesheet();
    }
    for (const meta of document._elementsByQualifiedName(document._documentNodeId(), "meta")) {
      if (meta instanceof HTMLMetaElement) {
        meta._processPragma();
      }
    }
    for (const style of document._elementsByQualifiedName(document._documentNodeId(), "style")) {
      if (style instanceof HTMLStyleElement) {
        style._queueLoadEvent();
      }
    }
    notifyWindowCreated();
  }

  // Timer handles are Node's Timeout objects by default, not the integers browsers
  // return: test environments make these the global timers, and Node code (undici,
  // libraries, test helpers) calls unref(), ref() or refresh() on what they return,
  // as it can under Vitest's jsdom and happy-dom environments (docs/design/defaults.md).
  // Browser mode's internal integer-id mode returns integer ids, as Chromium does; Node's
  // Timeout converts to its id, and Node's clearTimeout and clearInterval take it.
  setTimeout(handler: TimerHandler, timeout?: number, ...arguments_: unknown[]): number {
    if (isHostTimerCall(handler)) {
      return hostSetTimeout(handler as () => void, timeout, ...arguments_) as unknown as number;
    }
    this.#timeoutCount++;
    const timer = hostSetTimeout(() => {
      this.#timeouts.delete(id);
      if (this.#closed) {
        return;
      }
      this.#runTimerHandler(handler, arguments_);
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
    const timer = hostSetInterval(() => {
      if (this.#closed) {
        return;
      }
      this.#runTimerHandler(handler, arguments_);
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
    let pseudo = pseudoElement == null ? "" : String(pseudoElement);
    if (pseudo !== "" && pseudo.charCodeAt(0) !== 58 /* ":" */) {
      pseudo = chromiumPseudoEltWithoutColon(pseudo);
    }
    return new CSSStyleDeclaration("", null, element, false, pseudo);
  }

  queueMicrotask(callback: VoidFunction): void {
    hostQueueMicrotask(() => {
      if (this.#closed) {
        return;
      }
      this.#runTimerHandler(callback, []);
    });
  }

  // There is no display to wait for, so a frame runs on the next macrotask
  // instead of after 16 ms. Frames keep their semantics: every callback
  // requested before a frame starts runs in it with one shared timestamp, and
  // callbacks requested during a frame wait for the next one.
  requestAnimationFrame(callback: (time: number) => void): number {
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
   * unless it is cancelled, scrolls the way Chromium does for a trusted wheel event.
   * Events from `dispatchEvent` are untrusted and do not scroll, as in browsers.
   */
  [USER_WHEEL_SYMBOL](target: Element, init: RuntimeWheelEventInit = {}): boolean {
    const event = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: this,
      ...init
    });
    const allowed = target.dispatchEvent(event);
    if (allowed && nativeScrolling(target)) {
      scrollForWheel(target, event.deltaX, event.deltaY, event.deltaMode);
    }
    return allowed;
  }

  /**
   * Key and pointer-press input from automation (the browser-mode shim), which dispatches
   * untrusted events but stands for the user's input, for the :focus-visible heuristics:
   * a keydown (before dispatching it), a Tab focus move (after it), and a primary press
   * whose mousedown wasn't cancelled, which focuses `focus` (the pressed focusable area,
   * or none to blur) as Chromium's press does. Also the user's Escape keydowns (close
   * requests) and primary pointerdown/pointerup targets (light dismiss), for dialogs and
   * popovers. And the default actions of the user's keys, after their keydown (and
   * keypress) went undisturbed: a text edit with its beforeinput and input events
   * ("edit", returning false when nothing editable has focus), undo and redo
   * ("history"), Ctrl+A ("selectAll"), Tab or Shift+Tab ("tab"), and Ctrl+C, Ctrl+X and
   * Ctrl+V ("clipboard", with the window's own clipboard; resolves when done).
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
      | { type: "tab"; shift: boolean }
      | { type: "clipboard"; command: ClipboardCommand }
  ): boolean | "canceled" | void | Promise<void> {
    const document = this.document;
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
      notePointerPress(document, input.focus, input.target);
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
    this.#animationFrames.delete(id);
    if (
      this.#animationFrames.size === 0 &&
      this.#cancelAnimationFrameTask &&
      !hasPendingScrollWork(this) &&
      !hasPendingObservationSteps(this) &&
      this.#focusFixups.size === 0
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
    // The scroll steps of the rendering update run before the frame's callbacks.
    runScrollSteps(this);
    if (this.#closed) {
      return;
    }
    // Then CSS animations and transitions update and fire their events.
    runAnimationFrameSteps(this.document);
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
    const time = this.performance.now();
    for (const handle of handles) {
      const callback = this.#animationFrames.get(handle);
      // Cancelled by an earlier callback of this frame.
      if (!callback) {
        continue;
      }
      this.#animationFrames.delete(handle);
      this.#runTimerHandler(callback, [time]);
      if (this.#closed) {
        return;
      }
    }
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
  }

  readonly #invokeObserverCallback = (callback: () => void): void => {
    if (!this.#closed) {
      this.#runTimerHandler(callback, []);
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
    const media = normalizeMediaQuery(String(query));
    return new MediaQueryList(media, () => evaluateMediaQuery(media, this), this);
  }

  /**
   * Whether `query` matches this window's own viewport and device settings. Style sheet
   * media is evaluated here, never through the script-visible matchMedia, which tests
   * commonly stub: as in Chromium, a stub doesn't change which sheets apply.
   */
  _mediaMatches(query: string): boolean {
    return evaluateMediaQuery(normalizeMediaQuery(query), this);
  }

  get scrollX(): number {
    return this.document.documentElement.scrollLeft;
  }

  get pageXOffset(): number {
    return this.scrollX;
  }

  get scrollY(): number {
    return this.document.documentElement.scrollTop;
  }

  get pageYOffset(): number {
    return this.scrollY;
  }

  scroll(options?: ScrollToOptions): void;
  scroll(x: number, y: number): void;
  scroll(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this.document.documentElement, "scroll", first, second, false, "Window");
  }

  scrollTo(options?: ScrollToOptions): void;
  scrollTo(x: number, y: number): void;
  scrollTo(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this.document.documentElement, "scrollTo", first, second, false, "Window");
  }

  scrollBy(options?: ScrollToOptions): void;
  scrollBy(x: number, y: number): void;
  scrollBy(first?: number | ScrollToOptions, second?: number): void {
    applyElementScroll(this.document.documentElement, "scrollBy", first, second, true, "Window");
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
      data = globalThis.structuredClone(message);
    } catch {
      throw new DOMException(
        "Failed to execute 'postMessage' on 'Window': The provided message cannot be serialized.",
        "InvalidStateError"
      );
    }

    const event = new MessageEvent("message", {
      data,
      origin: this.location.origin,
      source: this
    });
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

  focus(): void {}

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

  get closed(): boolean {
    return this.#closed;
  }

  /**
   * Gives `global`, a test environment's global that this window's properties were
   * copied onto, the window's named properties: a named properties object, as the HTML
   * Standard's, between the global and its prototype. Bare identifiers and `global[name]`
   * then find elements by id or name live, including after removal and renaming, with no
   * work per inserted element. A name the global has itself shadows it, as an own
   * property of the window does. Returns a function that restores the prototype.
   */
  _installNamedPropertiesObject(global: object): () => void {
    const previous = Reflect.getPrototypeOf(global);
    const target: object = Object.create(previous);
    const named = (key: string | symbol): unknown =>
      typeof key === "string" ? this.document._windowNamedValue(key) : undefined;
    const namedProperties = new Proxy(target, {
      has: (target, key) => named(key) !== undefined || Reflect.has(target, key),
      get: (target, key, receiver) => named(key) ?? Reflect.get(target, key, receiver),
      getOwnPropertyDescriptor: (target, key) => {
        const value = named(key);
        return value === undefined
          ? Reflect.getOwnPropertyDescriptor(target, key)
          : { value, writable: true, enumerable: false, configurable: true };
      }
    });
    Reflect.setPrototypeOf(global, namedProperties);
    return () => {
      if (Reflect.getPrototypeOf(global) === namedProperties) {
        Reflect.setPrototypeOf(global, previous);
      }
    };
  }

  /**
   * Whether the window's own `key` is a named property (an element's id or name), which a
   * named properties object from `_installNamedPropertiesObject` serves instead.
   */
  _isNamedProperty(key: string): boolean {
    return windowNamedPropertyOwners.get(this)?.has(key) ?? false;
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
      await new Promise<void>((resolve) => {
        if (typeof globalThis.setImmediate === "function") {
          globalThis.setImmediate(resolve);
        } else {
          hostSetTimeout(resolve, 0);
        }
      });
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
  #runTimerHandler(handler: TimerHandler, arguments_: unknown[]): void {
    let result: unknown;
    try {
      result =
        typeof handler === "function"
          ? handler(...arguments_)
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
    disconnectMutationObserversForDocument(this.document);
    if (disposeRendering) {
      disposeDocumentRendering(this.document);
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

// Windows expose their scroll offsets as own accessors, like a browser global. Every window
// must install the same getter functions: redefining an accessor with a different getter
// makes V8 convert the object, with its ~450 properties, to dictionary mode.
const windowOwnScrollProperties: PropertyDescriptorMap = Object.fromEntries(
  ["pageXOffset", "pageYOffset", "scrollX", "scrollY"].map((name) => [
    name,
    {
      configurable: true,
      enumerable: true,
      get: Object.getOwnPropertyDescriptor(Window.prototype, name)?.get
    }
  ])
);

for (const name of [
  "addEventListener",
  "attachEvent",
  "detachEvent",
  "dispatchEvent",
  "removeEventListener"
]) {
  const descriptor = Object.getOwnPropertyDescriptor(EventTarget.prototype, name);
  if (descriptor) {
    Object.defineProperty(Window.prototype, name, descriptor);
  }
}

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

/** Removes a node from its parent, if any, without calling the page-visible remove(). */
function removeNode(node: Node | null | undefined): void {
  node?.parentNode?._removeChild(node);
}

export class Node extends EventTarget {
  static readonly ELEMENT_NODE = 1;
  static readonly ATTRIBUTE_NODE = 2;
  static readonly CDATA_SECTION_NODE = 4;
  static readonly ENTITY_REFERENCE_NODE = 5;
  static readonly ENTITY_NODE = 6;
  static readonly NOTATION_NODE = 12;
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
  declare readonly ATTRIBUTE_NODE: typeof Node.ATTRIBUTE_NODE;
  declare readonly CDATA_SECTION_NODE: typeof Node.CDATA_SECTION_NODE;
  declare readonly ENTITY_REFERENCE_NODE: typeof Node.ENTITY_REFERENCE_NODE;
  declare readonly ENTITY_NODE: typeof Node.ENTITY_NODE;
  declare readonly NOTATION_NODE: typeof Node.NOTATION_NODE;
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
  #eventPathCache: (EventTarget | null)[] | null = null;
  #eventPathCacheVersion = -1;
  #textContentCache = "";
  #textContentCacheVersion = -1;
  /** Attributes and text an element without a parent hasn't sent to native-core yet. */
  _pendingInit: PendingElementInit | null = null;
  /** The group the document holds this wrapper's detached tree in (wrapper-groups.ts). */
  _lifetimeGroup: WrapperGroup | null = null;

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
    this._document = document === ownDocument ? (this as unknown as Document) : document;
    this._id = id;
    this.#nodeName = nodeName;
  }

  get nodeName(): string {
    this.#nodeName ??= this._document._native.nodeName(this._id);
    return this.#nodeName;
  }

  /** The native store's name: an element's local name in uppercase, whatever its namespace. */
  get _nativeNodeName(): string {
    this.#nodeName ??= this._document._native.nodeName(this._id);
    return this.#nodeName;
  }

  get nodeType(): number {
    switch (this._nativeNodeName) {
      case "#document":
        return 9;
      case "#document-type":
        return 10;
      case "#document-fragment":
        return 11;
      case "#text":
        return 3;
      case "#cdata-section":
        return 4;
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
    // A nullable DOMString: null and undefined both mean the empty string here.
    const nextValue = value == null ? "" : String(value);
    this._replaceData(nextValue, 0, 0xffffffff, nextValue.length);
  }

  /**
   * Sets character data to `nextValue`, the result of replacing `count` code
   * units at `offset` with `added` code units; the native store moves live
   * range boundary points as replace data does.
   */
  _replaceData(nextValue: string, offset: number, count: number, added: number): void {
    if (!hasMutationObservers()) {
      this._document._native.replaceNodeData(this._id, nextValue, offset, count, added);
      if (isCharacterDataNodeType(this.nodeType)) {
        this._document._bumpMutationVersion();
      }
      return;
    }

    const oldValue = this.nodeValue;
    this._document._native.replaceNodeData(this._id, nextValue, offset, count, added);
    if (isCharacterDataNodeType(this.nodeType)) {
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
    if (isCharacterDataNodeType(this.nodeType)) {
      return this.nodeValue ?? "";
    }
    if (this.nodeType === 9 || this.nodeType === 10) {
      return null as unknown as string;
    }
    const pendingInit = this._pendingInit;
    if (pendingInit?.hasTextContent) {
      return pendingInit.textContent;
    }
    const mutationVersion = this._document._treeVersion();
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
    // Documents and doctypes have no text content to set.
    if (this.nodeType === 9 || this.nodeType === 10) {
      return;
    }
    // A nullable DOMString: null and undefined both mean the empty string here.
    const nextValue = value == null ? "" : String(value);
    const characterData = isCharacterDataNodeType(this.nodeType);
    if (!characterData) {
      blurRemovedFocusInChildren(this);
    }
    if (characterData) {
      if (!hasMutationObservers()) {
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

    const hasObservers = hasMutationObservers();
    if (hasObservers) {
      this.#replaceAllObserved(nextValue === "" ? null : this._document.createTextNode(nextValue));
      return;
    }

    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (canDeferElementInit(this, hasObservers, hasCustomElements)) {
      setPendingElementTextContent(this as unknown as Element, nextValue);
      this._document._bumpMutationVersion();
      this.#textContentCache = nextValue;
      this.#textContentCacheVersion = this._document._treeVersion();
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
    const document = this._document;
    const id = document._links.read(this._id, LINK_PARENT);
    if (id === undefined) {
      const nativeId = document._native.parentNode(this._id);
      return nativeId == null ? null : document._wrap(nativeId);
    }
    return id === null ? null : document._wrap(id);
  }

  /** The id of this node's parent, or null, without making its wrapper. */
  _parentId(): NodeId | null {
    const id = this._document._links.read(this._id, LINK_PARENT);
    return id === undefined ? (this._document._native.parentNode(this._id) ?? null) : id;
  }

  get parentElement(): Element | null {
    const parent = this.parentNode;
    return parent instanceof Element ? parent : null;
  }

  get isConnected(): boolean {
    const document = this._document;
    return document._links.isConnected(this._id) ?? document._native.isConnected(this._id);
  }

  get firstChild(): Node | null {
    flushPendingElementInit(this);
    const document = this._document;
    const id = document._links.read(this._id, LINK_FIRST_CHILD);
    if (id === undefined) {
      const nativeId = document._native.firstChild(this._id);
      return nativeId == null ? null : document._wrap(nativeId);
    }
    return id === null ? null : document._wrap(id);
  }

  get lastChild(): Node | null {
    flushPendingElementInit(this);
    const document = this._document;
    const id = document._links.read(this._id, LINK_LAST_CHILD);
    if (id === undefined) {
      const nativeId = document._native.lastChild(this._id);
      return nativeId == null ? null : document._wrap(nativeId);
    }
    return id === null ? null : document._wrap(id);
  }

  get nextSibling(): Node | null {
    const document = this._document;
    const id = document._links.read(this._id, LINK_NEXT_SIBLING);
    if (id === undefined) {
      const nativeId = document._native.nextSibling(this._id);
      return nativeId == null ? null : document._wrap(nativeId);
    }
    return id === null ? null : document._wrap(id);
  }

  get previousSibling(): Node | null {
    const document = this._document;
    const id = document._links.read(this._id, LINK_PREVIOUS_SIBLING);
    if (id === undefined) {
      const nativeId = document._native.previousSibling(this._id);
      return nativeId == null ? null : document._wrap(nativeId);
    }
    return id === null ? null : document._wrap(id);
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
        const document = this._document;
        return document._links.childIds(this._id) ?? document._native.childNodes(this._id);
      },
      undefined,
      { namedItemMode: "none", treeOnly: true, owner: this }
    );
    return this.#childNodesList;
  }

  hasChildNodes(): boolean {
    const pendingInit = this._pendingInit;
    if (pendingInit?.hasTextContent) {
      return pendingInit.textContent !== "";
    }
    return this.firstChild !== null;
  }

  appendChild<T extends Node>(child: T): T {
    if (runtimeStats.enabled) {
      recordOperation("appendChild");
    }
    return this._appendChild(child);
  }

  /** appendChild() for internal insertions; see _insertBefore(). */
  _appendChild<T extends Node>(child: T, suppressObservers = false): T {
    this.#assertInsertable(child, "appendChild");
    flushPendingElementInit(this);
    child = this.#adoptForMutation(child);
    const childMayHaveCustomElementCandidates = customElementSubtreeMayHaveCandidates(child);
    const slotSnapshot = slotChangeSnapshotForHost(this, child);
    const hasObservers = hasMutationObservers();
    const hasCustomElements =
      this._document._mayRunCustomElementReactions() ||
      child._document._mayRunCustomElementReactions();
    if (child instanceof DocumentFragment) {
      if (!hasObservers && !hasCustomElements) {
        const connected = this.isConnected;
        const scripts =
          connected && scriptEvaluationEnabledForNode(this) ? scriptElementsInSubtree(child) : [];
        if (connected) {
          this._document._installWindowNamedPropertiesForSubtree(child);
        }
        // Read the fragment's controls before the insertion empties it.
        const formInsertion = this._document._formNamedPropertiesForInsertion(this._id, [
          child._nativeId
        ]);
        // False when nothing moved, else true or the radios the insertion unchecks.
        let moved: boolean | NodeId[] = false;
        try {
          moved = this._document._native.appendDocumentFragment(this._id, child._nativeId);
        } catch (error) {
          this.#rethrowAppendMutationError(child, error);
        }
        if (moved !== false) {
          this._document._bumpMutationVersion();
          if (formInsertion) {
            addFormNamedProperties(formInsertion);
          }
          if (moved !== true) {
            this._document._uncheckRadios(moved);
          }
          if (childMayHaveCustomElementCandidates) {
            markCustomElementCandidateSubtree(this);
            queueCustomElementUpgradesInSubtree(this);
          }
          runConnectedScripts(scripts);
        }
        notifySlotChanges(slotSnapshot);
        return child;
      }
      if (hasObservers) {
        const previousSibling = this.lastChild;
        const nodes = this.#insertFragmentChildren(child, null);
        if (!suppressObservers && nodes.length > 0) {
          notifyMutation(childListRecord(this, nodes, [], previousSibling, null));
        }
        return child;
      }
      while (child.firstChild) {
        this._appendChild(child.firstChild);
      }
      return child;
    }
    if (!hasObservers && !hasCustomElements) {
      let appendedPendingInit = false;
      let uncheckedRadios: NodeId[] | null = null;
      try {
        appendedPendingInit = appendPendingElementInit(this, child);
        if (!appendedPendingInit) {
          flushPendingElementInit(child);
          uncheckedRadios = this._document._native.appendChild(this._id, child._nativeId);
        }
      } catch (error) {
        this.#rethrowAppendMutationError(child, error);
      }
      this._document._bumpMutationVersion();
      this.#installWindowNamedPropertiesForInsertedNode(child);
      this.#addInsertedFormNamedProperties(child);
      if (appendedPendingInit) {
        this.#uncheckRadiosForInitAppend(child);
      } else if (uncheckedRadios !== null) {
        this._document._uncheckRadios(uncheckedRadios);
      }
      notifySlotChanges(slotSnapshot);
      notifyConnectedSlotChanges(child);
      if (childMayHaveCustomElementCandidates) {
        markCustomElementCandidateSubtree(this);
      }
      if (
        childMayHaveCustomElementCandidates ||
        (!appendedPendingInit && (!(child instanceof HTMLElement) || child.localName.includes("-")))
      ) {
        queueCustomElementUpgradesInSubtree(child);
      }
      return child;
    }
    // A child that deferred its init while observers were active (it had no parent, so
    // none could see it) still takes it in the append's native call.
    const withPendingInit = !hasCustomElements && child._pendingInit !== null;
    if (!withPendingInit) {
      flushPendingElementInit(child);
    }
    const oldParent = hasCustomElements ? child.parentNode : null;
    const wasConnected = hasCustomElements && child.isConnected;
    const removal = hasObservers && !suppressObservers ? removalRecordForMove(child) : null;
    let uncheckedRadios: NodeId[] | null = null;
    let appendedPendingInit = false;
    try {
      if (withPendingInit && appendPendingElementInit(this, child)) {
        appendedPendingInit = true;
      } else {
        flushPendingElementInit(child);
        uncheckedRadios = this._document._native.appendChild(this._id, child._nativeId);
      }
    } catch (error) {
      this.#rethrowAppendMutationError(child, error);
    }
    this._document._bumpMutationVersion();
    this.#installWindowNamedPropertiesForInsertedNode(child);
    this.#addInsertedFormNamedProperties(child);
    if (appendedPendingInit) {
      this.#uncheckRadiosForInitAppend(child);
    } else if (uncheckedRadios !== null) {
      this._document._uncheckRadios(uncheckedRadios);
    }
    if (hasCustomElements) {
      notifyCustomElementReparented(child, oldParent, wasConnected);
    }
    if (childMayHaveCustomElementCandidates) {
      markCustomElementCandidateSubtree(this);
    }
    if (hasObservers && !suppressObservers) {
      if (removal) {
        notifyMutation(removal);
      }
      notifyMutation({
        type: "childList",
        target: this,
        addedNodes: [child],
        removedNodes: [],
        attributeName: null,
        oldValue: null,
        previousSibling: child.previousSibling,
        nextSibling: null
      });
    }
    notifySlotChanges(slotSnapshot);
    notifyConnectedSlotChanges(child);
    queueCustomElementUpgradesInSubtree(child);
    return child;
  }

  append(...nodes: NodeInput[]): void {
    this.#append(nodes);
  }

  #append(nodes: NodeInput[]): void {
    nodes = nodesOrStrings(nodes);
    this.#assertAllInsertable(nodes, "append");
    flushPendingElementInit(this);
    if (!hasMutationObservers() && !this._document._hasCustomElementDefinitions()) {
      const children = this.#toMutationNodes(nodes);
      if (children && children.length > 0) {
        for (const child of children) {
          flushPendingElementInit(child);
        }
        // False when nothing moved, else true or the radios the insertion unchecks.
        const moved = this._document._native.appendChildren(
          this._id,
          children.map((node) => node._nativeId)
        );
        if (moved !== false) {
          this._document._bumpMutationVersion();
          for (const child of children) {
            this.#installWindowNamedPropertiesForInsertedNode(child);
          }
          this.#addInsertedFormNamedPropertiesForAll(children);
          if (moved !== true) {
            this._document._uncheckRadios(moved);
          }
        }
        return;
      }
    }
    if (nodes.length > 1 && hasMutationObservers()) {
      // Several nodes go in through one fragment, so observers get one record for them all.
      this._appendChild(this.#convertNodesIntoNode(nodes));
      return;
    }
    for (const node of nodes) {
      this._appendChild(this.#toNode(node));
    }
  }

  prepend(...nodes: NodeInput[]): void {
    nodes = nodesOrStrings(nodes);
    this.#assertAllInsertable(nodes, "prepend");
    if (nodes.length > 1 && hasMutationObservers()) {
      const node = this.#convertNodesIntoNode(nodes);
      this._insertBefore(node, this.firstChild);
      return;
    }
    const reference = this.firstChild;
    for (const node of nodes) {
      this._insertBefore(this.#toNode(node), reference);
    }
  }

  /**
   * Moves `node` before `child` (or to the end) keeping its state: focus
   * stays, and custom elements get connectedMoveCallback rather than being
   * disconnected and connected. Both must share a shadow-including root.
   */
  moveBefore<T extends Node>(node: T, child: Node | null): void {
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to execute 'moveBefore' on '${this.constructor.name}': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    if (!(node instanceof Node) || (child !== null && !(child instanceof Node))) {
      throw new TypeError(
        `Failed to execute 'moveBefore' on '${this.constructor.name}': parameter ${node instanceof Node ? 2 : 1} is not of type 'Node'.`
      );
    }
    const fail = (message: string, name: string): never => {
      throw new DOMException(
        `Failed to execute 'moveBefore' on '${this.constructor.name}': ${message}`,
        name
      );
    };
    if (
      !(this instanceof Element || this instanceof Document || this instanceof DocumentFragment)
    ) {
      fail("This node type does not support this method.", "HierarchyRequestError");
    }
    if (shadowIncludingRoot(node) !== shadowIncludingRoot(this)) {
      fail(
        "The node to be moved and the new parent must be in the same shadow-including root.",
        "HierarchyRequestError"
      );
    }
    if (isHostIncludingInclusiveAncestor(node, this)) {
      fail("The new child element contains the parent.", "HierarchyRequestError");
    }
    if (child && child.parentNode !== this) {
      fail(
        "The node before which the new node is to be inserted is not a child of this node.",
        "NotFoundError"
      );
    }
    if (!(node instanceof Element || node instanceof CharacterData)) {
      fail("The node to be moved must be an element or character data.", "HierarchyRequestError");
    }
    if (this instanceof Document) {
      if (node instanceof Text) {
        fail(
          "Nodes of type '#text' may not be inserted inside nodes of type '#document'.",
          "HierarchyRequestError"
        );
      }
      if (
        node instanceof Element &&
        (this.documentElement !== null ||
          child?.nodeType === Node.DOCUMENT_TYPE_NODE ||
          (child !== null && doctypeFollows(child)))
      ) {
        fail("Only one element on document allowed.", "HierarchyRequestError");
      }
    }
    const reference = child === node ? node.nextSibling : child;
    runAsMove(node, () => this._insertBefore(node, reference));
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
    if (!(child instanceof Node)) {
      throw new TypeError(
        "Failed to execute 'insertBefore' on 'Node': parameter 1 is not of type 'Node'."
      );
    }
    if (referenceNode != null && !(referenceNode instanceof Node)) {
      throw new TypeError(
        "Failed to execute 'insertBefore' on 'Node': parameter 2 is not of type 'Node'."
      );
    }
    return this._insertBefore(child, referenceNode);
  }

  /**
   * The DOM Standard's "pre-insert" with insertBefore()'s checks. Internal
   * insertions (before(), replaceChild(), textContent, ranges, cloning and the
   * other algorithms) call this, and _appendChild(), instead of the public
   * methods, so a page that patches insertBefore() or appendChild() sees only
   * its own calls, as in Chromium.
   */
  _insertBefore<T extends Node>(
    child: T,
    referenceNode: Node | null,
    suppressObservers = false
  ): T {
    this.#assertInsertable(child, "insertBefore", referenceNode);
    flushPendingElementInit(this);
    child = this.#adoptForMutation(child);
    if (referenceNode) {
      this.#assertSameDocument(referenceNode);
      if (referenceNode.parentNode !== this) {
        throw new DOMException(
          "Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.",
          "NotFoundError"
        );
      }
    }
    const hasObservers = hasMutationObservers();
    const hasCustomElements =
      this._document._mayRunCustomElementReactions() ||
      child._document._mayRunCustomElementReactions();
    if (child instanceof DocumentFragment) {
      if (!hasObservers && !hasCustomElements) {
        const connected = this.isConnected;
        const scripts =
          connected && scriptEvaluationEnabledForNode(this) ? scriptElementsInSubtree(child) : [];
        if (connected) {
          this._document._installWindowNamedPropertiesForSubtree(child);
        }
        // Read the fragment's controls before the insertion empties it.
        const formInsertion = this._document._formNamedPropertiesForInsertion(this._id, [
          child._nativeId
        ]);
        // False when nothing moved, else true or the radios the insertion unchecks.
        const moved = this._document._native.insertDocumentFragment(
          this._id,
          child._nativeId,
          referenceNode?._nativeId ?? null
        );
        if (moved !== false) {
          this._document._bumpMutationVersion();
          if (formInsertion) {
            addFormNamedProperties(formInsertion);
          }
          if (moved !== true) {
            this._document._uncheckRadios(moved);
          }
          runConnectedScripts(scripts);
        }
        return child;
      }
      if (hasObservers) {
        const previousSibling = referenceNode ? referenceNode.previousSibling : this.lastChild;
        const nodes = this.#insertFragmentChildren(child, referenceNode);
        if (!suppressObservers && nodes.length > 0) {
          notifyMutation(childListRecord(this, nodes, [], previousSibling, referenceNode));
        }
        return child;
      }
      while (child.firstChild) {
        this._insertBefore(child.firstChild, referenceNode);
      }
      return child;
    }
    flushPendingElementInit(child);
    if (!hasObservers && !hasCustomElements) {
      const uncheckedRadios = this._document._native.insertBefore(
        this._id,
        child._nativeId,
        referenceNode?._nativeId ?? null
      );
      this._document._bumpMutationVersion();
      this.#installWindowNamedPropertiesForInsertedNode(child);
      this.#addInsertedFormNamedProperties(child);
      if (uncheckedRadios !== null) {
        this._document._uncheckRadios(uncheckedRadios);
      }
      return child;
    }
    const oldParent = hasCustomElements ? child.parentNode : null;
    const wasConnected = hasCustomElements && child.isConnected;
    const removal = hasObservers && !suppressObservers ? removalRecordForMove(child) : null;
    const uncheckedRadios = this._document._native.insertBefore(
      this._id,
      child._nativeId,
      referenceNode?._nativeId ?? null
    );
    this._document._bumpMutationVersion();
    this.#installWindowNamedPropertiesForInsertedNode(child);
    this.#addInsertedFormNamedProperties(child);
    if (uncheckedRadios !== null) {
      this._document._uncheckRadios(uncheckedRadios);
    }
    if (hasCustomElements) {
      notifyCustomElementReparented(child, oldParent, wasConnected);
    }
    if (hasObservers && !suppressObservers) {
      if (removal) {
        notifyMutation(removal);
      }
      notifyMutation({
        type: "childList",
        target: this,
        addedNodes: [child],
        removedNodes: [],
        attributeName: null,
        oldValue: null,
        previousSibling: child.previousSibling,
        // insertBefore(x, x) inserts before x's next sibling.
        nextSibling: referenceNode === child ? child.nextSibling : (referenceNode ?? null)
      });
    }
    return child;
  }

  removeChild<T extends Node>(child: T): T {
    if (runtimeStats.enabled) {
      recordOperation("removeChild");
    }
    if (!(child instanceof Node)) {
      throw new TypeError(
        "Failed to execute 'removeChild' on 'Node': parameter 1 is not of type 'Node'."
      );
    }
    // A blur or focusout listener may have moved the child already.
    if (child.parentNode !== this || !this._removeChild(child)) {
      throw new DOMException(
        "Failed to execute 'removeChild' on 'Node': The node to be removed is not a child of this node.",
        "NotFoundError"
      );
    }
    return child;
  }

  /**
   * The DOM Standard's "remove" algorithm for a child of this node. remove(),
   * replaceChild(), textContent, innerHTML, ranges and the other internal
   * removals call this instead of removeChild(), so a page that patches
   * removeChild() sees only its own calls, as in Chromium. Returns false when a
   * blur or focusout listener moved the child out of this node first.
   * `suppressObservers` is the DOM Standard's suppress observers flag: the
   * caller queues one record for the whole replacement.
   */
  _removeChild(child: Node, suppressObservers = false): boolean {
    flushPendingElementInit(this);
    flushPendingElementInit(child);
    this.#assertSameDocument(child);
    blurRemovedFocus(child);
    if (child.parentNode !== this) {
      return false;
    }
    const slotSnapshot = slotChangeSnapshotForHost(this, child);
    const hasCustomElements = this._document._mayRunCustomElementReactions();
    const wasConnected = hasCustomElements && child.isConnected;
    if (suppressObservers || !hasMutationObservers()) {
      this._document._native.removeChild(this._id, child._nativeId);
      this._document._bumpMutationVersion();
      if (hasCustomElements && wasConnected) {
        notifyCustomElementDisconnected(child);
      }
      cancelCustomElementUpgradesInSubtree(child);
      notifySlotChanges(slotSnapshot);
      return true;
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
    return true;
  }

  replaceChild<T extends Node>(newChild: Node, oldChild: T): T {
    if (runtimeStats.enabled) {
      recordOperation("replaceChild");
    }
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to execute 'replaceChild' on 'Node': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    return this._replaceChild(newChild, oldChild);
  }

  /** replaceChild() for internal replacements; see _insertBefore(). */
  _replaceChild<T extends Node>(newChild: Node, oldChild: T): T {
    this.#assertInsertable(newChild, "replaceChild", oldChild, oldChild);
    flushPendingElementInit(this);
    flushPendingElementInit(oldChild);
    newChild = this.#adoptForMutation(newChild);
    this.#assertSameDocument(oldChild);
    if (newChild === oldChild) {
      // The DOM Standard (and Chromium) still remove and reinsert the node, so live
      // ranges and mutation observers see both steps; the reference child is its next sibling.
      const next = oldChild.nextSibling;
      this._removeChild(oldChild);
      this._insertBefore(oldChild, next);
      return oldChild;
    }
    flushPendingElementInit(newChild);
    if (hasMutationObservers()) {
      this.#replaceChildObserved(newChild, oldChild);
      return oldChild;
    }
    if (newChild instanceof DocumentFragment) {
      if (this instanceof Document) {
        // The fragment may hold the replacement document element, which a document only
        // accepts once the old one is gone; validity was checked against the replacement.
        const next = oldChild.nextSibling;
        this._removeChild(oldChild);
        this._insertBefore(newChild, next);
        return oldChild;
      }
      this._insertBefore(newChild, oldChild);
      this._removeChild(oldChild);
      return oldChild;
    }
    const hasCustomElements =
      this._document._mayRunCustomElementReactions() ||
      newChild._document._mayRunCustomElementReactions();
    const oldWasConnected = hasCustomElements && oldChild.isConnected;
    const newOldParent = hasCustomElements ? newChild.parentNode : null;
    const newWasConnected = hasCustomElements && newChild.isConnected;
    const uncheckedRadios = this._document._native.replaceChild(
      this._id,
      newChild._nativeId,
      oldChild._nativeId
    );
    this._document._bumpMutationVersion();
    this.#installWindowNamedPropertiesForInsertedNode(newChild);
    this.#addInsertedFormNamedProperties(newChild);
    if (uncheckedRadios !== null) {
      this._document._uncheckRadios(uncheckedRadios);
    }
    if (hasCustomElements && oldWasConnected) {
      notifyCustomElementDisconnected(oldChild);
    }
    if (hasCustomElements) {
      notifyCustomElementReparented(newChild, newOldParent, newWasConnected);
    }
    return oldChild;
  }

  /**
   * The DOM Standard's "replace" under observers: `newChild` leaves its old
   * parent (that record comes first), `oldChild` goes, and one record holds
   * both, with `oldChild`'s siblings, as in Chromium.
   */
  #replaceChildObserved(newChild: Node, oldChild: Node): void {
    let reference = oldChild.nextSibling;
    if (reference === newChild) {
      reference = newChild.nextSibling;
    }
    let previousSibling = oldChild.previousSibling;
    if (previousSibling === newChild) {
      previousSibling = newChild.previousSibling;
    }
    // Read before oldChild goes: newChild leaves its parent first.
    const removal = removalRecordForMove(newChild);
    const removed = this._removeChild(oldChild, true);
    const addedNodes = this.#insertSuppressed(newChild, reference, removal);
    notifyMutation(
      childListRecord(this, addedNodes, removed ? [oldChild] : [], previousSibling, reference)
    );
  }

  /**
   * The DOM Standard's "replace all" under observers: this node's children go
   * and `node` (a fragment's children, or none) comes in, with one record for
   * both and null siblings, as in Chromium.
   */
  #replaceAllObserved(node: Node | null): void {
    if (node) {
      node = this.#adoptForMutation(node);
    }
    const removedNodes = Array.from(this.childNodes);
    for (const child of removedNodes) {
      this._removeChild(child, true);
    }
    const addedNodes =
      node === null ? [] : this.#insertSuppressed(node, null, removalRecordForMove(node));
    if (addedNodes.length > 0 || removedNodes.length > 0) {
      notifyMutation(childListRecord(this, addedNodes, removedNodes, null, null));
    }
  }

  /**
   * The DOM Standard's insert with the suppress observers flag, for callers
   * that queue one record themselves. A node other than a fragment leaves its
   * old parent first, with `removal`, the record its caller read for that.
   * Returns the inserted nodes.
   */
  #insertSuppressed(
    node: Node,
    reference: Node | null,
    removal: Parameters<typeof notifyMutation>[0] | null
  ): Node[] {
    if (node instanceof DocumentFragment) {
      return this.#insertFragmentChildren(node, reference);
    }
    if (removal) {
      notifyMutation(removal);
    }
    if (reference) {
      this._insertBefore(node, reference, true);
    } else {
      this._appendChild(node, true);
    }
    return [node];
  }

  /**
   * Moves `fragment`'s children before `reference` (or to the end) under
   * observers. The fragment gets its one removal record; the insertions queue
   * none, since the caller queues one record for all of them. Returns the moved
   * nodes.
   */
  #insertFragmentChildren(fragment: DocumentFragment, reference: Node | null): Node[] {
    const nodes = Array.from(fragment.childNodes);
    if (nodes.length === 0) {
      return nodes;
    }
    notifyMutation(childListRecord(fragment, [], nodes, null, null));
    for (const node of nodes) {
      // A connected callback may have taken a later node out already.
      if (node.parentNode !== fragment) {
        continue;
      }
      if (reference) {
        this._insertBefore(node, reference, true);
      } else {
        this._appendChild(node, true);
      }
    }
    return nodes;
  }

  replaceChildren(...nodes: NodeInput[]): void {
    nodes = nodesOrStrings(nodes);
    if (runtimeStats.enabled) {
      recordOperation("replaceChildren");
    }
    this.#assertAllInsertable(nodes, "replaceChildren");
    flushPendingElementInit(this);
    blurRemovedFocusInChildren(this);
    const hasObservers = hasMutationObservers();
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (!hasObservers && !hasCustomElements) {
      const children = this.#toMutationNodes(nodes);
      if (children) {
        for (const child of children) {
          flushPendingElementInit(child);
        }
        // False when nothing moved, else true or the radios the insertion unchecks.
        const moved = this._document._native.replaceChildren(
          this._id,
          children.map((node) => node._nativeId)
        );
        if (moved !== false) {
          this._document._bumpMutationVersion();
          for (const child of children) {
            this.#installWindowNamedPropertiesForInsertedNode(child);
          }
          this.#addInsertedFormNamedPropertiesForAll(children);
          if (moved !== true) {
            this._document._uncheckRadios(moved);
          }
        }
        return;
      }
    }
    if (hasObservers) {
      this.#replaceAllObserved(nodes.length === 0 ? null : this.#convertNodesIntoNode(nodes));
      return;
    }

    this._document._native.clearChildren(this._id);
    this._document._bumpMutationVersion();
    this.#append(nodes);
  }

  cloneNode(deep = false): Node {
    flushPendingElementInit(this);
    const cloneId = this._document._native.cloneNode(this._id, deep);
    this._document._copyClonedElementNames(this._id, cloneId, Boolean(deep));
    const document = this._document;
    // The copy's custom elements are created un-upgraded, then upgraded by
    // clone's upgrade reactions before cloneNode() returns.
    document._customElementConstructionSuppressed++;
    let clone: Node;
    try {
      clone = document._wrap(cloneId);
      copyCloneState(this, clone, Boolean(deep));
    } finally {
      document._customElementConstructionSuppressed--;
    }
    if (deep && customElementSubtreeMayHaveCandidates(this)) {
      markCustomElementCandidateSubtree(clone);
    }
    if (!document._hasCustomElementDefinitions()) {
      return clone;
    }
    upgradeCustomElementsInSubtree(clone);
    return document._wrap(cloneId);
  }

  contains(other: Node | null): boolean {
    if (!other || other._document !== this._document) {
      return false;
    }
    return this._document._contains(this._id, other._nativeId);
  }

  getRootNode(options?: { composed?: boolean }): Node {
    // One native call finds the root, instead of a wrapper per ancestor.
    const document = this._document;
    const rootId = document._native.rootNode(this._id);
    const current = rootId === this._id ? (this as Node) : (document._wrap(rootId) as Node);
    if (options?.composed && current instanceof ShadowRoot && current.host.isConnected) {
      return current.host.getRootNode(options);
    }
    return current;
  }

  isSameNode(other: Node | null): boolean {
    return this === other;
  }

  isEqualNode(other: Node | null): boolean {
    if (!other || this.nodeType !== other.nodeType) {
      return false;
    }
    // The DOM standard's "equals": each node type compares its own fields.
    switch (this.nodeType) {
      case Node.DOCUMENT_TYPE_NODE: {
        const doctype = this as unknown as DocumentType;
        const otherDoctype = other as unknown as DocumentType;
        if (
          doctype.name !== otherDoctype.name ||
          doctype.publicId !== otherDoctype.publicId ||
          doctype.systemId !== otherDoctype.systemId
        ) {
          return false;
        }
        break;
      }
      case Node.ELEMENT_NODE: {
        const element = this as unknown as Element;
        const otherElement = other as unknown as Element;
        if (
          element.namespaceURI !== otherElement.namespaceURI ||
          element.prefix !== otherElement.prefix ||
          element.localName !== otherElement.localName
        ) {
          return false;
        }
        // Without stored Attr records every attribute is in no namespace, so names and
        // values are enough, and reading `attributes` would create the records.
        if (!elementAttributeNodes.has(element) && !elementAttributeNodes.has(otherElement)) {
          const names = element.getAttributeNames();
          if (names.length !== otherElement.getAttributeNames().length) {
            return false;
          }
          for (const name of names) {
            if (getAttributeOf(element, name) !== getAttributeOf(otherElement, name)) {
              return false;
            }
          }
          break;
        }
        const attributes = element.attributes;
        const otherAttributes = otherElement.attributes;
        if (attributes.length !== otherAttributes.length) {
          return false;
        }
        for (let index = 0; index < attributes.length; index++) {
          const attribute = attributes[index]!;
          const match = otherElement.getAttributeNodeNS(
            attribute.namespaceURI,
            attribute.localName
          );
          if (!match || match.value !== attribute.value) {
            return false;
          }
        }
        break;
      }
      case Node.PROCESSING_INSTRUCTION_NODE:
        if (
          (this as unknown as { target: string }).target !==
            (other as unknown as { target: string }).target ||
          this.nodeValue !== other.nodeValue
        ) {
          return false;
        }
        break;
      case Node.TEXT_NODE:
      case Node.CDATA_SECTION_NODE:
      case Node.COMMENT_NODE:
        if (this.nodeValue !== other.nodeValue) {
          return false;
        }
        break;
    }

    let child = this.firstChild;
    let otherChild = other.firstChild;
    while (child && otherChild) {
      if (!child.isEqualNode(otherChild)) {
        return false;
      }
      child = child.nextSibling;
      otherChild = otherChild.nextSibling;
    }
    return child === null && otherChild === null;
  }

  lookupPrefix(namespace: string | null): string | null {
    return lookupNamespacePrefix(this, namespace);
  }

  lookupNamespaceURI(prefix: string | null): string | null {
    return lookupNamespaceURIFor(this, prefix);
  }

  isDefaultNamespace(namespace: string | null): boolean {
    return isDefaultNamespaceOf(this, namespace);
  }

  compareDocumentPosition(other: Node): number {
    if (this === other) {
      return 0;
    }
    if (other._document !== this._document) {
      // Nodes of different documents are in different trees, ordered by
      // document so that comparing the other way gives the opposite answer.
      return (
        Node.DOCUMENT_POSITION_DISCONNECTED |
        (documentSerial(this._document) < documentSerial(other._document)
          ? Node.DOCUMENT_POSITION_FOLLOWING
          : Node.DOCUMENT_POSITION_PRECEDING) |
        Node.DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC
      );
    }
    return this._document._compareDocumentPosition(this._id, other._nativeId);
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

    // As the DOM Standard has it, so observers see its records in order.
    let child = this.firstChild;
    while (child) {
      if (child.nodeType !== Node.TEXT_NODE) {
        child.normalize();
        child = child.nextSibling;
        continue;
      }
      const length = (child.nodeValue ?? "").length;
      if (length === 0) {
        const next = child.nextSibling;
        this._removeChild(child);
        child = next;
        continue;
      }
      const merged: Node[] = [];
      let data = "";
      let sibling = child.nextSibling;
      while (sibling?.nodeType === Node.TEXT_NODE) {
        merged.push(sibling);
        data += sibling.nodeValue ?? "";
        sibling = sibling.nextSibling;
      }
      if (merged.length === 0) {
        child = sibling;
        continue;
      }
      replaceCharacterData(child, length, 0, data);
      let mergedLength = length;
      for (const node of merged) {
        this._document._native.mergeTextRanges(child._nativeId, node._nativeId, mergedLength);
        mergedLength += (node.nodeValue ?? "").length;
      }
      for (const node of merged) {
        this._removeChild(node);
      }
      child = sibling;
    }
  }

  remove(): void {
    this.parentNode?._removeChild(this);
  }

  // before(), after() and replaceWith() insert next to the first sibling that
  // is not among the nodes, as the DOM Standard has it, so passing the
  // context node's own siblings works.
  before(...nodes: NodeInput[]): void {
    const only = nodes.length === 1 ? nodes[0] : undefined;
    if (only instanceof Node) {
      // One node, the common case: its viable previous sibling is this node's previous
      // sibling unless that is the node itself, so it goes right before this node. Compare
      // ids rather than wrap the sibling.
      const parent = this.parentNode;
      if (!parent) {
        return;
      }
      if (this._document._native.previousSibling(this._id) !== only._nativeId) {
        parent.#assertInsertable(only, "before");
        parent._insertBefore(only, this);
        return;
      }
    }
    nodes = nodesOrStrings(nodes);
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    parent.#assertAllInsertable(nodes, "before");
    let previous = this.previousSibling;
    while (previous && nodes.includes(previous)) {
      previous = previous.previousSibling;
    }
    const node = parent.#convertNodesIntoNode(nodes);
    parent._insertBefore(node, previous ? previous.nextSibling : parent.firstChild);
  }

  after(...nodes: NodeInput[]): void {
    nodes = nodesOrStrings(nodes);
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    parent.#assertAllInsertable(nodes, "after");
    const next = this.#viableNextSibling(nodes);
    parent._insertBefore(parent.#convertNodesIntoNode(nodes), next);
  }

  replaceWith(...nodes: NodeInput[]): void {
    nodes = nodesOrStrings(nodes);
    const parent = this.parentNode;
    if (!parent) {
      return;
    }
    parent.#assertAllInsertable(nodes, "replaceWith");
    const next = this.#viableNextSibling(nodes);
    const node = parent.#convertNodesIntoNode(nodes);
    if (this.parentNode === parent) {
      parent._replaceChild(node, this);
    } else {
      parent._insertBefore(node, next);
    }
  }

  #viableNextSibling(nodes: readonly NodeInput[]): Node | null {
    let next = this.nextSibling;
    while (next && nodes.includes(next)) {
      next = next.nextSibling;
    }
    return next;
  }

  // The DOM Standard's "convert nodes into a node": one node as is, several
  // in a fragment, strings as Text nodes.
  #convertNodesIntoNode(nodes: readonly NodeInput[]): Node {
    if (nodes.length === 1) {
      return this.#toNode(nodes[0]!);
    }
    const fragment = this._document.createDocumentFragment();
    for (const node of nodes) {
      fragment._appendChild(this.#toNode(node));
    }
    return fragment;
  }

  /**
   * The event path from this node to its root, then the window when the root is a document
   * shown in it.
   *
   * An ancestor without a wrapper cannot have listeners or handler properties, so while no
   * `on*` attribute or custom element could change that, it is left as a null entry and
   * created only if `_resolveEventPathEntry` finds it needed.
   */
  _eventPath(event?: Event): (EventTarget | null)[] {
    const canUseCache = !event?.composed;
    const document = this._document;
    const mutationVersion = document._mutationVersion();
    if (canUseCache && this.#eventPathCacheVersion === mutationVersion && this.#eventPathCache) {
      const cached = this.#eventPathCache;
      const lazyPath = lazyEventPaths.get(cached);
      if (lazyPath !== undefined) {
        // This dispatch's listeners may free the skipped ancestors otherwise.
        lazyPath.document._links.pinBriefly(lazyPath.ids);
      }
      return cached;
    }
    // The native ancestor walk does not know slots, so documents with shadow
    // trees take the walk below, which follows each slottable to its slot.
    if (canUseCache && !document._hasShadowRoots()) {
      try {
        const ids = document._native.ancestorPathIds(this._id);
        const lastIndex = ids.length - 1;
        const skipUnwrapped =
          lastIndex > 1 &&
          !document._hasCustomElementDefinitions() &&
          !document._mayHaveEventHandlerAttribute(null);
        const path: (EventTarget | null)[] = [this];
        let skipped = false;
        for (let index = 1; index <= lastIndex; index++) {
          const id = ids[index];
          if (skipUnwrapped && index < lastIndex) {
            const wrapper = document._existingWrapper(id) ?? null;
            skipped ||= wrapper === null;
            path.push(wrapper);
          } else {
            path.push(document._wrap(id));
          }
        }
        if (skipped) {
          // Wrapped later, after listeners may have removed and freed them otherwise. Only
          // dispatches resolve them, and the path is reused only while the tree is unchanged,
          // when nothing in it can be freed: pinned per dispatch, not while the path lives,
          // which the target's cache keeps as long as the target (a cycle through the pins).
          document._links.pinBriefly(ids);
          lazyEventPaths.set(path, { document, ids });
        }
        if (path[lastIndex] === document && document._isShownInWindow()) {
          path.push(document._associatedWindow);
        }
        this.#eventPathCache = path;
        this.#eventPathCacheVersion = mutationVersion;
        return path;
      } catch {
        // Fall back to the JS walk for detached or otherwise unusual native states.
      }
    }
    const path: EventTarget[] = [this];
    const root = this.getRootNode();
    let current: Node = this;
    while (true) {
      // An assigned slottable's parent in the event path is its slot.
      let next: Node | null = assignedSlotFor(current, false) ?? current.parentNode;
      if (!next && current instanceof ShadowRoot) {
        // A shadow root ends the path of an event that is not composed only
        // when the target is in its tree, not when the event came through a
        // slot from the host's light DOM.
        if (!event?.composed && current === root) {
          break;
        }
        next = current.host;
      }
      if (!next) {
        break;
      }
      path.push(next);
      current = next;
    }
    if (current === document && document._isShownInWindow()) {
      path.push(document._associatedWindow);
    }
    if (canUseCache) {
      this.#eventPathCache = path;
      this.#eventPathCacheVersion = mutationVersion;
    }
    return path;
  }

  /**
   * The target at `path[index]` for a path from `_eventPath`, wrapping a skipped ancestor when
   * it is needed: always if `force`, otherwise once it has a wrapper or could have a handler.
   * Returns null for a skipped ancestor that still cannot observe the event.
   */
  _resolveEventPathEntry(
    path: (EventTarget | null)[],
    index: number,
    force: boolean
  ): EventTarget | null {
    const entry = path[index];
    if (entry) {
      return entry;
    }
    const lazyPath = lazyEventPaths.get(path);
    const id = lazyPath?.ids[index];
    if (!lazyPath || id === undefined) {
      return null;
    }
    const { document } = lazyPath;
    const wrapper =
      document._existingWrapper(id) ??
      (force ||
      document._hasCustomElementDefinitions() ||
      document._mayHaveEventHandlerAttribute(null)
        ? document._wrap(id)
        : null);
    if (wrapper) {
      path[index] = wrapper;
    }
    return wrapper;
  }

  _clearEventPathCache(): void {
    this.#eventPathCache = null;
  }

  get _nativeId(): NodeId {
    return this._id;
  }

  #assertSameDocument(node: Node): void {
    if (node._document !== this._document) {
      throw new Error("Cross-document node mutations are not implemented");
    }
  }

  /**
   * Rejects a document as a node to insert under this node, as pre-insertion validity requires.
   * Callers check before adopting the node or moving any node, so a rejected call changes nothing.
   */
  #assertInsertable(
    node: NodeInput,
    method: string,
    child: Node | null = null,
    replaced: Node | null = null
  ): void {
    ensurePreInsertionValidity(this, node, child, method, replaced);
    // An inserted node's tree and the parent's become one, with one state (wrapper-groups.ts).
    if (this._lifetimeGroup !== null || (node instanceof Node && node._lifetimeGroup !== null)) {
      this._document._keepTreesForInsertion(this, node instanceof Node ? node : null);
    }
  }

  #assertAllInsertable(nodes: readonly NodeInput[], method: string): void {
    if (nodes.length === 1) {
      this.#assertInsertable(nodes[0], method);
      return;
    }
    // Several nodes are inserted as one fragment, which a document accepts
    // only with at most one element and no text.
    for (const node of nodes) {
      this.#assertInsertable(node, method);
    }
    if (this instanceof Document) {
      const elements = nodes.filter((node) => node instanceof Element).length;
      if (
        elements > 1 ||
        nodes.some((node) => typeof node === "string" || node instanceof Text) ||
        (elements === 1 && this.documentElement)
      ) {
        throw hierarchyRequestError(
          method,
          "Only one element and no text can be children of a document."
        );
      }
    }
  }

  /** Installs named properties on the wrapped forms above this node for inserted controls. */
  #addInsertedFormNamedProperties(inserted: Node): void {
    if (inserted instanceof Element && this._document._hasFormWrappers()) {
      this._document._addFormNamedPropertiesForInsertion(this._id, [inserted._nativeId]);
    }
  }

  #addInsertedFormNamedPropertiesForAll(inserted: readonly Node[]): void {
    if (this._document._hasFormWrappers()) {
      this._document._addFormNamedPropertiesForInsertion(
        this._id,
        inserted.map((node) => node._nativeId)
      );
    }
  }

  /** Unchecks the radios an inserted checked radio takes out of their group. */
  /**
   * After an append that applied the child's pending init: a checked radio in the child's
   * subtree unchecks its group. A childless element other than an input has none, and the
   * tree-link mirror tells without a napi call; React sets an element's attributes after
   * appending its children, so the child may have a subtree.
   */
  #uncheckRadiosForInitAppend(child: Node): void {
    if (
      child instanceof HTMLInputElement ||
      this._document._links.read(child._id, LINK_FIRST_CHILD) !== null
    ) {
      this.#uncheckRadiosForInsertedNode(child);
    }
  }

  #uncheckRadiosForInsertedNode(inserted: Node): void {
    this._document._uncheckRadiosForInsertion(this._id, inserted._nativeId, inserted._nativeId);
  }

  #adoptForMutation<T extends Node>(node: T): T {
    const targetDocument = this._document;
    if (!targetDocument || node._document === targetDocument) {
      return node;
    }
    return adoptNodeIntoDocument(targetDocument, node);
  }

  #toNode(node: NodeInput): Node {
    if (typeof node !== "string") {
      return node;
    }
    const text = this._document.createTextNode(node);
    // It is inserted here next: a tree the document holds weakly takes it now.
    if (this._lifetimeGroup !== null) {
      this._document._keepTreesForInsertion(this, text);
    }
    return text;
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

  #rethrowAppendMutationError(child: Node, error: unknown): never {
    const childCanContain =
      child.nodeType === Node.ELEMENT_NODE ||
      child.nodeType === Node.DOCUMENT_FRAGMENT_NODE ||
      child.nodeType === Node.DOCUMENT_NODE;
    if (childCanContain && child.contains(this)) {
      throw new DOMException(
        "Failed to execute 'appendChild' on 'Node': The new node is a parent of the node to insert to.",
        "HierarchyRequestError"
      );
    }
    throw error;
  }

  #installWindowNamedPropertiesForInsertedNode(node: Node): void {
    if (!(node instanceof Element) && !(node instanceof DocumentFragment)) {
      // Text inserted into a style element updates its sheet, which fires load.
      if (this instanceof HTMLStyleElement) {
        this._queueLoadEvent();
      }
      return;
    }
    const document = this._document;
    const runsScripts = scriptEvaluationEnabledForDocument(document);
    if (
      !runsScripts &&
      !(node instanceof HTMLIFrameElement) &&
      !(node instanceof HTMLLinkElement) &&
      !(node instanceof HTMLStyleElement) &&
      !(node instanceof HTMLMetaElement)
    ) {
      // Frameworks build detached subtrees bottom-up before inserting the root, so the
      // link mirror answers most insertions without a native call. Otherwise one native
      // call, which also asks whether this node is connected and returns null, allocating
      // nothing, for the many insertions with no ids or forms.
      if (document._links.isConnected(this._id) !== false) {
        document._installWindowNamedPropertiesForInsertion(this._id, node._nativeId);
      }
      return;
    }
    if (!this.isConnected) {
      return;
    }
    document._installWindowNamedPropertiesForSubtree(node);
    if (runsScripts) {
      runConnectedScripts(scriptElementsInSubtree(node));
    }
    if (node instanceof HTMLIFrameElement) {
      node._loadInitialDocument();
    } else if (node instanceof HTMLLinkElement) {
      node._processStylesheet();
    } else if (node instanceof HTMLStyleElement) {
      node._queueLoadEvent();
    } else if (node instanceof HTMLMetaElement) {
      node._processPragma();
    }
  }
}

Object.defineProperties(Node.prototype, {
  ELEMENT_NODE: { value: Node.ELEMENT_NODE },
  ATTRIBUTE_NODE: { value: Node.ATTRIBUTE_NODE },
  TEXT_NODE: { value: Node.TEXT_NODE },
  CDATA_SECTION_NODE: { value: Node.CDATA_SECTION_NODE },
  ENTITY_REFERENCE_NODE: { value: Node.ENTITY_REFERENCE_NODE },
  ENTITY_NODE: { value: Node.ENTITY_NODE },
  PROCESSING_INSTRUCTION_NODE: { value: Node.PROCESSING_INSTRUCTION_NODE },
  NOTATION_NODE: { value: Node.NOTATION_NODE },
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

// Read both slots into locals before constructing a wrapper or recursing.
const wrapMetadata = new Float64Array(2);
/** Node ids past this aren't mirrored or marked, so their wrappers sit in a `Map`. */
const MAX_DENSE_NODE_ID = 0x7fffffff;
/** A node id's slot index plus one (`NodeId::to_js_number`). */
const NODE_ID_INDEX_MASK = 0xffffff;
/** Wrappers made between sweeps of detached trees (`#sweepDetachedWrappers`). */
const WRAPPER_SWEEP_INTERVAL = 4096;
/** Ancestors `#groupOfTree` reads before it asks native-core. */
const MAX_GROUP_WALK = 32;

// document.location is [LegacyUnforgeable] (HTML, "The Document object"): an own,
// non-configurable accessor of each document, as in Chromium. It is null for a document
// without a browsing context: one from createDocument(), createHTMLDocument(),
// cloneNode() or DOMParser. Assigning it navigates ([PutForwards=href]).
const documentLocationDescriptor: PropertyDescriptor = {
  enumerable: true,
  configurable: false,
  get(this: Document): Location | null {
    return this.defaultView && !this._withoutBrowsingContext
      ? this._associatedWindow.location
      : null;
  },
  set(this: Document, value: unknown) {
    const location = this.location;
    if (location) {
      location.href = value as string;
    }
  }
};

export class Document extends Node {
  #children: HTMLCollection<Element> | null = null;
  readonly defaultView: Window;
  readonly _associatedWindow: Window;
  readonly implementation: DOMImplementation;
  _native: NativeDocumentBinding;
  /** The native tree links, read without a napi call; replaced with `_native`. */
  _links: TreeLinks;
  /** Wrappers by slot index (`#wrapperFor`); a wrapper whose id differs is another node's. */
  #wrappers: (Node | undefined)[] = [];
  /** Wrappers of ids past the mirrored range, which have no dense slot. */
  #wideWrappers: Map<NodeId, Node> | null = null;
  /** Wrappers adopted into another document, by their old id here. */
  #adoptedWrappers: Map<NodeId, Node> | null = null;
  /**
   * Wrappers of swept detached trees, held weakly (wrapper-groups.ts): the group of each slot's
   * wrapper, and the wrapper's position in it.
   */
  #weakGroups: (WeakRef<WrapperGroup | Node> | undefined)[] = [];
  #weakPositions: number[] = [];
  #weakCount = 0;
  #wrappersSinceSweep = 0;
  #groupRegistry: FinalizationRegistry<number[] | number> | null = null;
  /** The group of wrappers alone in their trees (`WrapperGroup.single`). */
  #singleGroup: WrapperGroup | null = null;
  /** Ids of collected groups, released to native-core in one call per batch. */
  #releasedIds: number[] = [];
  /** Advances when the native store is replaced, so releases for the old one are ignored. */
  #storeEpoch = 0;
  /** Whether a form has a wrapper, whose named properties insertions must then keep current. */
  #hasFormWrappers = false;
  #activeElement: Element | null = null;
  #selectorFocusIds: readonly NodeId[] = [];
  #selectorFocusVersion = -1;
  #selectorTargetId: NodeId | null = null;
  #selectorTargetHash: string | null = null;
  #selectorTargetVersion = -1;
  #documentNodeId: NodeId;
  #documentElementId: NodeId;
  #headId: NodeId;
  #bodyId: NodeId;
  #treeRootsVersion = -1;
  #mutationVersion = 0;
  #focusFixupQueued = false;
  // The base URL baseURI last computed, for this mutation version and document URL.
  #baseUrl = "";
  #baseUrlFallback = "";
  #baseUrlVersion = -1;
  #styleVersion = 0;
  #treeVersion = 0;
  #styleSheetOwners: Element[] = [];
  #styleSheetOwnersVersion = -1;
  #hasMetaElements = false;
  #pageColorSchemeVersion = -1;
  #eventHandlerAttributesVersion = -1;
  #mayHaveEventHandlerAttributes = true;
  /** Element namespaces; null for elements in no namespace. */
  #namespaces = new Map<NodeId, string | null>();
  #localNames = new Map<NodeId, string>();
  #prefixes = new Map<NodeId, string>();
  #tagNameCache = new Map<string, { version: number; ids: readonly NodeId[] }>();
  #cookies = new Map<string, CookieEntry>();
  #adoptedStyleSheets: CSSStyleSheet[] = [];
  #adoptedStyleSheetList: CSSStyleSheet[] | null = null;
  #queryAllCache = new Map<string, NodeIdRange>();
  #lastQueryAllRootId: NodeId | null = null;
  #lastQueryAllSelector = "";
  #lastQueryAllRange: NodeIdRange | null = null;
  #queryOneCache = new SelectorResultCache<NodeId | null>();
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
  #matchesCache = new SelectorMatchCache();
  #closestCache = new SelectorResultCache<NodeId | null>();
  #lastClosestId: NodeId | null = null;
  #lastClosestSelector = "";
  #lastClosestVersion = -1;
  #lastClosestResult: NodeId | null = null;
  #lastContainsAncestorId: NodeId | null = null;
  #lastContainsNodeId: NodeId | null = null;
  #lastContainsVersion = -1;
  #lastContainsResult = false;
  #lastCompareLeftId: NodeId | null = null;
  #lastCompareRightId: NodeId | null = null;
  #lastCompareVersion = -1;
  #lastCompareResult = 0;
  #customElementRegistryVersion = -1;
  #hasCustomElementDefinitions = false;
  #windowNamedProperties = new Set<string>();
  /**
   * Every name an element in this document has had as an id or exposed name while
   * connected, whether or not the window got a property for it: the names the
   * environment global's named properties object (`installWindowNamedPropertiesObject`)
   * looks up. A superset; the lookup reads the tree.
   */
  readonly #windowNamedCandidates = new Set<string>();
  /** The candidates that came from a `name` attribute, which the lookup also checks. */
  readonly #windowNameAttributeNames = new Set<string>();
  static readonly #windowNamedPropertyDescriptors = new Map<string, PropertyDescriptor>();
  #hasWritten = false;
  #currentScript: HTMLScriptElement | null = null;
  #readyState: "interactive" | "complete" = "interactive";
  #contentType = "text/html";

  constructor(defaultView?: Window, html = "") {
    // `new Document()` creates an empty XML document without a browsing
    // context, as in browsers.
    const constructed = !(defaultView instanceof Window);
    if (runtimeStats.enabled) {
      recordNativeCall("parseHtmlDocumentNative");
    }
    const native = prepareNativeDocument(parseHtmlDocumentNative(constructed ? "" : html));
    const documentNodeId = native.documentNode();
    super(ownDocument, documentNodeId, "#document");
    Object.defineProperty(this, "location", documentLocationDescriptor);
    const window = constructed ? activeDocument()._associatedWindow : defaultView;
    this.defaultView = constructed ? (null as unknown as Window) : window;
    this._associatedWindow = window;
    this._native = native;
    this._links = new TreeLinks(native, documentNodeId);
    this.#documentNodeId = documentNodeId;
    this.#documentElementId = native.documentElement();
    this.#headId = native.head();
    this.#bodyId = native.body();
    this.#cacheHtmlDocumentNamespaces();
    this.implementation = new DOMImplementation(this);
    if (runtimeStats.enabled) {
      recordWrapperCreated("#document");
    }
    if (constructed) {
      this._replaceWithCreatedDocument(null, "", null);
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
    this.#refreshTreeRoots();
    return this.#documentElementId === NO_NODE
      ? (null as unknown as Element)
      : (this._wrap(this.#documentElementId) as Element);
  }

  /**
   * Re-derives the document element, the head element, and the body element
   * from the tree once it has changed: replacing `<html>`'s children (for
   * example `documentElement.innerHTML = ""`) or removing and re-adding
   * `<body>` must not leave these pointing at detached nodes.
   */
  #refreshTreeRoots(): void {
    const version = this.#treeVersion;
    if (this.#treeRootsVersion === version) {
      return;
    }
    this.#treeRootsVersion = version;
    const native = this._native;
    if (this.#contentType !== "text/html") {
      // An XML document's element child is its document element, which the
      // runtime also hands out as head and body.
      const root = native.firstElementChild(this.#documentNodeId) ?? NO_NODE;
      this.#documentElementId = root;
      this.#headId = root;
      this.#bodyId = root;
      return;
    }
    const root = native.firstElementChild(this.#documentNodeId);
    this.#documentElementId = root ?? NO_NODE;
    this.#headId = NO_NODE;
    this.#bodyId = NO_NODE;
    if (root == null || native.nodeName(root) !== "HTML") {
      return;
    }
    for (let child = native.firstElementChild(root); child != null;) {
      const name = native.nodeName(child);
      if (name === "HEAD" && this.#headId === NO_NODE) {
        this.#headId = child;
      } else if ((name === "BODY" || name === "FRAMESET") && this.#bodyId === NO_NODE) {
        this.#bodyId = child;
      }
      if (this.#headId !== NO_NODE && this.#bodyId !== NO_NODE) {
        return;
      }
      child = native.nextElementSibling(child);
    }
  }

  get children(): HTMLCollection<Element> {
    this.#children ??= liveElementChildren(this, () => this._native.elementChildren(this._id));
    return this.#children;
  }

  get childElementCount(): number {
    return this._native.childElementCount(this._id);
  }

  get firstElementChild(): Element | null {
    const id = this._native.firstElementChild(this._id);
    return id == null ? null : (this._wrap(id) as Element);
  }

  get lastElementChild(): Element | null {
    const id = this._native.lastElementChild(this._id);
    return id == null ? null : (this._wrap(id) as Element);
  }

  get doctype(): DocumentType | null {
    const id = this._native.documentType();
    return id == null ? null : (this._wrap(id) as DocumentType);
  }

  get head(): Element {
    this.#refreshTreeRoots();
    return this.#headId === NO_NODE
      ? (null as unknown as Element)
      : (this._wrap(this.#headId, "HEAD") as Element);
  }

  get body(): HTMLElement {
    this.#refreshTreeRoots();
    return this.#bodyId === NO_NODE
      ? (null as unknown as HTMLElement)
      : (this._wrap(this.#bodyId) as HTMLElement);
  }

  /** The html element's dir attribute, as an enumerated attribute. */
  get dir(): string {
    const root = this.documentElement;
    return root instanceof HTMLHtmlElement
      ? reflectedKeyword(getAttributeOf(root, "dir"), ["ltr", "rtl", "auto"])
      : "";
  }

  set dir(value: string) {
    const root = this.documentElement;
    if (root instanceof HTMLHtmlElement) {
      setAttributeOf(root, "dir", String(value));
    }
  }

  get URL(): string {
    return this._associatedWindow.location.href;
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

  // An own accessor from documentLocationDescriptor.
  declare readonly location: Location | null;

  /**
   * The document base URL: the frozen base URL of the first base element with an href,
   * which falls back to the document's URL when it doesn't parse or is a data: or
   * javascript: URL. Element URLs resolve against it, so it is kept until a mutation.
   */
  get baseURI(): string {
    const url = this.URL;
    if (this.#baseUrlVersion === this.#mutationVersion && this.#baseUrlFallback === url) {
      return this.#baseUrl;
    }
    let baseUrl = url;
    const href = this.querySelector("base[href]")?.getAttribute("href");
    if (href != null) {
      const frozen = resolveUrlAgainst(href, url);
      if (URL.canParse(frozen) && !/^(?:data|javascript):/i.test(frozen)) {
        baseUrl = frozen;
      }
    }
    this.#baseUrl = baseUrl;
    this.#baseUrlFallback = url;
    this.#baseUrlVersion = this.#mutationVersion;
    return baseUrl;
  }

  get characterSet(): string {
    const label = this.head?.querySelector("meta[charset]")?.getAttribute("charset");
    // The Encoding Standard's labels for UTF-8 all name "UTF-8".
    return label == null ||
      /^\s*(utf-?8|unicode-1-1-utf-8|unicode11utf8|unicode20utf8|x-unicode20utf8)\s*$/i.test(label)
      ? "UTF-8"
      : label;
  }

  get charset(): string {
    return this.characterSet;
  }

  /** "BackCompat" in quirks mode, which the parser picks for a missing or legacy doctype. */
  get compatMode(): string {
    return this._native.isQuirksMode() ? "BackCompat" : "CSS1Compat";
  }

  get inputEncoding(): string {
    return this.characterSet;
  }

  get contentType(): string {
    return this.#contentType;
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

  /** Forgets every cookie, and returns how many there were (window-reset.ts). */
  _clearCookies(): number {
    const count = this.#cookies.size;
    this.#cookies.clear();
    return count;
  }

  get cookie(): string {
    return [...this.#cookies.values()]
      .map((cookie) => (cookie.hasValue ? `${cookie.name}=${cookie.value}` : cookie.name))
      .join("; ");
  }

  set cookie(value: string) {
    const cookie = parseDocumentCookie(String(value), this._associatedWindow.location.href);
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
    // Which elements own sheets changes only with the tree.
    const version = this._treeVersion();
    if (version !== this.#styleSheetOwnersVersion) {
      this.#styleSheetOwners = [...this.querySelectorAll("style,link")];
      this.#styleSheetOwnersVersion = version;
    }
    // Styles are computed after the sheets are read here, so this is where the page's
    // color scheme catches up with its <meta> elements.
    if (this.#hasMetaElements) {
      this.#syncPageColorScheme();
    }
    return ownedStyleSheets(this.#styleSheetOwners);
  }

  /** Internal: a <meta> element was connected, so the page may have a color scheme. */
  _noteMetaElement(): void {
    this.#hasMetaElements = true;
    this.#pageColorSchemeVersion = -1;
  }

  /**
   * Gives Stylo the page's color scheme, as Chromium takes it: the content of the
   * first <meta name=color-scheme> in tree order whose content parses as a
   * `color-scheme` value. Elements whose `color-scheme` is `normal` use it. Rechecked
   * on every mutation once a <meta> has been connected (a meta set through innerHTML
   * before then is missed, as for content-language).
   */
  #syncPageColorScheme(): void {
    if (this.#pageColorSchemeVersion === this.#mutationVersion) {
      return;
    }
    const contents: string[] = [];
    for (const meta of this._elementsByQualifiedName(this._documentNodeId(), "meta")) {
      const name = getAttributeOf(meta, "name");
      const content = getAttributeOf(meta, "content");
      if (content !== null && name?.toLowerCase() === "color-scheme") {
        contents.push(content);
      }
    }
    if (this._native.setPageColorScheme(contents)) {
      // Every element's used color scheme may have changed, though the tree didn't.
      this._bumpMutationVersion(true, false);
    }
    this.#pageColorSchemeVersion = this.#mutationVersion;
  }

  get adoptedStyleSheets(): CSSStyleSheet[] {
    return (this.#adoptedStyleSheetList ??= observeAdoptedStyleSheets(this.#adoptedStyleSheets));
  }

  set adoptedStyleSheets(value: CSSStyleSheet[]) {
    replaceAdoptedStyleSheets(this.#adoptedStyleSheets, value);
  }

  /** The adopted sheets, read without the Proxy scripts see. */
  _adoptedSheets(): readonly CSSStyleSheet[] {
    return this.#adoptedStyleSheets;
  }

  get links(): HTMLCollection<Element> {
    return this.querySelectorAll("a[href],area[href]");
  }

  get forms(): HTMLCollection<HTMLFormElement> {
    return new HTMLCollection(
      this,
      [...this.querySelectorAll("form")].map((element) => element._nativeId)
    );
  }

  get images(): HTMLCollection<HTMLImageElement> {
    return new HTMLCollection(
      this,
      [...this.querySelectorAll("img")].map((element) => element._nativeId)
    );
  }

  get scripts(): HTMLCollection<HTMLScriptElement> {
    return new HTMLCollection(
      this,
      [...this.querySelectorAll("script")].map((element) => element._nativeId)
    );
  }

  hasFocus(): boolean {
    // A document without a browsing context, such as createHTMLDocument()'s, has no focus.
    return this.defaultView !== null && this.documentElement?.isConnected === true;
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
      this.head._appendChild(title);
    }
    title.textContent = String(value);
  }

  get ownerDocument(): null {
    return null;
  }

  #shadowRootCount = 0;

  /** @internal Records that a shadow root was created in this document. */
  _noteShadowRoot(): void {
    this.#shadowRootCount++;
  }

  /** @internal Whether any shadow root was ever created in this document. */
  _hasShadowRoots(): boolean {
    return this.#shadowRootCount > 0;
  }

  get timeline(): DocumentTimeline {
    return documentTimeline(this);
  }

  getAnimations(): Animation[] {
    return animationsOf(this, () => true);
  }

  get activeElement(): Element | null {
    if (this.#activeElement?.ownerDocument === this && isConnectedForFocus(this.#activeElement)) {
      return documentActiveElement(this.#activeElement);
    }
    this._setActiveElement(null);
    return this.body;
  }

  get currentScript(): HTMLScriptElement | null {
    return this.#currentScript;
  }

  get scrollingElement(): Element {
    return this.documentElement;
  }

  querySelector(selector: string): Element | null {
    const normalizedSelector = normalizeSelectorForMethod(selector, "querySelector", "Document");
    let id: NodeId | null;
    try {
      id = this._querySelector(this.#documentNodeId, normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelector", "Document", normalizedSelector);
    }
    return id == null ? null : (this._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    const normalizedSelector = normalizeSelectorForMethod(selector, "querySelectorAll", "Document");
    let result: NodeIdRange | readonly NodeId[];
    try {
      result = this._querySelectorAllResult(this.#documentNodeId, normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelectorAll", "Document", normalizedSelector);
    }
    return new NativeNodeList(this, result);
  }

  getElementById(id: string): Element | null {
    const value = String(id);
    if (value === "") {
      return null;
    }
    const nativeId = this._native.elementById(this.#documentNodeId, value);
    return nativeId == null ? null : (this._wrap(nativeId) as Element);
  }

  createAttribute(name: string): Attr {
    validateAttributeName(name, "createAttribute", "Document");
    const qualifiedName = String(name);
    const attr = new Attr(
      this.#contentType === "text/html" ? asciiLowercase(qualifiedName) : qualifiedName,
      null,
      "",
      this
    );
    return attr;
  }

  createAttributeNS(namespaceURI: string | null, qualifiedName: string): Attr {
    return new Attr(String(qualifiedName), namespaceURI, "", this);
  }

  createElement(localName: string, options?: { is?: string }): HTMLElement {
    if (runtimeStats.enabled) {
      recordOperation("createElement");
    }
    // The common case: a tag name seen before, which is valid and already lowercase.
    if (this.#contentType === "text/html" && typeof localName === "string") {
      const nodeName = htmlNodeNames.get(localName);
      if (nodeName !== undefined) {
        return this.#createHTMLElement(localName, nodeName, options, true);
      }
    }
    if (!isValidElementLocalName(String(localName))) {
      throw new DOMException(
        `Failed to execute 'createElement' on 'Document': The tag name provided ('${String(localName)}') is not a valid name.`,
        "InvalidCharacterError"
      );
    }
    // In an XML document the name keeps its case, and the element is in the
    // HTML namespace only for an XHTML document.
    if (this.#contentType !== "text/html" && !String(localName).includes(":")) {
      return this.createElementNS(
        this.#contentType === "application/xhtml+xml" ? HTML_NAMESPACE : null,
        String(localName),
        options
      ) as HTMLElement;
    }
    const normalizedName = asciiLowercase(localName);
    const nodeName = normalizedName.toUpperCase();
    // Only an ASCII name is its node name in lowercase, which lets the element keep its
    // names on the wrapper (see #createHTMLElement); the cache holds only those.
    const ascii = /^\p{ASCII}*$/u.test(normalizedName);
    if (normalizedName === localName && ascii && htmlNodeNames.size < 512) {
      htmlNodeNames.set(normalizedName, nodeName);
    }
    return this.#createHTMLElement(normalizedName, nodeName, options, ascii);
  }

  /**
   * `namesOnWrapper`: the local name is the node name in lowercase, so the element can
   * keep its namespace and local name on the wrapper instead of in this document's maps,
   * which would otherwise gain two long-lived entries per created element.
   */
  #createHTMLElement(
    normalizedName: string,
    nodeName: string,
    options: { is?: string } | undefined,
    namesOnWrapper: boolean
  ): HTMLElement {
    const id = this._native.createElement(normalizedName);
    const definition = this.#customElementDefinitionForCreation(normalizedName, options);
    if (definition || !namesOnWrapper) {
      // A custom element's constructor can read its names before it has a wrapper.
      this.#namespaces.set(id, HTML_NAMESPACE);
      this.#localNames.set(id, normalizedName);
    }
    if (definition) {
      const element = storeElementIsValue(
        this.#constructCreatedCustomElement(id, nodeName, definition),
        options?.is
      ) as HTMLElement;
      markCustomElementCandidateSubtree(element);
      return element;
    }
    const wrapper = this._wrapCreatedHTMLElement(id, nodeName);
    wrapper._recordedNamespace = HTML_NAMESPACE;
    const element = storeElementIsValue(wrapper, options?.is) as HTMLElement;
    if (normalizedName.includes("-") || options?.is?.includes("-")) {
      markCustomElementCandidateSubtree(element);
    }
    return element;
  }

  createElementNS(
    namespaceURI: string | null,
    qualifiedName: string,
    options: { is?: string } = {}
  ): Element {
    const name = String(qualifiedName);
    const validated = validateAndExtractElementName(
      namespaceURI === null || namespaceURI === undefined ? null : String(namespaceURI),
      name,
      "createElementNS"
    );
    return this._createElementNSUnchecked(
      validated.namespace,
      validated.prefix,
      validated.localName,
      options
    );
  }

  /**
   * createElementNS() without validating the name: for copies of elements
   * whose names were valid where they were made, such as a parsed
   * `<:good:times:>` with no prefix, which importNode() and adoptNode() keep.
   */
  _createElementNSUnchecked(
    namespaceURI: string | null,
    elementPrefix: string | null,
    elementLocalName: string,
    options: { is?: string } = {}
  ): Element {
    if (runtimeStats.enabled) {
      recordOperation("createElementNS");
    }
    const name = elementPrefix === null ? elementLocalName : `${elementPrefix}:${elementLocalName}`;
    const nodeName = namespaceURI === HTML_NAMESPACE ? name.toUpperCase() : name;
    const id = this._native.createElementNS(name, namespaceURI || null);
    // The qualified name keeps the prefix; the local name is the part after it.
    const prefix = elementPrefix;
    const localName = elementLocalName;
    if (
      (namespaceURI === SVG_NAMESPACE || namespaceURI === MATHML_NAMESPACE) &&
      prefix === null &&
      LOWERCASE_ASCII_NAME.test(localName)
    ) {
      // An SVG or MathML element whose local name is its node name in lowercase keeps its
      // namespace on the wrapper, as #createHTMLElement does, not in this document's maps.
      const element = this.#createElementWrapper(id, nodeName, namespaceURI) as Element;
      element._recordedNamespace = namespaceURI;
      this.#remember(id, element);
      if (runtimeStats.enabled) {
        recordWrapperCreated(nodeName);
      }
      if (name.includes("-") || options.is?.includes("-")) {
        markCustomElementCandidateSubtree(element);
      }
      return element;
    }
    this.#namespaces.set(id, namespaceURI || null);
    this.#localNames.set(id, localName);
    if (prefix !== null) {
      this.#prefixes.set(id, prefix);
    }
    if (namespaceURI === HTML_NAMESPACE) {
      const definition = this.#customElementDefinitionForCreation(localName, options);
      if (definition) {
        const element = storeElementIsValue(
          this.#constructCreatedCustomElement(id, nodeName, definition),
          options.is
        ) as HTMLElement;
        markCustomElementCandidateSubtree(element);
        return element;
      }
      if (name !== asciiLowercase(name)) {
        const element = new HTMLUnknownElement(this, id, nodeName);
        this.#remember(id, element);
        if (runtimeStats.enabled) {
          recordWrapperCreated(nodeName);
        }
        storeElementIsValue(element, options.is);
        if (name.includes("-") || options.is?.includes("-")) {
          markCustomElementCandidateSubtree(element);
        }
        return element;
      }
    }
    const element = this._wrap(id, nodeName) as Element;
    if (namespaceURI === HTML_NAMESPACE) {
      storeElementIsValue(element, options.is);
    }
    if (name.includes("-") || options.is?.includes("-")) {
      markCustomElementCandidateSubtree(element);
    }
    return element;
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
    this.#remember(id, node);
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
    this.#remember(id, node);
    if (runtimeStats.enabled) {
      recordWrapperCreated("#comment");
    }
    return node;
  }

  createCDATASection(data: string): CDATASection {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'createCDATASection' on 'Document': 1 argument required, but only 0 present."
      );
    }
    if (this.#contentType === "text/html") {
      throw new DOMException(
        "Failed to execute 'createCDATASection' on 'Document': This operation is not supported for HTML documents.",
        "NotSupportedError"
      );
    }
    const text = String(data);
    if (text.includes("]]>")) {
      throw new DOMException(
        "Failed to execute 'createCDATASection' on 'Document': String cannot contain ']]>' since that is the end delimiter of a CData section.",
        "InvalidCharacterError"
      );
    }
    const id = this._native.createCDATASection(text);
    const node = new CDATASection(this, id, "#cdata-section");
    this.#remember(id, node);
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
        `Failed to execute 'createProcessingInstruction' on 'Document': The target provided ('${normalizedTarget}') is not a valid name.`,
        "InvalidCharacterError"
      );
    }
    if (normalizedData.includes("?>")) {
      throw new DOMException(
        `Failed to execute 'createProcessingInstruction' on 'Document': The data provided ('?>') contains '?>'`,
        "InvalidCharacterError"
      );
    }
    const id = this._native.createComment(normalizedData);
    const node = new ProcessingInstruction(this, id, normalizedTarget);
    this.#remember(id, node);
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
    this.#remember(id, fragment);
    if (runtimeStats.enabled) {
      recordWrapperCreated("#document-fragment");
    }
    return fragment;
  }

  createRange(): Range {
    return new Range(this);
  }

  createEvent(eventInterface: string): Event {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'createEvent' on 'Document': 1 argument required, but only 0 present."
      );
    }
    // Chromium's table (checked in Chromium 158): the DOM standard's legacy interface names
    // plus KeyboardEvents, TransitionEvent, DeviceMotionEvent and DeviceOrientationEvent.
    // Chromium accepts TouchEvent only while it exposes the ontouch* handlers; desktop Chromium
    // exposes neither (see eventHandlerAttributes in events.ts), so this runtime rejects it.
    // Other event interfaces are only constructible.
    let event: Event;
    switch (String(eventInterface).toLowerCase()) {
      case "beforeunloadevent":
        event = new BeforeUnloadEvent("") as unknown as Event;
        break;
      case "compositionevent":
        event = new CompositionEvent("");
        break;
      case "customevent":
        event = new CustomEvent("");
        break;
      // The window's DeviceMotionEvent and DeviceOrientationEvent are Event.
      case "devicemotionevent":
      case "deviceorientationevent":
        event = new Event("");
        break;
      case "dragevent":
        event = new DragEvent("");
        break;
      case "event":
      case "events":
      case "htmlevents":
      case "svgevents":
        event = new Event("");
        break;
      case "focusevent":
        event = new FocusEvent("");
        break;
      case "hashchangeevent":
        event = new HashChangeEvent("");
        break;
      case "keyboardevent":
      case "keyboardevents":
        event = new KeyboardEvent("");
        break;
      case "messageevent":
        event = new MessageEvent("");
        break;
      case "mouseevent":
      case "mouseevents":
        event = new MouseEvent("");
        break;
      case "storageevent":
        event = new StorageEvent("");
        break;
      case "textevent":
        event = new TextEvent("");
        break;
      case "transitionevent":
        event = new TransitionEvent("");
        break;
      case "uievent":
      case "uievents":
        event = new UIEvent("");
        break;
      default:
        throw new DOMException(
          `The event interface "${eventInterface}" is not supported.`,
          "NotSupportedError"
        );
    }
    return event._clearInitialized();
  }

  getSelection(): Selection {
    return this._associatedWindow.getSelection();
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
    if (node instanceof Attr) {
      // An Attr is cloned with its namespace, prefix and value, as the DOM standard has it.
      return new Attr(node.name, node.namespaceURI, node.value, this) as unknown as T;
    }
    const imported = importNodeIntoDocument(this, node, deep);
    if (!this._hasCustomElementDefinitions()) {
      return imported as T;
    }
    // Clone's upgrade reactions: the copy's custom elements, in tree order.
    upgradeCustomElementsInSubtree(imported);
    return this._wrap(imported._nativeId) as T;
  }

  adoptNode<T extends Node>(node: T): T {
    if (node instanceof Document) {
      throw new DOMException("Document nodes cannot be adopted.", "NotSupportedError");
    }
    if (node.ownerDocument === this) {
      node.parentNode?._removeChild(node);
      return node;
    }

    return adoptNodeIntoDocument(this, node);
  }

  getElementsByTagName(qualifiedName: string): HTMLCollection<Element> {
    return this._elementsByQualifiedName(this.#documentNodeId, String(qualifiedName));
  }

  getElementsByTagNameNS(namespace: string | null, localName: string): HTMLCollection<Element> {
    return this._elementsByNamespace(this.#documentNodeId, namespace, String(localName));
  }

  getElementsByClassName(classNames: string): HTMLCollection<Element> {
    const rootId = this.#documentNodeId;
    const names = String(classNames);
    // Live: the ids are read again once the document changes.
    return new HTMLCollection(this, () => this._elementsByClassName(rootId, names));
  }

  getElementsByName(name: string): NativeNodeList<Element> {
    return new NativeNodeList(
      this,
      this._native.elementsByName(this.#documentNodeId, String(name))
    );
  }

  // The plain-text editing commands run as in Chromium: insertText, delete and
  // forwardDelete in the focused text control or editing host (input fires, beforeinput
  // doesn't), undo and redo over the user's edits (editing.ts), and selectAll. The
  // others (formatting, clipboard) run none and return false, as in Chromium with no
  // clipboard access; queryCommandSupported() gives Chromium's answers, so feature
  // checks see the commands Chrome has and then take the fallback that false leads to.
  execCommand(commandId: string, showUI?: boolean, value?: string): boolean {
    requireCommandArgument("execCommand", arguments.length);
    void showUI;
    switch (String(commandId).toLowerCase()) {
      case "inserttext":
        return (
          userEdit(this, "insertText", value === undefined ? "" : String(value), true) === true
        );
      case "delete":
        return userEdit(this, "deleteContentBackward", null, true) === true;
      case "forwarddelete":
        return userEdit(this, "deleteContentForward", null, true) === true;
      case "undo":
        return userHistory(this, false, true);
      case "redo":
        return userHistory(this, true, true);
      case "selectall":
        selectAll(this);
        return true;
      default:
        return false;
    }
  }

  queryCommandEnabled(commandId: string): boolean {
    requireCommandArgument("queryCommandEnabled", arguments.length);
    switch (String(commandId).toLowerCase()) {
      case "inserttext":
      case "delete":
      case "forwarddelete":
        return canEdit(this);
      case "undo":
        return canUndo(this);
      case "redo":
        return canRedo(this);
      case "selectall":
        return true;
      default:
        return false;
    }
  }

  queryCommandIndeterm(commandId: string): boolean {
    requireCommandArgument("queryCommandIndeterm", arguments.length);
    void commandId;
    return false;
  }

  queryCommandState(commandId: string): boolean {
    requireCommandArgument("queryCommandState", arguments.length);
    void commandId;
    return false;
  }

  queryCommandSupported(commandId: string): boolean {
    requireCommandArgument("queryCommandSupported", arguments.length);
    return chromiumEditingCommands.has(String(commandId).toLowerCase());
  }

  queryCommandValue(commandId: string): string {
    requireCommandArgument("queryCommandValue", arguments.length);
    void commandId;
    return "";
  }

  elementFromPoint(x: number, y: number): Element | null {
    return hitElements(this, this, x, y, false)[0] ?? null;
  }

  elementsFromPoint(x: number, y: number): Element[] {
    return hitElements(this, this, x, y, true);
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

    this.body._appendChild(fragmentFromHtml(this, html));
  }

  cloneNode(deep = false): Document {
    // A shallow clone has no children, so it can be given its own document
    // element; a deep one copies every child, the doctype and comments too.
    const clone = new Window("").document;
    clone._replaceWithEmptyDocument(this.contentType);
    if (deep) {
      for (const child of this.childNodes) {
        clone._appendChild(clone.importNode(child, true));
      }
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

  // The user's input as Chromium's :focus-visible heuristics track it (see focusVisibleFor):
  // whether the user's last focus move was a pointer press, and whether a key was pressed
  // since the last pointer press.
  #focusedByPointer = false;
  #keyboardSincePress = false;

  _noteUserInput(input: UserFocusInput): void {
    if (input === "keyboard") {
      this.#keyboardSincePress = true;
    } else if (input === "pointerPress") {
      this.#keyboardSincePress = false;
    } else {
      this.#focusedByPointer = input === "pointerFocus";
    }
  }

  /** Whether script focus shows a focus ring (see focusVisibleFor). */
  _scriptFocusVisible(): boolean {
    return !this.#focusedByPointer || this.#keyboardSincePress;
  }

  _setFocusVisible(visible: boolean): void {
    this._native.setSelectorFocusVisible?.(visible);
  }

  _setActiveElement(element: Element | null): void {
    if (this.#activeElement === element) {
      return;
    }
    this.#activeElement = element;
    if (!element && this.#selectorFocusIds.length > 0) {
      this._native.setSelectorFocus([]);
      this.#selectorFocusIds = [];
    }
    this._bumpMutationVersion();
  }

  /**
   * Internal: mirrors the focus into the native store before styles are computed, as
   * selector queries do before matching.
   */
  _syncSelectorFocusForStyle(): void {
    this.#syncSelectorFocus(":focus");
  }

  #syncSelectorState(selector: string, subject?: NodeId): void {
    // Each sync is for a pseudo-class; most selectors have none, and role queries
    // match every element against about a hundred selectors.
    if (!selector.includes(":")) {
      return;
    }
    // Form pseudo-classes read the runtime's control state (values, custom validity).
    if (styloDirtyControls.size > 0) {
      flushStyloControls();
    }
    if (selectorMayMatchTargetOrDirection(selector)) {
      // Syncing the target can bump the mutation version, which the focus sync records.
      this.#syncSelectorTarget(selector);
      this.#syncSelectorDirection(selector, subject);
    }
    this.#syncSelectorFocus(selector);
  }

  /**
   * `:dir()` on a `dir=auto` input or textarea reads its current value,
   * which the runtime holds, so the connected ones mirror it first.
   */
  #syncSelectorDirection(selector: string, subject?: NodeId): void {
    if (selector.length < 6 || !/:dir\(/i.test(selector)) {
      return;
    }
    const ids = querySelectorAllIds(
      this._native,
      this.#documentNodeId,
      compiledSelector("input[dir=auto i], textarea[dir=auto i]")
    );
    // matches() on a control outside the document.
    if (subject !== undefined) {
      ids.push(subject);
    }
    let changed = false;
    for (const id of ids) {
      const element = this.#wrapperFor(id) as HTMLElement | undefined;
      const state = element && htmlElementState.get(element);
      if (!state) {
        continue;
      }
      changed =
        this._native.setControlState(id, state.value ?? null, controlStateFlags(state)) || changed;
    }
    if (changed) {
      this._bumpMutationVersion(true, false);
    }
  }

  /**
   * Resolves the element `:target` matches from the URL fragment, as the HTML
   * spec's indicated part of the document: the first element with that id,
   * otherwise the first `a` element with that name. Raw fragment first, then
   * percent-decoded. Recomputed when the fragment or the tree changes.
   */
  #syncSelectorTarget(selector: string): void {
    if (!selectorMayMatchTarget(selector)) {
      return;
    }
    const window = this.defaultView as Window | null;
    const hash = window ? window.location.hash : "";
    if (
      this.#selectorTargetVersion === this.#mutationVersion &&
      this.#selectorTargetHash === hash
    ) {
      return;
    }
    const target = this.#indicatedElementId(hash);
    if (target !== this.#selectorTargetId) {
      this._native.setSelectorTarget(target);
      this.#selectorTargetId = target;
      this._bumpMutationVersion();
    }
    this.#selectorTargetHash = hash;
    this.#selectorTargetVersion = this.#mutationVersion;
  }

  #indicatedElementId(hash: string): NodeId | null {
    const raw = hash.startsWith("#") ? hash.slice(1) : hash;
    if (!raw) {
      return null;
    }
    const fragments = [raw];
    try {
      const decoded = decodeURIComponent(raw);
      if (decoded !== raw) {
        fragments.push(decoded);
      }
    } catch {
      // Keep only the raw fragment.
    }
    for (const fragment of fragments) {
      const byId =
        this._native.elementById(this.#documentNodeId, fragment) ??
        this._native.querySelector(this.#documentNodeId, `a[name=${cssEscape(fragment)}]`);
      if (byId != null) {
        return byId;
      }
    }
    return null;
  }

  #syncSelectorFocus(selector: string): void {
    let active = this.#activeElement;
    if (
      !active ||
      this.#selectorFocusVersion === this.#mutationVersion ||
      !selector.includes(":")
    ) {
      return;
    }
    if (active.ownerDocument !== this) {
      this._setActiveElement(null);
      return;
    }
    const ids = [active._nativeId];
    let root = active.getRootNode();
    while (root instanceof ShadowRoot) {
      active = root.host;
      ids.push(active._nativeId);
      root = active.getRootNode();
    }
    if (root !== this) {
      this._setActiveElement(null);
      return;
    }
    if (
      ids.length !== this.#selectorFocusIds.length ||
      ids.some((id, i) => id !== this.#selectorFocusIds[i])
    ) {
      this._native.setSelectorFocus(ids);
      this.#selectorFocusIds = ids;
    }
    this.#selectorFocusVersion = this.#mutationVersion;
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
    this.#contentType = "text/html";
    this.#storeEpoch++;
    this.#groupRegistry = null;
    this.#singleGroup = null;
    this.#releasedIds = [];
    this.#resetWrappers();
    this.#activeElement = null;
    this.#selectorFocusIds = [];
    this.#selectorTargetId = null;
    this.#selectorTargetVersion = -1;
    this.#documentNodeId = this._native.documentNode();
    this._links = new TreeLinks(this._native, this.#documentNodeId);
    this.#documentElementId = this._native.documentElement();
    this.#headId = this._native.head();
    this.#bodyId = this._native.body();
    this.#namespaces.clear();
    this.#cacheHtmlDocumentNamespaces();
    this.#localNames.clear();
    this.#prefixes.clear();
    this.#tagNameCache.clear();
    this.#readyState = "interactive";
    this.#mutationVersion++;
    this.#styleVersion++;
    this.#treeVersion++;
    this.#queryAllCache.clear();
    this.#queryOneCache.clear();
    this.#classNameCache.clear();
    this.#matchesCache.clear();
    this.#closestCache.clear();
    this.#lastQueryAllRootId = null;
    this.#lastQueryOneRootId = null;
    this.#lastClassNameRootId = null;
    this.#lastClosestId = null;
    (this as unknown as { _id: NodeId })._id = this.#documentNodeId;
    this.#resetWindowNamedProperties();
    this._installWindowNamedPropertiesForSubtree(this);
  }

  _replaceWithXml(xml: string, contentType = "application/xml"): void {
    this.#resetDocumentForReplacement(contentType);
    const root =
      parseXmlIntoDocument(this, xml) ?? this.createElementNS(XML_NAMESPACE, "parsererror");
    if (!root.parentNode) {
      this._appendChild(root);
    }
    this.#documentElementId = root._nativeId;
    this.#headId = root._nativeId;
    this.#bodyId = root._nativeId;
  }

  /** Empties the document: no children, no document element, head or body. */
  _replaceWithEmptyDocument(contentType: string): void {
    this.#resetDocumentForReplacement(contentType);
    this.#documentElementId = NO_NODE;
    this.#headId = NO_NODE;
    this.#bodyId = NO_NODE;
  }

  _replaceWithCreatedDocument(
    namespaceURI: string | null,
    qualifiedName: string,
    docType: DocumentType | null
  ): void {
    // createDocument()'s content type follows the namespace.
    this.#resetDocumentForReplacement(
      namespaceURI === HTML_NAMESPACE
        ? "application/xhtml+xml"
        : namespaceURI === SVG_NAMESPACE
          ? "image/svg+xml"
          : "application/xml"
    );
    // Without a root element the document has no document element, head or body.
    this.#documentElementId = NO_NODE;
    this.#headId = NO_NODE;
    this.#bodyId = NO_NODE;
    // The given doctype itself is appended, and so adopted, as the DOM standard has it.
    if (docType) {
      this._appendChild(docType);
    }
    if (qualifiedName) {
      const root = this.createElementNS(namespaceURI, qualifiedName);
      this._appendChild(root);
      this.#documentElementId = root._nativeId;
      this.#headId = root._nativeId;
      this.#bodyId = root._nativeId;
    }
  }

  #resetDocumentForReplacement(contentType: string): void {
    this._native.clearChildren(this.#documentNodeId);
    this.#contentType = contentType;
    this._native.setHtmlDocument(contentType === "text/html");
    // A document created by script is in no-quirks mode.
    this._native.setQuirksMode(false);
    this.#resetWrappers();
    this._setActiveElement(null);
    this.#namespaces.clear();
    this.#localNames.clear();
    this.#prefixes.clear();
    this.#tagNameCache.clear();
    this.#readyState = "interactive";
    this.#mutationVersion++;
    this.#styleVersion++;
    this.#treeVersion++;
    this.#queryAllCache.clear();
    this.#queryOneCache.clear();
    this.#classNameCache.clear();
    this.#matchesCache.clear();
    this.#closestCache.clear();
    this.#lastQueryAllRootId = null;
    this.#lastQueryOneRootId = null;
    this.#lastClassNameRootId = null;
    this.#lastClosestId = null;
    this.#lastContainsAncestorId = null;
    this.#lastContainsNodeId = null;
    this.#lastCompareLeftId = null;
    this.#lastCompareRightId = null;
    this.#customElementRegistryVersion = -1;
    this.#hasCustomElementDefinitions = false;
    (this as unknown as { _id: NodeId })._id = this.#documentNodeId;
    this.#resetWindowNamedProperties();
  }

  _mutationVersion(): number {
    return this.#mutationVersion;
  }

  /** The rendering step's focus fixup, which the next DOM change queues again. */
  _runFocusFixup(): void {
    this.#focusFixupQueued = false;
    runFocusFixup(this);
  }

  /** Advances on every mutation that can change some element's computed style. */
  _styleVersion(): number {
    return this.#styleVersion;
  }

  /** Advances on every mutation except attribute changes. */
  _treeVersion(): number {
    return this.#treeVersion;
  }

  /**
   * Whether `node` is in the document or in a shadow tree, where its style
   * can affect other elements' computed styles. Attribute changes on nodes in
   * detached trees only affect that tree, whose cached styles are keyed by the
   * full mutation version instead.
   */
  _isRenderedForStyle(node: Node): boolean {
    return node.isConnected || node.getRootNode() instanceof ShadowRoot;
  }

  /** The existing wrapper for `id`, without creating one. */
  _existingWrapper(id: NodeId): Node | undefined {
    return this.#wrapperFor(id);
  }

  /** Whether this is the document its window shows, so events propagate on to the window. */
  _isShownInWindow(): boolean {
    return this._associatedWindow?.document === this;
  }

  /**
   * False only when `target` cannot have an `on*` event handler content attribute: none is
   * pending on it and the native store has none at all.
   */
  _mayHaveEventHandlerAttribute(target: object | null): boolean {
    if (target !== null && hasPendingElementInit(target)) {
      return true;
    }
    if (this.#eventHandlerAttributesVersion !== this.#mutationVersion) {
      this.#mayHaveEventHandlerAttributes = this._native.mayHaveEventHandlerAttributes();
      this.#eventHandlerAttributesVersion = this.#mutationVersion;
    }
    return this.#mayHaveEventHandlerAttributes;
  }

  _documentNodeId(): NodeId {
    return this.#documentNodeId;
  }

  /** Replacement stores may reuse the numeric ids held by old wrappers. */
  _ownsWrapper(node: Node): boolean {
    return this.#wrapperFor(node._nativeId) === node;
  }

  /** `id`'s wrapper, if it has one. */
  #wrapperFor(id: NodeId): Node | undefined {
    if (id > MAX_DENSE_NODE_ID) {
      return this.#wideWrappers?.get(id);
    }
    const index = (id & NODE_ID_INDEX_MASK) - 1;
    const node = this.#wrappers[index];
    if (node !== undefined && node._nativeId === id) {
      return node;
    }
    if (this.#weakCount !== 0) {
      const weak = this.#weakWrapperFor(id, index);
      if (weak !== undefined) {
        return weak;
      }
    }
    return this.#adoptedWrappers === null ? undefined : this.#adoptedWrappers.get(id);
  }

  #weakWrapperFor(id: NodeId, index: number): Node | undefined {
    const target = this.#weakGroups[index]?.deref();
    if (target === undefined) {
      return undefined;
    }
    const node =
      target instanceof WrapperGroup
        ? (target.nodes[this.#weakPositions[index]!] as Node | undefined)
        : target;
    return node !== undefined && node._nativeId === id ? node : undefined;
  }

  /**
   * Caches `node` as the wrapper of `id`, a node just created (it has no other wrapped node
   * in its tree), and marks the node held, so it is never freed.
   */
  #remember(id: NodeId, node: Node): void {
    if (id > MAX_DENSE_NODE_ID) {
      (this.#wideWrappers ??= new Map()).set(id, node);
      return;
    }
    const index = (id & NODE_ID_INDEX_MASK) - 1;
    const wrappers = this.#wrappers;
    // Fill up to the slot, so the array stays dense rather than turn into a dictionary.
    while (wrappers.length < index) {
      wrappers.push(undefined);
    }
    wrappers[index] = node;
    this._links.hold(id);
    if (++this.#wrappersSinceSweep >= WRAPPER_SWEEP_INTERVAL) {
      this._sweepDetachedWrappers();
    }
  }

  /**
   * `#remember` for a node that may be in a tree whose wrappers the document holds weakly:
   * the new wrapper joins that tree's group, so it lives and dies with the others.
   */
  #rememberFound(id: NodeId, node: Node): void {
    this.#remember(id, node);
    if (this.#weakCount !== 0 && id <= MAX_DENSE_NODE_ID && node._lifetimeGroup === null) {
      const group = this.#groupOfTree(id);
      if (group !== null) {
        this.#joinGroup(group, id, node);
      }
    }
  }

  /**
   * Pins ids an id loop keeps without wrappers while the user code it runs may remove them,
   * until the next microtask checkpoint.
   */
  _holdIds(ids: ArrayLike<NodeId>): void {
    this._links.pinBriefly(ids);
  }

  /**
   * Keeps `node`, a wrapper moving to another document, as the wrapper of its old id here,
   * which static lists and event paths may still name. Its id is about to change.
   */
  _wrapperAdoptedAway(node: Node): void {
    const id = node._nativeId;
    if (this.#wrapperFor(id) !== node) {
      return;
    }
    const group = node._lifetimeGroup;
    if (group !== null) {
      this._dissolveWrapperGroup(group, node);
    }
    if (id <= MAX_DENSE_NODE_ID) {
      this.#wrappers[(id & NODE_ID_INDEX_MASK) - 1] = undefined;
      (this.#adoptedWrappers ??= new Map()).set(id, node);
    }
  }

  /**
   * Keeps `node`, wrapped just now, with `anchor`'s tree: in `anchor`'s group when the
   * document holds that tree weakly (a shadow root attached to a grouped host).
   */
  _keepWithTree(anchor: Node, node: Node): void {
    if (
      anchor._lifetimeGroup !== null &&
      node._lifetimeGroup === null &&
      this.#wrapperFor(node._nativeId) === node
    ) {
      this.#joinGroup(this.#groupFor(anchor), node._nativeId, node);
    }
  }

  /**
   * Before `node` is inserted under `parent`, one of which the document holds weakly: a
   * grouped parent takes the node's tree into its group, as a detached tree being built
   * does, and a node joining a strongly held tree goes back to strong entries.
   */
  _keepTreesForInsertion(parent: Node, node: Node | null): void {
    const parentGroup = parent._lifetimeGroup;
    if (node === null) {
      // A string: `#toNode` makes its text node join the parent's group.
      return;
    }
    const nodeGroup = node._lifetimeGroup;
    if (parentGroup !== null && parentGroup.document === this && node.ownerDocument === this) {
      if (nodeGroup !== null) {
        this.#groupFor(parent).link(this.#groupFor(node));
        return;
      }
      // A strong node that roots its own tree joins; one moved out of another tree (a
      // connected one, possibly) leaves the parent's tree strong instead.
      const id = node._nativeId;
      const links = this._links;
      if (id <= MAX_DENSE_NODE_ID && links.parentOrHost(id) === 0) {
        const group = this.#groupFor(parent);
        if (links.read(id, LINK_FIRST_CHILD) === null) {
          if (this.#wrapperFor(id) === node) {
            this.#joinGroup(group, id, node);
          }
          return;
        }
        const wrapped = this._native.wrappedNodesInTree?.(id);
        if (wrapped !== undefined && wrapped !== null) {
          for (let position = 0; position < wrapped.length; position++) {
            const other = wrapped[position]!;
            const wrapper = this.#wrappers[(other & NODE_ID_INDEX_MASK) - 1];
            if (wrapper !== undefined && wrapper._nativeId === other) {
              this.#joinGroup(group, other, wrapper);
            }
          }
          return;
        }
      }
      parentGroup.document._dissolveWrapperGroup(parentGroup, parent);
      return;
    }
    if (parentGroup !== null) {
      parentGroup.document._dissolveWrapperGroup(parentGroup, parent);
    }
    if (nodeGroup !== null) {
      nodeGroup.document._dissolveWrapperGroup(nodeGroup, node);
    }
  }

  #resetWrappers(): void {
    this.#wrappers = [];
    this.#wideWrappers = null;
    this.#adoptedWrappers = null;
    this.#weakGroups = [];
    this.#weakPositions = [];
    this.#weakCount = 0;
    this.#wrappersSinceSweep = 0;
  }

  /**
   * Moves the wrappers of detached trees nothing but wrappers keeps into groups the document
   * holds weakly (wrapper-groups.ts). Runs every `WRAPPER_SWEEP_INTERVAL` wrappers.
   */
  _sweepDetachedWrappers(): void {
    this.#wrappersSinceSweep = 0;
    const native = this._native;
    if (native.detachedWrapperTrees === undefined || !this._links.freeing) {
      return;
    }
    const trees = native.detachedWrapperTrees();
    let position = 0;
    while (position < trees.length) {
      const count = trees[position++]!;
      this.#groupTree(trees, position, position + count);
      position += count;
    }
  }

  #groupTree(ids: Uint32Array, start: number, end: number): void {
    const nodes: Node[] = [];
    const groupIds: number[] = [];
    let joined: WrapperGroup | null = null;
    let others: WrapperGroup[] | null = null;
    for (let position = start; position < end; position++) {
      const id = ids[position]!;
      const index = (id & NODE_ID_INDEX_MASK) - 1;
      const strong = this.#wrappers[index];
      if (strong !== undefined && strong._nativeId === id) {
        nodes.push(strong);
        groupIds.push(id);
        continue;
      }
      const weak = this.#weakCount === 0 ? undefined : this.#weakWrapperFor(id, index);
      const group =
        weak === undefined || weak._lifetimeGroup === null ? null : this.#groupFor(weak);
      if (group === null) {
        // Marked without a wrapper here (a wrapper adopted into another document, or
        // collected and not yet released): leave the tree as it is.
        return;
      }
      if (joined === null) {
        joined = group;
      } else if (group !== joined && !(others ??= []).includes(group)) {
        others.push(group);
      }
    }
    if (nodes.length === 0) {
      return;
    }
    if (nodes.length === 1 && joined === null) {
      this.#holdAlone(groupIds[0]!, nodes[0]!);
      return;
    }
    let group: WrapperGroup;
    if (joined !== null) {
      group = joined;
      for (let position = 0; position < nodes.length; position++) {
        this.#joinGroup(group, groupIds[position]!, nodes[position]!);
      }
    } else {
      group = new WrapperGroup(this, nodes, groupIds, this.#storeEpoch);
      for (let position = 0; position < nodes.length; position++) {
        this.#holdWeakly(groupIds[position]!, nodes[position]!, group, position);
      }
      this.#registerGroup(group);
    }
    if (others !== null) {
      for (const other of others) {
        group.link(other);
      }
    }
  }

  #registry(): FinalizationRegistry<number[] | number> {
    if (this.#groupRegistry === null) {
      // A replaced store gets a new registry; the old one's groups are ignored.
      const epoch = this.#storeEpoch;
      this.#groupRegistry = new FinalizationRegistry((ids) => {
        if (epoch === this.#storeEpoch) {
          this.#releaseGroup(ids);
        }
      });
    }
    return this.#groupRegistry;
  }

  #registerGroup(group: WrapperGroup): void {
    this.#registry().register(group, group.ids, group);
  }

  /** Holds `node`, the only wrapper in its detached tree, weakly without a group object. */
  #holdAlone(id: NodeId, node: Node): void {
    const index = (id & NODE_ID_INDEX_MASK) - 1;
    node._lifetimeGroup = this.#singleGroup ??= new WrapperGroup(
      this,
      [],
      [],
      this.#storeEpoch,
      true
    );
    this.#wrappers[index] = undefined;
    const groups = this.#weakGroups;
    while (groups.length < index) {
      groups.push(undefined);
      this.#weakPositions.push(0);
    }
    groups[index] = new WeakRef(node);
    this.#weakCount++;
    this._links.setGrouped(id, true);
    this.#registry().register(node, id, node);
  }

  /** The group of `node`, which the document holds weakly: its own once it is alone no more. */
  #groupFor(node: Node): WrapperGroup {
    const group = node._lifetimeGroup!;
    if (!group.single) {
      return group;
    }
    this.#groupRegistry?.unregister(node);
    const id = node._nativeId;
    const own = new WrapperGroup(this, [node], [id], this.#storeEpoch);
    this.#weakCount--;
    this.#holdWeakly(id, node, own, 0);
    this.#registerGroup(own);
    return own;
  }

  /** Moves `node`, at `position` in `group`, from its strong entry to a weak one. */
  #holdWeakly(id: NodeId, node: Node, group: WrapperGroup, position: number): void {
    const index = (id & NODE_ID_INDEX_MASK) - 1;
    node._lifetimeGroup = group;
    this.#wrappers[index] = undefined;
    const groups = this.#weakGroups;
    const positions = this.#weakPositions;
    while (groups.length < index) {
      groups.push(undefined);
      positions.push(0);
    }
    groups[index] = group.ref;
    positions[index] = position;
    this.#weakCount++;
    this._links.setGrouped(id, true);
  }

  #joinGroup(group: WrapperGroup, id: NodeId, node: Node): void {
    const position = group.nodes.length;
    group.nodes.push(node);
    group.ids.push(id);
    this.#holdWeakly(id, node, group, position);
  }

  /**
   * The group of the tree `id` is in, or null when the document holds that tree's wrappers
   * strongly. Asks the nearest wrapped ancestor, as a tree's wrappers are all in one group or
   * all strong; native-core answers when no ancestor has a wrapper.
   */
  #groupOfTree(id: NodeId): WrapperGroup | null {
    const links = this._links;
    let current = id;
    for (let depth = 0; depth < MAX_GROUP_WALK; depth++) {
      const next = links.parentOrHost(current);
      if (next === undefined) {
        break;
      }
      if (next === 0) {
        if (current === this.#documentNodeId) {
          return null;
        }
        if (current === id && links.read(id, LINK_FIRST_CHILD) === null) {
          // A node by itself: no other wrapper shares its tree, unless it is a
          // template's contents.
          if (!this._native.isInTemplateContents(id)) {
            return null;
          }
        }
        break;
      }
      current = next;
      if (current > MAX_DENSE_NODE_ID) {
        break;
      }
      const index = (current & NODE_ID_INDEX_MASK) - 1;
      const strong = this.#wrappers[index];
      if (strong !== undefined && strong._nativeId === current) {
        return null;
      }
      const weak = this.#weakWrapperFor(current, index);
      if (weak !== undefined) {
        return this.#groupFor(weak);
      }
    }
    const wrapped = this._native.wrappedNodesInTree?.(id);
    if (wrapped === undefined || wrapped === null) {
      this.#wrapWalkEnd(id, current);
      return null;
    }
    for (let position = 0; position < wrapped.length; position++) {
      const other = wrapped[position]!;
      if (other === id) {
        continue;
      }
      const index = (other & NODE_ID_INDEX_MASK) - 1;
      const wrapper = this.#wrappers[index];
      if (wrapper !== undefined && wrapper._nativeId === other) {
        break;
      }
      const weak = this.#weakWrapperFor(other, index);
      if (weak !== undefined) {
        return this.#groupFor(weak);
      }
    }
    this.#wrapWalkEnd(id, current);
    return null;
  }

  /**
   * Wraps `current`, the ancestor of `id` a walk of `#groupOfTree` ended at without finding
   * a wrapper, in a tree held strongly: the next walk from that tree ends there instead of
   * asking native-core again. Wrapping node after node of such a tree (Range-set.html does)
   * was otherwise quadratic.
   */
  #wrapWalkEnd(id: NodeId, current: NodeId): void {
    if (current !== id && current <= MAX_DENSE_NODE_ID && this.#wrapperFor(current) === undefined) {
      this._wrap(current);
    }
  }

  /**
   * Holds the wrappers of `group`, and of every group joined with it, strongly again: one of
   * its nodes is being inserted, or a node into one of them.
   */
  _dissolveWrapperGroup(group: WrapperGroup, node: Node): void {
    if (group.single) {
      this.#groupRegistry?.unregister(node);
      if (node._lifetimeGroup === group) {
        node._lifetimeGroup = null;
        const id = node._nativeId;
        const index = (id & NODE_ID_INDEX_MASK) - 1;
        if (group.epoch === this.#storeEpoch && this.#weakWrapperFor(id, index) === node) {
          this.#weakGroups[index] = undefined;
          this.#weakCount--;
          this.#wrappers[index] = node;
          this._links.setGrouped(id, false);
        }
      }
      return;
    }
    const pending = [group];
    while (pending.length > 0) {
      const current = pending.pop()!;
      if (current.dissolved) {
        continue;
      }
      current.dissolved = true;
      this.#groupRegistry?.unregister(current);
      const currentStore = current.epoch === this.#storeEpoch;
      const ids = current.ids;
      const nodes = current.nodes as Node[];
      for (let position = 0; position < nodes.length; position++) {
        const node = nodes[position]!;
        if (node._lifetimeGroup !== current) {
          continue;
        }
        node._lifetimeGroup = null;
        const id = ids[position]!;
        const index = (id & NODE_ID_INDEX_MASK) - 1;
        if (currentStore && this.#weakWrapperFor(id, index) === node) {
          this.#weakGroups[index] = undefined;
          this.#weakCount--;
          this.#wrappers[index] = node;
          this._links.setGrouped(id, false);
        }
      }
      if (current.links !== null) {
        pending.push(...current.links);
      }
    }
  }

  /** A group's finalizer: its wrappers are gone, so the store may free their nodes. */
  #releaseGroup(held: number[] | number): void {
    const ids = typeof held === "number" ? [held] : held;
    const released = this.#releasedIds;
    if (released.length === 0) {
      // Finalizers run together after a collection: release them in one call.
      queueMicrotask(() => this.#flushReleasedIds());
    }
    for (const id of ids) {
      const index = (id & NODE_ID_INDEX_MASK) - 1;
      const weak = this.#weakGroups[index];
      if (weak !== undefined && weak.deref() === undefined) {
        this.#weakGroups[index] = undefined;
        this.#weakCount--;
      }
      // A wrapper made since for the same node keeps it.
      const strong = this.#wrappers[index];
      if (strong !== undefined && strong._nativeId === id) {
        continue;
      }
      released.push(id);
    }
  }

  #flushReleasedIds(): void {
    const released = this.#releasedIds;
    if (released.length > 0) {
      this.#releasedIds = [];
      this._native.releaseWrappers?.(Uint32Array.from(released));
    }
  }

  _storeWrapper(id: NodeId, node: Node): void {
    // A new wrapper for the same element, as an upgrade makes, keeps the namespace the
    // old one recorded.
    const previous = this.#wrapperFor(id);
    if (previous !== undefined && previous._lifetimeGroup !== null) {
      this._dissolveWrapperGroup(previous._lifetimeGroup, previous);
    }
    if (node._lifetimeGroup !== null) {
      node._lifetimeGroup.document._dissolveWrapperGroup(node._lifetimeGroup, node);
    }
    if (
      previous !== node &&
      previous instanceof Element &&
      node instanceof Element &&
      node._recordedNamespace === undefined
    ) {
      node._recordedNamespace = previous._recordedNamespace;
    }
    this.#rememberFound(id, node);
    if (node instanceof HTMLFormElement) {
      this.#hasFormWrappers = true;
    }
  }

  /**
   * Set for a document without a browsing context that shares a window, as
   * DOMParser's do: it has no custom element registry, so nothing in it is
   * upgraded.
   */
  _withoutBrowsingContext = false;

  /** Above zero while nodes are copied, when custom elements are not constructed. */
  _customElementConstructionSuppressed = 0;

  /** Set once a node is adopted from a document with custom element definitions. */
  _hasAdoptedCustomElements = false;

  /**
   * Whether mutations here may run custom element reactions: the document has
   * definitions, or custom elements were adopted into it from one that does.
   */
  _mayRunCustomElementReactions(): boolean {
    return this._hasAdoptedCustomElements || this._hasCustomElementDefinitions();
  }

  _hasCustomElementDefinitions(): boolean {
    if (runtimeStats.enabled) {
      recordOperation("customElementCheckCalls");
    }
    if (this._withoutBrowsingContext) {
      return false;
    }
    const registry = this._associatedWindow.customElements;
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

  /**
   * createElement() of a defined custom element runs its constructor. When
   * that throws, Chromium reports the exception and returns an
   * HTMLUnknownElement in the "failed" state, as the HTML Standard says.
   */
  #constructCreatedCustomElement(
    id: NodeId,
    nodeName: string,
    definition: CustomElementDefinition
  ): HTMLElement {
    const element = constructCustomElementOrReport(this, id, nodeName, definition, "create");
    if (element) {
      return element;
    }
    const unknown = new HTMLUnknownElement(this, id, nodeName);
    this.#remember(id, unknown);
    return unknown;
  }

  #customElementDefinitionForCreation(
    localName: string,
    options: { is?: string } | undefined
  ): CustomElementDefinition | undefined {
    if (this._customElementConstructionSuppressed > 0 || !this._hasCustomElementDefinitions()) {
      return undefined;
    }
    const registry = this._associatedWindow.customElements;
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
    this.#installWindowNamedPropertiesForSubtreeId(node._nativeId);
  }

  /** `_installWindowNamedPropertiesForSubtree` for `rootId` just inserted under `parentId`. */
  _installWindowNamedPropertiesForInsertion(parentId: NodeId, rootId: NodeId): void {
    let properties: WindowNamedProperties | null;
    try {
      // Null when the parent isn't connected.
      properties = this._native.connectedWindowNamedProperties(parentId, rootId);
    } catch {
      return;
    }
    if (properties !== null) {
      this.#installWindowNamedProperties(properties);
    }
  }

  #installWindowNamedPropertiesForSubtreeId(rootId: NodeId): void {
    let properties: WindowNamedProperties | null;
    try {
      // Null, without allocating, when the subtree has no ids and no forms.
      properties = this._native.windowNamedProperties(rootId);
    } catch {
      return;
    }
    if (properties !== null) {
      this.#installWindowNamedProperties(properties);
    }
  }

  #installWindowNamedProperties({ names, nameValues, formIds }: WindowNamedProperties): void {
    for (const name of names) {
      this._installWindowNamedProperty(name);
    }
    for (const name of nameValues) {
      this._installWindowNamedProperty(name, true);
    }
    // A form without a wrapper cannot be observed; `_wrap` syncs its names when it is created.
    for (const formId of formIds) {
      const form = this.#wrapperFor(formId);
      if (form instanceof HTMLElement && form.nodeName === "FORM") {
        syncFormNamedProperties(form);
      }
    }
  }

  /**
   * The wrapped forms at or above `parentId`, with the names of the controls that inserting the
   * subtrees of `rootIds` below it adds to them, or null when it adds none. A form without a
   * wrapper installs its named properties when it is wrapped.
   */
  _formNamedPropertiesForInsertion(
    parentId: NodeId,
    rootIds: NodeId[]
  ): FormNamedPropertiesInsertion | null {
    if (!this.#hasFormWrappers) {
      return null;
    }
    // One call, which returns null for the many insertions with no form above them.
    const inserted = this._native.insertedFormControlNames(parentId, rootIds);
    if (!inserted) {
      return null;
    }
    let forms: HTMLElement[] | null = null;
    for (const formId of inserted.formIds) {
      const wrapper = this.#wrapperFor(formId);
      if (wrapper instanceof HTMLElement && wrapper.nodeName === "FORM") {
        (forms ??= []).push(wrapper);
      }
    }
    if (!forms) {
      return null;
    }
    // As in `_formControlNames`, only HTML elements are controls.
    const names: string[] = [];
    for (let index = 0; index < inserted.names.length; index++) {
      if (this.#isHTMLElementId(inserted.nodeIds[index])) {
        names.push(inserted.names[index]);
      }
    }
    return names.length > 0 ? { forms, names } : null;
  }

  /** Installs named properties on the wrapped forms above `parentId` for inserted controls. */
  _addFormNamedPropertiesForInsertion(parentId: NodeId, rootIds: NodeId[]): void {
    const insertion = this._formNamedPropertiesForInsertion(parentId, rootIds);
    if (insertion) {
      addFormNamedProperties(insertion);
    }
  }

  /**
   * Unchecks the radios that inserting the children of `parentId` from `firstId` to `lastId`
   * (null: from its first child, to its last child, as after `innerHTML`) takes the
   * checkedness from: as in Chromium, a checked radio that is connected or has a form owner
   * unchecks the rest of its group when inserted, and of several inserted together the last
   * stays checked. One native call, which returns null at once when no element in the store
   * may be checked.
   */
  _uncheckRadiosForInsertion(
    parentId: NodeId,
    firstId: NodeId | null,
    lastId: NodeId | null
  ): void {
    const ids = this._native.radiosUncheckedByInsertion(parentId, firstId, lastId);
    if (ids !== null) {
      this._uncheckRadios(ids);
    }
  }

  /**
   * Clears the checkedness of the radios an insertion took out of their groups, as
   * `radiosUncheckedByInsertion` and the native `appendChild`, `insertBefore` and
   * `replaceChild` return them.
   */
  _uncheckRadios(ids: readonly NodeId[]): void {
    for (const id of ids) {
      setSelectorFormState(this._wrap(id) as HTMLElement, "checked", false);
    }
  }

  /** The children of `parentId` after `previousSiblingId` and before `referenceId`. */
  #childIdsBetween(
    parentId: NodeId,
    previousSiblingId: NodeId | null,
    referenceId: NodeId | null
  ): NodeId[] {
    const ids: NodeId[] = [];
    let current: NodeId | null =
      previousSiblingId == null
        ? (this._native.firstChild(parentId) ?? null)
        : (this._native.nextSibling(previousSiblingId) ?? null);
    while (current != null && current !== referenceId) {
      ids.push(current);
      current = this._native.nextSibling(current) ?? null;
    }
    return ids;
  }

  /** `_uncheckRadiosForInsertion` for children inserted from HTML between two siblings. */
  _uncheckRadiosForInsertedRange(
    parentId: NodeId,
    previousSiblingId: NodeId | null,
    referenceId: NodeId | null
  ): void {
    if (!this._native.mayHaveCheckedElements()) {
      return;
    }
    const firstId =
      previousSiblingId == null ? null : (this._native.nextSibling(previousSiblingId) ?? null);
    const lastId = referenceId == null ? null : (this._native.previousSibling(referenceId) ?? null);
    if (
      (previousSiblingId != null && (firstId == null || firstId === referenceId)) ||
      (referenceId != null && (lastId == null || lastId === previousSiblingId))
    ) {
      return;
    }
    this._uncheckRadiosForInsertion(parentId, firstId, lastId);
  }

  /**
   * Installs named properties on the wrapped forms at or above `parentId` for the controls in
   * its children after `previousSiblingId` and before `referenceId`, just inserted from HTML.
   */
  _addFormNamedPropertiesForInsertedRange(
    parentId: NodeId,
    previousSiblingId: NodeId | null,
    referenceId: NodeId | null
  ): void {
    if (!this.#hasFormWrappers) {
      return;
    }
    this._addFormNamedPropertiesForInsertion(
      parentId,
      this.#childIdsBetween(parentId, previousSiblingId, referenceId)
    );
  }

  /** Whether some form has a wrapper, so insertions may need to update its named properties. */
  _hasFormWrappers(): boolean {
    return this.#hasFormWrappers;
  }

  _installWindowNamedPropertiesForInsertedRange(
    parentId: NodeId,
    previousSiblingId: NodeId | null,
    referenceId: NodeId | null
  ): void {
    let current: NodeId | null =
      previousSiblingId == null
        ? (this._native.firstChild(parentId) ?? null)
        : (this._native.nextSibling(previousSiblingId) ?? null);
    // Pass ids: wrapping the inserted nodes here would create wrappers nothing asked for.
    while (current != null && current !== referenceId) {
      this.#installWindowNamedPropertiesForSubtreeId(current);
      current = this._native.nextSibling(current) ?? null;
    }
  }

  _installWindowNamedProperty(name: string, fromNameAttribute = false): void {
    const property = String(name);
    if (!property) {
      return;
    }
    if (fromNameAttribute) {
      this.#windowNameAttributeNames.add(property);
    }
    this.#windowNamedCandidates.add(property);
    if (this.#windowNamedProperties.has(property)) {
      return;
    }

    const windowObject = this._associatedWindow as unknown as Record<PropertyKey, unknown>;
    if (property in windowObject) {
      return;
    }

    Object.defineProperty(
      windowObject,
      property,
      Document.#windowNamedPropertyDescriptor(property)
    );
    let owners = windowNamedPropertyOwners.get(windowObject);
    if (!owners) {
      owners = new Map();
      windowNamedPropertyOwners.set(windowObject, owners);
    }
    owners.set(property, this);
    this.#windowNamedProperties.add(property);
  }

  /**
   * One accessor pair per name, shared by every window so that installing it keeps the window
   * on a shared hidden class (see `windowOwnScrollProperties`). The getter finds the document
   * that installed the name through `windowNamedPropertyOwners`.
   *
   * A static private field, not a static private method: V8 (seen on Node 22.23) segfaults
   * lazily compiling a method of a class with more than ~75 private names and a static private
   * method when the code comes from a code cache (`NODE_COMPILE_CACHE`, `vm.Script`
   * `cachedData`). `Document` has that many private names.
   */
  static readonly #windowNamedPropertyDescriptor = (name: string): PropertyDescriptor => {
    let descriptor = Document.#windowNamedPropertyDescriptors.get(name);
    if (descriptor) {
      return descriptor;
    }
    descriptor = {
      configurable: true,
      enumerable: false,
      get(this: object): Window | Element | HTMLCollection<Element> | undefined {
        const owner = windowNamedPropertyOwners.get(this)?.get(name);
        return owner ? owner.#windowNamedElementValue(name) : undefined;
      },
      set(this: object, value: unknown): void {
        const owners = windowNamedPropertyOwners.get(this);
        const owner = owners?.get(name);
        if (owner) {
          owner.#windowNamedProperties.delete(name);
          owners?.delete(name);
        }
        Object.defineProperty(this, name, {
          configurable: true,
          enumerable: true,
          writable: true,
          value
        });
      }
    };
    Document.#windowNamedPropertyDescriptors.set(name, descriptor);
    return descriptor;
  };

  #resetWindowNamedProperties(): void {
    const windowObject = this._associatedWindow as unknown as Record<PropertyKey, unknown>;
    const owners = windowNamedPropertyOwners.get(windowObject);
    for (const property of this.#windowNamedProperties) {
      delete windowObject[property];
      if (owners?.get(property) === this) {
        owners.delete(property);
      }
    }
    this.#windowNamedProperties.clear();
    this.#windowNamedCandidates.clear();
    this.#windowNameAttributeNames.clear();
  }

  /**
   * The value of the window's named property `name`, or undefined when it has none: an
   * environment global's named properties object reads this. Names no element has had
   * cost one `Set` lookup.
   */
  _windowNamedValue(name: string): Window | Element | HTMLCollection<Element> | undefined {
    return this.#windowNamedCandidates.has(name) ? this.#windowNamedElementValue(name) : undefined;
  }

  /**
   * The HTML Standard's named objects of the window: the window of the first frame named
   * `name`, else the elements with that id or with that name and a local name the window
   * exposes it for, in tree order, in the document tree (not in shadow trees).
   */
  #windowNamedElementValue(name: string): Window | Element | HTMLCollection<Element> | undefined {
    const { frameId, elementIds } = this._native.windowNamedObjects(
      name,
      this.#windowNameAttributeNames.has(name)
    );
    if (frameId != null) {
      return (this._wrap(frameId) as HTMLIFrameElement).contentWindow ?? undefined;
    }
    if (elementIds.length === 0) {
      return undefined;
    }
    if (elementIds.length === 1) {
      return this._wrap(elementIds[0]) as Element;
    }
    return new HTMLCollection(
      this,
      () =>
        this._native.windowNamedObjects(name, this.#windowNameAttributeNames.has(name)).elementIds,
      elementIds
    );
  }

  /**
   * Advances the mutation version. `styleRelevant` is false only for
   * attribute changes that cannot affect computed style (see
   * isStyleRelevantAttribute), which then keep cached computed styles.
   * `treeChanged` is false for attribute changes, which keep caches of tree
   * structure and text such as childNodes, contains, and textContent.
   */
  _bumpMutationVersion(styleRelevant = true, treeChanged = true): void {
    if (runtimeStats.enabled) {
      recordOperation("mutationBumps");
    }
    this.#mutationVersion++;
    if (styleRelevant) {
      this.#styleVersion++;
      notifyIntersectionObservers();
      noteStyleMutation(this);
    }
    // A change can leave the focused element unfocusable (focus fixup).
    if (this.#activeElement !== null && !this.#focusFixupQueued) {
      this.#focusFixupQueued = true;
      queueFocusFixup(this);
    }
    if (treeChanged) {
      this.#treeVersion++;
    }
    // Cache entries are version-tagged, so hot mutation loops only need to
    // advance the version. Periodic pruning bounds stale entries; the
    // single-node selector caches drop theirs on the next store.
    if (
      (this.#mutationVersion & 1023) === 0 &&
      (this.#queryAllCache.size > 0 || this.#classNameCache.size > 0)
    ) {
      this.#queryAllCache.clear();
      this.#classNameCache.clear();
    }
  }

  /**
   * The live descendant elements of `rootId` with this qualified name, which
   * HTML elements of an HTML document match in lowercase. A lowercase name
   * runs as a type selector, which matches the same elements; other names
   * compare each element's qualified name.
   */
  _elementsByQualifiedName(rootId: NodeId, qualifiedName: string): HTMLCollection<Element> {
    const html = this.contentType === "text/html";
    if (qualifiedName === "*" || (html && /^[a-z][a-z0-9-]*$/.test(qualifiedName))) {
      const key = `${rootId}\u0000${qualifiedName}`;
      return new HTMLCollection(
        this,
        () => {
          // Collections for the same name share their ids until the tree changes.
          const cached = this.#tagNameCache.get(key);
          if (cached?.version === this.#treeVersion) {
            return cached.ids;
          }
          let ids = this._querySelectorAll(rootId, qualifiedName);
          // The selector matches a prefixed element by its local name alone, and
          // any element in lowercase, where an element outside HTML must match
          // its local name exactly.
          if (qualifiedName !== "*" && (this.#prefixes.size > 0 || this.#localNames.size > 0)) {
            ids = ids.filter(
              (id) =>
                !this.#prefixes.has(id) &&
                (this.#localNames.get(id) ?? qualifiedName) === qualifiedName
            );
          }
          if (this.#tagNameCache.size > 256) {
            this.#tagNameCache.clear();
          }
          this.#tagNameCache.set(key, { version: this.#treeVersion, ids });
          return ids;
        },
        undefined,
        { namedItemMode: "first", treeOnly: true }
      );
    }
    const lowercase = asciiLowercase(qualifiedName);
    return this.#elementsMatching(rootId, (id, namespace, localName) => {
      const prefix = this.#prefixes.get(id);
      const name = prefix === undefined ? localName : `${prefix}:${localName}`;
      return name === (html && namespace === HTML_NAMESPACE ? lowercase : qualifiedName);
    });
  }

  /** The live descendant elements of `rootId` in this namespace with this local name. */
  _elementsByNamespace(
    rootId: NodeId,
    namespace: string | null,
    localName: string
  ): HTMLCollection<Element> {
    const wanted =
      namespace === null || namespace === undefined || namespace === "" ? null : String(namespace);
    return this.#elementsMatching(
      rootId,
      (_id, elementNamespace, elementLocalName) =>
        (wanted === "*" || elementNamespace === wanted) &&
        (localName === "*" || elementLocalName === localName)
    );
  }

  #elementsMatching(
    rootId: NodeId,
    matches: (id: NodeId, namespace: string | null, localName: string) => boolean
  ): HTMLCollection<Element> {
    return new HTMLCollection(
      this,
      () =>
        this._native
          .documentOrderIdsByFilter(rootId, 1)
          .filter(
            (id) =>
              id !== rootId &&
              matches(id, this._namespaceFor(id), this._localNameFor(id, this._native.nodeName(id)))
          ),
      undefined,
      { namedItemMode: "first", treeOnly: true }
    );
  }

  _namespaceFor(id: NodeId): string | null {
    const namespace = this.#namespaces.get(id);
    if (namespace !== undefined) {
      return namespace;
    }
    const recorded = this.#wrapperNamespace(id);
    if (recorded !== undefined) {
      return recorded;
    }
    return this.#inferNamespaceFor(id, this._native.nodeName(id));
  }

  /** The namespace an element created by createElement keeps on its wrapper. */
  #wrapperNamespace(id: NodeId): string | null | undefined {
    const wrapper = this.#wrapperFor(id);
    return wrapper instanceof Element ? wrapper._recordedNamespace : undefined;
  }

  _hasRecordedNamespace(id: NodeId): boolean {
    return this.#namespaces.has(id) || this.#wrapperNamespace(id) !== undefined;
  }

  _localNameFor(id: NodeId, nodeName: string): string {
    return this.#localNames.get(id) ?? nodeName.toLowerCase();
  }

  /** The local name createElementNS recorded for `id`, if any (parsed elements have none). */
  _recordedLocalName(id: NodeId): string | undefined {
    return this.#localNames.get(id);
  }

  _prefixFor(id: NodeId): string | null {
    return this.#prefixes.get(id) ?? null;
  }

  _copyClonedElementNames(source: NodeId, clone: NodeId, deep: boolean): void {
    // Native cloneNode copies the native node data, not the explicit names and
    // namespace URIs stored here. Copy them before creating any clone wrappers.
    const copy = (sourceId: NodeId, cloneId: NodeId): void => {
      const localName = this.#localNames.get(sourceId);
      if (localName !== undefined) {
        this.#localNames.set(cloneId, localName);
        this.#namespaces.set(cloneId, this.#namespaces.get(sourceId) ?? null);
        const prefix = this.#prefixes.get(sourceId);
        if (prefix !== undefined) this.#prefixes.set(cloneId, prefix);
        return;
      }
      // An element created by createElement keeps its namespace on its wrapper, and its
      // local name is its node name in lowercase, which the clone shares.
      const namespace = this.#wrapperNamespace(sourceId);
      if (namespace !== undefined) {
        this.#namespaces.set(cloneId, namespace);
      }
    };
    if (!deep) {
      copy(source, clone);
      return;
    }
    const originals = this._native.documentOrderIds(source);
    const copies = this._native.documentOrderIds(clone);
    for (let index = 0; index < originals.length; index++) {
      copy(originals[index], copies[index]);
    }
  }

  #inferNamespaceFor(id: NodeId, nodeName: string, knownParent?: NodeId | null): string {
    const localName = nodeName.toLowerCase();
    if (localName === "svg") {
      this.#namespaces.set(id, SVG_NAMESPACE);
      return SVG_NAMESPACE;
    }
    if (localName === "math") {
      this.#namespaces.set(id, MATHML_NAMESPACE);
      return MATHML_NAMESPACE;
    }
    const parentId = knownParent === undefined ? this._native.parentNode(id) : knownParent;
    if (parentId != null) {
      const parentNamespace = this._namespaceFor(parentId);
      // Children of <foreignObject> are HTML; foreignObject itself is SVG.
      if (
        parentNamespace === SVG_NAMESPACE &&
        (localName === "foreignobject" ||
          this._native.nodeName(parentId).toLowerCase() !== "foreignobject")
      ) {
        this.#namespaces.set(id, SVG_NAMESPACE);
        return SVG_NAMESPACE;
      }
      if (parentNamespace === MATHML_NAMESPACE) {
        if (this.#isMathMLAnnotationXmlHtmlIntegrationPoint(parentId)) {
          this.#namespaces.set(id, HTML_NAMESPACE);
          return HTML_NAMESPACE;
        }
        this.#namespaces.set(id, MATHML_NAMESPACE);
        return MATHML_NAMESPACE;
      }
    }
    if (parentId != null) {
      this.#namespaces.set(id, HTML_NAMESPACE);
    } else if (this.#contentType === "text/html") {
      // A parentless element has nothing to infer from, so read the namespace its creator
      // gave it (the parser or a clone of it) and keep it, as an element's namespace is fixed.
      const namespace = NATIVE_NAMESPACE_URIS[this._native.elementNamespaceCode(id)];
      if (namespace !== undefined) {
        this.#namespaces.set(id, namespace);
        return namespace;
      }
    }
    return HTML_NAMESPACE;
  }

  #isMathMLAnnotationXmlHtmlIntegrationPoint(id: NodeId): boolean {
    if (this._native.nodeName(id).toLowerCase() !== "annotation-xml") {
      return false;
    }
    const encoding = this._native.getAttribute(id, "encoding")?.trim().toLowerCase();
    return encoding !== undefined && MATHML_ANNOTATION_XML_HTML_ENCODINGS.has(encoding);
  }

  #cacheHtmlDocumentNamespaces(): void {
    this.#namespaces.set(this.#documentElementId, HTML_NAMESPACE);
    this.#namespaces.set(this.#headId, HTML_NAMESPACE);
    this.#namespaces.set(this.#bodyId, HTML_NAMESPACE);
  }

  /**
   * The static result of `querySelectorAll`: a published id range, or the ids
   * of a selector filtered in JavaScript. Repeated queries at one mutation
   * version share the range.
   */
  _querySelectorAllResult(rootId: NodeId, selector: string): NodeIdRange | readonly NodeId[] {
    this.#syncSelectorState(selector);

    const last = this.#lastQueryAllRange;
    if (
      last !== null &&
      last.version === this.#mutationVersion &&
      this.#lastQueryAllRootId === rootId &&
      this.#lastQueryAllSelector === selector
    ) {
      return last;
    }

    const key = `${rootId}\u0000${selector}`;
    let range = this.#queryAllCache.get(key);
    if (range?.version !== this.#mutationVersion) {
      range = querySelectorAllRange(
        this._native,
        rootId,
        compiledSelector(selector),
        this.#mutationVersion,
        range?.length ?? 0
      );
      this.#queryAllCache.set(key, range);
    }
    this.#lastQueryAllRootId = rootId;
    this.#lastQueryAllSelector = selector;
    this.#lastQueryAllRange = range;
    return range;
  }

  /** The matching ids in a new array, for internal callers; this uses no result page. */
  _querySelectorAll(rootId: NodeId, selector: string): readonly NodeId[] {
    this.#syncSelectorState(selector);
    return querySelectorAllIds(this._native, rootId, compiledSelector(selector));
  }

  _querySelector(rootId: NodeId, selector: string): NodeId | null {
    this.#syncSelectorState(selector);

    if (
      this.#lastQueryOneVersion === this.#mutationVersion &&
      this.#lastQueryOneRootId === rootId &&
      this.#lastQueryOneSelector === selector
    ) {
      return this.#lastQueryOneId;
    }

    const cached = this.#queryOneCache.get(this.#mutationVersion, selector, rootId);
    if (cached !== undefined) {
      this.#lastQueryOneRootId = rootId;
      this.#lastQueryOneSelector = selector;
      this.#lastQueryOneVersion = this.#mutationVersion;
      this.#lastQueryOneId = cached;
      return cached;
    }
    const id = this._native.querySelectorCompiled(rootId, compiledSelector(selector)) ?? null;
    this.#queryOneCache.set(this.#mutationVersion, selector, rootId, id);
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

  _formControlIds(formId: NodeId): readonly NodeId[] {
    const nativeIds = this._native.formControlIds(formId);
    const form = this._wrap(formId);
    if (!(form instanceof HTMLElement) || form.localName !== "form") {
      return nativeIds;
    }
    if (!this._hasCustomElementDefinitions()) {
      return nativeIds;
    }
    const rootId = form.isConnected ? this.#documentNodeId : formId;
    const nativeIdSet = new Set(nativeIds);
    const customIds = new Set<NodeId>();
    const orderIds = this._native.documentOrderIds(rootId);
    // Wrapping may run constructors that remove later ones.
    this._holdIds(orderIds);
    for (const id of orderIds) {
      if (nativeIdSet.has(id) || this._native.nodeType(id) !== Node.ELEMENT_NODE) {
        continue;
      }
      const element = this._wrap(id);
      if (
        element instanceof HTMLElement &&
        isFormAssociatedElement(element) &&
        sharedHTMLElementMember(element, "form") === form
      ) {
        customIds.add(id);
      }
    }
    if (customIds.size === 0) {
      return nativeIds;
    }
    const combined = new Set([...nativeIds, ...customIds]);
    const ids: NodeId[] = [];
    for (const id of this._native.documentOrderIds(this.#documentNodeId)) {
      if (combined.has(id)) {
        ids.push(id);
      }
    }
    if (form.isConnected) {
      return ids;
    }
    return this._native.documentOrderIds(formId).filter((id) => combined.has(id));
  }

  /**
   * Non-empty `name` and `id` values of the form's HTML controls, read without wrapping them.
   * Returns null when custom elements are defined: they can join the form.
   */
  _formControlNames(formId: NodeId): string[] | null {
    if (this._hasCustomElementDefinitions()) {
      return null;
    }
    const { nodeIds, names } = this._native.formControlNames(formId);
    const result: string[] = [];
    for (let index = 0; index < names.length; index++) {
      if (this.#isHTMLElementId(nodeIds[index])) {
        result.push(names[index]);
      }
    }
    return result;
  }

  /** Whether `_wrap(id)` is or would be an HTMLElement, without creating the wrapper. */
  #isHTMLElementId(id: NodeId): boolean {
    const wrapper = this.#wrapperFor(id);
    if (wrapper) {
      return wrapper instanceof HTMLElement;
    }
    const namespace = this._namespaceFor(id);
    return namespace !== SVG_NAMESPACE && namespace !== MATHML_NAMESPACE;
  }

  _matchesSelector(id: NodeId, selector: string): boolean {
    this.#syncSelectorState(selector, id);
    const handle = compiledSelector(selector);
    const version = this.#mutationVersion;
    const cached = this.#matchesCache.get(version, handle, selector, id);
    if (cached !== undefined) {
      return cached;
    }
    const result = this._native.matchesSelectorCompiled(id, handle);
    this.#matchesCache.set(version, handle, selector, id, result);
    return result;
  }

  _closest(id: NodeId, selector: string): NodeId | null {
    this.#syncSelectorState(selector);

    if (
      this.#lastClosestVersion === this.#mutationVersion &&
      this.#lastClosestId === id &&
      this.#lastClosestSelector === selector
    ) {
      return this.#lastClosestResult;
    }

    const cached = this.#closestCache.get(this.#mutationVersion, selector, id);
    if (cached !== undefined) {
      this.#lastClosestId = id;
      this.#lastClosestSelector = selector;
      this.#lastClosestVersion = this.#mutationVersion;
      this.#lastClosestResult = cached;
      return cached;
    }
    const result = this._native.closestCompiled(id, compiledSelector(selector)) ?? null;
    this.#closestCache.set(this.#mutationVersion, selector, id, result);
    this.#lastClosestId = id;
    this.#lastClosestSelector = selector;
    this.#lastClosestVersion = this.#mutationVersion;
    this.#lastClosestResult = result;
    return result;
  }

  _contains(ancestorId: NodeId, nodeId: NodeId): boolean {
    if (
      this.#lastContainsVersion === this.#treeVersion &&
      this.#lastContainsAncestorId === ancestorId &&
      this.#lastContainsNodeId === nodeId
    ) {
      return this.#lastContainsResult;
    }
    const result = this._native.contains(ancestorId, nodeId);
    this.#lastContainsAncestorId = ancestorId;
    this.#lastContainsNodeId = nodeId;
    this.#lastContainsVersion = this.#treeVersion;
    this.#lastContainsResult = result;
    return result;
  }

  _compareDocumentPosition(leftId: NodeId, rightId: NodeId): number {
    if (
      this.#lastCompareVersion === this.#treeVersion &&
      this.#lastCompareLeftId === leftId &&
      this.#lastCompareRightId === rightId
    ) {
      return this.#lastCompareResult;
    }
    const result = this._native.compareDocumentPosition(leftId, rightId);
    this.#lastCompareLeftId = leftId;
    this.#lastCompareRightId = rightId;
    this.#lastCompareVersion = this.#treeVersion;
    this.#lastCompareResult = result;
    return result;
  }

  _wrapCreatedHTMLElement(id: NodeId, nodeName: string): HTMLElement {
    const wrapper = createHTMLElementWrapper(this, id, nodeName);
    this.#remember(id, wrapper);
    // A new form has no controls, so its named properties wait for the first insertion.
    if (nodeName === "FORM") {
      this.#hasFormWrappers = true;
    }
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

    const existing = this.#wrapperFor(id);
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
          : knownNodeName === "#cdata-section"
            ? new CDATASection(this, id, knownNodeName)
            : knownNodeName === "#comment"
              ? new Comment(this, id, knownNodeName)
              : knownNodeName === "#document-fragment"
                ? new DocumentFragment(this, id, knownNodeName)
                : this.#createElementWrapper(id, knownNodeName, this._namespaceFor(id));
      this.#rememberFound(id, wrapper);
      if (runtimeStats.enabled) {
        recordWrapperCreated(knownNodeName);
      }
      if (knownNodeName === "FORM") {
        this.#initializeFormWrapper(wrapper);
      }
      return wrapper;
    }

    const nodeName = this._native.readNodeMetadata(id, wrapMetadata);
    const nodeType = wrapMetadata[0];
    const parentId = wrapMetadata[1] < 0 ? null : wrapMetadata[1];
    const wrapper =
      nodeType === Node.TEXT_NODE
        ? new Text(this, id, nodeName)
        : nodeType === Node.CDATA_SECTION_NODE
          ? new CDATASection(this, id, nodeName)
          : nodeType === Node.COMMENT_NODE
            ? new Comment(this, id, nodeName)
            : nodeType === Node.DOCUMENT_TYPE_NODE
              ? new DocumentType(this, id, nodeName)
              : nodeType === Node.DOCUMENT_FRAGMENT_NODE
                ? new DocumentFragment(this, id, nodeName)
                : this.#createElementWrapper(
                    id,
                    nodeName,
                    // Same as `_namespaceFor(id)`, reusing the name and parent read above.
                    this.#namespaces.has(id)
                      ? (this.#namespaces.get(id) ?? null)
                      : this.#inferNamespaceFor(id, nodeName, parentId)
                  );
    this.#rememberFound(id, wrapper);
    if (runtimeStats.enabled) {
      recordWrapperCreated(nodeName);
    }
    if (nodeName === "FORM") {
      this.#initializeFormWrapper(wrapper);
    }
    return wrapper;
  }

  /**
   * Installs a form's named properties when its wrapper is created, the first point at which
   * they can be read, instead of for every form when a document is parsed or inserted.
   */
  #initializeFormWrapper(wrapper: Node): void {
    if (wrapper instanceof HTMLElement) {
      this.#hasFormWrappers = true;
      syncFormNamedProperties(wrapper);
    }
  }

  #createElementWrapper(id: NodeId, nodeName: string, namespace: string | null): Node {
    // The native name is uppercased; only an HTML element's tagName is.
    if (namespace !== HTML_NAMESPACE && !this.#localNames.has(id)) {
      nodeName = nodeName.toLowerCase();
    }
    return namespace === SVG_NAMESPACE
      ? createSVGElementWrapper(this, id, nodeName)
      : namespace === MATHML_NAMESPACE
        ? new MathMLElement(this, id, nodeName)
        : createHTMLElementWrapper(this, id, nodeName);
  }
}

export const HTMLDocument = Document;
export const XMLDocument = Document;

// Merges with the AriaReflectedProperties interface below.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
export class Element extends Node {
  #attributes: NamedNodeMap | null = null;
  #children: HTMLCollection<Element> | null = null;
  #classList: DOMTokenList | null = null;
  #dataset: DOMStringMap | null = null;
  #localName: string | null = null;
  /**
   * The namespace of an element made by createElement, which keeps it here rather than in
   * its document's maps; undefined when the document records or infers it.
   */
  _recordedNamespace: string | null | undefined = undefined;
  #tagName = "";
  #tagNameDocument: Document | null = null;
  // Whether this HTML document lowercases this element's attribute names, once known.
  #lowercasesAttributeNames: boolean | null = null;
  #shadowRoot: ShadowRoot | null = null;
  #style: CSSStyleDeclaration | null = null;
  #scrollLeft = 0;
  #scrollTop = 0;

  get children(): HTMLCollection<Element> {
    // One live collection per element, as the DOM Standard requires: el.children === el.children.
    this.#children ??= liveElementChildren(this, () => {
      flushPendingElementInit(this);
      return this._document._native.elementChildren(this._id);
    });
    return this.#children;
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

  get nodeName(): string {
    return this.tagName;
  }

  /**
   * The DOM standard's HTML-uppercased qualified name: uppercase only for an HTML element
   * in an HTML document, so an <svg> or an element adopted into an XML document keeps its
   * case. Kept per document once the element's namespace is recorded.
   */
  get tagName(): string {
    const tagName = (this as Record<symbol, unknown>)[elementTagNameSymbol];
    if (typeof tagName === "string") {
      return tagName;
    }
    const document = this._document;
    if (this.#tagNameDocument === document) {
      return this.#tagName;
    }
    const nativeName = this._nativeNodeName;
    let name: string;
    if (document.contentType === "text/html" && this.namespaceURI === HTML_NAMESPACE) {
      name = nativeName;
    } else {
      const prefix = this.prefix;
      name = prefix === null ? this.localName : `${prefix}:${this.localName}`;
    }
    if (document._hasRecordedNamespace(this._id)) {
      this.#tagName = name;
      this.#tagNameDocument = document;
    }
    return name;
  }

  get localName(): string {
    this.#localName ??= this._document._localNameFor(this._id, this._nativeNodeName);
    return this.#localName;
  }

  get namespaceURI(): string | null {
    const namespaceURI = (this as Record<symbol, unknown>)[elementNamespaceURISymbol];
    if (typeof namespaceURI === "string") {
      return namespaceURI;
    }
    const recorded = this._recordedNamespace;
    if (recorded !== undefined) {
      return recorded;
    }
    return this._document._namespaceFor(this._id);
  }

  get prefix(): string | null {
    return this._document._prefixFor(this._id);
  }

  get shadowRoot(): ShadowRoot | null {
    return this.#shadowRoot?.mode === "open" ? this.#shadowRoot : null;
  }

  attachShadow(init: ShadowRootInit): ShadowRoot {
    if (this.#shadowRoot) {
      throw new DOMException("Shadow root has already been attached.", "NotSupportedError");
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
    this._document._native.attachShadowRoot(this._id, root._nativeId);
    this._document._keepWithTree(this, root);
    noteShadowRootForStyle(root);
    this.#shadowRoot = root;
    Object.defineProperty(this, elementShadowRootSymbol, {
      configurable: true,
      value: root
    });
    return root;
  }

  focus(options?: FocusOptions & { focusVisible?: boolean }): void {
    const before = this._document._activeElementRaw();
    focusElement(this, options?.focusVisible);
    // Chromium scrolls a newly focused element into view, centering it if needed.
    const focused = this._document._activeElementRaw();
    if (!options?.preventScroll && focused && focused !== before && nativeScrolling(focused)) {
      scrollIntoViewIfNeeded(focused);
    }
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
    blurRemovedFocusInChildren(this);
    const hasObservers = hasMutationObservers();
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (!hasObservers && !hasCustomElements) {
      this._document._native.setInnerHtml(this._id, html);
      this._document._bumpMutationVersion();
      if (this.isConnected) {
        this._document._installWindowNamedPropertiesForSubtree(this);
      }
      this._document._addFormNamedPropertiesForInsertion(this._id, [this._id]);
      this._document._uncheckRadiosForInsertion(this._id, null, null);
      return;
    }

    const removedNodes = [...this.childNodes];
    this._document._native.setInnerHtml(this._id, html);
    this._document._bumpMutationVersion();
    if (this.isConnected) {
      this._document._installWindowNamedPropertiesForSubtree(this);
    }
    this._document._addFormNamedPropertiesForInsertion(this._id, [this._id]);
    this._document._uncheckRadiosForInsertion(this._id, null, null);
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

  getInnerHTML(options: { includeShadowRoots?: boolean } = {}): string {
    return options.includeShadowRoots
      ? serializeChildHTMLWithShadowRoots(this, options)
      : this.innerHTML;
  }

  getHTML(options: { serializableShadowRoots?: boolean; shadowRoots?: ShadowRoot[] } = {}): string {
    return options.serializableShadowRoots || (options.shadowRoots?.length ?? 0) > 0
      ? serializeChildHTMLWithShadowRoots(this, options)
      : this.innerHTML;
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
    blurRemovedFocus(this);
    if (!hasMutationObservers() && !this._document._hasCustomElementDefinitions()) {
      // The replacement lands between these siblings, which only matter to wrapped forms and
      // to checked radios.
      const hasFormsAbove = this._document._hasFormWrappers();
      const mayUncheckRadios = this._document._native.mayHaveCheckedElements();
      const previousSiblingId =
        hasFormsAbove || mayUncheckRadios
          ? (this._document._native.previousSibling(this._id) ?? null)
          : null;
      const nextSiblingId =
        hasFormsAbove || mayUncheckRadios
          ? (this._document._native.nextSibling(this._id) ?? null)
          : null;
      if (this._document._native.replaceWithHtmlFragment(this._id, html, "div")) {
        this._document._bumpMutationVersion();
        const parent = this._document._wrap(parentId);
        if (parent.isConnected) {
          this._document._installWindowNamedPropertiesForSubtree(parent);
        }
        if (hasFormsAbove) {
          this._document._addFormNamedPropertiesForInsertedRange(
            parentId,
            previousSiblingId,
            nextSiblingId
          );
        }
        if (mayUncheckRadios) {
          this._document._uncheckRadiosForInsertedRange(parentId, previousSiblingId, nextSiblingId);
        }
      }
      return;
    }
    const parent = this._document._wrap(parentId);
    const fragment = fragmentFromHtml(this._document, html);
    parent._replaceChild(fragment, this);
  }

  get id(): string {
    return getAttributeOf(this, "id") ?? "";
  }

  set id(value: string) {
    setAttributeOf(this, "id", value);
  }

  get slot(): string {
    return getAttributeOf(this, "slot") ?? "";
  }

  set slot(value: string) {
    setAttributeOf(this, "slot", String(value));
  }

  get className(): string {
    return getAttributeOf(this, "class") ?? "";
  }

  set className(value: string) {
    setAttributeOf(this, "class", value);
  }

  get classList(): DOMTokenList {
    this.#classList ??= new DOMTokenList(this, "class");
    return this.#classList;
  }

  set classList(value: string | DOMTokenList) {
    this.className = String(value);
  }

  get role(): string | null {
    return getAttributeOf(this, "role");
  }

  set role(value: string | null) {
    if (value == null) {
      removeAttributeOf(this, "role");
      return;
    }
    setAttributeOf(this, "role", String(value));
  }

  get dataset(): DOMStringMap {
    this.#dataset ??= createDataset(this);
    return this.#dataset;
  }

  get style(): CSSStyleDeclaration {
    this.#style ??= new CSSStyleDeclaration(getAttributeOf(this, "style") ?? "", this);
    return this.#style;
  }

  set style(value: string | CSSStyleDeclaration) {
    const cssText = value == null ? "" : String(value);
    this.style.cssText = cssText;
    if (cssText === "") {
      setAttributeOf(this, "style", "");
    }
  }

  // The root element's client area is the viewport, excluding scrollbars,
  // which a headless window does not draw.
  get clientWidth(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return layoutClientSize(this, box, "width");
    }
    const viewport = this.#viewportWindow();
    return viewport ? viewport._viewportWidth : 0;
  }

  get clientHeight(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return layoutClientSize(this, box, "height");
    }
    const viewport = this.#viewportWindow();
    return viewport ? viewport._viewportHeight : 0;
  }

  // Without native layout, the root element's client area is still the
  // viewport.
  #viewportWindow(): Window | null {
    const document = this._document;
    return document.documentElement === this && document._isShownInWindow()
      ? document._associatedWindow
      : null;
  }

  get clientLeft(): number {
    const box = layoutBoxOf(this);
    return box && !isInlineBox(this) ? Math.round(box.borderLeft) : 0;
  }

  get clientTop(): number {
    const box = layoutBoxOf(this);
    return box && !isInlineBox(this) ? Math.round(box.borderTop) : 0;
  }

  get scrollWidth(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return layoutScrollSize(this, box, "width");
    }
    return this.clientWidth;
  }

  get scrollHeight(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return layoutScrollSize(this, box, "height");
    }
    return this.clientHeight;
  }

  get scrollLeft(): number {
    this.#reclampScroll();
    return this.#scrollLeft;
  }

  /**
   * Keeps the stored offsets within the scroll range as content changes size, as Chromium
   * clamps them after layout (firing scroll when that moves them).
   */
  #reclampScroll(): void {
    if (
      (this.#scrollLeft === 0 && this.#scrollTop === 0) ||
      !nativeScrolling(this) ||
      isScrollAnimating(this) ||
      // Boxless elements keep their offsets, which Chromium restores when they are laid out.
      layoutBoxOf(this) == null
    ) {
      return;
    }
    const x = clampScroll(this, this.#scrollLeft, "width");
    const y = clampScroll(this, this.#scrollTop, "height");
    if (x !== this.#scrollLeft || y !== this.#scrollTop) {
      this.#scrollLeft = x;
      this.#scrollTop = y;
      pushScrollOffset(this, x, y);
      noteScrolled(this);
    }
  }

  set scrollLeft(value: number) {
    if (nativeScrolling(this)) {
      scrollElement(this, normalizeScrollValue(value), undefined, "auto");
      return;
    }
    this.#scrollLeft = clampScroll(this, normalizeScrollValue(value), "width");
    pushScrollOffset(this, this.#scrollLeft, this.#scrollTop);
    notifyIntersectionObservers();
  }

  get scrollTop(): number {
    this.#reclampScroll();
    return this.#scrollTop;
  }

  set scrollTop(value: number) {
    if (nativeScrolling(this)) {
      scrollElement(this, undefined, normalizeScrollValue(value), "auto");
      return;
    }
    this.#scrollTop = clampScroll(this, normalizeScrollValue(value), "height");
    pushScrollOffset(this, this.#scrollLeft, this.#scrollTop);
    notifyIntersectionObservers();
  }

  /** The scroll offset, for the runtime's own use (not through page-replaceable accessors). */
  _scrollPosition(): [number, number] {
    this.#reclampScroll();
    return [this.#scrollLeft, this.#scrollTop];
  }

  /** Moves the scroll offset (clamped) without events or snapping; true when it changed. */
  _setScrollOffset(left: number, top: number): boolean {
    const x = Number.isFinite(left) ? clampScroll(this, left, "width") : this.#scrollLeft;
    const y = Number.isFinite(top) ? clampScroll(this, top, "height") : this.#scrollTop;
    if (x === this.#scrollLeft && y === this.#scrollTop) {
      return false;
    }
    this.#scrollLeft = x;
    this.#scrollTop = y;
    pushScrollOffset(this, x, y);
    notifyIntersectionObservers();
    return true;
  }

  /** The slot this element is assigned to in an open shadow tree, or null. */
  get assignedSlot(): HTMLSlotElement | null {
    return assignedSlotFor(this, true);
  }

  animate(
    keyframes: Parameters<typeof animateElement>[1],
    options?: Parameters<typeof animateElement>[2]
  ): Animation {
    return animateElement(this, keyframes, options);
  }

  getAnimations(options?: { subtree?: boolean }): Animation[] {
    const document = this.ownerDocument;
    if (!document) {
      return [];
    }
    const subtree = Boolean(options?.subtree);
    // An element's own animations leave out those of its pseudo-elements, and its
    // subtree's include a ::before or ::after only while it is generated (Chromium).
    return animationsOf(document, (target, pseudoElement) =>
      subtree
        ? this.contains(target as unknown as Node) &&
          (pseudoElement === null ||
            !/^::?(before|after)$/i.test(pseudoElement) ||
            !["none", "normal", ""].includes(
              computedStyleFor(target as unknown as Element, pseudoElement).content
            ))
        : target === this && pseudoElement === null
    );
  }

  getBoundingClientRect(): DOMRect {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      if (box === null) {
        // Elements inside an <svg> have no CSS box; their geometry comes from SVG.
        const svg = svgClientRect(this);
        return svg
          ? new DOMRect(svg.minX, svg.minY, svg.maxX - svg.minX, svg.maxY - svg.minY)
          : new DOMRect(0, 0, 0, 0);
      }
      const scroll = ancestorScrollOffset(this, box);
      const [left, top, right, bottom] = box.transformed;
      // Chromium's rect is floats: its size is the float difference of the edges.
      return new DOMRect(
        left - scroll.x,
        top - scroll.y,
        Math.fround(right - left),
        Math.fround(bottom - top)
      );
    }
    // Layout off: all geometry is zero, as in jsdom (docs/design/defaults.md).
    return new DOMRect(0, 0, 0, 0);
  }

  /**
   * CSSOM View's checkVisibility(): false without a box (not connected, display: none on
   * it or a flat-tree ancestor, display: contents) or under content-visibility: hidden,
   * and, when asked, for opacity: 0 on it or an ancestor or a visibility other than
   * visible.
   */
  checkVisibility(options?: {
    checkOpacity?: boolean;
    checkVisibilityCSS?: boolean;
    opacityProperty?: boolean;
    visibilityProperty?: boolean;
    contentVisibilityAuto?: boolean;
  }): boolean {
    if (!this.isConnected) {
      return false;
    }
    const box = layoutBoxOf(this);
    if (box === null && !svgClientRect(this)) {
      return false;
    }
    const checkOpacity = Boolean(options?.checkOpacity || options?.opacityProperty);
    const checkVisibilityCSS = Boolean(options?.checkVisibilityCSS || options?.visibilityProperty);
    const own = computedStyleFor(this);
    // Stylo walks the flat tree itself, in one call.
    const visible = styloCheckVisibility(
      own,
      (box === undefined ? 1 : 0) | (checkOpacity ? 2 : 0) | (checkVisibilityCSS ? 4 : 0)
    );
    if (visible !== null) {
      return visible;
    }
    if (box === undefined && own.display === "contents") {
      return false;
    }
    for (let element: Element | null = this; element; element = flatParent(element)) {
      const style = element === this ? own : computedStyleFor(element);
      if (box === undefined && style.display === "none") {
        return false;
      }
      const contentVisibility = style.getPropertyValue("content-visibility");
      if (element !== this && contentVisibility === "hidden") {
        return false;
      }
      if (checkOpacity && style.opacity === "0") {
        return false;
      }
    }
    if (checkVisibilityCSS) {
      return own.visibility !== "hidden" && own.visibility !== "collapse";
    }
    return true;
  }

  getClientRects(): DOMRectList {
    const fragments = layoutFragmentsOf(this);
    if (fragments !== undefined) {
      const box = layoutBoxOf(this);
      if (!box) {
        const svg = svgClientRect(this);
        return new DOMRectList(
          ILLEGAL_CONSTRUCTOR_SYMBOL,
          svg ? [new DOMRect(svg.minX, svg.minY, svg.maxX - svg.minX, svg.maxY - svg.minY)] : []
        );
      }
      const scroll = ancestorScrollOffset(this, box);
      const rects: DOMRect[] = [];
      for (let i = 0; i + 3 < fragments.length; i += 4) {
        rects.push(
          new DOMRect(
            fragments[i] - scroll.x,
            fragments[i + 1] - scroll.y,
            fragments[i + 2] - fragments[i],
            fragments[i + 3] - fragments[i + 1]
          )
        );
      }
      return new DOMRectList(ILLEGAL_CONSTRUCTOR_SYMBOL, rects);
    }
    if (this.ownerDocument && this.isConnected && elementDisplay(this) !== "none") {
      return new DOMRectList(ILLEGAL_CONSTRUCTOR_SYMBOL, [this.getBoundingClientRect()]);
    }
    return new DOMRectList(ILLEGAL_CONSTRUCTOR_SYMBOL);
  }

  setAttribute(name: string, value: string): void {
    if (name?.length === 4 && this instanceof HTMLInputElement && asciiLowercase(name) === "type") {
      const previousType = canonicalInputType(this);
      this.#setAttribute(name, value);
      applyInputTypeChange(this, previousType);
      return;
    }
    if (name?.length === 7 && this instanceof HTMLElement && asciiLowercase(name) === "popover") {
      const oldValue = this.getAttribute("popover");
      this.#setAttribute(name, value);
      popoverAttributeChanged(this, oldValue);
      return;
    }
    this.#setAttribute(name, value);
    if (
      name?.length === 8 &&
      this instanceof HTMLFieldSetElement &&
      asciiLowercase(name) === "disabled"
    ) {
      blurFocusInDisabledFieldset(this);
    } else if (this._document._activeElementRaw() === this) {
      blurAfterFocusAttributeChange(this, asciiLowercase(String(name)), false);
    }
  }

  #setAttribute(name: string, value: string): void {
    if (runtimeStats.enabled) {
      recordOperation("setAttribute");
    }
    validateAttributeName(name, "setAttribute", "Element");
    const normalizedName = this.#normalizeAttributeName(name);
    const shouldSyncFormNames =
      (normalizedName === "id" || normalizedName === "name") &&
      this instanceof HTMLElement &&
      isFormAssociatedElement(this);
    const stringValue = String(value);
    if (
      normalizedName === "sandbox" &&
      this instanceof HTMLElement &&
      this.localName === "iframe"
    ) {
      reportInvalidIframeSandboxFlags(this, stringValue);
    }
    const slotSnapshot =
      normalizedName === "slot"
        ? slotChangeSnapshotForSlottable(this)
        : this instanceof HTMLSlotElement && normalizedName === "name"
          ? slotChangeSnapshotForSlot(this)
          : null;
    const windowNameFromAttribute = normalizedName === "name" && exposesWindowName(this);
    const shouldSyncWindowName =
      (normalizedName === "id" || windowNameFromAttribute) && stringValue !== "";
    const hasObservers = hasMutationObservers();
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    if (!suppressedAttributeNodeSync.has(this)) {
      const inferredNamespace = inferredAttributeNamespace(normalizedName);
      if (inferredNamespace !== null || elementAttributeNodes.has(this)) {
        setStoredAttributeNode(this, normalizedName, inferredNamespace, stringValue);
      }
    }
    // An element without a parent defers its init; one with a pending init has none.
    // Both reads come from the tree-link mirror, without a napi call when it answers.
    // Observers of other nodes can't see a parentless element, so it defers with them too.
    const parentless =
      !hasCustomElements &&
      (this._pendingInit !== null || this._parentId() === null) &&
      !(hasObservers && mayObserveParentlessNode(this));
    if (parentless || (!hasObservers && !hasCustomElements)) {
      const connected = !parentless && this.isConnected;
      if (parentless) {
        setPendingElementAttribute(this, normalizedName, stringValue);
        this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
        // A deferred element has no parent, so it is not rendered and asking costs a napi call.
        this._document._bumpMutationVersion(false, false);
        notifyResizeObserversForAttribute(this, normalizedName);
        notifySlotChanges(slotSnapshot);
        return;
      }
      flushPendingElementInit(this);
      this._document._native.setAttribute(this._id, normalizedName, stringValue);
      this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
      this._document._bumpMutationVersion(
        styleRelevantAttribute(normalizedName, this) &&
          (connected || this._document._isRenderedForStyle(this)),
        false
      );
      notifyResizeObserversForAttribute(this, normalizedName);
      if (shouldSyncWindowName && (connected || this.isConnected)) {
        this._document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
      }
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this);
      }
      notifySlotChanges(slotSnapshot);
      return;
    }

    flushPendingElementInit(this);
    // Read the old value only for a custom element callback or an observer
    // that asked for it; decide which observers are interested before the
    // change, as the DOM queues their records.
    const mutationPlan = hasObservers ? planAttributeMutation(this, normalizedName) : null;
    const oldValue =
      hasCustomElements || mutationPlan?.needsOldValue
        ? getAttributeOf(this, normalizedName)
        : null;
    this._document._native.setAttribute(this._id, normalizedName, stringValue);
    this.#syncStyleObjectFromAttribute(normalizedName, stringValue);
    this._document._bumpMutationVersion(
      styleRelevantAttribute(normalizedName, this) && this._document._isRenderedForStyle(this),
      false
    );
    notifyResizeObserversForAttribute(this, normalizedName);
    if (shouldSyncWindowName && this.isConnected) {
      this._document._installWindowNamedProperty(stringValue, windowNameFromAttribute);
    }
    if (shouldSyncFormNames) {
      syncAssociatedFormNamedProperties(this);
    }
    if (hasCustomElements) {
      notifyCustomElementAttributeChanged(this, normalizedName, oldValue, stringValue);
    }
    if (mutationPlan) {
      deliverAttributeMutation(mutationPlan, this, normalizedName, oldValue);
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
    if (normalizedNamespace !== null) {
      recordParsedAttributeNamespaces(this);
    }
    // The *NS methods match the local name exactly, without HTML's lowercasing.
    const normalizedLocalName = String(localName);
    const stored = storedAttributeNode(this, normalizedNamespace, normalizedLocalName);
    if (stored) {
      return stored[attrValueSymbol];
    }
    return normalizedNamespace === null ? getAttributeOf(this, normalizedLocalName) : null;
  }

  setAttributeNS(namespaceURI: string | null, qualifiedName: string, value: string): void {
    recordParsedAttributeNamespaces(this);
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    const normalizedName = String(qualifiedName);
    const previousNullNamespaceValue =
      normalizedNamespace === null ? null : getAttributeOf(this, normalizedName);
    const storedAttributes = elementAttributeNodes.get(this);
    const hasStoredNonNullNamespaceAttribute =
      normalizedNamespace !== null &&
      [...(storedAttributes?.values() ?? [])].some(
        (attribute) => attribute.name === normalizedName && attribute.namespaceURI !== null
      );
    const shouldPreserveNullNamespaceAttribute =
      normalizedNamespace !== null &&
      normalizedNamespace !== XMLNS_NAMESPACE &&
      previousNullNamespaceValue !== null &&
      (storedAttributeNode(this, null, normalizedName) !== null ||
        !hasStoredNonNullNamespaceAttribute);
    if (
      shouldPreserveNullNamespaceAttribute &&
      storedAttributeNode(this, null, normalizedName) === null
    ) {
      setStoredAttributeNode(this, normalizedName, null, previousNullNamespaceValue);
    }
    const previousNamespacedValue =
      normalizedNamespace === null
        ? null
        : this.getAttributeNS(
            normalizedNamespace,
            normalizedName.slice(normalizedName.indexOf(":") + 1)
          );
    setStoredAttributeNode(this, normalizedName, normalizedNamespace, String(value));
    if (normalizedNamespace !== null) {
      flushPendingElementInit(this);
      this._document._native.setAttribute(this._id, normalizedName, String(value));
      if (shouldPreserveNullNamespaceAttribute && previousNullNamespaceValue !== null) {
        this._document._native.setAttribute(this._id, normalizedName, previousNullNamespaceValue);
      }
      this._document._bumpMutationVersion();
      if (this._document._hasCustomElementDefinitions()) {
        notifyCustomElementAttributeChanged(
          this,
          normalizedName.slice(normalizedName.indexOf(":") + 1),
          previousNamespacedValue,
          String(value),
          normalizedNamespace
        );
      }
      return;
    }
    suppressedAttributeNodeSync.add(this);
    try {
      setAttributeOf(this, normalizedName, value);
      if (shouldPreserveNullNamespaceAttribute && previousNullNamespaceValue !== null) {
        setAttributeOf(this, normalizedName, previousNullNamespaceValue);
      }
    } finally {
      suppressedAttributeNodeSync.delete(this);
    }
  }

  removeAttributeNS(namespaceURI: string | null, localName: string): void {
    const normalizedNamespace = normalizeAttributeNamespace(namespaceURI);
    if (normalizedNamespace !== null) {
      recordParsedAttributeNamespaces(this);
    }
    // The *NS methods match the local name exactly, without HTML's lowercasing.
    const normalizedLocalName = String(localName);
    const stored = storedAttributeNode(this, normalizedNamespace, normalizedLocalName);
    if (stored) {
      detachStoredAttributeNode(this, normalizedNamespace, normalizedLocalName);
      suppressedAttributeNodeSync.add(this);
      try {
        removeAttributeOf(this, stored.name);
      } finally {
        suppressedAttributeNodeSync.delete(this);
      }
      return;
    }
    if (normalizedNamespace === null) {
      removeAttributeOf(this, normalizedLocalName);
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
    noteAttributeNodesChanged();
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
    return getAttributeOf(this, name) !== null;
  }

  hasAttributes(): boolean {
    return this.getAttributeNames().length > 0;
  }

  getAttributeNames(): string[] {
    const names = this._document._native.attributeNames(this._id);
    const pendingInit = this._pendingInit;
    let nextNames = names;
    if (pendingInit) {
      const { attributeNames, attributeValues } = pendingInit;
      if (attributeValues.includes(null)) {
        nextNames = names.filter((name) => attributeValues[attributeNames.indexOf(name)] !== null);
      }
      for (let index = 0; index < attributeNames.length; index++) {
        const name = attributeNames[index];
        if (attributeValues[index] !== null && !nextNames.includes(name)) {
          nextNames.push(name);
        }
      }
    }
    const storedAttributes = elementAttributeNodes.get(this);
    if (!storedAttributes || storedAttributes.size === 0) {
      return nextNames;
    }
    const storedByName = new Map<string, Attr[]>();
    for (const attribute of storedAttributes.values()) {
      const names = storedByName.get(attribute.name);
      if (names) {
        names.push(attribute);
      } else {
        storedByName.set(attribute.name, [attribute]);
      }
    }
    const orderedNames: string[] = [];
    const emittedStoredAttributes = new Set<Attr>();
    for (const name of nextNames) {
      const stored =
        storedByName.get(name) ??
        (this.namespaceURI === HTML_NAMESPACE ? storedByName.get(name.toLowerCase()) : undefined);
      if (!stored) {
        orderedNames.push(name);
        continue;
      }
      for (const attribute of stored) {
        orderedNames.push(attribute.name);
        emittedStoredAttributes.add(attribute);
      }
    }
    for (const attribute of storedAttributes.values()) {
      if (!emittedStoredAttributes.has(attribute)) {
        orderedNames.push(attribute.name);
      }
    }
    return orderedNames;
  }

  get attributes(): NamedNodeMap {
    // One live map per element, as the DOM Standard requires: el.attributes === el.attributes.
    this.#attributes ??= new NamedNodeMap(this._attributeNodes(), this, true);
    return this.#attributes;
  }

  /** The element's attributes as Attr nodes, in order, which its live NamedNodeMap holds. */
  _attributeNodes(): Attr[] {
    recordParsedAttributeNamespaces(this);
    const names = this.getAttributeNames();
    const nodes: Attr[] = [];
    const stored = elementAttributeNodes.get(this);
    if (stored === undefined || stored.size === 0) {
      for (const name of names) {
        const attribute = attrForElement(this, name);
        if (attribute !== null) {
          nodes.push(attribute);
        }
      }
      return nodes;
    }
    // Attributes in different namespaces can share a qualified name: each gets its own node.
    const storedByName = new Map<string, Attr[]>();
    for (const attribute of stored.values()) {
      const attributes = storedByName.get(attribute.name);
      if (attributes) {
        attributes.push(attribute);
      } else {
        storedByName.set(attribute.name, [attribute]);
      }
    }
    for (const name of names) {
      const attribute = storedByName.get(name)?.shift() ?? attrForElement(this, name);
      if (attribute !== null) {
        nodes.push(attribute);
      }
    }
    return nodes;
  }

  matches(selector: string): boolean {
    const normalizedSelector = normalizeSelectorForMethod(selector, "matches", this);
    try {
      flushPendingElementInit(this);
      return this._document._matchesSelector(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError("matches", selectorReceiverName(this), normalizedSelector);
    }
  }

  webkitMatchesSelector(selector: string): boolean {
    return this.matches(selector);
  }

  scrollIntoView(arg?: boolean | ScrollIntoViewOptions): void {
    if (nativeScrolling(this)) {
      scrollIntoView(this, arg);
    }
  }

  /** Chromium's non-standard scrollIntoViewIfNeeded (centers by default). */
  scrollIntoViewIfNeeded(centerIfNeeded = true): void {
    if (nativeScrolling(this)) {
      scrollIntoViewIfNeeded(this, centerIfNeeded !== false);
    }
  }

  removeAttribute(name: string): void {
    if (name?.length === 4 && this instanceof HTMLInputElement && asciiLowercase(name) === "type") {
      const previousType = canonicalInputType(this);
      this.#removeAttribute(name);
      applyInputTypeChange(this, previousType);
      return;
    }
    if (name?.length === 7 && this instanceof HTMLElement && asciiLowercase(name) === "popover") {
      const oldValue = this.getAttribute("popover");
      this.#removeAttribute(name);
      popoverAttributeChanged(this, oldValue);
      return;
    }
    this.#removeAttribute(name);
    if (this._document._activeElementRaw() === this) {
      blurAfterFocusAttributeChange(this, asciiLowercase(String(name)), true);
    }
  }

  #removeAttribute(name: string): void {
    if (runtimeStats.enabled) {
      recordOperation("removeAttribute");
    }
    const normalizedName = this.#normalizeAttributeName(name);
    const shouldSyncFormNames =
      (normalizedName === "id" || normalizedName === "name" || normalizedName === "form") &&
      this instanceof HTMLElement &&
      isFormAssociatedElement(this);
    const oldValue = getAttributeOf(this, normalizedName);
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
    const hasObservers = hasMutationObservers();
    const hasCustomElements = this._document._hasCustomElementDefinitions();
    const deferred = canDeferElementInit(this, hasObservers, hasCustomElements);
    if (deferred || (!hasObservers && !hasCustomElements)) {
      if (deferred) {
        setPendingElementAttribute(this, normalizedName, null);
        this.#syncStyleObjectFromAttribute(normalizedName, null);
        // Not rendered: a deferred element has no parent.
        this._document._bumpMutationVersion(false, false);
        notifyResizeObserversForAttribute(this, normalizedName);
        if (shouldSyncFormNames) {
          syncAssociatedFormNamedProperties(this);
        }
        notifySlotChanges(slotSnapshot);
        return;
      }
      flushPendingElementInit(this);
      this._document._native.removeAttribute(this._id, normalizedName);
      this.#syncStyleObjectFromAttribute(normalizedName, null);
      this._document._bumpMutationVersion(
        styleRelevantAttribute(normalizedName, this) && this._document._isRenderedForStyle(this),
        false
      );
      notifyResizeObserversForAttribute(this, normalizedName);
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
      this._document._bumpMutationVersion(
        styleRelevantAttribute(normalizedName, this) && this._document._isRenderedForStyle(this),
        false
      );
      notifyResizeObserversForAttribute(this, normalizedName);
      if (shouldSyncFormNames) {
        syncAssociatedFormNamedProperties(this);
      }
      notifyCustomElementAttributeChanged(this, normalizedName, oldValue, null);
      notifySlotChanges(slotSnapshot);
      return;
    }

    this._document._native.removeAttribute(this._id, normalizedName);
    this.#syncStyleObjectFromAttribute(normalizedName, null);
    this._document._bumpMutationVersion(
      styleRelevantAttribute(normalizedName, this) && this._document._isRenderedForStyle(this),
      false
    );
    notifyResizeObserversForAttribute(this, normalizedName);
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
    validateAttributeName(name, "toggleAttribute", "Element");
    if (force === true) {
      setAttributeOf(this, name, "");
      return true;
    }
    if (force === false) {
      removeAttributeOf(this, name);
      return false;
    }
    if (hasAttributeOf(this, name)) {
      removeAttributeOf(this, name);
      return false;
    }
    setAttributeOf(this, name, "");
    return true;
  }

  querySelector(selector: string): Element | null {
    const normalizedSelector = normalizeSelectorForMethod(selector, "querySelector", this);
    flushPendingElementInit(this);
    let id: NodeId | null;
    try {
      id = this._document._querySelector(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelector", selectorReceiverName(this), normalizedSelector);
    }
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    const normalizedSelector = normalizeSelectorForMethod(selector, "querySelectorAll", this);
    flushPendingElementInit(this);
    let result: NodeIdRange | readonly NodeId[];
    try {
      result = this._document._querySelectorAllResult(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError(
        "querySelectorAll",
        selectorReceiverName(this),
        normalizedSelector
      );
    }
    return new NativeNodeList(this._document, result);
  }

  closest(selector: string): Element | null {
    flushPendingElementInit(this);
    const normalizedSelector = normalizeSelectorForMethod(selector, "closest", this);
    let id: NodeId | null;
    try {
      id = this._document._closest(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError("closest", selectorReceiverName(this), normalizedSelector);
    }
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  getElementsByTagName(qualifiedName: string): HTMLCollection<Element> {
    flushPendingElementInit(this);
    return this._document._elementsByQualifiedName(this._id, String(qualifiedName));
  }

  getElementsByTagNameNS(namespace: string | null, localName: string): HTMLCollection<Element> {
    flushPendingElementInit(this);
    return this._document._elementsByNamespace(this._id, namespace, String(localName));
  }

  getElementsByClassName(classNames: string): HTMLCollection<Element> {
    flushPendingElementInit(this);
    const names = String(classNames);
    // Live: the ids are read again once the document changes, and follow the element
    // when it is adopted.
    return new HTMLCollection(
      this._document,
      () => this._document._elementsByClassName(this._id, names),
      undefined,
      { owner: this }
    );
  }

  insertAdjacentElement(position: string, element: Element): Element | null {
    if (!(element instanceof Element)) {
      throw new TypeError(
        "Failed to execute 'insertAdjacentElement' on 'Element': parameter 2 is not of type 'Element'."
      );
    }
    return this.#insertAdjacentNode(position, element) ? element : null;
  }

  insertAdjacentHTML(position: string, html: string): void {
    flushPendingElementInit(this);
    if (!hasMutationObservers() && !this._document._hasCustomElementDefinitions()) {
      const normalized = position.toLowerCase();
      let moved = false;
      let installRootId: NodeId | null = null;
      let previousSiblingId: NodeId | null = null;
      let referenceId: NodeId | null = null;
      switch (normalized) {
        case "beforebegin": {
          const parentId = this._document._native.parentNode(this._id);
          if (parentId != null) {
            previousSiblingId = this._document._native.previousSibling(this._id) ?? null;
            referenceId = this._id;
            moved = this._document._native.insertHtmlFragment(parentId, referenceId, html, "div");
            installRootId = parentId;
          }
          break;
        }
        case "afterbegin":
          referenceId = this._document._native.firstChild(this._id) ?? null;
          moved = this._document._native.insertHtmlFragment(this._id, referenceId, html, "div");
          installRootId = this._id;
          break;
        case "beforeend":
          previousSiblingId = this._document._native.lastChild(this._id) ?? null;
          moved = this._document._native.insertHtmlFragment(this._id, null, html, "div");
          installRootId = this._id;
          break;
        case "afterend": {
          const parentId = this._document._native.parentNode(this._id);
          if (parentId != null) {
            previousSiblingId = this._id;
            referenceId = this._document._native.nextSibling(this._id) ?? null;
            moved = this._document._native.insertHtmlFragment(parentId, referenceId, html, "div");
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
            this._document._installWindowNamedPropertiesForInsertedRange(
              installRootId,
              previousSiblingId,
              referenceId
            );
          }
          this._document._addFormNamedPropertiesForInsertedRange(
            installRootId,
            previousSiblingId,
            referenceId
          );
          this._document._uncheckRadiosForInsertedRange(
            installRootId,
            previousSiblingId,
            referenceId
          );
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
    setPointerCaptureForElement(this, pointerId);
  }

  hasPointerCapture(pointerId: number): boolean {
    return hasPointerCaptureForElement(this, pointerId);
  }

  releasePointerCapture(pointerId: number): void {
    releasePointerCaptureForElement(this, pointerId);
  }

  #insertAdjacentNode(position: string, node: Node): Node | null {
    switch (position.toLowerCase()) {
      case "beforebegin":
        return this.parentNode ? this.parentNode._insertBefore(node, this) : null;
      case "afterbegin":
        return this._insertBefore(node, this.firstChild);
      case "beforeend":
        return this._appendChild(node);
      case "afterend":
        return this.parentNode ? this.parentNode._insertBefore(node, this.nextSibling) : null;
      default:
        throw new DOMException(
          "Position must be one of beforebegin, afterbegin, beforeend, or afterend",
          "SyntaxError"
        );
    }
  }

  #normalizeAttributeName(name: string): string {
    const value = typeof name === "string" ? name : String(name);
    // Most names have no uppercase, so lowercasing would not change them.
    if (lowercaseAttributeNames.has(value)) {
      return value;
    }
    let lowercase = this.#lowercasesAttributeNames;
    if (lowercase === null) {
      lowercase =
        this._document.contentType === "text/html" && this.namespaceURI === HTML_NAMESPACE;
      // An element's namespace is fixed once it is recorded; until then it may still be
      // inferred from a future parent, so the answer is not kept.
      if (
        this._document._hasRecordedNamespace(this._id) &&
        !Object.hasOwn(this, elementNamespaceURISymbol)
      ) {
        this.#lowercasesAttributeNames = lowercase;
      }
    }
    // ASCII lowercase: toLowerCase() also maps letters such as "Ä".
    const lower = value.toLowerCase();
    if (lower === value) {
      // toLowerCase() maps A-Z too, so the name has no ASCII uppercase.
      if (lowercaseAttributeNames.size >= LOWERCASE_ATTRIBUTE_NAME_LIMIT) {
        lowercaseAttributeNames.clear();
      }
      lowercaseAttributeNames.add(value);
      return value;
    }
    if (!lowercase) {
      return value;
    }
    return !nonAsciiPattern.test(value) ? lower : asciiLowercase(value);
  }
}

const nonAsciiPattern = /[\u0080-\uffff]/;
/** Attribute names without ASCII uppercase, which every element keeps as they are; bounded. */
const lowercaseAttributeNames = new Set<string>();
const LOWERCASE_ATTRIBUTE_NAME_LIMIT = 4096;

captureAttributeMethods(Element.prototype);

// Attr is a node, so it has the namespace lookups too, from its element.
for (const [name, lookup] of [
  ["lookupPrefix", lookupNamespacePrefix],
  ["lookupNamespaceURI", lookupNamespaceURIFor],
  ["isDefaultNamespace", isDefaultNamespaceOf]
] as const) {
  Object.defineProperty(Attr.prototype, name, {
    configurable: true,
    writable: true,
    value(this: Attr, argument: string | null) {
      return lookup(this, argument);
    }
  });
}

export class SVGElement extends Element {}

// SVG element interfaces, with Chromium 158's inheritance; installSVGElementAccessors
// puts each one's members on its prototype.
export class SVGGraphicsElement extends SVGElement {}
export class SVGAElement extends SVGGraphicsElement {}
export class SVGAnimationElement extends SVGElement {}
export class SVGAnimateElement extends SVGAnimationElement {}
export class SVGAnimateMotionElement extends SVGAnimationElement {}
export class SVGAnimateTransformElement extends SVGAnimationElement {}
export class SVGGeometryElement extends SVGGraphicsElement {}
export class SVGCircleElement extends SVGGeometryElement {}
export class SVGClipPathElement extends SVGElement {}
export class SVGComponentTransferFunctionElement extends SVGElement {}
export class SVGDefsElement extends SVGGraphicsElement {}
export class SVGDescElement extends SVGElement {}
export class SVGEllipseElement extends SVGGeometryElement {}
export class SVGFEBlendElement extends SVGElement {}
export class SVGFEColorMatrixElement extends SVGElement {}
export class SVGFEComponentTransferElement extends SVGElement {}
export class SVGFECompositeElement extends SVGElement {}
export class SVGFEConvolveMatrixElement extends SVGElement {}
export class SVGFEDiffuseLightingElement extends SVGElement {}
export class SVGFEDisplacementMapElement extends SVGElement {}
export class SVGFEDistantLightElement extends SVGElement {}
export class SVGFEDropShadowElement extends SVGElement {}
export class SVGFEFloodElement extends SVGElement {}
export class SVGFEFuncAElement extends SVGComponentTransferFunctionElement {}
export class SVGFEFuncBElement extends SVGComponentTransferFunctionElement {}
export class SVGFEFuncGElement extends SVGComponentTransferFunctionElement {}
export class SVGFEFuncRElement extends SVGComponentTransferFunctionElement {}
export class SVGFEGaussianBlurElement extends SVGElement {}
export class SVGFEImageElement extends SVGElement {}
export class SVGFEMergeElement extends SVGElement {}
export class SVGFEMergeNodeElement extends SVGElement {}
export class SVGFEMorphologyElement extends SVGElement {}
export class SVGFEOffsetElement extends SVGElement {}
export class SVGFEPointLightElement extends SVGElement {}
export class SVGFESpecularLightingElement extends SVGElement {}
export class SVGFESpotLightElement extends SVGElement {}
export class SVGFETileElement extends SVGElement {}
export class SVGFETurbulenceElement extends SVGElement {}
export class SVGFilterElement extends SVGElement {}
export class SVGForeignObjectElement extends SVGGraphicsElement {}
export class SVGGElement extends SVGGraphicsElement {}
export class SVGGradientElement extends SVGElement {}
export class SVGImageElement extends SVGGraphicsElement {}
export class SVGLineElement extends SVGGeometryElement {}
export class SVGLinearGradientElement extends SVGGradientElement {}
export class SVGMPathElement extends SVGElement {}
export class SVGMarkerElement extends SVGElement {}
export class SVGMaskElement extends SVGElement {}
export class SVGMetadataElement extends SVGElement {}
export class SVGPathElement extends SVGGeometryElement {}
export class SVGPatternElement extends SVGElement {}
export class SVGPolygonElement extends SVGGeometryElement {}
export class SVGPolylineElement extends SVGGeometryElement {}
export class SVGRadialGradientElement extends SVGGradientElement {}
export class SVGRectElement extends SVGGeometryElement {}
export class SVGSVGElement extends SVGGraphicsElement {}
export class SVGSetElement extends SVGAnimationElement {}
export class SVGStopElement extends SVGElement {}
export class SVGSwitchElement extends SVGGraphicsElement {}
export class SVGSymbolElement extends SVGGraphicsElement {}
export class SVGTextContentElement extends SVGGraphicsElement {}
export class SVGTextPositioningElement extends SVGTextContentElement {}
export class SVGTSpanElement extends SVGTextPositioningElement {}
export class SVGTextElement extends SVGTextPositioningElement {}
export class SVGTextPathElement extends SVGTextContentElement {}
export class SVGTitleElement extends SVGElement {}
export class SVGUseElement extends SVGGraphicsElement {}
export class SVGViewElement extends SVGElement {}

let styleOwnerOrder = 0;

/**
 * A counter for style sheet owners. Node ids no longer follow creation order once
 * removed nodes' slots are reused (docs/design/node-lifetime.md).
 */
function nextStyleOwnerOrder(): number {
  return styleOwnerOrder++;
}

export class SVGStyleElement extends SVGElement {
  /** When the wrapper was made, which orders style sheets by owner (`activeSheets`). */
  readonly _creationOrder = nextStyleOwnerOrder();
  #sheet: CSSStyleSheet | null = null;
  #sheetText = "";
  #sheetStamp = -1;
  #sheetStore: NativeDocumentBinding | null = null;

  get [Symbol.toStringTag](): string {
    return "SVGStyleElement";
  }

  get media(): string {
    return getAttributeOf(this, "media") ?? "all";
  }

  set media(value: string) {
    setAttributeOf(this, "media", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "text/css";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get title(): string {
    return getAttributeOf(this, "title") ?? "";
  }

  set title(value: string) {
    setAttributeOf(this, "title", String(value));
  }

  // As in Chromium, `disabled` is the sheet's flag: false and ignored without a sheet.
  get disabled(): boolean {
    return this.sheet?.disabled ?? false;
  }

  set disabled(value: boolean) {
    const sheet = this.sheet;
    if (sheet) {
      sheet.disabled = Boolean(value);
    }
  }

  get sheet(): CSSStyleSheet | null {
    if (!this.isConnected) {
      return null;
    }
    this.#sheet ??= createOwnedStyleSheet("", this);
    // The text changes only with the element's children, so skip reading it
    // (all of a framework's stylesheet, often) after unrelated mutations.
    flushPendingElementInit(this);
    const store = this._document._native;
    const stamp = store.childrenStamp(this._id);
    if (stamp !== this.#sheetStamp || store !== this.#sheetStore) {
      this.#sheetStamp = stamp;
      this.#sheetStore = store;
      const text = this.textContent;
      if (text !== this.#sheetText) {
        this.#sheet._replaceText(text);
        this.#sheetText = text;
      }
    }
    this.#sheet._syncOwnerAttributes(getAttributeOf(this, "media"), getAttributeOf(this, "title"));
    return this.#sheet;
  }
}

export class SVGScriptElement extends SVGElement {
  get [Symbol.toStringTag](): string {
    return "SVGScriptElement";
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }
}

installSVGElementAccessors(SVGElement.prototype, {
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
  SVGLineElement,
  SVGLinearGradientElement,
  SVGMPathElement,
  SVGMarkerElement,
  SVGMaskElement,
  SVGMetadataElement,
  SVGPathElement,
  SVGPatternElement,
  SVGPolygonElement,
  SVGPolylineElement,
  SVGRadialGradientElement,
  SVGRectElement,
  SVGSVGElement,
  SVGScriptElement,
  SVGSetElement,
  SVGStopElement,
  SVGStyleElement,
  SVGSwitchElement,
  SVGSymbolElement,
  SVGTSpanElement,
  SVGTextContentElement,
  SVGTextElement,
  SVGTextPathElement,
  SVGTextPositioningElement,
  SVGTitleElement,
  SVGUseElement,
  SVGViewElement,
  SVGAngle,
  SVGLength,
  SVGPreserveAspectRatio,
  SVGTransform,
  SVGUnitTypes
});

defineReflectedAttributes(SVGAElement.prototype, {
  download: "string",
  ping: "string",
  rel: "string",
  hreflang: "string",
  type: "string",
  referrerPolicy: {
    type: { keywords: [...VALID_REFERRER_POLICIES] },
    attribute: "referrerpolicy"
  }
});
Object.defineProperty(SVGAElement.prototype, "relList", {
  configurable: true,
  enumerable: true,
  get(this: SVGAElement): DOMTokenList {
    return cachedSVGRelList(this);
  },
  set(this: SVGAElement, value: unknown) {
    setAttributeOf(this, "rel", String(value));
  }
});
const svgRelLists = new WeakMap<SVGAElement, DOMTokenList>();
function cachedSVGRelList(element: SVGAElement): DOMTokenList {
  let list = svgRelLists.get(element);
  if (!list) {
    list = new DOMTokenList(element, "rel");
    svgRelLists.set(element, list);
  }
  return list;
}

export class MathMLElement extends Element {}

type AriaReflectedProperties = {
  [Property in Exclude<(typeof ariaPropertyNames)[number], "role">]: string | null;
} & {
  ariaActiveDescendantElement: Element | null;
} & {
  [Property in Exclude<AriaElementReferenceProperty, "ariaActiveDescendantElement">]:
    | readonly Element[]
    | null;
};
// The ARIA properties installed below.
// oxlint-disable-next-line typescript/no-unsafe-declaration-merging
export interface Element extends AriaReflectedProperties {}

// ARIAMixin: each aria* property reflects its aria-* attribute as a nullable
// string, as role does above; ariaAutoComplete reflects aria-autocomplete.
for (const property of ariaPropertyNames) {
  if (property === "role") {
    continue;
  }
  const attribute = `aria-${property.slice(4).toLowerCase()}`;
  Object.defineProperty(Element.prototype, property, {
    configurable: true,
    enumerable: true,
    get(this: Element): string | null {
      return getAttributeOf(this, attribute);
    },
    set(this: Element, value: string | null) {
      if (value == null) {
        removeAttributeOf(this, attribute);
      } else {
        setAttributeOf(this, attribute, String(value));
      }
    }
  });
}
installAriaElementReferenceProperties(Element.prototype);

/** Element.autocapitalize's own state for an attribute value: "" when missing or empty. */
function autocapitalizeState(value: string | null): string {
  if (!value) {
    return "";
  }
  return AUTOCAPITALIZE_STATES.get(value.toLowerCase()) ?? "sentences";
}

// Nonces script set through the nonce property, which the attribute doesn't show, with the
// attribute value at the time; few elements have one, so it isn't a field on every element.
const nonceOverrides = new WeakMap<Element, { attribute: string | null; nonce: string }>();

// Elements whose click() is dispatching its click event (HTML's click in progress flag).
const clickInProgress = new WeakSet<HTMLElement>();

export class HTMLElement extends Element {
  // Defined by installHTMLElementIDLAttributes (idl-reflection.ts).
  declare dir: string;
  declare inputMode: string;
  declare enterKeyHint: string;
  declare virtualKeyboardPolicy: string;
  declare translate: boolean;
  declare draggable: boolean;
  declare spellcheck: boolean;
  declare autocorrect: boolean;
  declare writingSuggestions: string;
  declare outerText: string;
  #formOwnerCacheVersion = -1;
  #formOwnerCache: HTMLElement | null = null;

  constructor(document?: Document, id?: NodeId, nodeName: string | null = null) {
    if (document && id !== undefined) {
      super(document, id, nodeName);
      return;
    }
    const defined = definitionForConstructor(new.target);
    const construction = currentCustomElementConstruction();
    if (construction && construction.definition === defined?.definition) {
      if (construction.element === null) {
        const previous = construction.previous;
        if (previous) {
          // An upgrade constructs the existing object, as the HTML Standard's
          // HTMLElement constructor and Chromium do: it gets the definition's
          // prototype and is returned as `this`, so a reference taken before
          // the upgrade is the upgraded element. Native element classes below
          // HTMLElement have no fields, so nothing is initialized twice.
          Reflect.setPrototypeOf(previous, new.target.prototype);
          construction.element = previous;
          return previous;
        }
        super(construction.document, construction.id, construction.nodeName);
        construction.element = this;
        // The node's wrapper from here on, so the constructor's own DOM calls see it.
        construction.document._storeWrapper(construction.id, this);
        return;
      }
      // An upgrade's construction stack top is AlreadyConstructed once super() ran.
      if (construction.upgrade) {
        throw new TypeError(
          "Failed to construct 'HTMLElement': this instance is already constructed"
        );
      }
    }
    // `new MyElement()` for a defined custom element creates an element
    // with the defined name, already in the custom state, as the HTML
    // Standard's HTMLElement constructor does.
    const definition = defined?.definition;
    const active = defined?.document ?? activeDocument();
    const localName = definition?.extends ?? definition?.name ?? "div";
    const elementId = active._native.createElement(localName);
    super(active, elementId, null);
    active._storeWrapper(elementId, this);
    if (definition?.extends !== undefined) {
      (this as unknown as Record<symbol, unknown>)[Symbol.for("isValue")] = definition.name;
      active._native.setIsValue(elementId, definition.name);
    }
  }

  get [Symbol.toStringTag](): string {
    // The prototype itself has no local name.
    if (this === HTMLElement.prototype) {
      return "HTMLElement";
    }
    // Elements without an interface of their own, custom elements included,
    // report HTMLElement, or HTMLUnknownElement for names HTML does not define.
    return (
      htmlElementToStringTag(this.localName) ??
      (this instanceof HTMLUnknownElement ? "HTMLUnknownElement" : "HTMLElement")
    );
  }

  // CSSOM View defines the offset* members on HTMLElement only.
  get offsetWidth(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return box ? snapSize(box.width, box.x) : 0;
    }
    return 0;
  }

  get offsetHeight(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return box ? snapSize(box.height, box.y) : 0;
    }
    return 0;
  }

  get offsetLeft(): number {
    return layoutOffset(this, "x");
  }

  get offsetTop(): number {
    return layoutOffset(this, "y");
  }

  get offsetParent(): Element | null {
    // Without native layout the property keeps its earlier value, undefined.
    return hasNativeLayout(this) ? layoutOffsetParent(this) : (undefined as unknown as null);
  }

  attachInternals(): ElementInternals {
    return attachElementInternals(this);
  }

  get innerText(): string {
    return renderedInnerText(this);
  }

  set innerText(value: string) {
    this.textContent = String(value);
  }

  get accessKey(): string {
    return getAttributeOf(this, "accesskey") ?? "";
  }

  set accessKey(value: string) {
    setAttributeOf(this, "accesskey", String(value));
  }

  get contentEditable(): string {
    const value = (getAttributeOf(this, "contenteditable") ?? "inherit").toLowerCase();
    // The empty string (`<div contenteditable>`) is the true state.
    if (value === "") return "true";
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
    setAttributeOf(this, "contenteditable", normalized);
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

  get autocapitalize(): string {
    const own = autocapitalizeState(getAttributeOf(this, "autocapitalize"));
    if (own !== "" || !AUTOCAPITALIZE_INHERITING_ELEMENTS.has(this.localName)) {
      return own;
    }
    const form = sharedHTMLElementMember(this, "form");
    return form ? autocapitalizeState(getAttributeOf(form, "autocapitalize")) : "";
  }

  set autocapitalize(value: string) {
    setAttributeOf(this, "autocapitalize", String(value));
  }

  get hidden(): boolean {
    return hasAttributeOf(this, "hidden");
  }

  set hidden(value: boolean) {
    if (value) {
      setAttributeOf(this, "hidden", "");
    } else {
      removeAttributeOf(this, "hidden");
    }
  }

  get inert(): boolean {
    return hasAttributeOf(this, "inert");
  }

  set inert(value: boolean) {
    this.#toggleBooleanAttribute("inert", value);
  }

  get lang(): string {
    return getAttributeOf(this, "lang") ?? "";
  }

  set lang(value: string) {
    setAttributeOf(this, "lang", String(value));
  }

  /** The HTML Standard's cryptographic nonce: the nonce attribute, unless script set another. */
  get nonce(): string {
    const attribute = getAttributeOf(this, "nonce");
    const override = nonceOverrides.get(this);
    if (override !== undefined) {
      // Changing the attribute sets the nonce to its value.
      if (override.attribute === attribute) {
        return override.nonce;
      }
      nonceOverrides.delete(this);
    }
    return attribute ?? "";
  }

  set nonce(value: string) {
    nonceOverrides.set(this, { attribute: getAttributeOf(this, "nonce"), nonce: String(value) });
  }

  get title(): string {
    return getAttributeOf(this, "title") ?? "";
  }

  set title(value: string) {
    setAttributeOf(this, "title", String(value));
  }

  get popover(): string | null {
    const value = getAttributeOf(this, "popover");
    if (value === null) {
      return null;
    }
    return popoverState(this);
  }

  set popover(value: string | null) {
    if (value === null) {
      removeAttributeOf(this, "popover");
      return;
    }
    setAttributeOf(this, "popover", String(value));
  }

  showPopover(options?: { source?: HTMLElement | null }): void {
    showPopover(this, "showPopover", options?.source ?? null);
  }

  hidePopover(): void {
    hidePopover(this, true, true, "hidePopover");
  }

  togglePopover(options?: boolean | { force?: boolean; source?: HTMLElement | null }): boolean {
    return togglePopover(this, options);
  }

  get popoverTargetElement(): HTMLElement | null {
    return popoverTargetElementOf(this, htmlElementState.get(this)?.popoverTargetElement);
  }

  set popoverTargetElement(value: HTMLElement | null) {
    if (value !== null && !(value instanceof HTMLElement)) {
      throw new TypeError(
        "Failed to set the 'popoverTargetElement' property on 'HTMLInputElement': Failed to convert value to 'Element'."
      );
    }
    getHTMLElementState(this).popoverTargetElement = value;
    // As Chromium, setting an element sets the attribute to "" and null removes it.
    if (value === null) {
      removeAttributeOf(this, "popovertarget");
    } else {
      setAttributeOf(this, "popovertarget", "");
    }
  }

  get commandForElement(): Element | null {
    return commandForElementOf(this, htmlElementState.get(this)?.commandForElement);
  }

  set commandForElement(value: Element | null) {
    if (value !== null && !(value instanceof Element)) {
      throw new TypeError(
        "Failed to set the 'commandForElement' property on 'HTMLButtonElement': Failed to convert value to 'Element'."
      );
    }
    getHTMLElementState(this).commandForElement = value;
    // As for popoverTargetElement, setting an element sets the attribute to "".
    if (value === null) {
      removeAttributeOf(this, "commandfor");
    } else {
      setAttributeOf(this, "commandfor", "");
    }
  }

  get command(): string {
    return buttonCommand(this);
  }

  set command(value: string) {
    setAttributeOf(this, "command", String(value));
  }

  get popoverTargetAction(): string {
    const value = getAttributeOf(this, "popovertargetaction");
    return value === "hide" || value === "show" || value === "toggle" ? value : "toggle";
  }

  set popoverTargetAction(value: string) {
    setAttributeOf(this, "popovertargetaction", String(value));
  }

  get open(): boolean {
    return hasAttributeOf(this, "open");
  }

  set open(value: boolean) {
    const wasOpen = this.open;
    this.#toggleBooleanAttribute("open", value);
    if (this.localName === "details" && wasOpen !== this.open) {
      queueDetailsToggleEvent(this);
    }
  }

  get returnValue(): string {
    return htmlElementState.get(this)?.returnValue ?? "";
  }

  set returnValue(value: string) {
    getHTMLElementState(this).returnValue = String(value);
  }

  show(): void {
    showDialog(this, false);
  }

  showModal(): void {
    showDialog(this, true);
  }

  close(returnValue?: string): void {
    closeDialog(this, returnValue === undefined ? null : String(returnValue));
  }

  requestClose(returnValue?: string): void {
    requestCloseDialog(this, returnValue === undefined ? null : String(returnValue), false);
  }

  get closedBy(): string {
    return dialogClosedBy(this);
  }

  set closedBy(value: string) {
    setAttributeOf(this, "closedby", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? (this.localName === "input" ? "text" : "");
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get name(): string {
    return getAttributeOf(this, "name") ?? "";
  }

  set name(value: string) {
    setAttributeOf(this, "name", String(value));
  }

  get placeholder(): string {
    return getAttributeOf(this, "placeholder") ?? "";
  }

  set placeholder(value: string) {
    setAttributeOf(this, "placeholder", String(value));
  }

  get autocomplete(): string {
    return getAttributeOf(this, "autocomplete") ?? "";
  }

  set autocomplete(value: string) {
    setAttributeOf(this, "autocomplete", String(value));
  }

  get autofocus(): boolean {
    return hasAttributeOf(this, "autofocus");
  }

  set autofocus(value: boolean) {
    this.#toggleBooleanAttribute("autofocus", value);
  }

  get htmlFor(): string {
    return getAttributeOf(this, "for") ?? "";
  }

  set htmlFor(value: string) {
    setAttributeOf(this, "for", String(value));
  }

  get formAction(): string {
    const value = getAttributeOf(this, "formaction");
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
    setAttributeOf(this, "formaction", String(value));
  }

  get formEnctype(): string {
    return getAttributeOf(this, "formenctype") ?? "";
  }

  set formEnctype(value: string) {
    setAttributeOf(this, "formenctype", String(value));
  }

  get formMethod(): string {
    return getAttributeOf(this, "formmethod") ?? "";
  }

  set formMethod(value: string) {
    setAttributeOf(this, "formmethod", String(value));
  }

  get formNoValidate(): boolean {
    return hasAttributeOf(this, "formnovalidate");
  }

  set formNoValidate(value: boolean) {
    this.#toggleBooleanAttribute("formnovalidate", value);
  }

  get formTarget(): string {
    return getAttributeOf(this, "formtarget") ?? "";
  }

  set formTarget(value: string) {
    setAttributeOf(this, "formtarget", String(value));
  }

  get min(): string {
    return getAttributeOf(this, "min") ?? "";
  }

  set min(value: string) {
    setAttributeOf(this, "min", String(value));
  }

  get max(): string {
    return getAttributeOf(this, "max") ?? "";
  }

  set max(value: string) {
    setAttributeOf(this, "max", String(value));
  }

  get minLength(): number {
    return parseReflectedInteger(getAttributeOf(this, "minlength"), -1);
  }

  set minLength(value: number) {
    setAttributeOf(this, "minlength", String(normalizeReflectedInteger(value, 0)));
  }

  get maxLength(): number {
    return parseReflectedInteger(getAttributeOf(this, "maxlength"), -1);
  }

  set maxLength(value: number) {
    setAttributeOf(this, "maxlength", String(normalizeReflectedInteger(value, 0)));
  }

  get tabIndex(): number {
    return reflectedLong(getAttributeOf(this, "tabindex"), defaultTabIndexFor(this));
  }

  set tabIndex(value: number) {
    setAttributeOf(this, "tabindex", String(toIDLLong(value)));
  }

  get value(): string {
    if (this.localName === "select") {
      const option = this.options?.item(this.selectedIndex);
      return option?.value ?? "";
    }
    if (this.localName === "option") {
      return getAttributeOf(this, "value") ?? optionText(this);
    }
    if (this.localName === "textarea") {
      const raw = htmlElementState.get(this)?.value ?? this.defaultValue;
      // The API value normalizes newlines.
      return raw.includes("\r") ? raw.replace(/\r\n?/g, "\n") : raw;
    }
    if (this.localName === "input") {
      if (this.type.toLowerCase() === "file") {
        const file = getHTMLElementState(this).files?.[0];
        const name =
          typeof file === "object" && file !== null ? (file as { name?: unknown }).name : "";
        // The HTML Standard's filename mode: browsers hide the real path.
        return typeof name === "string" && name ? `C:\\fakepath\\${name}` : "";
      }
      const stateValue = htmlElementState.get(this)?.value;
      if (stateValue !== undefined && stateValue !== null) {
        // Setting or removing `multiple` sanitizes an email input's value again.
        return this.type.toLowerCase() === "email"
          ? sanitizeInputValue(this, stateValue)
          : stateValue;
      }
      const type = this.type.toLowerCase();
      if (isAttributeBackedInputType(type)) {
        return (
          getAttributeOf(this, "value") ?? (type === "checkbox" || type === "radio" ? "on" : "")
        );
      }
      return sanitizeInputValue(this, getAttributeOf(this, "value") ?? "");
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
      setAttributeOf(this, "value", nextValue);
      return;
    }
    // Only a value that changes moves the caret to the end.
    const previousValue = isTextSelectionElement(this) ? this.value : undefined;
    // A value set by script is not a user edit.
    const editState = htmlElementState.get(this);
    if (editState) {
      editState.valueEditedByUser = false;
    }
    clearPendingChange(this);
    if (this.localName === "input") {
      const type = this.type.toLowerCase();
      if (isAttributeBackedInputType(type)) {
        setAttributeOf(this, "value", nextValue);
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
      getHTMLElementState(this).value = sanitizeInputValue(this, nextValue);
      if (isTextSelectionInputType(type) || type === "email") {
        setSelectionToEnd(this, previousValue);
      }
      return;
    }
    getHTMLElementState(this).value =
      this.localName === "textarea" && nextValue.includes("\r")
        ? nextValue.replace(/\r\n?/g, "\n")
        : nextValue;
    if (isTextSelectionElement(this)) {
      setSelectionToEnd(this, previousValue);
    }
  }

  get defaultValue(): string {
    if (this.localName === "textarea") {
      return childTextContent(this);
    }
    return getAttributeOf(this, "value") ?? "";
  }

  set defaultValue(value: string) {
    if (this.localName === "textarea") {
      this.textContent = String(value);
      return;
    }
    setAttributeOf(this, "value", String(value));
  }

  get checked(): boolean {
    return htmlElementState.get(this)?.checked ?? this.defaultChecked;
  }

  set checked(value: boolean) {
    setCheckedness(this, Boolean(value));
  }

  get defaultChecked(): boolean {
    return hasAttributeOf(this, "checked");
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
    return hasAttributeOf(this, "readonly");
  }

  set readOnly(value: boolean) {
    this.#toggleBooleanAttribute("readonly", value);
  }

  get multiple(): boolean {
    return hasAttributeOf(this, "multiple");
  }

  set multiple(value: boolean) {
    this.#toggleBooleanAttribute("multiple", value);
  }

  get selected(): boolean {
    return this.localName === "option" ? optionSelectedness(this) : optionExplicitSelected(this);
  }

  set selected(value: boolean) {
    const selected = Boolean(value);
    setSelectorFormState(this, "selected", selected);
    if (this._document._ownsWrapper(this) && this.localName === "option") {
      syncOwnerSelectAfterOptionSelected(this, selected);
    }
  }

  get selectedIndex(): number {
    if (this.localName !== "select") {
      return -1;
    }
    const options = optionElementsFor(this);
    return hasAttributeOf(this, "multiple")
      ? options.findIndex((option) => optionExplicitSelected(option))
      : selectedIndexOfSingleSelect(this, options);
  }

  set selectedIndex(value: number) {
    const selectedIndex = Number(value);
    if (!Number.isFinite(selectedIndex)) {
      return;
    }
    const options = [...(this.options ?? [])];
    if (selectedIndex < 0 || selectedIndex >= options.length) {
      setSelectorFormState(this, "selectedIndex", -1);
      options.forEach((option) => {
        option.selected = false;
      });
      return;
    }
    setSelectorFormState(this, "selectedIndex", selectedIndex);
    options.forEach((option, index) => {
      option.selected = index === selectedIndex;
    });
  }

  get options(): HTMLCollection<HTMLElement> | undefined {
    if (this.localName !== "select") {
      return undefined;
    }
    flushPendingElementInit(this);
    // HTMLOptionsCollection: live, and the same object on every read.
    const cached = optionsCollections.get(this);
    if (cached) {
      return cached;
    }
    const list = new HTMLCollection(
      this._document,
      () => this._document._native.optionElementIds(this._id),
      undefined,
      { setIndex: (index, value) => setOptionAtIndex(this, index, value) }
    ) as HTMLCollection<HTMLElement> & { selectedIndex: number };
    optionsCollections.set(this, list);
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
    Object.defineProperty(list, "length", {
      configurable: true,
      enumerable: false,
      get: () => this._document._native.optionElementIds(this._id).length,
      set: (value: number) => {
        (this as unknown as HTMLSelectElement).length = value;
      }
    });
    return list;
  }

  get selectedOptions(): HTMLCollection<HTMLElement> | undefined {
    if (this.localName !== "select") {
      return undefined;
    }
    // A live collection, the same object on every read.
    let list = selectedOptionsLists.get(this);
    if (!list) {
      list = new HTMLCollection(
        this._document,
        () => {
          const options = optionElementsFor(this);
          const selected = hasAttributeOf(this, "multiple")
            ? options.filter((option) => optionExplicitSelected(option))
            : [options[selectedIndexOfSingleSelect(this, options)]].filter(
                (option) => option !== undefined
              );
          return selected.map((option) => option._nativeId);
        },
        undefined,
        { uncached: true }
      );
      selectedOptionsLists.set(this, list);
    }
    return list;
  }

  get text(): string {
    return this.localName === "option" ? optionText(this) : this.textContent;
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
      throwSelectionNotSupported(this, "set the 'selectionStart' property on");
      return;
    }
    const state = getHTMLElementState(this);
    syncSelectionForCurrentValue(this);
    const before = selectionKey(state);
    const start = clampSelectionOffset(value, this.value.length);
    const end = clampSelectionOffset(state.selectionEnd, this.value.length);
    state.selectionStart = start;
    state.selectionEnd = Math.max(start, end);
    state.selectionValueLength = this.value.length;
    noteSelectionMoved(this);
    noteSelectionChange(this, before);
    noteSelectEvent(this, before);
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
      throwSelectionNotSupported(this, "set the 'selectionEnd' property on");
      return;
    }
    const state = getHTMLElementState(this);
    syncSelectionForCurrentValue(this);
    const before = selectionKey(state);
    const end = clampSelectionOffset(value, this.value.length);
    const start = clampSelectionOffset(state.selectionStart, this.value.length);
    state.selectionEnd = end;
    state.selectionStart = Math.min(start, end);
    state.selectionValueLength = this.value.length;
    noteSelectionMoved(this);
    noteSelectionChange(this, before);
    noteSelectEvent(this, before);
  }

  get selectionDirection(): SelectionDirection | null {
    return isTextSelectionElement(this)
      ? (htmlElementState.get(this)?.selectionDirection ?? "none")
      : null;
  }

  set selectionDirection(value: SelectionDirection | null) {
    if (!isTextSelectionElement(this)) {
      throwSelectionNotSupported(this, "set the 'selectionDirection' property on");
      return;
    }
    const state = getHTMLElementState(this);
    const before = selectionKey(state);
    state.selectionDirection = value === "backward" || value === "forward" ? value : "none";
    noteSelectionChange(this, before);
    noteSelectEvent(this, before);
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
      throwSelectionNotSupported(this, "execute 'setSelectionRange' on");
      return;
    }
    const state = getHTMLElementState(this);
    syncSelectionForCurrentValue(this);
    const before = selectionKey(state);
    state.selectionStart = clampSelectionOffset(start, this.value.length);
    state.selectionEnd = clampSelectionOffset(end, this.value.length);
    if (state.selectionEnd < state.selectionStart) {
      state.selectionStart = state.selectionEnd;
    }
    state.selectionDirection =
      direction === "backward" || direction === "forward" ? direction : "none";
    state.selectionValueLength = this.value.length;
    noteSelectionMoved(this);
    noteSelectionChange(this, before);
    noteSelectEvent(this, before);
  }

  setRangeText(
    replacement: string,
    start?: number,
    end?: number,
    selectionMode: "end" | "preserve" | "select" | "start" = "preserve"
  ): void {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'setRangeText' on 'HTMLInputElement': 1 argument required, but only 0 present."
      );
    }
    if (!isTextSelectionElement(this)) {
      throw new DOMException(
        "Failed to execute 'setRangeText' on 'HTMLInputElement': The input element's type does not support selection.",
        "InvalidStateError"
      );
    }
    const argumentCount = arguments.length;
    // Chromium fires selectionchange only when the selection ends up moved.
    updateSelectionAtomically(this, () => {
      const value = this.value;
      const oldSelectionStart = this.selectionStart ?? value.length;
      const oldSelectionEnd = this.selectionEnd ?? value.length;
      // The HTML Standard's setRangeText(): with only a replacement, the range
      // is the selection.
      const rangeStart =
        argumentCount < 3 ? oldSelectionStart : clampSelectionOffset(start, value.length);
      const rangeEnd =
        argumentCount < 3 ? oldSelectionEnd : clampSelectionOffset(end, value.length);
      if (argumentCount >= 3 && Number(start) >>> 0 > Number(end) >>> 0) {
        throw new DOMException(
          `Failed to execute 'setRangeText' on 'HTMLInputElement': The provided start value (${start}) is larger than the provided end value (${end}).`,
          "IndexSizeError"
        );
      }
      const text = String(replacement);
      const nextValue = `${value.slice(0, rangeStart)}${text}${value.slice(rangeEnd)}`;
      const delta = text.length - (rangeEnd - rangeStart);
      const newEnd = rangeStart + text.length;

      this.value = nextValue;
      let selectionStart = rangeStart;
      let selectionEnd = newEnd;
      switch (selectionMode) {
        case "select":
          break;
        case "start":
          selectionEnd = rangeStart;
          break;
        case "end":
          selectionStart = newEnd;
          break;
        default:
          selectionStart =
            oldSelectionStart > rangeEnd
              ? oldSelectionStart + delta
              : oldSelectionStart > rangeStart
                ? rangeStart
                : oldSelectionStart;
          selectionEnd =
            oldSelectionEnd > rangeEnd
              ? oldSelectionEnd + delta
              : oldSelectionEnd > rangeStart
                ? newEnd
                : oldSelectionEnd;
          break;
      }
      this.setSelectionRange(selectionStart, selectionEnd, "none");
    });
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
    if (this.localName === "option") {
      const select = ownerSelectOf(this);
      return select ? sharedHTMLElementMember(select, "form") : null;
    }
    if (this.localName === "label") {
      // A label's form is its control's form owner.
      const control = this.control;
      return control ? (sharedHTMLElementMember(control, "form") ?? null) : null;
    }
    if (!isFormAssociatedElement(this)) {
      return null;
    }
    const mutationVersion = this._document._mutationVersion();
    if (this.#formOwnerCacheVersion === mutationVersion) {
      return this.#formOwnerCache;
    }
    const formId = getAttributeOf(this, "form");
    let form: HTMLElement | null;
    // The HTML Standard's reset the form owner: a connected control with a
    // form attribute takes the form with that ID (none for an empty one);
    // any other takes its nearest ancestor form.
    if (formId !== null && this.isConnected) {
      const candidate = formId === "" ? null : this._document.getElementById(formId);
      form = candidate instanceof HTMLElement && candidate.localName === "form" ? candidate : null;
    } else {
      const candidate = this.closest("form");
      form = candidate instanceof HTMLElement ? candidate : null;
    }
    this.#formOwnerCache = form;
    this.#formOwnerCacheVersion = mutationVersion;
    return form;
  }

  get elements(): HTMLCollection<HTMLElement> | undefined {
    if (this.localName !== "form") {
      return undefined;
    }
    flushPendingElementInit(this);
    const ids = this._document._formControlIds(this._id);
    syncFormNamedProperties(this, ids);
    return new HTMLCollection(this._document, () => this._document._formControlIds(this._id), ids, {
      namedItemMode: "radio"
    });
  }

  get control(): HTMLElement | null {
    if (this.localName !== "label") {
      return null;
    }
    flushPendingElementInit(this);
    const id = this._document._native.labelControlId(this._id);
    const control = id == null ? null : this._document._wrap(id);
    return control instanceof Element && isLabelableElement(control) ? control : null;
  }

  get labels(): NativeNodeList<HTMLElement> | null | undefined {
    if (!isLabelableElement(this)) {
      // A hidden input has no labels.
      return (this as Element).localName === "input" ? null : undefined;
    }
    flushPendingElementInit(this);
    // A live list, the same object on every read, as in Chromium.
    const cached = labelsLists.get(this);
    if (cached) {
      return cached as NativeNodeList<HTMLElement>;
    }
    const list = new NativeNodeList<HTMLElement>(
      this._document,
      () => (isLabelableElement(this) ? this._document._native.labelIdsForControl(this._id) : []),
      undefined,
      { namedItemMode: "none" }
    );
    labelsLists.set(this, list);
    return list;
  }

  get validity(): ValidityState | undefined {
    if (!hasValidityState(this)) {
      return undefined;
    }
    const customValidity = customElementValidity(this);
    if (customValidity) {
      return customValidity;
    }
    // native-core computes it for :valid and :invalid too.
    flushPendingElementInit(this);
    if (styloDirtyControls.size > 0) {
      flushStyloControls();
    }
    const flags = this._document._native.validityFlags(this._id);
    return new ValidityState({
      badInput: false,
      customError: (flags & 512) !== 0,
      patternMismatch: (flags & 4) !== 0,
      rangeOverflow: (flags & 64) !== 0,
      rangeUnderflow: (flags & 32) !== 0,
      stepMismatch: (flags & 128) !== 0,
      tooLong: (flags & 8) !== 0,
      tooShort: (flags & 16) !== 0,
      typeMismatch: (flags & 2) !== 0,
      valueMissing: (flags & 1) !== 0
    });
  }

  get validationMessage(): string {
    const custom = customElementValidationMessage(this);
    if (custom !== undefined && custom !== null) {
      return custom;
    }
    // A control barred from constraint validation (disabled, or an output,
    // object or fieldset) has no message, not even a custom one (WPT
    // the-output-element/output-setcustomvalidity.html).
    if (!hasValidityState(this) || isBarredFromConstraintValidation(this)) {
      return "";
    }
    const customMessage = htmlElementState.get(this)?.customValidityMessage ?? "";
    if (customMessage !== "") {
      return customMessage;
    }
    const validity = sharedHTMLElementMember(this, "validity");
    return validity ? chromiumValidationMessage(this, validity) : "";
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
      for (const element of this.elements ?? []) {
        valid = sharedHTMLElementMember(element, "checkValidity")() && valid;
      }
      return valid;
    }
    if (!hasValidityState(this)) {
      return true;
    }
    if (isBarredFromConstraintValidation(this)) {
      return true;
    }
    const valid = sharedHTMLElementMember(this, "validity")?.valid ?? true;
    if (!valid) {
      this.dispatchEvent(new Event("invalid", { bubbles: true, cancelable: true }));
    }
    return valid;
  }

  reportValidity(): boolean {
    return sharedHTMLElementMember(this, "checkValidity")();
  }

  dispatchEvent(event: Event): boolean {
    noteInputModality(this, event);
    if (event.type !== "click" || !(event instanceof MouseEvent)) {
      if (event.type === "input" && (this.localName === "input" || this.localName === "textarea")) {
        getHTMLElementState(this).valueEditedByUser = true;
      } else if (event.type === "keydown") {
        const notCanceled = super.dispatchEvent(event);
        afterKeydown(this._document, event, notCanceled);
        return notCanceled;
      }
      return super.dispatchEvent(event);
    }
    // One click activates one element, the nearest on its path with activation
    // behavior (DOM's activation target), even when the click targets a descendant.
    const target = activationTargetFor(this, event);
    if (target === null) {
      return super.dispatchEvent(event);
    }
    if (
      !(target instanceof HTMLInputElement) ||
      !["checkbox", "radio"].includes(target.type.toLowerCase())
    ) {
      const result = super.dispatchEvent(event);
      if (result) {
        runActivationBehavior(target, this, event);
        if (
          (target.localName === "button" || target.localName === "input") &&
          !isDisabledFormElement(target)
        ) {
          // A button's commandfor element takes the place of its popover target.
          const commanded =
            target.localName === "button" &&
            (target.hasAttribute("commandfor") ||
              htmlElementState.get(target)?.commandForElement) &&
            !(
              (target as HTMLButtonElement).form && (target as HTMLButtonElement).type === "submit"
            ) &&
            runButtonCommand(target);
          if (
            !commanded &&
            (target.hasAttribute("popovertarget") ||
              htmlElementState.get(target)?.popoverTargetElement)
          ) {
            runPopoverTargetActivation(target, this);
          }
        }
      }
      return result;
    }

    // A checkbox or radio's legacy-pre-activation behavior toggles it before dispatch,
    // and a canceled click restores it.
    const type = target.type.toLowerCase();
    const group =
      type === "radio"
        ? radioGroupElementsFor(target).map((radio) => [radio, radio.checked] as const)
        : [];
    const previousChecked = target.checked;
    const previousIndeterminate = target.indeterminate;
    // Like browsers, activation changes checkedness without going through the
    // `checked` and `indeterminate` setters, which pages may wrap per instance.
    // React's value tracker does, and only reports a change it did not see set.
    setCheckedness(target, type === "checkbox" ? !previousChecked : true);
    getHTMLElementState(target).indeterminate = false;
    const result = super.dispatchEvent(event);
    if (!result) {
      if (type === "radio") {
        for (const [radio, checked] of group) {
          setSelectorFormState(radio, "checked", checked);
        }
      } else {
        setSelectorFormState(target, "checked", previousChecked);
      }
      getHTMLElementState(target).indeterminate = previousIndeterminate;
      return result;
    }
    if (!["checkbox", "radio"].includes(target.type.toLowerCase())) {
      // A listener changed the input's type: as in Chromium, the new type's
      // activation behavior runs (WPT form-double-submit-input-type-change.html).
      runActivationBehavior(target, this, event);
    } else if (target.checked !== previousChecked && target.isConnected) {
      target.dispatchEvent(new Event("input", { bubbles: true }));
      target.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return result;
  }

  click(): void {
    // HTML's click in progress flag (Chromium: nodes_dispatching_simulated_clicks
    // in EventDispatcher::DispatchSimulatedClick): a click() on an element whose
    // click() is still dispatching returns without firing.
    if (clickInProgress.has(this)) {
      return;
    }
    clickInProgress.add(this);
    try {
      this.dispatchEvent(
        new PointerEvent("click", { bubbles: true, cancelable: true, composed: true })
      );
    } finally {
      clickInProgress.delete(this);
    }
  }

  submit(): void {
    if (this.localName !== "form") {
      return;
    }
    // As in browsers, submit() neither validates nor fires submit.
    submitForm(this, null, true);
  }

  requestSubmit(submitter: HTMLElement | null = null): void {
    if (this.localName !== "form") {
      return;
    }
    if (submitter !== null && submitter !== undefined) {
      if (!isSubmitButton(submitter)) {
        throw new TypeError(
          "Failed to execute 'requestSubmit' on 'HTMLFormElement': The specified element is not a submit button."
        );
      }
      if ((submitter as HTMLButtonElement).form !== this) {
        throw new DOMException(
          "Failed to execute 'requestSubmit' on 'HTMLFormElement': The specified element is not owned by this form element.",
          "NotFoundError"
        );
      }
    }
    submitForm(this, submitter ?? null, false);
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

  focus(options?: FocusOptions): void {
    super.focus(options);
  }

  blur(): void {
    blurElement(this);
  }

  #toggleBooleanAttribute(name: string, value: boolean): void {
    if (value) {
      setAttributeOf(this, name, "");
    } else {
      removeAttributeOf(this, name);
    }
  }

  #resetFormValue(): void {
    if (this.localName === "input") {
      const state = getHTMLElementState(this);
      state.value = null;
      setSelectorFormState(this, "checked", null);
      return;
    }
    if (this.localName === "textarea") {
      getHTMLElementState(this).value = null;
      return;
    }
    if (this.localName === "select") {
      for (const option of this.options ?? []) {
        setSelectorFormState(option, "selected", null);
      }
      // Each option's selectedness returns to its selected attribute; a
      // multiple select keeps every one of them.
      if (!hasAttributeOf(this, "multiple")) {
        const options = [...(this.options ?? [])];
        const selectedIndex = options.findIndex((option) => hasAttributeOf(option, "selected"));
        this.selectedIndex = selectedIndex === -1 && options.length > 0 ? 0 : selectedIndex;
      }
      return;
    }
    if (this.localName === "output") {
      const defaultValue = (this as unknown as HTMLOutputElement).defaultValue;
      this.textContent = defaultValue;
      outputDefaultValueOverrides.delete(this);
    }
  }
}

/**
 * A required select is missing its value when no option is selected, or the
 * only selected one is its placeholder label option: the first option, a
 * child of the select with an empty value, in a select that shows one row.
 */
function isSelectValueMissing(select: HTMLElement): boolean {
  const options = optionElementsFor(select);
  if (hasAttributeOf(select, "multiple")) {
    return !options.some((option) => optionExplicitSelected(option));
  }
  const index = selectedIndexOfSingleSelect(select, options);
  if (index === -1) {
    return true;
  }
  const option = options[index]!;
  return (
    index === 0 &&
    selectDisplaySize(select) === 1 &&
    option.parentNode === select &&
    option.value === ""
  );
}

const optionsCollections = new WeakMap<HTMLElement, HTMLCollection<HTMLElement>>();

/** HTMLOptionsCollection's indexed setter. */
function setOptionAtIndex(select: HTMLElement, index: number, value: unknown): void {
  const options = optionElementsFor(select);
  if (value === null) {
    removeNode(options[index]);
    return;
  }
  if (!(value instanceof HTMLElement) || value.localName !== "option") {
    throw new TypeError(
      "Failed to set an indexed property on 'HTMLOptionsCollection': parameter 2 is not of type 'HTMLOptionElement'."
    );
  }
  if (index > options.length) {
    const fragment = select.ownerDocument!.createDocumentFragment();
    for (let count = options.length; count < index; count++) {
      fragment._appendChild(select.ownerDocument!.createElement("option"));
    }
    select._appendChild(fragment);
  }
  if (index >= options.length) {
    select._appendChild(value);
    return;
  }
  const current = options[index]!;
  current.parentNode?._replaceChild(value, current);
}

const selectedOptionsLists = new WeakMap<HTMLElement, HTMLCollection<HTMLElement>>();
const labelsLists = new WeakMap<HTMLElement, NativeNodeList<HTMLElement>>();

/** The concatenated data of `node`'s Text children (child text content). */
function childTextContent(node: Node): string {
  let text = "";
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
      text += (child as CharacterData).data;
    }
  }
  return text;
}

/**
 * An option's text: its descendant text, skipping HTML and SVG script
 * elements, with ASCII whitespace stripped and collapsed.
 */
function optionText(option: Node): string {
  let text = "";
  const collect = (node: Node): void => {
    for (let child = node.firstChild; child !== null; child = child.nextSibling) {
      if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
        text += (child as CharacterData).data;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const element = child as Element;
        if (
          element.localName === "script" &&
          (element.namespaceURI === HTML_NAMESPACE || element.namespaceURI === SVG_NAMESPACE)
        ) {
          continue;
        }
        collect(element);
      }
    }
  };
  collect(option);
  return text.replace(/[\t\n\f\r ]+/g, " ").replace(/^ | $/g, "");
}

/** Selection APIs throw on an input whose type has no text selection. */
function throwSelectionNotSupported(element: HTMLElement, action: string): void {
  if (element.localName === "input") {
    throw new DOMException(
      `Failed to ${action} 'HTMLInputElement': The input element's type ('${element.type}') does not support selection.`,
      "InvalidStateError"
    );
  }
}

/**
 * The message Chromium (in English) shows for a control's first failing
 * constraint, in Chromium's order; empty when the control is valid.
 */
function chromiumValidationMessage(element: HTMLElement, validity: ValidityState): string {
  const type = element.localName === "input" ? canonicalInputType(element) : element.localName;
  const value = (element as HTMLInputElement).value ?? "";
  if (validity.valueMissing) {
    switch (type) {
      case "checkbox":
        return "Please check this box if you want to proceed.";
      case "radio":
        return "Please select one of these options.";
      case "file":
        return "Please select a file.";
      case "select":
        return "Please select an item in the list.";
      default:
        return "Please fill out this field.";
    }
  }
  if (validity.badInput) {
    return type === "number" ? "Please enter a number." : "Please enter a valid value.";
  }
  if (validity.typeMismatch) {
    return type === "url" ? "Please enter a URL." : emailTypeMismatchMessage(element, value);
  }
  if (validity.patternMismatch) {
    // Chromium shows the title in the bubble, not in validationMessage.
    return "Please match the requested format.";
  }
  const characters = (count: number): string => `${count} character${count === 1 ? "" : "s"}`;
  if (validity.tooLong) {
    const maxLength = (element as HTMLInputElement).maxLength;
    return `Please shorten this text to ${characters(maxLength)} or less (you are currently using ${characters(value.length)}).`;
  }
  if (validity.tooShort) {
    const minLength = (element as HTMLInputElement).minLength;
    return `Please lengthen this text to ${characters(minLength)} or more (you are currently using ${characters(value.length)}).`;
  }
  const isDateType = DATE_INPUT_TYPES.has(type);
  if (validity.rangeUnderflow) {
    const min = getAttributeOf(element, "min") ?? "";
    return isDateType
      ? `Value must be ${min} or later.`
      : `Value must be greater than or equal to ${min}.`;
  }
  if (validity.rangeOverflow) {
    const max = getAttributeOf(element, "max") ?? "";
    return isDateType
      ? `Value must be ${max} or earlier.`
      : `Value must be less than or equal to ${max}.`;
  }
  if (validity.stepMismatch) {
    return "Please enter a valid value.";
  }
  return "";
}

const DATE_INPUT_TYPES = new Set(["date", "datetime-local", "month", "time", "week"]);

/** Chromium's message for an email input whose value isn't a valid email address. */
function emailTypeMismatchMessage(element: HTMLElement, value: string): string {
  const addresses = hasAttributeOf(element, "multiple") ? value.split(",") : [value];
  const address = addresses.find((candidate) => !VALID_EMAIL.test(candidate)) ?? value;
  const at = address.indexOf("@");
  if (at === -1) {
    return `Please include an '@' in the email address. '${address}' is missing an '@'.`;
  }
  const local = address.slice(0, at);
  const domain = address.slice(at + 1);
  if (local === "") {
    return `Please enter a part followed by '@'. '${address}' is incomplete.`;
  }
  if (domain === "") {
    return `Please enter a part following '@'. '${address}' is incomplete.`;
  }
  const badLocal = /[^\w.!#$%&'*+/=?^`{|}~-]/.exec(local);
  if (badLocal) {
    return `A part followed by '@' should not contain the symbol '${badLocal[0]}'.`;
  }
  const badDomain = /[^a-z\d.-]/i.exec(domain);
  if (badDomain) {
    return `A part following '@' should not contain the symbol '${badDomain[0]}'.`;
  }
  if (/^\.|\.$|\.\./.test(domain)) {
    return `'.' is used at a wrong position in '${domain}'.`;
  }
  return "Please enter an email address.";
}

/** Compiled `pattern` attributes by source, `null` for one that doesn't compile. */
const compiledPatterns = new Map<string, RegExp | null>();

/**
 * native-core's evaluator for the `pattern` attribute (`setPatternEvaluator`): 0 when
 * `value` matches `pattern`, 1 when it doesn't, 2 when the pattern doesn't compile and
 * is ignored. As in Chromium, the pattern takes the `v` flag and must match the whole
 * value. native-core caches each answer, so this runs once per pattern and value.
 */
function evaluatePattern(pattern: string, value: string): number {
  let regExp = compiledPatterns.get(pattern);
  if (regExp === undefined) {
    try {
      // The pattern must compile by itself, so it can't close the wrapping group.
      new RegExp(pattern, "v");
      regExp = new RegExp(`^(?:${pattern})$`, "v");
    } catch {
      regExp = null;
    }
    if (compiledPatterns.size >= 256) {
      compiledPatterns.clear();
    }
    compiledPatterns.set(pattern, regExp);
  }
  if (regExp === null) {
    return 2;
  }
  if (!QUANTIFIED_GROUP.test(pattern)) {
    return regExp.test(value) ? 0 : 1;
  }
  // A quantified group can backtrack exponentially ((\d+)*$). Chromium runs patterns
  // with a backtrack limit and treats reaching it as a mismatch; V8's RegExp has no limit
  // in JavaScript, so the test runs under a time limit instead.
  const test = (patternTest ??= createPatternTest());
  test.context.regExp = regExp;
  test.context.value = value;
  try {
    return test.script.runInContext(test.context, { timeout: PATTERN_TIME_LIMIT_MS }) ? 0 : 1;
  } catch {
    return 1;
  } finally {
    test.context.regExp = null;
  }
}

/** A group followed by a quantifier, in a pattern's source. */
const QUANTIFIED_GROUP = /\)[*+?{]/;
const PATTERN_TIME_LIMIT_MS = 50;
let patternTest: ReturnType<typeof createPatternTest> | undefined;

function createPatternTest() {
  const vm = require("node:vm") as typeof import("node:vm");
  const context = { regExp: null as RegExp | null, value: "" };
  vm.createContext(context);
  return { context, script: new vm.Script("regExp.test(value)") };
}

installHTMLElementIDLAttributes(HTMLElement.prototype, (element) =>
  AUTOCAPITALIZE_INHERITING_ELEMENTS.has(element.localName)
    ? sharedHTMLElementMember(element as HTMLElement, "form")
    : null
);

/** The HTML Standard's valid email address. */
const VALID_EMAIL =
  /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)*$/i;

/**
 * Members that the `HTMLElement` class body implements once for the interfaces
 * that share them (form controls, forms, labels, dialogs, ...). None of them
 * belong to `HTMLElement` itself, so they come off its prototype here:
 * `defineHTMLElementForwarders` installs each one on the interfaces that have
 * it, and `sharedHTMLElementMember` applies it to elements whose interface does
 * not, such as form-associated custom elements. Pages and libraries detect
 * controls with `in`: Testing Library reads `checked` instead of `aria-checked`
 * from any element that has a `checked` property.
 */
const SHARED_HTML_ELEMENT_MEMBERS = [
  "autocomplete",
  "checkValidity",
  "checked",
  "close",
  "closedBy",
  "command",
  "commandForElement",
  "control",
  "defaultChecked",
  "defaultValue",
  "elements",
  "form",
  "formAction",
  "formEnctype",
  "formMethod",
  "formNoValidate",
  "formTarget",
  "htmlFor",
  "indeterminate",
  "labels",
  "max",
  "maxLength",
  "min",
  "minLength",
  "multiple",
  "name",
  "open",
  "options",
  "placeholder",
  "popoverTargetAction",
  "popoverTargetElement",
  "readOnly",
  "reportValidity",
  "requestClose",
  "requestSubmit",
  "reset",
  "returnValue",
  "select",
  "selected",
  "selectedIndex",
  "selectedOptions",
  "selectionDirection",
  "selectionEnd",
  "selectionStart",
  "setCustomValidity",
  "setRangeText",
  "setSelectionRange",
  "show",
  "showModal",
  "stepDown",
  "stepUp",
  "submit",
  "text",
  "type",
  "validationMessage",
  "validity",
  "value",
  "valueAsDate",
  "valueAsNumber",
  "willValidate"
] as const;

for (const name of SHARED_HTML_ELEMENT_MEMBERS) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
  if (!descriptor) {
    throw new Error(`Missing HTMLElement prototype member: ${name}`);
  }
  sharedHTMLElementMembers.set(name, descriptor);
  Reflect.deleteProperty(HTMLElement.prototype, name);
}

function defineHTMLElementForwarders(prototype: object, names: readonly string[]): void {
  const descriptors: PropertyDescriptorMap = {};
  for (const name of names) {
    const descriptor =
      sharedHTMLElementMembers.get(name) ??
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
    if (!descriptor) {
      throw new Error(`Missing HTMLElement prototype member: ${name}`);
    }
    if ("value" in descriptor && typeof descriptor.value === "function") {
      descriptors[name] = {
        configurable: true,
        enumerable: descriptor.enumerable,
        writable: descriptor.writable,
        value(this: HTMLElement, ...args: unknown[]): unknown {
          return descriptor.value.apply(this, args);
        }
      };
    } else {
      descriptors[name] = {
        configurable: true,
        enumerable: descriptor.enumerable,
        get: descriptor.get
          ? function getForwardedHTMLElementProperty(this: HTMLElement): unknown {
              return descriptor.get?.call(this);
            }
          : undefined,
        set: descriptor.set
          ? function setForwardedHTMLElementProperty(this: HTMLElement, value: unknown): void {
              descriptor.set?.call(this, value);
            }
          : undefined
      };
    }
  }
  Object.defineProperties(prototype, descriptors);
}

export class HTMLButtonElement extends HTMLElement {
  #typeCacheVersion = -1;
  #typeCache = "submit";

  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get type(): string {
    const mutationVersion = this._document._mutationVersion();
    if (this.#typeCacheVersion === mutationVersion) {
      return this.#typeCache;
    }
    const type = getAttributeOf(this, "type") ?? "submit";
    this.#typeCache = ["button", "menu", "reset", "submit"].includes(type) ? type : "submit";
    this.#typeCacheVersion = mutationVersion;
    return this.#typeCache;
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get value(): string {
    return getAttributeOf(this, "value") ?? "";
  }

  set value(value: string) {
    setAttributeOf(this, "value", String(value));
  }
}

defineHTMLElementForwarders(HTMLButtonElement.prototype, [
  "checkValidity",
  "command",
  "commandForElement",
  "dispatchEvent",
  "form",
  "formAction",
  "formEnctype",
  "formMethod",
  "formNoValidate",
  "formTarget",
  "labels",
  "name",
  "popoverTargetAction",
  "popoverTargetElement",
  "reportValidity",
  "setCustomValidity",
  "tabIndex",
  "validationMessage",
  "validity",
  "willValidate"
]);

type CanvasOwner = HTMLCanvasElement | OffscreenCanvas;

export class TextMetrics {
  readonly width: number;
  readonly actualBoundingBoxAscent = 0;
  readonly actualBoundingBoxDescent = 0;
  readonly actualBoundingBoxLeft = 0;
  readonly actualBoundingBoxRight: number;
  readonly fontBoundingBoxAscent = 0;
  readonly fontBoundingBoxDescent = 0;

  constructor(width = 0) {
    this.width = width;
    this.actualBoundingBoxRight = width;
  }
}

export class ImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;

  constructor(width: number, height: number);
  constructor(data: Uint8ClampedArray, width: number, height?: number);
  constructor(dataOrWidth: Uint8ClampedArray | number, widthOrHeight: number, height?: number) {
    if (dataOrWidth instanceof Uint8ClampedArray) {
      const width = normalizeCanvasDimension(widthOrHeight, 0);
      const resolvedHeight =
        height === undefined ? dataOrWidth.length / 4 / width : normalizeCanvasDimension(height, 0);
      if (width <= 0 || resolvedHeight <= 0 || width * resolvedHeight * 4 !== dataOrWidth.length) {
        throw new DOMException(
          "The input data length does not match the dimensions.",
          "IndexSizeError"
        );
      }
      this.data = dataOrWidth;
      this.width = width;
      this.height = resolvedHeight;
      return;
    }
    const width = normalizeCanvasDimension(dataOrWidth, 0);
    const resolvedHeight = normalizeCanvasDimension(widthOrHeight, 0);
    if (width <= 0 || resolvedHeight <= 0) {
      throw new DOMException("The width and height must be greater than zero.", "IndexSizeError");
    }
    this.width = width;
    this.height = resolvedHeight;
    this.data = new Uint8ClampedArray(width * resolvedHeight * 4);
  }
}

export class CanvasGradient {
  addColorStop(_offset: number, _color: string): void {}
}

export class CanvasPattern {
  setTransform(_transform?: DOMMatrixInit): void {}
}

export class CanvasRenderingContext2D {
  fillStyle: string | CanvasGradient | CanvasPattern = "#000000";
  strokeStyle: string | CanvasGradient | CanvasPattern = "#000000";
  font = "10px sans-serif";
  globalAlpha = 1;
  lineDashOffset = 0;
  lineWidth = 1;
  textAlign = "start";
  textBaseline = "alphabetic";
  #lineDash: number[] = [];

  constructor(readonly canvas: CanvasOwner) {}

  getLineDash(): number[] {
    return [...this.#lineDash];
  }

  setLineDash(segments: Iterable<number>): void {
    const values = Array.from(segments, Number);
    // The spec ignores lists with a negative or non-finite entry, and
    // repeats an odd-length list so it has an even number of entries.
    if (values.some((value) => !Number.isFinite(value) || value < 0)) {
      return;
    }
    this.#lineDash = values.length % 2 === 1 ? [...values, ...values] : values;
  }

  arc(_x: number, _y: number, _radius: number, _startAngle: number, _endAngle: number): void {}
  beginPath(): void {}
  bezierCurveTo(
    _cp1x: number,
    _cp1y: number,
    _cp2x: number,
    _cp2y: number,
    _x: number,
    _y: number
  ): void {}
  clearRect(_x: number, _y: number, _width: number, _height: number): void {}
  clip(): void {}
  closePath(): void {}
  createImageData(width: number, height: number): ImageData;
  createImageData(imageData: ImageData): ImageData;
  createImageData(widthOrImageData: ImageData | number, height?: number): ImageData {
    if (widthOrImageData instanceof ImageData) {
      return new ImageData(widthOrImageData.width, widthOrImageData.height);
    }
    return new ImageData(Number(widthOrImageData), Number(height));
  }
  createLinearGradient(_x0: number, _y0: number, _x1: number, _y1: number): CanvasGradient {
    return new CanvasGradient();
  }
  createPattern(_image: unknown, _repetition: string | null): CanvasPattern {
    return new CanvasPattern();
  }
  createRadialGradient(
    _x0: number,
    _y0: number,
    _r0: number,
    _x1: number,
    _y1: number,
    _r1: number
  ): CanvasGradient {
    return new CanvasGradient();
  }
  drawImage(..._arguments_: unknown[]): void {}
  ellipse(
    _x: number,
    _y: number,
    _radiusX: number,
    _radiusY: number,
    _rotation: number,
    _startAngle: number,
    _endAngle: number
  ): void {}
  fill(): void {}
  fillRect(_x: number, _y: number, _width: number, _height: number): void {}
  fillText(_text: string, _x: number, _y: number): void {}
  getImageData(_sx: number, _sy: number, sw: number, sh: number): ImageData {
    return new ImageData(Math.abs(Math.trunc(Number(sw))), Math.abs(Math.trunc(Number(sh))));
  }
  getTransform(): DOMMatrix {
    return new DOMMatrix();
  }
  lineTo(_x: number, _y: number): void {}
  measureText(text: string): TextMetrics {
    return new TextMetrics(String(text).length * 10);
  }
  moveTo(_x: number, _y: number): void {}
  putImageData(_imageData: ImageData, _dx: number, _dy: number): void {}
  quadraticCurveTo(_cpx: number, _cpy: number, _x: number, _y: number): void {}
  rect(_x: number, _y: number, _width: number, _height: number): void {}
  resetTransform(): void {}
  restore(): void {}
  rotate(_angle: number): void {}
  save(): void {}
  scale(_x: number, _y: number): void {}
  setTransform(..._arguments_: unknown[]): void {}
  stroke(): void {}
  strokeRect(_x: number, _y: number, _width: number, _height: number): void {}
  strokeText(_text: string, _x: number, _y: number): void {}
  transform(..._arguments_: unknown[]): void {}
  translate(_x: number, _y: number): void {}
}

export class HTMLCanvasElement extends HTMLElement {
  declare oncontextlost: ((event: Event) => unknown) | null;
  declare oncontextrestored: ((event: Event) => unknown) | null;
  declare onwebglcontextcreationerror: ((event: Event) => unknown) | null;
  declare onwebglcontextlost: ((event: Event) => unknown) | null;
  declare onwebglcontextrestored: ((event: Event) => unknown) | null;

  #context2d: CanvasRenderingContext2D | null = null;

  get width(): number {
    return normalizeCanvasDimension(getAttributeOf(this, "width"), 300);
  }

  set width(value: number) {
    setAttributeOf(this, "width", String(normalizeCanvasDimension(value, 0)));
  }

  get height(): number {
    return normalizeCanvasDimension(getAttributeOf(this, "height"), 150);
  }

  set height(value: number) {
    setAttributeOf(this, "height", String(normalizeCanvasDimension(value, 0)));
  }

  getContext(contextId: string, ..._arguments_: unknown[]): CanvasRenderingContext2D | null {
    if (String(contextId).toLowerCase() === "2d") {
      this.#context2d ??= new CanvasRenderingContext2D(this);
      return this.#context2d;
    }
    return null;
  }

  toDataURL(type?: string, ..._arguments_: unknown[]): string {
    return `data:${normalizeCanvasImageType(type)};base64,`;
  }

  toBlob(callback: (blob: Blob | null) => void, type?: string, _quality?: unknown): void {
    callback(new Blob([], { type: normalizeCanvasImageType(type) }));
  }

  captureStream(frameRate = 60): MediaStream {
    return new MediaStream([
      new CanvasCaptureMediaStreamTrack(ILLEGAL_CONSTRUCTOR_SYMBOL, this, frameRate)
    ]);
  }

  transferControlToOffscreen(): OffscreenCanvas {
    return new OffscreenCanvas(this.width, this.height);
  }
}

defineEventHandlerAttributes(HTMLCanvasElement.prototype, [
  "contextlost",
  "contextrestored",
  "webglcontextcreationerror",
  "webglcontextlost",
  "webglcontextrestored"
]);

export class OffscreenCanvas {
  #width: number;
  #height: number;
  #context2d: CanvasRenderingContext2D | null = null;

  constructor(width: number, height: number) {
    this.#width = normalizeCanvasDimension(width, 0);
    this.#height = normalizeCanvasDimension(height, 0);
  }

  get width(): number {
    return this.#width;
  }

  set width(value: number) {
    this.#width = normalizeCanvasDimension(value, 0);
  }

  get height(): number {
    return this.#height;
  }

  set height(value: number) {
    this.#height = normalizeCanvasDimension(value, 0);
  }

  getContext(contextId: string, ..._arguments_: unknown[]): CanvasRenderingContext2D | null {
    if (String(contextId).toLowerCase() === "2d") {
      this.#context2d ??= new CanvasRenderingContext2D(this);
      return this.#context2d;
    }
    return null;
  }

  convertToBlob(options: { type?: string; quality?: number } = {}): Promise<Blob> {
    return Promise.resolve(new Blob([], { type: normalizeCanvasImageType(options.type) }));
  }

  transferToImageBitmap(): ImageBitmap {
    return new ImageBitmap(this.width, this.height);
  }
}

export class ImageBitmap {
  constructor(width: number, height: number) {
    this.width = normalizeCanvasDimension(width, 0);
    this.height = normalizeCanvasDimension(height, 0);
  }

  readonly width: number;
  readonly height: number;

  close(): void {}
}

function normalizeCanvasDimension(value: unknown, fallback: number): number {
  if (value == null) {
    return fallback;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    return fallback;
  }
  return Math.trunc(number);
}

function normalizeCanvasImageType(type: unknown): string {
  const normalized = String(type ?? "image/png")
    .trim()
    .toLowerCase();
  return normalized.startsWith("image/") ? normalized : "image/png";
}

export class HTMLDataListElement extends HTMLElement {
  get options(): HTMLCollection<HTMLOptionElement> {
    flushPendingElementInit(this);
    return new HTMLCollection(this._document, () =>
      this._document._native.optionElementIds(this._id)
    ) as HTMLCollection<HTMLOptionElement>;
  }
}

// The task that fires a details element's queued toggle event (HTML "details toggle task
// tracker"). Without ToggleEvent, the old state it would carry is not kept.
const detailsToggleTasks = new WeakMap<Element, ReturnType<typeof hostSetTimeout>>();

/**
 * Queues the toggle event for an open state change, as a task rather than during the
 * change, as in Chromium. Changes before it fires coalesce into one event, and the host's
 * timer is used so a test's fake timers do not hold it back.
 */
function queueDetailsToggleEvent(details: Element): void {
  const pending = detailsToggleTasks.get(details);
  if (pending !== undefined) {
    hostClearTimeout(pending);
  }
  detailsToggleTasks.set(
    details,
    hostSetTimeout(() => {
      detailsToggleTasks.delete(details);
      details.dispatchEvent(new Event("toggle"));
    }, 0)
  );
}

export class HTMLDetailsElement extends HTMLElement {
  declare ontoggle: ((event: Event) => unknown) | null;

  get [Symbol.toStringTag](): string {
    return "HTMLDetailsElement";
  }

  dispatchEvent(event: Event): boolean {
    return super.dispatchEvent(event);
  }
}

defineHTMLElementForwarders(HTMLDetailsElement.prototype, ["name", "open"]);
defineEventHandlerAttributes(HTMLDetailsElement.prototype, ["toggle"]);

export class HTMLDialogElement extends HTMLElement {
  declare oncancel: ((event: Event) => unknown) | null;
  declare onclose: ((event: Event) => unknown) | null;

  get [Symbol.toStringTag](): string {
    return "HTMLDialogElement";
  }
}

defineHTMLElementForwarders(HTMLDialogElement.prototype, [
  "close",
  "closedBy",
  "open",
  "requestClose",
  "returnValue",
  "show",
  "showModal"
]);
defineEventHandlerAttributes(HTMLDialogElement.prototype, ["cancel", "close"]);

export class HTMLSlotElement extends HTMLElement {
  declare onslotchange: ((event: Event) => unknown) | null;

  #manualAssignedNodes: Node[] = [];

  get name(): string {
    return getAttributeOf(this, "name") ?? "";
  }

  set name(value: string) {
    setAttributeOf(this, "name", String(value));
  }

  assign(...nodes: Node[]): void {
    for (const node of this.#manualAssignedNodes) {
      clearManualSlotAssignment(node, this);
    }
    this.#manualAssignedNodes = nodes;
    for (const node of nodes) {
      setManualSlotAssignment(node, this);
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
      (node) => node.parentNode === host && manualSlotForNode(node) === this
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
    // Only the first slot of a name in tree order is assigned its
    // slottables, which are elements and text nodes.
    const name = this.name;
    for (const slot of (root as ShadowRoot).querySelectorAll("slot")) {
      if ((slot as HTMLSlotElement).name === name) {
        if (slot !== this) {
          return [];
        }
        break;
      }
    }
    return Array.from(host.childNodes).filter((node) =>
      node instanceof Element
        ? (node.getAttribute("slot") ?? "") === name
        : node instanceof Text && name === ""
    );
  }

  #host(): Element | null {
    const root = this.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  }
}

defineEventHandlerAttributes(HTMLSlotElement.prototype, ["slotchange"]);

export class HTMLFieldSetElement extends HTMLElement {
  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get elements(): HTMLCollection<HTMLElement> {
    flushPendingElementInit(this);
    return new HTMLCollection(
      this._document,
      this._document._querySelectorAll(
        this._id,
        "button,fieldset,input,object,output,select,textarea"
      )
    ) as HTMLCollection<HTMLElement>;
  }

  get type(): string {
    return "fieldset";
  }
}

defineHTMLElementForwarders(HTMLFieldSetElement.prototype, [
  "checkValidity",
  "form",
  "name",
  "reportValidity",
  "setCustomValidity",
  "validationMessage",
  "validity",
  "willValidate"
]);

export class HTMLFormElement extends HTMLElement {
  get acceptCharset(): string {
    return getAttributeOf(this, "acceptcharset") ?? "";
  }

  set acceptCharset(value: string) {
    setAttributeOf(this, "acceptcharset", String(value));
  }

  get action(): string {
    const value = getAttributeOf(this, "action");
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
    setAttributeOf(this, "action", String(value));
  }

  get encoding(): string {
    return getAttributeOf(this, "encoding") ?? "";
  }

  set encoding(value: string) {
    setAttributeOf(this, "encoding", String(value));
  }

  get enctype(): string {
    return getAttributeOf(this, "enctype") ?? "";
  }

  set enctype(value: string) {
    setAttributeOf(this, "enctype", String(value));
  }

  get length(): number {
    return this.elements?.length ?? 0;
  }

  get method(): string {
    return getAttributeOf(this, "method") ?? "get";
  }

  set method(value: string) {
    setAttributeOf(this, "method", String(value));
  }

  get noValidate(): boolean {
    return hasAttributeOf(this, "novalidate");
  }

  set noValidate(value: boolean) {
    toggleBooleanAttribute(this, "novalidate", value);
  }

  get target(): string {
    return getAttributeOf(this, "target") ?? "";
  }

  set target(value: string) {
    setAttributeOf(this, "target", String(value));
  }
}

defineHTMLElementForwarders(HTMLFormElement.prototype, [
  "autocomplete",
  "checkValidity",
  "elements",
  "name",
  "reportValidity",
  "requestSubmit",
  "reset",
  "submit"
]);
defineEventHandlerAttributes(HTMLFormElement.prototype, ["formdata", "reset", "submit"]);

export class HTMLLabelElement extends HTMLElement {}

defineHTMLElementForwarders(HTMLLabelElement.prototype, ["control", "form", "htmlFor"]);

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

export class HTMLBodyElement extends HTMLElement {
  declare onafterprint: ((event: Event) => unknown) | null;
  declare onbeforeprint: ((event: Event) => unknown) | null;
  declare onbeforeunload: ((event: Event) => unknown) | null;
  declare ongamepadconnected: ((event: Event) => unknown) | null;
  declare ongamepaddisconnected: ((event: Event) => unknown) | null;
  declare onhashchange: ((event: Event) => unknown) | null;
  declare onlanguagechange: ((event: Event) => unknown) | null;
  declare onmessage: ((event: Event) => unknown) | null;
  declare onmessageerror: ((event: Event) => unknown) | null;
  declare onoffline: ((event: Event) => unknown) | null;
  declare ononline: ((event: Event) => unknown) | null;
  declare onpagehide: ((event: Event) => unknown) | null;
  declare onpageshow: ((event: Event) => unknown) | null;
  declare onpopstate: ((event: Event) => unknown) | null;
  declare onrejectionhandled: ((event: Event) => unknown) | null;
  declare onstorage: ((event: Event) => unknown) | null;
  declare onunhandledrejection: ((event: Event) => unknown) | null;
  declare onunload: ((event: Event) => unknown) | null;

  get text(): string {
    return getAttributeOf(this, "text") ?? "";
  }

  set text(value: string | null) {
    // [LegacyNullToEmptyString]
    setAttributeOf(this, "text", value === null ? "" : String(value));
  }
}

defineEventHandlerAttributes(HTMLBodyElement.prototype, [
  "afterprint",
  "beforeprint",
  "beforeunload",
  "gamepadconnected",
  "gamepaddisconnected",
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
]);

// nonce belongs to the HTMLOrSVGElement mixin, which SVG and MathML elements include too.
const nonceDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "nonce")!;
Object.defineProperty(SVGElement.prototype, "nonce", nonceDescriptor);
Object.defineProperty(MathMLElement.prototype, "nonce", nonceDescriptor);
defineEventHandlerAttributes(Document.prototype, ["readystatechange"]);

export class HTMLUnknownElement extends HTMLElement {}

// Elements whose interfaces add nothing native-dom implements still get their
// own classes, so `instanceof` tells them apart as it does in browsers.
export class HTMLBRElement extends HTMLElement {}
export class HTMLDivElement extends HTMLElement {}
export class HTMLHeadElement extends HTMLElement {}
export class HTMLHeadingElement extends HTMLElement {}
export class HTMLHRElement extends HTMLElement {}
export class HTMLDListElement extends HTMLElement {}
export class HTMLMenuElement extends HTMLElement {}

// Obsolete elements that keep their own interfaces (HTML Standard, "Obsolete
// features"); their reflected attributes come from LEGACY_REFLECTED_ATTRIBUTES.
export class HTMLDirectoryElement extends HTMLElement {}

export class HTMLFontElement extends HTMLElement {}

export class HTMLFrameSetElement extends HTMLElement {}

// WindowEventHandlers, as on body.
defineEventHandlerAttributes(HTMLFrameSetElement.prototype, [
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
]);

export class HTMLFrameElement extends HTMLElement {
  // No nested browsing contexts, as for a frame that hasn't loaded.
  get contentDocument(): Document | null {
    return null;
  }

  get contentWindow(): Window | null {
    return null;
  }
}

export class HTMLMarqueeElement extends HTMLElement {
  // Without rendering there is no scrolling to start or stop.
  start(): void {}

  stop(): void {}
}
export class HTMLParagraphElement extends HTMLElement {}
export class HTMLPictureElement extends HTMLElement {}
export class HTMLPreElement extends HTMLElement {}
export class HTMLSpanElement extends HTMLElement {}

export class HTMLBaseElement extends HTMLElement {
  get href(): string {
    // Against the document's URL, the fallback base URL, rather than the base URL.
    const url = this.ownerDocument?.URL ?? "about:blank";
    const href = getAttributeOf(this, "href");
    return href === null ? url : resolveUrlAgainst(href, url);
  }

  set href(value: string) {
    setAttributeOf(this, "href", String(value));
  }

  get target(): string {
    return getAttributeOf(this, "target") ?? "";
  }

  set target(value: string) {
    setAttributeOf(this, "target", String(value));
  }
}

export class HTMLAnchorElement extends HTMLElement {
  #relList: DOMTokenList | null = null;

  get [Symbol.toStringTag](): string {
    return "HTMLAnchorElement";
  }

  get download(): string {
    return getAttributeOf(this, "download") ?? "";
  }

  set download(value: string) {
    setAttributeOf(this, "download", String(value));
  }

  get href(): string {
    return resolveElementUrl(this, getAttributeOf(this, "href") ?? "");
  }

  set href(value: string) {
    setAttributeOf(this, "href", String(value));
  }

  get hreflang(): string {
    return getAttributeOf(this, "hreflang") ?? "";
  }

  set hreflang(value: string) {
    setAttributeOf(this, "hreflang", String(value));
  }

  get ping(): string {
    return getAttributeOf(this, "ping") ?? "";
  }

  set ping(value: string) {
    setAttributeOf(this, "ping", String(value));
  }

  get referrerPolicy(): string {
    return getAttributeOf(this, "referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    setAttributeOf(this, "referrerpolicy", String(value));
  }

  get rel(): string {
    return getAttributeOf(this, "rel") ?? "";
  }

  set rel(value: string) {
    setAttributeOf(this, "rel", String(value));
  }

  get relList(): DOMTokenList {
    this.#relList ??= new DOMTokenList(this, "rel");
    return this.#relList;
  }

  set relList(value: string | DOMTokenList) {
    this.rel = String(value);
  }

  get target(): string {
    return getAttributeOf(this, "target") ?? "";
  }

  set target(value: string) {
    setAttributeOf(this, "target", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get text(): string {
    return this.textContent;
  }

  set text(value: string) {
    this.textContent = String(value);
  }

  get tabIndex(): number {
    return super.tabIndex;
  }

  set tabIndex(value: number) {
    super.tabIndex = value;
  }

  get origin(): string {
    return elementHrefUrl(this)?.origin ?? "";
  }

  get protocol(): string {
    return elementHrefUrl(this)?.protocol ?? ":";
  }

  set protocol(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.protocol = String(value);
    });
  }

  get username(): string {
    return elementHrefUrl(this)?.username ?? "";
  }

  set username(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.username = String(value);
    });
  }

  get password(): string {
    return elementHrefUrl(this)?.password ?? "";
  }

  set password(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.password = String(value);
    });
  }

  get host(): string {
    return elementHrefUrl(this)?.host ?? "";
  }

  set host(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.host = String(value);
    });
  }

  get hostname(): string {
    return elementHrefUrl(this)?.hostname ?? "";
  }

  set hostname(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.hostname = String(value);
    });
  }

  get port(): string {
    return elementHrefUrl(this)?.port ?? "";
  }

  set port(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.port = String(value);
    });
  }

  get pathname(): string {
    return elementHrefUrl(this)?.pathname ?? "";
  }

  set pathname(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.pathname = String(value);
    });
  }

  get search(): string {
    return elementHrefUrl(this)?.search ?? "";
  }

  set search(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.search = String(value);
    });
  }

  get hash(): string {
    return elementHrefUrl(this)?.hash ?? "";
  }

  set hash(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.hash = String(value);
    });
  }

  toString(): string {
    return this.href;
  }

  dispatchEvent(event: Event): boolean {
    return super.dispatchEvent(event);
  }
}

defineHTMLElementForwarders(HTMLAnchorElement.prototype, ["name"]);

export class HTMLAreaElement extends HTMLAnchorElement {
  get [Symbol.toStringTag](): string {
    return "HTMLAreaElement";
  }

  get alt(): string {
    return getAttributeOf(this, "alt") ?? "";
  }

  set alt(value: string) {
    setAttributeOf(this, "alt", String(value));
  }

  get coords(): string {
    return getAttributeOf(this, "coords") ?? "";
  }

  set coords(value: string) {
    setAttributeOf(this, "coords", String(value));
  }

  get shape(): string {
    return getAttributeOf(this, "shape") ?? "";
  }

  set shape(value: string) {
    setAttributeOf(this, "shape", String(value));
  }

  get download(): string {
    return super.download;
  }

  set download(value: string) {
    super.download = value;
  }

  get href(): string {
    return super.href;
  }

  set href(value: string) {
    super.href = value;
  }

  get ping(): string {
    return super.ping;
  }

  set ping(value: string) {
    super.ping = value;
  }

  get referrerPolicy(): string {
    return super.referrerPolicy;
  }

  set referrerPolicy(value: string) {
    super.referrerPolicy = value;
  }

  get rel(): string {
    return super.rel;
  }

  set rel(value: string) {
    super.rel = value;
  }

  get relList(): DOMTokenList {
    return super.relList;
  }

  set relList(value: string | DOMTokenList) {
    super.relList = value;
  }

  get target(): string {
    return super.target;
  }

  set target(value: string) {
    super.target = value;
  }

  get origin(): string {
    return super.origin;
  }

  get protocol(): string {
    return super.protocol;
  }

  set protocol(value: string) {
    super.protocol = value;
  }

  get username(): string {
    return super.username;
  }

  set username(value: string) {
    super.username = value;
  }

  get password(): string {
    return super.password;
  }

  set password(value: string) {
    super.password = value;
  }

  get host(): string {
    return super.host;
  }

  set host(value: string) {
    super.host = value;
  }

  get hostname(): string {
    return super.hostname;
  }

  set hostname(value: string) {
    super.hostname = value;
  }

  get port(): string {
    return super.port;
  }

  set port(value: string) {
    super.port = value;
  }

  get pathname(): string {
    return super.pathname;
  }

  set pathname(value: string) {
    super.pathname = value;
  }

  get search(): string {
    return super.search;
  }

  set search(value: string) {
    super.search = value;
  }

  get hash(): string {
    return super.hash;
  }

  set hash(value: string) {
    super.hash = value;
  }

  get tabIndex(): number {
    return super.tabIndex;
  }

  set tabIndex(value: number) {
    super.tabIndex = value;
  }

  toString(): string {
    return super.toString();
  }

  dispatchEvent(event: Event): boolean {
    return super.dispatchEvent(event);
  }
}

export class HTMLIFrameElement extends HTMLElement {
  declare onerror: ((event: Event) => unknown) | null;
  declare onload: ((event: Event) => unknown) | null;

  #contentWindow: Window | null = null;
  #sandbox: DOMTokenList | null = null;

  get allow(): string {
    return getAttributeOf(this, "allow") ?? "";
  }

  set allow(value: string) {
    setAttributeOf(this, "allow", String(value));
  }

  get height(): string {
    return getAttributeOf(this, "height") ?? "";
  }

  set height(value: string) {
    setAttributeOf(this, "height", String(value));
  }

  get width(): string {
    return getAttributeOf(this, "width") ?? "";
  }

  set width(value: string) {
    setAttributeOf(this, "width", String(value));
  }

  get name(): string {
    return getAttributeOf(this, "name") ?? "";
  }

  set name(value: string) {
    setAttributeOf(this, "name", String(value));
  }

  get referrerPolicy(): string {
    return getAttributeOf(this, "referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    setAttributeOf(this, "referrerpolicy", String(value));
  }

  get tabIndex(): number {
    return super.tabIndex;
  }

  set tabIndex(value: number) {
    super.tabIndex = value;
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
    this.#contentWindow = null;
  }

  get sandbox(): DOMTokenList {
    this.#sandbox ??= new DOMTokenList(this, "sandbox");
    return this.#sandbox;
  }

  set sandbox(value: string | DOMTokenList) {
    setAttributeOf(this, "sandbox", String(value));
  }

  get srcdoc(): string {
    return getAttributeOf(this, "srcdoc") ?? "";
  }

  set srcdoc(value: string) {
    setAttributeOf(this, "srcdoc", String(value));
    this.#contentWindow = null;
  }

  get contentWindow(): Window | null {
    if (!this.isConnected) {
      return null;
    }
    if (!this.#contentWindow) {
      this.#contentWindow = new Window(this.srcdoc || "", this.src || "about:blank");
      // A frame's documents lay out like its parent's.
      this.#contentWindow._nativeLayout = this._document._associatedWindow?._nativeLayout ?? false;
    }
    // With layout, the frame's viewport is the iframe's content box (300x150 by default).
    const frame = this.#contentWindow;
    if (frame._nativeLayout && hasNativeLayout(this) && layoutBoxOf(this)) {
      const width = this.clientWidth;
      const height = this.clientHeight;
      if (width !== frame._viewportWidth || height !== frame._viewportHeight) {
        frame[HAPPY_DOM_API].setViewport({ width, height });
      }
    }
    return frame;
  }

  get contentDocument(): Document | null {
    return this.contentWindow?.document ?? null;
  }

  /**
   * Navigates the frame to `url`, as a form submission targeting it does: the frame
   * gets an empty document at that URL, and the iframe fires load. native-dom fetches
   * nothing, so the document's URL is what a test can read.
   */
  _navigate(url: string): void {
    if (!this.isConnected) {
      return;
    }
    const frame = new Window("", url);
    frame._nativeLayout = this._document._associatedWindow?._nativeLayout ?? false;
    this.#contentWindow = frame;
    this.dispatchEvent(new Event("load"));
  }

  /**
   * The iframe's insertion steps: it gets a browsing context and loads its
   * document. Chromium fires load synchronously for the initial about:blank
   * document, and in a task for srcdoc and src documents.
   */
  _loadInitialDocument(): void {
    const fireLoad = (): void => {
      if (this.isConnected && this.contentWindow) {
        this.dispatchEvent(new Event("load"));
      }
    };
    const src = getAttributeOf(this, "src");
    if (!this.hasAttribute("srcdoc") && (src === null || src === "" || src === "about:blank")) {
      fireLoad();
      return;
    }
    this._document._associatedWindow.setTimeout(fireLoad, 0);
  }
}

defineEventHandlerAttributes(HTMLIFrameElement.prototype, ["error", "load"]);

export class HTMLImageElement extends HTMLElement {
  get alt(): string {
    return getAttributeOf(this, "alt") ?? "";
  }

  set alt(value: string) {
    setAttributeOf(this, "alt", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get currentSrc(): string {
    return this.src;
  }

  get srcset(): string {
    return getAttributeOf(this, "srcset") ?? "";
  }

  set srcset(value: string) {
    setAttributeOf(this, "srcset", String(value));
  }

  get sizes(): string {
    return getAttributeOf(this, "sizes") ?? "";
  }

  set sizes(value: string) {
    setAttributeOf(this, "sizes", String(value));
  }

  get useMap(): string {
    return getAttributeOf(this, "useMap") ?? "";
  }

  set useMap(value: string) {
    setAttributeOf(this, "useMap", String(value));
  }

  get isMap(): boolean {
    return hasAttributeOf(this, "isMap");
  }

  set isMap(value: boolean) {
    toggleBooleanAttribute(this, "isMap", value);
  }

  get width(): number {
    return parseNonNegativeInteger(getAttributeOf(this, "width"), 0);
  }

  set width(value: number) {
    setAttributeOf(this, "width", String(Math.max(0, Number(value) || 0)));
  }

  get height(): number {
    return parseNonNegativeInteger(getAttributeOf(this, "height"), 0);
  }

  set height(value: number) {
    setAttributeOf(this, "height", String(Math.max(0, Number(value) || 0)));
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
    const value = getAttributeOf(this, "loading");
    return value === "eager" || value === "lazy" ? value : "auto";
  }

  set loading(value: string) {
    setAttributeOf(this, "loading", String(value));
  }

  get decoding(): string {
    return getAttributeOf(this, "decoding") ?? "auto";
  }

  set decoding(value: string) {
    setAttributeOf(this, "decoding", String(value));
  }

  get crossOrigin(): string | null {
    return getAttributeOf(this, "crossorigin");
  }

  set crossOrigin(value: string | null) {
    if (value === null) {
      removeAttributeOf(this, "crossorigin");
      return;
    }
    setAttributeOf(this, "crossorigin", String(value));
  }

  get referrerPolicy(): string {
    return getAttributeOf(this, "referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    setAttributeOf(this, "referrerpolicy", String(value));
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

defineHTMLElementForwarders(HTMLImageElement.prototype, ["name"]);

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
    return hasAttributeOf(this, "autoplay");
  }

  set autoplay(value: boolean) {
    toggleBooleanAttribute(this, "autoplay", value);
  }

  get controls(): boolean {
    return hasAttributeOf(this, "controls");
  }

  set controls(value: boolean) {
    toggleBooleanAttribute(this, "controls", value);
  }

  get loop(): boolean {
    return hasAttributeOf(this, "loop");
  }

  set loop(value: boolean) {
    toggleBooleanAttribute(this, "loop", value);
  }

  get preload(): string {
    return getAttributeOf(this, "preload") ?? "";
  }

  set preload(value: string) {
    setAttributeOf(this, "preload", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    const serialized = String(value);
    setAttributeOf(this, "src", serialized);
    if (serialized) {
      this.dispatchEvent(mediaEvent("canplay"));
    }
  }

  get controlsList(): DOMTokenList {
    this.#controlsList ??= new DOMTokenList(this, "controlslist");
    return this.#controlsList;
  }

  set controlsList(value: string | DOMTokenList) {
    setAttributeOf(this, "controlslist", String(value));
  }

  get mediaKeys(): unknown {
    return this.#mediaKeys;
  }

  get muted(): boolean {
    return this.#muted ?? hasAttributeOf(this, "muted");
  }

  set muted(value: boolean) {
    this.#muted = Boolean(value);
    if (this.#muted) {
      setAttributeOf(this, "muted", "");
    } else if (!this.#defaultMutedPreserve) {
      removeAttributeOf(this, "muted");
    }
  }

  get defaultMuted(): boolean {
    return hasAttributeOf(this, "muted");
  }

  set defaultMuted(value: boolean) {
    this.#defaultMutedPreserve = Boolean(value);
    toggleBooleanAttribute(this, "muted", this.#defaultMutedPreserve);
  }

  get disableRemotePlayback(): boolean {
    return hasAttributeOf(this, "disableremoteplayback");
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
    return new TextTrackList(ILLEGAL_CONSTRUCTOR_SYMBOL, [
      ...this.#textTracks,
      ...elementTracks.filter((track): track is TextTrack => track !== null)
    ]);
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
    if (!hasAttributeOf(this, "crossorigin")) {
      return null;
    }
    return getAttributeOf(this, "crossorigin") === "use-credentials"
      ? "use-credentials"
      : "anonymous";
  }

  set crossOrigin(value: string | null) {
    if (value === null) {
      removeAttributeOf(this, "crossorigin");
    } else {
      setAttributeOf(this, "crossorigin", String(value));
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
    if (!isValidTrackKind(normalizedKind)) {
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
    getHTMLElementState(this).playing = false;
    this.dispatchEvent(mediaEvent("pause"));
  }

  play(): Promise<void> {
    if (!this.#paused) {
      return Promise.resolve();
    }
    this.#paused = false;
    getHTMLElementState(this).playing = true;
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
    return parseNonNegativeInteger(getAttributeOf(this, "height"), 0);
  }

  set height(value: number) {
    setAttributeOf(this, "height", serializeNonNegativeNumber(value));
  }

  get width(): number {
    return parseNonNegativeInteger(getAttributeOf(this, "width"), 0);
  }

  set width(value: number) {
    setAttributeOf(this, "width", serializeNonNegativeNumber(value));
  }

  get videoHeight(): number {
    return 0;
  }

  get videoWidth(): number {
    return 0;
  }

  get poster(): string {
    return resolveElementUrl(this, getAttributeOf(this, "poster") ?? "");
  }

  set poster(value: string) {
    setAttributeOf(this, "poster", String(value));
  }

  get playsInline(): boolean {
    return hasAttributeOf(this, "playsinline");
  }

  set playsInline(value: boolean) {
    toggleBooleanAttribute(this, "playsinline", value);
  }
}

export class HTMLSourceElement extends HTMLElement {
  get height(): number {
    return parseNonNegativeInteger(getAttributeOf(this, "height"), 0);
  }

  set height(value: number) {
    setAttributeOf(this, "height", serializeNonNegativeNumber(value));
  }

  get media(): string {
    return getAttributeOf(this, "media") ?? "";
  }

  set media(value: string) {
    setAttributeOf(this, "media", String(value));
  }

  get sizes(): string {
    return getAttributeOf(this, "sizes") ?? "";
  }

  set sizes(value: string) {
    setAttributeOf(this, "sizes", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get srcset(): string {
    return getAttributeOf(this, "srcset") ?? "";
  }

  set srcset(value: string) {
    setAttributeOf(this, "srcset", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get width(): number {
    return parseNonNegativeInteger(getAttributeOf(this, "width"), 0);
  }

  set width(value: number) {
    setAttributeOf(this, "width", serializeNonNegativeNumber(value));
  }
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
    return (
      this.#trackElement?.kind ?? normalizeTrackKind(symbolString(this, KIND_SYMBOL) ?? this.#kind)
    );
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
        // Object.prototype's methods, such as hasOwnProperty(), see the proxy, so
        // index and named properties count as own; the class's own methods get
        // the target, for its private fields.
        return typeof value === "function" && !isObjectPrototypeMethod(property, value)
          ? value.bind(target)
          : value;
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
    fragment._appendChild(document.createTextNode(this.text));
    return fragment;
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

  declare oncuechange: ((event: Event) => unknown) | null;

  readonly NONE = HTMLTrackElement.NONE;
  readonly LOADING = HTMLTrackElement.LOADING;
  readonly LOADED = HTMLTrackElement.LOADED;
  readonly ERROR = HTMLTrackElement.ERROR;
  #track: TextTrack | null = null;

  get kind(): string {
    return normalizeTrackKind(getAttributeOf(this, "kind"));
  }

  set kind(value: string) {
    setAttributeOf(this, "kind", normalizeTrackKind(String(value)));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get srclang(): string {
    return getAttributeOf(this, "srclang") ?? "";
  }

  set srclang(value: string) {
    setAttributeOf(this, "srclang", String(value));
  }

  get label(): string {
    return getAttributeOf(this, "label") ?? "";
  }

  set label(value: string) {
    setAttributeOf(this, "label", String(value));
  }

  get default(): boolean {
    return hasAttributeOf(this, "default");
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

defineEventHandlerAttributes(HTMLTrackElement.prototype, ["cuechange"]);

export class HTMLEmbedElement extends HTMLElement {
  get height(): string {
    return getAttributeOf(this, "height") ?? "";
  }

  set height(value: string) {
    setAttributeOf(this, "height", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get width(): string {
    return getAttributeOf(this, "width") ?? "";
  }

  set width(value: string) {
    setAttributeOf(this, "width", String(value));
  }
}

defineHTMLElementForwarders(HTMLEmbedElement.prototype, ["name"]);

export class HTMLObjectElement extends HTMLElement {
  get contentDocument(): null {
    return null;
  }

  get contentWindow(): null {
    return null;
  }

  get data(): string {
    return resolveElementUrl(this, getAttributeOf(this, "data") ?? "");
  }

  set data(value: string) {
    setAttributeOf(this, "data", String(value));
  }

  get height(): string {
    return getAttributeOf(this, "height") ?? "";
  }

  set height(value: string) {
    setAttributeOf(this, "height", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get width(): string {
    return getAttributeOf(this, "width") ?? "";
  }

  set width(value: string) {
    setAttributeOf(this, "width", String(value));
  }
}

defineHTMLElementForwarders(HTMLObjectElement.prototype, [
  "checkValidity",
  "form",
  "name",
  "reportValidity",
  "setCustomValidity",
  "tabIndex",
  "validationMessage",
  "validity",
  "willValidate"
]);

export class HTMLParamElement extends HTMLElement {
  get value(): string {
    return getAttributeOf(this, "value") ?? "";
  }

  set value(value: string) {
    setAttributeOf(this, "value", String(value));
  }
}

defineHTMLElementForwarders(HTMLParamElement.prototype, ["name", "type"]);

/**
 * Whether changing attribute `name` on `element` can change computed styles: a meta
 * element's name and content can change the page's color scheme.
 */
function styleRelevantAttribute(name: string, element: Element): boolean {
  return (
    isStyleRelevantAttribute(name, element) ||
    ((name === "content" || name === "name") && element instanceof HTMLMetaElement)
  );
}

/** The fetchpriority attribute as its enumerated IDL value, "auto" when invalid. */
function fetchPriorityOf(element: Element): string {
  const value = getAttributeOf(element, "fetchpriority")?.toLowerCase();
  return value === "high" || value === "low" || value === "auto" ? value : "auto";
}

export class HTMLMetaElement extends HTMLElement {
  /**
   * Internal: applies the element's pragma directive when it is inserted into a
   * document, and lets the document track its color scheme (`#syncPageColorScheme`).
   * Of the pragmas only content-language has an effect: as in Chromium, its content,
   * taken as it is, becomes the language `:lang()` matches without a lang attribute.
   */
  _processPragma(): void {
    if (this.isConnected) {
      this._document._noteMetaElement();
    }
    const content = getAttributeOf(this, "content");
    if (
      content !== null &&
      getAttributeOf(this, "http-equiv")?.toLowerCase() === "content-language" &&
      this.isConnected
    ) {
      this._document._native.setContentLanguage(content);
      // Which elements :lang() matches changed, though the tree didn't.
      this._document._bumpMutationVersion(true, false);
    }
  }

  get content(): string {
    return getAttributeOf(this, "content") ?? "";
  }

  set content(value: string) {
    setAttributeOf(this, "content", String(value));
  }

  get httpEquiv(): string {
    return getAttributeOf(this, "http-equiv") ?? "";
  }

  set httpEquiv(value: string) {
    setAttributeOf(this, "http-equiv", String(value));
  }

  get scheme(): string {
    return getAttributeOf(this, "scheme") ?? "";
  }

  set scheme(value: string) {
    setAttributeOf(this, "scheme", String(value));
  }
}

defineHTMLElementForwarders(HTMLMetaElement.prototype, ["name"]);

export class HTMLDataElement extends HTMLElement {
  get value(): string {
    return getAttributeOf(this, "value") ?? "";
  }

  set value(value: string) {
    setAttributeOf(this, "value", String(value));
  }
}

export class HTMLTimeElement extends HTMLElement {
  get dateTime(): string {
    return getAttributeOf(this, "datetime") ?? "";
  }

  set dateTime(value: string) {
    setAttributeOf(this, "datetime", String(value));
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
    return resolveElementUrl(this, getAttributeOf(this, "cite") ?? "");
  }

  set cite(value: string) {
    setAttributeOf(this, "cite", String(value));
  }

  get dateTime(): string {
    return getAttributeOf(this, "datetime") ?? "";
  }

  set dateTime(value: string) {
    setAttributeOf(this, "datetime", String(value));
  }
}

export class HTMLQuoteElement extends HTMLElement {
  get cite(): string {
    return resolveElementUrl(this, getAttributeOf(this, "cite") ?? "");
  }

  set cite(value: string) {
    setAttributeOf(this, "cite", String(value));
  }
}

export class HTMLMapElement extends HTMLElement {
  get areas(): HTMLCollection<HTMLAreaElement> {
    return new HTMLCollection(this._document, () =>
      this._document._querySelectorAll(this._id, "area")
    ) as HTMLCollection<HTMLAreaElement>;
  }

  get name(): string {
    return getAttributeOf(this, "name") ?? "";
  }

  set name(value: string) {
    setAttributeOf(this, "name", String(value));
  }
}

export class HTMLOListElement extends HTMLElement {
  get reversed(): boolean {
    return hasAttributeOf(this, "reversed");
  }

  set reversed(value: boolean) {
    toggleBooleanAttribute(this, "reversed", value);
  }

  get start(): number {
    return reflectedLong(getAttributeOf(this, "start"), 1);
  }

  set start(value: number) {
    setAttributeOf(this, "start", String(toIDLLong(value)));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }
}

export class HTMLLIElement extends HTMLElement {}

defineHTMLElementForwarders(HTMLLIElement.prototype, ["type"]);

export class HTMLUListElement extends HTMLElement {}

defineHTMLElementForwarders(HTMLUListElement.prototype, ["type"]);

Object.defineProperty(HTMLLIElement.prototype, "value", {
  configurable: true,
  enumerable: true,
  get(this: HTMLElement): number {
    return reflectedLong(getAttributeOf(this, "value"), 0);
  },
  set(this: HTMLElement, value: unknown): void {
    setAttributeOf(this, "value", String(toIDLLong(value)));
  }
});

export class HTMLLinkElement extends HTMLElement {
  /** When the wrapper was made, which orders style sheets by owner (`activeSheets`). */
  readonly _creationOrder = nextStyleOwnerOrder();
  declare onerror: ((event: Event) => unknown) | null;
  declare onload: ((event: Event) => unknown) | null;

  #relList: DOMTokenList | null = null;
  // The style sheet (see _processStylesheet): what it was loaded from, the document and
  // mutation version last checked, and the disabled attribute then.
  #sheet: CSSStyleSheet | null = null;
  #sheetSource: string | null = null;
  #sheetCheckedIn: Document | null = null;
  #sheetCheckedAt = -1;
  #sheetDisabledAttribute = false;

  get href(): string {
    return resolveElementUrl(this, getAttributeOf(this, "href") ?? "");
  }

  set href(value: string) {
    setAttributeOf(this, "href", String(value));
  }

  get hreflang(): string {
    return getAttributeOf(this, "hreflang") ?? "";
  }

  set hreflang(value: string) {
    setAttributeOf(this, "hreflang", String(value));
  }

  get rel(): string {
    return getAttributeOf(this, "rel") ?? "";
  }

  set rel(value: string) {
    setAttributeOf(this, "rel", String(value));
  }

  get relList(): DOMTokenList {
    this.#relList ??= new DOMTokenList(this, "rel", ["stylesheet", "modulepreload", "preload"]);
    return this.#relList;
  }

  set relList(value: string | DOMTokenList) {
    setAttributeOf(this, "rel", String(value));
  }

  get as(): string {
    return getAttributeOf(this, "as") ?? "";
  }

  set as(value: string) {
    setAttributeOf(this, "as", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get media(): string {
    return getAttributeOf(this, "media") ?? "";
  }

  set media(value: string) {
    setAttributeOf(this, "media", String(value));
  }

  get crossOrigin(): string {
    return getAttributeOf(this, "crossorigin") ?? "";
  }

  set crossOrigin(value: string) {
    setAttributeOf(this, "crossorigin", String(value));
  }

  get referrerPolicy(): string {
    return getAttributeOf(this, "referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    setAttributeOf(this, "referrerpolicy", String(value));
  }

  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get fetchPriority(): string {
    return fetchPriorityOf(this);
  }

  set fetchPriority(value: string) {
    setAttributeOf(this, "fetchpriority", String(value));
  }

  get sheet(): CSSStyleSheet | null {
    this._processStylesheet();
    this.#sheet?._syncOwnerAttributes(getAttributeOf(this, "media"), getAttributeOf(this, "title"));
    return this.#sheet;
  }

  /**
   * Brings the link's style sheet up to date, as Chromium does when a
   * `rel="stylesheet"` link is connected or its href, rel or type changes: the old sheet
   * goes, the new resource loads, and load or error fires in a task. Only resources the
   * environment can read without the network load (see `readLinkedStylesheet`), and
   * synchronously, so styles don't wait for the event. Runs when the link is inserted
   * and whenever its sheet is read (the document's sheets are collected for styles).
   */
  _processStylesheet(): void {
    const document = this._document;
    const version = document._mutationVersion();
    if (document === this.#sheetCheckedIn && version === this.#sheetCheckedAt) {
      return;
    }
    this.#sheetCheckedIn = document;
    this.#sheetCheckedAt = version;
    const disabledAttribute = hasAttributeOf(this, "disabled");
    let source = this.#stylesheetSource();
    if (source !== null && source === this.#sheetSource) {
      // As in Chromium, the disabled attribute disables a loaded sheet in place.
      if (disabledAttribute !== this.#sheetDisabledAttribute) {
        this.#sheetDisabledAttribute = disabledAttribute;
        if (this.#sheet) {
          this.#sheet.disabled = disabledAttribute;
        }
      }
      return;
    }
    // A link disabled before it loads doesn't load.
    if (disabledAttribute) {
      source = null;
    }
    if (source === this.#sheetSource) {
      return;
    }
    this.#sheetSource = source;
    this.#sheetDisabledAttribute = disabledAttribute;
    this.#sheet?._setOwnerNode(null);
    this.#sheet = null;
    if (source === null) {
      return;
    }
    const window = document.defaultView!;
    const settings = happyDOMApiOf(window)?.settings as
      | { disableCSSFileLoading?: boolean; handleDisabledFileLoadingAsSuccess?: boolean }
      | undefined;
    const url = source.slice(1);
    const text = settings?.disableCSSFileLoading
      ? null
      : readLinkedStylesheet(url, document.URL, document.compatMode === "BackCompat");
    if (text !== null) {
      // The href goes first: the sheet's @import rules resolve against it.
      const sheet = createOwnedStyleSheet("", this);
      sheet.href = url;
      sheet._replaceText(text);
      if (source[0] === "a") {
        // Chromium disables an alternate style sheet until script enables it.
        sheet._markAlternate();
        sheet.disabled = true;
      }
      this.#sheet = sheet;
    }
    const event = text !== null || settings?.handleDisabledFileLoadingAsSuccess ? "load" : "error";
    window.setTimeout(() => {
      if (this.#sheetSource === source && this.isConnected) {
        this.dispatchEvent(new Event(event));
      }
    }, 0);
  }

  /**
   * What the link's sheet loads from: "s" or (for an alternate sheet) "a" and the URL;
   * null when it has none: not connected to a document with a browsing context, not a
   * stylesheet link, an alternate one without a title, a type other than text/css, or no
   * href.
   */
  #stylesheetSource(): string | null {
    if (!this.isConnected || !this._document.defaultView) {
      return null;
    }
    const rel = getAttributeOf(this, "rel");
    if (rel === null) {
      return null;
    }
    const tokens = rel.toLowerCase().split(/[\t\n\f\r ]+/);
    if (!tokens.includes("stylesheet")) {
      return null;
    }
    const alternate = tokens.includes("alternate");
    if (alternate && !getAttributeOf(this, "title")) {
      return null;
    }
    const type = getAttributeOf(this, "type");
    if (type && type.trim().toLowerCase() !== "text/css") {
      return null;
    }
    if (!getAttributeOf(this, "href")) {
      return null;
    }
    return (alternate ? "a" : "s") + this.href;
  }
}

/**
 * The text of a linked style sheet the environment can read without the network:
 * a `data:` URL, or a `file:` URL in a `file:` document (same origin). Like Chromium in
 * no-quirks mode, a resource that isn't text/css (a `data:` URL's type, a file's `.css`
 * extension) is refused. Null when it can't be read; network URLs never are.
 */
// An @import rule in a style or link element's sheet loads like a <link> sheet.
setImportedSheetReader((url, root) => {
  const document = (root.ownerNode as Node | null)?.ownerDocument;
  const window = document?.defaultView;
  if (!document || !window) {
    return null;
  }
  const settings = happyDOMApiOf(window)?.settings as
    | { disableCSSFileLoading?: boolean }
    | undefined;
  return settings?.disableCSSFileLoading
    ? null
    : readLinkedStylesheet(url, document.URL, document.compatMode === "BackCompat");
});

function readLinkedStylesheet(url: string, documentUrl: string, quirks: boolean): string | null {
  if (url.startsWith("data:")) {
    const comma = url.indexOf(",");
    if (comma === -1) {
      return null;
    }
    const meta = url
      .slice(5, comma)
      .split(";")
      .map((part) => part.trim().toLowerCase());
    if (!quirks && meta[0] !== "text/css") {
      return null;
    }
    const bytes = percentDecode(url.slice(comma + 1));
    if (meta.includes("base64")) {
      return Buffer.from(bytes.toString("latin1").replace(/[\t\n\f\r ]/g, ""), "base64").toString(
        "utf8"
      );
    }
    return bytes.toString("utf8");
  }
  if (url.startsWith("file:") && documentUrl.startsWith("file:")) {
    if (!quirks && !/\.css$/i.test(new URL(url).pathname)) {
      return null;
    }
    try {
      const fs = require("node:fs") as typeof import("node:fs");
      return fs.readFileSync(new URL(url), "utf8");
    } catch {
      return null;
    }
  }
  return null;
}

function percentDecode(text: string): Buffer {
  const encoded = Buffer.from(text, "utf8");
  const bytes: number[] = [];
  for (let index = 0; index < encoded.length; index++) {
    const high = hexDigit(encoded[index + 1]);
    const low = hexDigit(encoded[index + 2]);
    if (encoded[index] === 0x25 && high !== -1 && low !== -1) {
      bytes.push(high * 16 + low);
      index += 2;
    } else {
      bytes.push(encoded[index]);
    }
  }
  return Buffer.from(bytes);
}

function hexDigit(byte: number | undefined): number {
  if (byte === undefined) {
    return -1;
  }
  if (byte >= 0x30 && byte <= 0x39) {
    return byte - 0x30;
  }
  const lower = byte | 0x20;
  return lower >= 0x61 && lower <= 0x66 ? lower - 0x61 + 10 : -1;
}

defineEventHandlerAttributes(HTMLLinkElement.prototype, ["error", "load"]);

export class HTMLScriptElement extends HTMLElement {
  static supports(type: string): boolean {
    return ["classic", "module", "importmap"].includes(String(type));
  }

  declare onerror: ((event: Event) => unknown) | null;
  declare onload: ((event: Event) => unknown) | null;

  #blocking: DOMTokenList | null = null;

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get charset(): string {
    return getAttributeOf(this, "charset") ?? "";
  }

  set charset(value: string) {
    setAttributeOf(this, "charset", String(value));
  }

  get lang(): string {
    return getAttributeOf(this, "lang") ?? "";
  }

  set lang(value: string) {
    setAttributeOf(this, "lang", String(value));
  }

  get async(): boolean {
    return hasAttributeOf(this, "async");
  }

  set async(value: boolean) {
    toggleBooleanAttribute(this, "async", value);
  }

  get defer(): boolean {
    return hasAttributeOf(this, "defer");
  }

  set defer(value: boolean) {
    toggleBooleanAttribute(this, "defer", value);
  }

  get noModule(): boolean {
    return hasAttributeOf(this, "nomodule");
  }

  set noModule(value: boolean) {
    toggleBooleanAttribute(this, "nomodule", value);
  }

  get blocking(): DOMTokenList {
    this.#blocking ??= new DOMTokenList(this, "blocking");
    return this.#blocking;
  }

  set blocking(value: string | DOMTokenList) {
    setAttributeOf(this, "blocking", String(value));
  }

  get fetchPriority(): string {
    return fetchPriorityOf(this);
  }

  set fetchPriority(value: string) {
    setAttributeOf(this, "fetchpriority", String(value));
  }

  get crossOrigin(): string {
    return getAttributeOf(this, "crossorigin") ?? "";
  }

  set crossOrigin(value: string) {
    setAttributeOf(this, "crossorigin", String(value));
  }

  get integrity(): string {
    return getAttributeOf(this, "integrity") ?? "";
  }

  set integrity(value: string) {
    setAttributeOf(this, "integrity", String(value));
  }

  get referrerPolicy(): string {
    const value = getAttributeOf(this, "referrerpolicy");
    return value && VALID_REFERRER_POLICIES.has(value) ? value : "";
  }

  set referrerPolicy(value: string) {
    setAttributeOf(this, "referrerpolicy", String(value));
  }

  get text(): string {
    return this.textContent;
  }

  set text(value: string) {
    this.textContent = String(value);
  }
}

defineHTMLElementForwarders(HTMLScriptElement.prototype, ["htmlFor"]);

defineEventHandlerAttributes(HTMLScriptElement.prototype, ["error", "load"]);

const evaluatedScriptElements = new WeakSet<HTMLScriptElement>();

/** The live `children` collection of `owner`, which follows it if it is adopted. */
function liveElementChildren(
  owner: Element | Document | DocumentFragment,
  ids: () => readonly NodeId[]
): HTMLCollection<Element> {
  return new HTMLCollection(owner.ownerDocument ?? (owner as Document), ids, undefined, {
    treeOnly: true,
    owner
  });
}

function scriptElementsInSubtree(node: Node): HTMLScriptElement[] {
  const scripts: HTMLScriptElement[] = [];
  if (node instanceof HTMLScriptElement) {
    scripts.push(node);
  }
  if (node instanceof Element || node instanceof Document || node instanceof DocumentFragment) {
    for (const script of node.querySelectorAll("script")) {
      scripts.push(script as HTMLScriptElement);
    }
  }
  return scripts;
}

function runConnectedScripts(scripts: readonly HTMLScriptElement[]): void {
  if (scripts.length === 0) {
    return;
  }
  for (const script of scripts) {
    runConnectedScript(script);
  }
}

function scriptEvaluationEnabledForNode(node: Node): boolean {
  const document = node instanceof Document ? node : node.ownerDocument;
  return document !== null && scriptEvaluationEnabledForDocument(document);
}

function scriptEvaluationEnabledForDocument(document: Document): boolean {
  const settings = document._associatedWindow[HAPPY_DOM_API]?.settings;
  return Boolean(settings?.enableJavaScriptEvaluation) && !settings.disableJavaScriptEvaluation;
}

function runConnectedScript(script: HTMLScriptElement): void {
  if (evaluatedScriptElements.has(script) || !script.isConnected) {
    return;
  }
  const window = script.ownerDocument?._associatedWindow;
  if (!window) {
    return;
  }
  const settings = window[HAPPY_DOM_API]?.settings;
  if (!settings?.enableJavaScriptEvaluation || settings.disableJavaScriptEvaluation) {
    return;
  }
  const type = script.type.trim().toLowerCase();
  if (
    type &&
    type !== "text/javascript" &&
    type !== "application/javascript" &&
    type !== "text/ecmascript" &&
    type !== "application/ecmascript"
  ) {
    return;
  }
  if (script.src || !script.textContent) {
    return;
  }

  evaluatedScriptElements.add(script);
  script.ownerDocument._setCurrentScript(script);
  try {
    window[evaluateScriptSymbol](script.textContent);
    script.dispatchEvent(new Event("load"));
  } catch {
    script.dispatchEvent(new Event("error"));
  } finally {
    script.ownerDocument._setCurrentScript(null);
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
    removeNode(this.caption);
    if (value) {
      this._insertBefore(value, this.firstChild);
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

  get tBodies(): HTMLCollection<HTMLTableSectionElement> {
    return collectionFromElements(
      this._document,
      [...this.children].filter(
        (element): element is HTMLTableSectionElement =>
          element instanceof HTMLTableSectionElement && element.localName === "tbody"
      )
    );
  }

  get rows(): HTMLCollection<HTMLTableRowElement> {
    const children = [...this.children];
    const rows: HTMLTableRowElement[] = [];
    for (const section of children) {
      if (section instanceof HTMLTableSectionElement && section.localName === "thead") {
        rows.push(...section.rows);
      }
    }
    for (const child of children) {
      if (child instanceof HTMLTableRowElement) {
        rows.push(child);
      } else if (child instanceof HTMLTableSectionElement && child.localName === "tbody") {
        rows.push(...child.rows);
      }
    }
    for (const section of children) {
      if (section instanceof HTMLTableSectionElement && section.localName === "tfoot") {
        rows.push(...section.rows);
      }
    }
    return collectionFromElements(this._document, rows);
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
    removeNode(this.tHead);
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
    removeNode(this.tFoot);
  }

  createTBody(): HTMLTableSectionElement {
    const body = this._document.createElement("tbody") as HTMLTableSectionElement;
    const bodies = [...this.tBodies];
    const lastBody = bodies[bodies.length - 1];
    if (lastBody?.nextSibling) {
      this._insertBefore(body, lastBody.nextSibling);
    } else {
      this._appendChild(body);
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
    removeNode(this.caption);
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
      container._appendChild(row);
      return row;
    }
    rows[normalizedIndex].parentNode?._insertBefore(row, rows[normalizedIndex]);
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
    removeNode(rows[normalizedIndex]);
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
    removeNode(current);
    if (!value) {
      return;
    }
    const reference =
      [...this.children].find(
        (child) => child instanceof HTMLElement && !skipLocalNames.includes(child.localName)
      ) ?? null;
    this._insertBefore(value, reference);
  }
}

export class HTMLTableSectionElement extends HTMLElement {
  get rows(): HTMLCollection<HTMLTableRowElement> {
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
      this._appendChild(row);
      return row;
    }
    this._insertBefore(row, rows[normalizedIndex]);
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
    removeNode(rows[normalizedIndex]);
  }
}

export class HTMLTableRowElement extends HTMLElement {
  get cells(): HTMLCollection<HTMLTableCellElement> {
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
      this._appendChild(cell);
      return cell;
    }
    this._insertBefore(cell, cells[normalizedIndex]);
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
    removeNode(cells[normalizedIndex]);
  }
}

export class HTMLTableCellElement extends HTMLElement {
  get abbr(): string {
    return getAttributeOf(this, "abbr") ?? "";
  }

  set abbr(value: string) {
    setAttributeOf(this, "abbr", String(value));
  }

  get cellIndex(): number {
    const parent = this.parentElement;
    if (parent instanceof HTMLTableRowElement) {
      return [...parent.cells].indexOf(this);
    }
    return -1;
  }

  get colSpan(): number {
    return reflectedUnsignedLong(getAttributeOf(this, "colspan"), 1, 1, 1000);
  }

  set colSpan(value: number) {
    setAttributeOf(this, "colspan", unsignedLongAttributeValue(value, 1));
  }

  get rowSpan(): number {
    return reflectedUnsignedLong(getAttributeOf(this, "rowspan"), 1, 0, 65534);
  }

  set rowSpan(value: number) {
    setAttributeOf(this, "rowspan", unsignedLongAttributeValue(value, 1));
  }

  get headers(): string {
    return getAttributeOf(this, "headers") ?? "";
  }

  set headers(value: string) {
    setAttributeOf(this, "headers", String(value));
  }

  get scope(): string {
    return reflectedKeyword(getAttributeOf(this, "scope"), ["row", "col", "rowgroup", "colgroup"]);
  }

  set scope(value: string) {
    setAttributeOf(this, "scope", String(value));
  }
}

export class HTMLTemplateElement extends HTMLElement {
  readonly #content: DocumentFragment;

  constructor(document?: Document, id?: NodeId, nodeName: string | null = null) {
    super(document, id, nodeName);
    // `new` on a customized built-in passes no arguments; the node comes from the HTMLElement constructor.
    document = this._document;
    const contentId = document._native.templateContent(this._id);
    this.#content =
      contentId == null
        ? document.createDocumentFragment()
        : (document._wrap(contentId, "#document-fragment") as DocumentFragment);
  }

  get content(): DocumentFragment {
    return this.#content;
  }

  get innerHTML(): string {
    return this.#content.innerHTML;
  }

  set innerHTML(html: string) {
    this.#content._setInnerHTMLWithContext(html, "template");
  }

  getInnerHTML(_options?: { includeShadowRoots?: boolean }): string {
    return this.innerHTML;
  }

  getHTML(_options?: { serializableShadowRoots?: boolean; shadowRoots?: ShadowRoot[] }): string {
    return this.innerHTML;
  }
  // Its own tree methods act on the element, as in the DOM standard and Chromium; only
  // the parser and innerHTML target the content fragment.
}

export class HTMLMeterElement extends HTMLElement {}

defineHTMLElementForwarders(HTMLMeterElement.prototype, ["labels"]);

export class HTMLProgressElement extends HTMLElement {}

defineHTMLElementForwarders(HTMLProgressElement.prototype, ["labels"]);

installNumericElementAccessors(HTMLMeterElement, HTMLProgressElement);

export class HTMLInputElement extends HTMLElement {
  get accept(): string {
    return getAttributeOf(this, "accept") ?? "";
  }

  set accept(value: string) {
    setAttributeOf(this, "accept", String(value));
  }

  get alt(): string {
    return getAttributeOf(this, "alt") ?? "";
  }

  set alt(value: string) {
    setAttributeOf(this, "alt", String(value));
  }

  /** The selected files of a file input; null for other types, as in Chromium. */
  get files(): FileList | null {
    if (this.type.toLowerCase() !== "file") {
      return null;
    }
    const state = getHTMLElementState(this);
    state.files ??= new FileList();
    return state.files;
  }

  /** Replaces a file input's selection with `files` itself; null and other types are ignored. */
  set files(files: FileList | null) {
    if (files === null) {
      return;
    }
    if (!(files instanceof FileList)) {
      throw new TypeError(
        "Failed to set the 'files' property on 'HTMLInputElement': The provided value is not of type 'FileList'."
      );
    }
    if (this.type.toLowerCase() === "file") {
      getHTMLElementState(this).files = files;
    }
  }

  get list(): HTMLElement | null {
    const id = getAttributeOf(this, "list");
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
    const type = (getAttributeOf(this, "type") ?? "text").toLowerCase();
    return VALID_INPUT_TYPES.has(type) ? type : "text";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get allowdirs(): string {
    return getAttributeOf(this, "allowdirs") ?? "";
  }

  set allowdirs(value: string) {
    setAttributeOf(this, "allowdirs", String(value));
  }

  get height(): number {
    return htmlElementState.get(this)?.height ?? 0;
  }

  set height(value: number) {
    const number = Number(value);
    getHTMLElementState(this).height = Number.isFinite(number) ? Math.max(0, number) : 0;
    setAttributeOf(this, "height", String(value));
  }

  get pattern(): string {
    return getAttributeOf(this, "pattern") ?? "";
  }

  set pattern(value: string) {
    setAttributeOf(this, "pattern", String(value));
  }

  get size(): number {
    return parseNonNegativeInteger(getAttributeOf(this, "size"), 20);
  }

  set size(value: number) {
    const number = Number(value);
    setAttributeOf(this, "size", String(Number.isFinite(number) && number >= 0 ? number : 20));
  }

  get src(): string {
    return getAttributeOf(this, "src") ?? "";
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get step(): string {
    return getAttributeOf(this, "step") ?? "";
  }

  set step(value: string) {
    setAttributeOf(this, "step", String(value));
  }

  get width(): number {
    return htmlElementState.get(this)?.width ?? 0;
  }

  set width(value: number) {
    const number = Number(value);
    getHTMLElementState(this).width = Number.isFinite(number) ? Math.max(0, number) : 0;
    setAttributeOf(this, "width", String(value));
  }

  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get required(): boolean {
    return hasAttributeOf(this, "required");
  }

  set required(value: boolean) {
    toggleBooleanAttribute(this, "required", value);
  }
}

defineHTMLElementForwarders(HTMLInputElement.prototype, [
  "autocomplete",
  "autofocus",
  "checkValidity",
  "checked",
  "defaultChecked",
  "defaultValue",
  "dispatchEvent",
  "form",
  "formAction",
  "formEnctype",
  "formMethod",
  "formNoValidate",
  "formTarget",
  "indeterminate",
  "inputMode",
  "labels",
  "max",
  "maxLength",
  "min",
  "minLength",
  "multiple",
  "name",
  "placeholder",
  "popoverTargetAction",
  "popoverTargetElement",
  "readOnly",
  "reportValidity",
  "select",
  "selectionDirection",
  "selectionEnd",
  "selectionStart",
  "setCustomValidity",
  "setRangeText",
  "setSelectionRange",
  "stepDown",
  "stepUp",
  "tabIndex",
  "validationMessage",
  "validity",
  "value",
  "valueAsDate",
  "valueAsNumber",
  "willValidate"
]);
defineEventHandlerAttributes(HTMLInputElement.prototype, ["input", "invalid", "selectionchange"]);

export class HTMLOptGroupElement extends HTMLElement {
  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get label(): string {
    return getAttributeOf(this, "label") ?? "";
  }

  set label(value: string) {
    setAttributeOf(this, "label", String(value));
  }
}

export class HTMLOptionElement extends HTMLElement {
  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get label(): string {
    return getAttributeOf(this, "label") ?? optionText(this);
  }

  set label(value: string) {
    setAttributeOf(this, "label", String(value));
  }

  get index(): number {
    const select = ownerSelectOf(this);
    if (!select) {
      return 0;
    }
    return optionElementsFor(select).indexOf(this);
  }
}

defineHTMLElementForwarders(HTMLOptionElement.prototype, ["form", "selected", "text", "value"]);

export class HTMLOutputElement extends HTMLElement {
  get type(): string {
    return "output";
  }

  // The HTML Standard's default value override: null until script sets the
  // value, when the text the output had becomes its default value.
  get defaultValue(): string {
    return outputDefaultValueOverrides.get(this) ?? this.textContent;
  }

  set defaultValue(value: string) {
    if (outputDefaultValueOverrides.has(this)) {
      outputDefaultValueOverrides.set(this, String(value));
    } else {
      this.textContent = String(value);
    }
  }

  get value(): string {
    return this.textContent;
  }

  set value(value: string) {
    if (!outputDefaultValueOverrides.has(this)) {
      outputDefaultValueOverrides.set(this, this.textContent);
    }
    this.textContent = String(value);
  }
}

const outputDefaultValueOverrides = new WeakMap<HTMLElement, string>();

defineHTMLElementForwarders(HTMLOutputElement.prototype, [
  "checkValidity",
  "form",
  "htmlFor",
  "labels",
  "name",
  "reportValidity",
  "setCustomValidity",
  "validationMessage",
  "validity",
  "willValidate"
]);

export class HTMLSelectElement extends HTMLElement {
  /** The HTML Standard's HTMLOptionsCollection add(), which select.add() shares. */
  add(element: HTMLElement, before?: HTMLElement | number | null): void {
    if (!(element instanceof Node)) {
      throw new TypeError(
        "Failed to execute 'add' on 'HTMLSelectElement': The provided value is not of type '(HTMLOptGroupElement or HTMLOptionElement)'."
      );
    }
    if (element.contains(this)) {
      throw new DOMException(
        "Failed to execute 'add' on 'HTMLSelectElement': The new child element contains the parent.",
        "HierarchyRequestError"
      );
    }
    if (before instanceof Node && !this.contains(before)) {
      throw new DOMException(
        "Failed to execute 'add' on 'HTMLSelectElement': The node before which the new node is to be inserted is not a child of this node.",
        "NotFoundError"
      );
    }
    if (element === before) {
      return;
    }
    const reference =
      before instanceof Node
        ? before
        : before === undefined || before === null
          ? null
          : (this.options?.item(Number(before)) ?? null);
    const parent = reference?.parentNode ?? this;
    parent._insertBefore(element, reference);
  }

  namedItem(name: string): HTMLElement | null {
    return (this.options?.namedItem(String(name)) as HTMLElement | null | undefined) ?? null;
  }

  item(index: number): HTMLElement | null {
    return this.options?.item(index) ?? null;
  }

  get length(): number {
    return this.options?.length ?? 0;
  }

  set length(value: number) {
    // An unsigned long; like Chromium, growing past 100,000 options is ignored.
    const nextLength = Number(value) >>> 0;
    const options = optionElementsFor(this);
    if (nextLength > 100_000 && nextLength > options.length) {
      return;
    }
    for (let index = options.length - 1; index >= nextLength; index--) {
      removeNode(options[index]);
    }
    if (options.length < nextLength) {
      const fragment = this._document.createDocumentFragment();
      for (let count = options.length; count < nextLength; count++) {
        fragment._appendChild(this._document.createElement("option"));
      }
      this._appendChild(fragment);
    }
  }

  remove(index?: number): void {
    if (index === undefined) {
      removeNode(this);
      return;
    }
    removeNode(this.options?.item(index));
  }

  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get required(): boolean {
    return hasAttributeOf(this, "required");
  }

  set required(value: boolean) {
    toggleBooleanAttribute(this, "required", value);
  }

  get size(): number {
    return selectSize(this);
  }

  // An unsigned long's setter: values past a long's range set the default, 0.
  set size(value: number) {
    const size = Number(value) >>> 0;
    setAttributeOf(this, "size", String(size <= 2147483647 ? size : 0));
  }
}

defineHTMLElementForwarders(HTMLSelectElement.prototype, [
  "autocomplete",
  "autofocus",
  "checkValidity",
  "form",
  "labels",
  "multiple",
  "name",
  "options",
  "reportValidity",
  "selectedIndex",
  "selectedOptions",
  "setCustomValidity",
  "tabIndex",
  "type",
  "validationMessage",
  "validity",
  "value",
  "willValidate"
]);
defineEventHandlerAttributes(HTMLSelectElement.prototype, ["change", "input"]);

export class HTMLStyleElement extends HTMLElement {
  /** When the wrapper was made, which orders style sheets by owner (`activeSheets`). */
  readonly _creationOrder = nextStyleOwnerOrder();
  #sheet: CSSStyleSheet | null = null;
  #sheetStamp = -1;
  #sheetStore: NativeDocumentBinding | null = null;
  #loadQueued = false;

  // As in Chromium, `disabled` is the sheet's flag: false and ignored without a sheet.
  get disabled(): boolean {
    return this.sheet?.disabled ?? false;
  }

  set disabled(value: boolean) {
    const sheet = this.sheet;
    if (sheet) {
      sheet.disabled = Boolean(value);
    }
  }

  get media(): string {
    return getAttributeOf(this, "media") ?? "";
  }

  set media(value: string) {
    setAttributeOf(this, "media", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get textContent(): string {
    return super.textContent;
  }

  set textContent(value: string) {
    super.textContent = value;
    this._queueLoadEvent();
  }

  get sheet(): CSSStyleSheet | null {
    // As in Chromium, a type other than CSS (case-insensitively) leaves no sheet.
    if (!this.isConnected || !isCssStyleType(getAttributeOf(this, "type"))) {
      if (this.#sheet !== null) {
        this.#sheet._setOwnerNode(null);
        this.#sheet = null;
      }
      return null;
    }
    // The text changes only with the element's children, so skip reading it
    // (all of a framework's stylesheet, often) after unrelated mutations.
    flushPendingElementInit(this);
    const store = this._document._native;
    const stamp = store.childrenStamp(this._id);
    if (this.#sheet === null || stamp !== this.#sheetStamp || store !== this.#sheetStore) {
      // The HTML Standard's "update a style block", which Chromium follows: a change to
      // the children replaces the sheet, even one that leaves the text as it was.
      this.#sheet?._setOwnerNode(null);
      this.#sheet = createOwnedStyleSheet(this.textContent, this);
      this.#sheetStamp = stamp;
      this.#sheetStore = store;
    }
    this.#sheet._syncOwnerAttributes(getAttributeOf(this, "media"), getAttributeOf(this, "title"));
    return this.#sheet;
  }

  /**
   * Internal: fires load in a task once the element is connected or its text is set, as
   * Chromium does after parsing a style block's sheet. Changes before the task fire one
   * load. The sheet's @import rules don't load, so error never fires.
   */
  _queueLoadEvent(): void {
    if (this.#loadQueued || !this.isConnected) {
      return;
    }
    const window = this._document.defaultView;
    if (!window) {
      return;
    }
    this.#loadQueued = true;
    // A task of the host's own, as fake timers don't hold back a browser's tasks.
    hostScheduleTask(() => {
      this.#loadQueued = false;
      if (!window.closed && this.isConnected && isCssStyleType(getAttributeOf(this, "type"))) {
        this.dispatchEvent(new Event("load"));
      }
    });
  }
}

/** Whether a style element's type attribute names CSS: absent, empty or "text/css". */
function isCssStyleType(type: string | null): boolean {
  return type === null || type === "" || type.toLowerCase() === "text/css";
}

export class HTMLTextAreaElement extends HTMLElement {
  get type(): string {
    return "textarea";
  }

  get cols(): string {
    return getAttributeOf(this, "cols") ?? "";
  }

  set cols(value: string) {
    setAttributeOf(this, "cols", String(value));
  }

  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get required(): boolean {
    return hasAttributeOf(this, "required");
  }

  set required(value: boolean) {
    toggleBooleanAttribute(this, "required", value);
  }

  get rows(): string {
    return getAttributeOf(this, "rows") ?? "";
  }

  set rows(value: string) {
    setAttributeOf(this, "rows", String(value));
  }

  get textContent(): string {
    return super.textContent;
  }

  set textContent(value: string) {
    super.textContent = String(value);
    setSelectionToEnd(this);
  }
}

defineHTMLElementForwarders(HTMLTextAreaElement.prototype, [
  "autocomplete",
  "autofocus",
  "checkValidity",
  "defaultValue",
  "form",
  "inputMode",
  "labels",
  "maxLength",
  "minLength",
  "name",
  "placeholder",
  "readOnly",
  "reportValidity",
  "select",
  "selectionDirection",
  "selectionEnd",
  "selectionStart",
  "setCustomValidity",
  "setRangeText",
  "setSelectionRange",
  "tabIndex",
  "validationMessage",
  "validity",
  "value",
  "willValidate"
]);
Object.defineProperty(HTMLTextAreaElement.prototype, "textLength", {
  configurable: true,
  enumerable: true,
  get(this: HTMLTextAreaElement): number {
    return this.value.length;
  }
});
defineEventHandlerAttributes(HTMLTextAreaElement.prototype, ["input", "selectionchange"]);

installIndexedCollectionAccessors(
  HTMLSelectElement.prototype,
  function selectOptions() {
    return this.options;
  },
  function setSelectOption(index, value) {
    setOptionAtIndex(this, index, value);
  }
);
installIndexedCollectionAccessors(HTMLFormElement.prototype, function formElements() {
  return this.elements;
});

export interface ShadowRootInit {
  clonable?: boolean;
  delegatesFocus?: boolean;
  mode: "open" | "closed";
  serializable?: boolean;
  slotAssignment?: "manual" | "named";
}

export interface ScrollIntoViewOptions {
  behavior?: "auto" | "instant" | "smooth";
  block?: "start" | "center" | "end" | "nearest";
  inline?: "start" | "center" | "end" | "nearest";
}

// A number per document, in creation order of first comparison, which orders
// nodes of different documents in compareDocumentPosition().
const documentSerials = new WeakMap<Document, number>();
let nextDocumentSerial = 0;
function documentSerial(document: Document): number {
  let serial = documentSerials.get(document);
  if (serial === undefined) {
    serial = nextDocumentSerial++;
    documentSerials.set(document, serial);
  }
  return serial;
}

// The arguments of append(), before() and the like are (Node or DOMString):
// anything but a node converts to a string.
function nodesOrStrings(nodes: readonly unknown[]): NodeInput[] {
  return nodes.map((node) => (node instanceof Node ? node : String(node)));
}

// The element a node's namespace lookups start from: itself for an element,
// the document element, an attribute's element, or the parent element.
function namespaceLookupElement(node: Node | Attr): Element | null {
  if (node instanceof Attr) {
    return node.ownerElement;
  }
  switch (node.nodeType) {
    case 1:
      return node as Element;
    case 9:
      return (node as Document).documentElement;
    case 10:
    case 11:
      return null;
    default:
      return node.parentElement;
  }
}

// The DOM Standard's "locate a namespace".
function locateNamespace(node: Node | Attr, prefix: string | null): string | null {
  if (prefix === "xml") {
    return XML_NAMESPACE;
  }
  if (prefix === "xmlns") {
    return XMLNS_NAMESPACE;
  }
  for (let element = namespaceLookupElement(node); element; element = element.parentElement) {
    if (element.namespaceURI !== null && element.prefix === prefix) {
      return element.namespaceURI;
    }
    for (const attribute of element.attributes) {
      if (
        attribute.namespaceURI === XMLNS_NAMESPACE &&
        (prefix === null
          ? attribute.prefix === null && attribute.localName === "xmlns"
          : attribute.prefix === "xmlns" && attribute.localName === prefix)
      ) {
        return attribute.value === "" ? null : attribute.value;
      }
    }
  }
  return null;
}

function lookupNamespaceURIFor(node: Node | Attr, prefix: string | null): string | null {
  const normalized =
    prefix === null || prefix === undefined || prefix === "" ? null : String(prefix);
  return locateNamespace(node, normalized);
}

function isDefaultNamespaceOf(node: Node | Attr, namespace: string | null): boolean {
  const normalized =
    namespace === null || namespace === undefined || namespace === "" ? null : String(namespace);
  return locateNamespace(node, null) === normalized;
}

// The DOM Standard's "locate a namespace prefix", from the node's lookup element.
function lookupNamespacePrefix(node: Node | Attr, namespace: string | null): string | null {
  if (namespace === null || namespace === undefined || namespace === "") {
    return null;
  }
  const value = String(namespace);
  for (let element = namespaceLookupElement(node); element; element = element.parentElement) {
    if (element.namespaceURI === value && element.prefix !== null) {
      return element.prefix;
    }
    for (const attribute of element.attributes) {
      if (attribute.prefix === "xmlns" && attribute.value === value) {
        return attribute.localName;
      }
    }
  }
  return null;
}

// Text, CDATA section, processing instruction and comment nodes.
function isCharacterDataNodeType(nodeType: number): boolean {
  return nodeType === 3 || nodeType === 4 || nodeType === 7 || nodeType === 8;
}

// Replace data, the algorithm behind every CharacterData edit.
function replaceCharacterData(node: Node, offset: number, count: number, data: string): void {
  const value = node.nodeValue ?? "";
  const start = normalizeCharacterDataOffset(value, offset);
  const replaced = Math.min(normalizeCharacterDataCount(count), value.length - start);
  node._replaceData(
    `${value.slice(0, start)}${data}${value.slice(start + replaced)}`,
    start,
    replaced,
    data.length
  );
  if (node.nodeType === Node.TEXT_NODE) {
    const parent = node.parentElement;
    if (parent instanceof HTMLTextAreaElement) {
      setSelectionToEnd(parent);
    }
  }
}

export class CharacterData extends Node {
  constructor(document: Document, id: NodeId, nodeName: string | null = null) {
    if (arguments.length === 0) {
      throw new TypeError("Illegal constructor");
    }
    super(document, id, nodeName);
  }

  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    // [LegacyNullToEmptyString] DOMString: undefined becomes "undefined", unlike nodeValue.
    this.nodeValue = value === null ? "" : String(value);
  }

  get length(): number {
    return this.data.length;
  }

  appendData(data: string): void {
    requireArguments(arguments.length, 1, "appendData", "CharacterData");
    replaceCharacterData(this, this.data.length, 0, String(data));
  }

  deleteData(offset: number, count: number): void {
    requireArguments(arguments.length, 2, "deleteData", "CharacterData");
    replaceCharacterData(this, offset, count, "");
  }

  insertData(offset: number, data: string): void {
    requireArguments(arguments.length, 2, "insertData", "CharacterData");
    replaceCharacterData(this, offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    requireArguments(arguments.length, 3, "replaceData", "CharacterData");
    replaceCharacterData(this, offset, count, String(data));
  }

  substringData(offset: number, count: number): string {
    requireArguments(arguments.length, 2, "substringData", "CharacterData");
    return substringCharacterData(this.data, offset, count);
  }
}

export class Text extends CharacterData {
  /** The slot this text node is assigned to in an open shadow tree, or null. */
  get assignedSlot(): HTMLSlotElement | null {
    return assignedSlotFor(this, true);
  }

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
    const data = documentOrData === undefined ? "" : String(documentOrData);
    super(document, document._native.createTextNode(data), "#text");
  }

  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    // [LegacyNullToEmptyString] DOMString: undefined becomes "undefined", unlike nodeValue.
    this.nodeValue = value === null ? "" : String(value);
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
    requireArguments(arguments.length, 1, "appendData", "CharacterData");
    replaceCharacterData(this, this.data.length, 0, String(data));
  }

  deleteData(offset: number, count: number): void {
    requireArguments(arguments.length, 2, "deleteData", "CharacterData");
    replaceCharacterData(this, offset, count, "");
  }

  insertData(offset: number, data: string): void {
    requireArguments(arguments.length, 2, "insertData", "CharacterData");
    replaceCharacterData(this, offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    requireArguments(arguments.length, 3, "replaceData", "CharacterData");
    replaceCharacterData(this, offset, count, String(data));
  }

  substringData(offset: number, count: number): string {
    requireArguments(arguments.length, 2, "substringData", "CharacterData");
    return substringCharacterData(this.data, offset, count);
  }

  // Split a Text node as the DOM Standard has it: insert the new node, move
  // the live range boundary points after `offset` into it, then delete the
  // moved data.
  splitText(offset: number): Text {
    const data = this.data;
    const start = normalizeCharacterDataOffset(data, offset);
    const nextText = this._document.createTextNode(data.slice(start));
    const parent = this.parentNode;
    if (parent) {
      parent._insertBefore(nextText, this.nextSibling);
      this._document._native.splitTextRanges(this._id, nextText._nativeId, start);
    }
    replaceCharacterData(this, start, data.length - start, "");
    return nextText;
  }
}

export class Comment extends CharacterData {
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
    const data = documentOrData === undefined ? "" : String(documentOrData);
    super(document, document._native.createComment(data), "#comment");
  }

  get data(): string {
    return this.nodeValue ?? "";
  }

  set data(value: string) {
    // [LegacyNullToEmptyString] DOMString: undefined becomes "undefined", unlike nodeValue.
    this.nodeValue = value === null ? "" : String(value);
  }

  get length(): number {
    return this.data.length;
  }

  appendData(data: string): void {
    requireArguments(arguments.length, 1, "appendData", "CharacterData");
    replaceCharacterData(this, this.data.length, 0, String(data));
  }

  deleteData(offset: number, count: number): void {
    requireArguments(arguments.length, 2, "deleteData", "CharacterData");
    replaceCharacterData(this, offset, count, "");
  }

  insertData(offset: number, data: string): void {
    requireArguments(arguments.length, 2, "insertData", "CharacterData");
    replaceCharacterData(this, offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    requireArguments(arguments.length, 3, "replaceData", "CharacterData");
    replaceCharacterData(this, offset, count, String(data));
  }

  substringData(offset: number, count: number): string {
    requireArguments(arguments.length, 2, "substringData", "CharacterData");
    return substringCharacterData(this.data, offset, count);
  }
}

/** A CDATA section of an XML document: a Text node of node type 4. */
export class CDATASection extends Text {
  constructor(document: Document, id: NodeId, nodeName: string | null = "#cdata-section") {
    if (!(document instanceof Document) || typeof id !== "number") {
      throw new TypeError("Illegal constructor");
    }
    super(document, id, nodeName ?? "#cdata-section");
  }

  get [Symbol.toStringTag](): string {
    return "CDATASection";
  }
}

export class ProcessingInstruction extends CharacterData {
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
        `Failed to execute 'createProcessingInstruction' on 'Document': The target provided ('${target}') is not a valid name.`,
        "InvalidCharacterError"
      );
    }
    if (data.includes("?>")) {
      throw new DOMException(
        `Failed to execute 'createProcessingInstruction' on 'Document': The data provided ('?>') contains '?>'`,
        "InvalidCharacterError"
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
    // [LegacyNullToEmptyString] DOMString: undefined becomes "undefined", unlike nodeValue.
    this.nodeValue = value === null ? "" : String(value);
  }

  get length(): number {
    return this.data.length;
  }

  appendData(data: string): void {
    requireArguments(arguments.length, 1, "appendData", "CharacterData");
    replaceCharacterData(this, this.data.length, 0, String(data));
  }

  deleteData(offset: number, count: number): void {
    requireArguments(arguments.length, 2, "deleteData", "CharacterData");
    replaceCharacterData(this, offset, count, "");
  }

  insertData(offset: number, data: string): void {
    requireArguments(arguments.length, 2, "insertData", "CharacterData");
    replaceCharacterData(this, offset, 0, String(data));
  }

  replaceData(offset: number, count: number, data: string): void {
    requireArguments(arguments.length, 3, "replaceData", "CharacterData");
    replaceCharacterData(this, offset, count, String(data));
  }

  substringData(offset: number, count: number): string {
    requireArguments(arguments.length, 2, "substringData", "CharacterData");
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
    // A doctype's textContent is null, as for documents.
    return null as unknown as string;
  }

  set textContent(_value: string) {}

  get outerHTML(): string {
    return this._document._native.serializeNode(this._id);
  }
}

export class DocumentFragment extends Node {
  #children: HTMLCollection<Element> | null = null;

  constructor(document?: Document, id?: NodeId, nodeName: string | null = "#document-fragment") {
    if (document instanceof Document && id !== undefined) {
      super(document, id, nodeName);
      return;
    }
    const active = activeDocument();
    const fragmentId = active._native.createDocumentFragment();
    super(active, fragmentId, "#document-fragment");
    active._storeWrapper(fragmentId, this);
  }

  get children(): HTMLCollection<Element> {
    this.#children ??= liveElementChildren(this, () =>
      this._document._native.elementChildren(this._id)
    );
    return this.#children;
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
    this._setInnerHTMLWithContext(html, "div");
  }

  _setInnerHTMLWithContext(html: string, contextName: string): void {
    if (!hasMutationObservers()) {
      const wasConnected = this.isConnected;
      const previousChildren = wasConnected ? [...this.childNodes] : [];
      this._document._native.setInnerHtmlWithContext(this._id, html, contextName);
      this._document._bumpMutationVersion();
      this._document._uncheckRadiosForInsertion(this._id, null, null);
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
      this._removeChild(this.firstChild);
    }
    this._appendChild(
      this._document._wrap(
        this._document._native.createHtmlFragment(String(html), contextName)
      ) as DocumentFragment
    );
  }

  querySelector(selector: string): Element | null {
    const normalizedSelector = normalizeSelectorForMethod(
      selector,
      "querySelector",
      "DocumentFragment"
    );
    let id: NodeId | null;
    try {
      id = this._document._querySelector(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelector", "DocumentFragment", normalizedSelector);
    }
    return id == null ? null : (this._document._wrap(id) as Element);
  }

  querySelectorAll(selector: string): NativeNodeList<Element> {
    const normalizedSelector = normalizeSelectorForMethod(
      selector,
      "querySelectorAll",
      "DocumentFragment"
    );
    let result: NodeIdRange | readonly NodeId[];
    try {
      result = this._document._querySelectorAllResult(this._id, normalizedSelector);
    } catch {
      throw invalidSelectorError("querySelectorAll", "DocumentFragment", normalizedSelector);
    }
    return new NativeNodeList(this._document, result);
  }

  getElementById(id: string): Element | null {
    const value = String(id);
    if (value === "") {
      return null;
    }
    const nativeId = this._document._native.elementById(this._id, value);
    return nativeId == null ? null : (this._document._wrap(nativeId) as Element);
  }
}

/**
 * The elements native layout hits at a client point, topmost first, retargeted
 * against `scope` (DOM retargeting): elements in shadow trees that `scope` is not
 * inside report their host.
 */
function hitElements(
  document: Document,
  scope: Document | ShadowRoot,
  x: number,
  y: number,
  all: boolean
): Element[] {
  // With layout off this finds nothing (null, []) rather than throwing: libraries call it in
  // event handlers (reka-ui's Tooltip, Lexical's click handling), 2026-12-01, t185.
  const ids = layoutHitTest(document, Number(x), Number(y), all) ?? [];
  const hits: Element[] = [];
  for (const id of ids) {
    const element = document._wrap(id as NodeId) as Element;
    // Inside an <svg>, the shape painted at the point (and its SVG ancestors) come first.
    if (element.namespaceURI === SVG_NAMESPACE && element.localName === "svg") {
      const shape = svgHitTest(element, Number(x), Number(y));
      for (let n: Element | null = shape; n && n !== element; n = n.parentElement) {
        hits.push(n);
      }
    }
    hits.push(element);
  }
  const elements: Element[] = [];
  for (const hit of hits) {
    let element = hit;
    let root = element.getRootNode();
    while (root instanceof ShadowRoot && !isShadowIncludingInclusiveAncestor(root, scope)) {
      element = root.host;
      root = element.getRootNode();
    }
    if (!elements.includes(element)) {
      elements.push(element);
      if (!all) {
        break;
      }
    }
  }
  return elements;
}

function isShadowIncludingInclusiveAncestor(ancestor: Node, node: Node): boolean {
  for (let current: Node | null = node; current;) {
    if (current === ancestor) {
      return true;
    }
    const root = current.getRootNode();
    if (root === current) {
      current = root instanceof ShadowRoot ? root.host : null;
    } else {
      current = root;
    }
  }
  return false;
}

/** The sheets of a document's or shadow root's style and link elements, in tree order. */
function ownedStyleSheets(owners: readonly Element[]): CSSStyleSheet[] {
  const sheets: CSSStyleSheet[] = [];
  for (const element of owners) {
    const sheet =
      element instanceof HTMLStyleElement ||
      element instanceof HTMLLinkElement ||
      element instanceof SVGStyleElement
        ? element.sheet
        : null;
    if (sheet !== null) {
      sheets.push(sheet);
    }
  }
  return sheets;
}

export class ShadowRoot extends DocumentFragment {
  #adoptedStyleSheets: CSSStyleSheet[] = [];
  #styleSheetOwners: Element[] = [];
  #styleSheetOwnersVersion = -1;
  #adoptedStyleSheetList: CSSStyleSheet[] | null = null;
  readonly #clonable: boolean;
  readonly #delegatesFocus: boolean;
  #host: Element;
  readonly #mode: "open" | "closed";
  readonly #serializable: boolean;
  readonly #slotAssignment: "manual" | "named";

  constructor(document: Document, id: NodeId, host: Element, init: ShadowRootInit) {
    super(document, id, "#document-fragment");
    document._noteShadowRoot();
    const options = init;
    this.#host = host;
    this.#mode = init.mode;
    this.#clonable = Boolean(options.clonable);
    this.#delegatesFocus = Boolean(options.delegatesFocus);
    this.#serializable = Boolean(options.serializable);
    this.#slotAssignment = options.slotAssignment === "manual" ? "manual" : "named";
  }

  declare onslotchange: ((event: Event) => unknown) | null;

  elementFromPoint(x: number, y: number): Element | null {
    return hitElements(this._document, this, x, y, false)[0] ?? null;
  }

  elementsFromPoint(x: number, y: number): Element[] {
    return hitElements(this._document, this, x, y, true);
  }

  get clonable(): boolean {
    return this.#clonable;
  }

  get delegatesFocus(): boolean {
    return this.#delegatesFocus;
  }

  get host(): Element {
    return this.#host;
  }

  /** Points the root at a new wrapper for its host, which an upgrade creates. */
  _setHost(host: Element): void {
    this.#host = host;
  }

  get mode(): "open" | "closed" {
    return this.#mode;
  }

  get serializable(): boolean {
    return this.#serializable;
  }

  get slotAssignment(): "manual" | "named" {
    return this.#slotAssignment;
  }

  get innerHTML(): string {
    return super.innerHTML;
  }

  set innerHTML(html: string) {
    super.innerHTML = html;
  }

  /** The sheets of the shadow tree's style and link elements, without adopted sheets. */
  get styleSheets(): readonly CSSStyleSheet[] {
    const version = this._document._treeVersion();
    if (version !== this.#styleSheetOwnersVersion) {
      this.#styleSheetOwners = [...this.querySelectorAll("style,link")];
      this.#styleSheetOwnersVersion = version;
    }
    return ownedStyleSheets(this.#styleSheetOwners);
  }

  get adoptedStyleSheets(): CSSStyleSheet[] {
    return (this.#adoptedStyleSheetList ??= observeAdoptedStyleSheets(this.#adoptedStyleSheets));
  }

  set adoptedStyleSheets(value: CSSStyleSheet[]) {
    replaceAdoptedStyleSheets(this.#adoptedStyleSheets, value);
  }

  /** The adopted sheets, read without the Proxy scripts see. */
  _adoptedSheets(): readonly CSSStyleSheet[] {
    return this.#adoptedStyleSheets;
  }

  get isConnected(): boolean {
    return this.host.isConnected;
  }

  get activeElement(): Element | null {
    if (!isConnectedForFocus(this.host)) {
      return null;
    }
    // The focused element retargeted against this root: it, or the shadow
    // host in this tree whose shadow tree, at any depth, holds it.
    let node: Element | null = this._document._activeElementRaw();
    while (node) {
      const root = node.getRootNode();
      if (root === this) {
        return node;
      }
      node = root instanceof ShadowRoot ? root.host : null;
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

  getAnimations(): Animation[] {
    return animationsOf(this._document, (target) => this.contains(target as unknown as Node));
  }

  setHTMLUnsafe(html: string): void {
    this.innerHTML = String(html);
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
        delegatesFocus?: boolean;
        serializable?: boolean;
        slotAssignment?: "manual" | "named";
      }
    );
    this._document._storeWrapper(clone._nativeId, clone);
    if (deep) {
      for (const child of this.childNodes) {
        clone._appendChild(child.cloneNode(true));
      }
    }
    return clone;
  }
}

defineEventHandlerAttributes(ShadowRoot.prototype, ["slotchange"]);

const legacyReflectingInterfaces: Record<
  keyof typeof LEGACY_REFLECTED_ATTRIBUTES,
  { prototype: object }
> = {
  HTMLAnchorElement,
  HTMLAreaElement,
  HTMLBodyElement,
  HTMLBRElement,
  HTMLTableCaptionElement,
  HTMLTableColElement,
  HTMLDirectoryElement,
  HTMLDivElement,
  HTMLDListElement,
  HTMLEmbedElement,
  HTMLFontElement,
  HTMLFormElement,
  HTMLFrameElement,
  HTMLFrameSetElement,
  HTMLHeadingElement,
  HTMLHRElement,
  HTMLHtmlElement,
  HTMLIFrameElement,
  HTMLImageElement,
  HTMLInputElement,
  HTMLLegendElement,
  HTMLLinkElement,
  HTMLMarqueeElement,
  HTMLMenuElement,
  HTMLMetaElement,
  HTMLObjectElement,
  HTMLOListElement,
  HTMLOptionElement,
  HTMLParagraphElement,
  HTMLParamElement,
  HTMLPreElement,
  HTMLScriptElement,
  HTMLTableElement,
  HTMLTableSectionElement,
  HTMLTableRowElement,
  HTMLTableCellElement,
  HTMLTemplateElement,
  HTMLTextAreaElement,
  HTMLUListElement
};
for (const [name, table] of Object.entries(LEGACY_REFLECTED_ATTRIBUTES)) {
  defineReflectedAttributes(legacyReflectingInterfaces[name].prototype, table);
}

const formRelLists = new WeakMap<HTMLFormElement, DOMTokenList>();
Object.defineProperty(HTMLFormElement.prototype, "relList", {
  configurable: true,
  enumerable: true,
  get(this: HTMLFormElement): DOMTokenList {
    let list = formRelLists.get(this);
    if (!list) {
      list = new DOMTokenList(this, "rel", ["noreferrer", "noopener", "opener"]);
      formRelLists.set(this, list);
    }
    return list;
  },
  set(this: HTMLFormElement, value: unknown) {
    setAttributeOf(this, "rel", String(value));
  }
});

// No embedded document loads, so there is never an SVG document to return.
for (const { prototype } of [HTMLIFrameElement, HTMLEmbedElement, HTMLObjectElement]) {
  Object.defineProperty(prototype, "getSVGDocument", {
    configurable: true,
    enumerable: true,
    writable: true,
    value: function getSVGDocument(): null {
      return null;
    }
  });
}

defineIDLConstants(HTMLMediaElement, {
  NETWORK_EMPTY: 0,
  NETWORK_IDLE: 1,
  NETWORK_LOADING: 2,
  NETWORK_NO_SOURCE: 3,
  HAVE_NOTHING: 0,
  HAVE_METADATA: 1,
  HAVE_CURRENT_DATA: 2,
  HAVE_FUTURE_DATA: 3,
  HAVE_ENOUGH_DATA: 4
});
defineIDLConstants(HTMLTrackElement, { NONE: 0, LOADING: 1, LOADED: 2, ERROR: 3 });

// Document's obsolete color attributes reflect the body element's ("Obsolete
// features"): text, link, vlink, alink and bgcolor.
for (const [name, attribute] of [
  ["fgColor", "text"],
  ["linkColor", "link"],
  ["vlinkColor", "vlink"],
  ["alinkColor", "alink"],
  ["bgColor", "bgcolor"]
] as const) {
  Object.defineProperty(Document.prototype, name, {
    configurable: true,
    enumerable: true,
    get(this: Document): string {
      const body = this.body;
      return body instanceof HTMLBodyElement ? (getAttributeOf(body, attribute) ?? "") : "";
    },
    set(this: Document, value: unknown): void {
      const body = this.body;
      if (body instanceof HTMLBodyElement) {
        setAttributeOf(body, attribute, value === null ? "" : String(value));
      }
    }
  });
}
