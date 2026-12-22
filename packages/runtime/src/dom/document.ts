// Document: element creation, wrappers and their lifetime, query caches, focus and the
// document's own state. HTMLDocument and XMLDocument are Document itself.
import { loadParsedImages, type DocumentImages } from "../html/image-loading.js";
import { detailsCreated, noteParsedDetails } from "./details-groups.js";
import { queueSlotChangeSteps, type Registration } from "../mutation.js";
import { takeSlotChanges } from "../slots.js";
import type {
  InsertedNodes,
  NativeDocument as NativeDocumentBinding
} from "@native-dom/native-core";
import {
  FLAG_NAMESPACE_MASK,
  FLAG_NODE_TYPE_MASK,
  LINK_FIRST_CHILD,
  LINK_NEXT_SIBLING,
  LINK_PREVIOUS_SIBLING,
  TreeLinks
} from "../tree-links.js";
import { WrapperGroup } from "../wrapper-groups.js";
import { adoptAttr, Attr } from "../attribute-nodes.js";
import { activeDocument, isValidXmlName } from "../character-data-utils.js";
import {
  cachedCollection,
  HTMLCollection,
  NativeNodeList,
  weaklyCachedCollection
} from "../collections.js";
import {
  compiledSelector,
  type NodeIdRange,
  querySelectorAllIds,
  querySelectorAllRange
} from "../query-results.js";
import { cssEscape } from "../css/css-namespace.js";
import {
  type CSSStyleSheet,
  createStyleSheetList,
  observeAdoptedStyleSheets,
  replaceAdoptedStyleSheets,
  type StyleSheetList
} from "../css/cssom.js";
import {
  type CustomElementDefinition,
  CustomElementRegistry,
  type ElementCreationOptions,
  validateRegistry
} from "../custom-elements.js";
import {
  constructCustomElementOrReport,
  registryOf,
  setRegistryOverride,
  wrapWithoutConstruction,
  withCustomElementReactions
} from "../custom-element-lifecycle.js";
import { customElementsDefined } from "../custom-element-definitions.js";
import { markCustomElementCandidateSubtree } from "../custom-element-candidates.js";
import { type CookieEntry, cookieKey, parseDocumentCookie } from "../platform/cookies.js";
import { DOMImplementation, parseHTMLUnsafeDocument } from "../document-io.js";
import { resolveUrlAgainst } from "../dom-utils.js";
import { adoptNodeIntoDocument } from "../document-node-helpers.js";
import { DOMException } from "../errors.js";
import {
  addFormNamedProperties,
  type FormNamedPropertiesInsertion,
  isFormAssociatedElement,
  syncFormNamedProperties
} from "../forms.js";
import {
  BeforeUnloadEvent,
  CustomEvent,
  HashChangeEvent,
  MessageEvent,
  StorageEvent,
  TransitionEvent
} from "../events/event-types.js";
import {
  CompositionEvent,
  DragEvent,
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  TextEvent,
  UIEvent
} from "../events/ui-events.js";
import {
  defineEventHandlerAttributes,
  elementEventHandlers,
  globalEventHandlers,
  Event,
  eventTargetDispatchEvent,
  type EventTarget,
  trustedEvent
} from "../events/event.js";
import { exitPointerLock, queuePointerLockEvent } from "../events/pointer-lock.js";
import { getAttributeOf, setAttributeOf } from "../attribute-access.js";
import {
  type Animation,
  animationsOf,
  documentTimeline,
  type DocumentTimeline
} from "../animations/animations.js";
import { asciiLowercase, asciiUppercase } from "../element-names.js";
import { SelectorMatchCache, SelectorResultCache } from "../selector-cache.js";
import { fragmentFromHtml } from "../html-fragment.js";
import { designModeDocuments, isContentEditableElement } from "../html-helpers.js";
import {
  USER_INPUT_SYMBOL,
  NODE_ID,
  LIFETIME_GROUP,
  RECORDED_NAMESPACE,
  ILLEGAL_CONSTRUCTOR_SYMBOL
} from "../internal-symbols.js";
import { reflectedKeyword } from "../idl-reflection.js";
import {
  controlStateFlags,
  htmlElementState,
  setSelectorFormState,
  styloDirtyControls
} from "../html-state.js";
import {
  documentActiveElement,
  isConnectedForFocus,
  queueFocusFixup,
  runFocusFixup,
  unfocusedDocuments,
  type UserFocusInput
} from "../html-interaction.js";
import {
  canCopy,
  canEdit,
  canFormat,
  canRedo,
  canUndo,
  formatBlockOf,
  formatCommand,
  formatState,
  isTextControl,
  selectAll,
  shownControlText,
  userEdit,
  userHistory
} from "../editing/editing.js";
import { setStyleWithCss, usesCss } from "../editing/formatting.js";

import { sharedHTMLElementMember } from "../shared-html-element-members.js";
import type { NodeId } from "../node-id.js";
import { notifyIntersectionObservers } from "../layout/observers.js";
import { CaretPosition, Range, type Selection } from "../range.js";
import { caretFromPoint, controlOffsetAt } from "../layout/layout.js";
import { flushStyloControls, noteMayAnimate, noteStyleMutation } from "../layout/rendering.js";
import {
  prepareNativeDocument,
  recordNativeCall,
  recordOperation,
  recordWrapperCreated,
  runtimeStats
} from "../stats.js";
import { inheritsCreatorOrigin, type Location, locationHref, URL } from "../platform/platform.js";
import { hasPendingElementInit } from "../pending-element-init.js";
import { NodeFilter, type NodeFilterCallback, NodeIterator, TreeWalker } from "../traversal.js";
import { titleTextContent } from "../title-text.js";
import { type FontFaceSet, fontsOf } from "../css/font-loading.js";
import {
  createBuiltinHTMLElementWrapper,
  createHTMLElementWrapper,
  createSVGElementWrapper
} from "../wrapper-factory.js";
import {
  HTMLFormElement,
  HTMLHtmlElement,
  type HTMLIFrameElement,
  type HTMLImageElement,
  type HTMLScriptElement,
  HTMLUnknownElement,
  MathMLElement
} from "../index.js";
import { hostQueueMicrotask, hostSetTimeout } from "../window/host-timers.js";
import {
  HTML_NAMESPACE,
  htmlNodeNames,
  invalidSelectorError,
  isValidElementLocalName,
  LOWERCASE_ASCII_NAME,
  MATHML_NAMESPACE,
  NATIVE_NAMESPACE_URIS,
  SVG_ADJUSTED_TAG_NAMES,
  NO_NODE,
  normalizeSelectorForMethod,
  ownDocument,
  parseHtmlDocumentNative,
  selectorMayMatchTarget,
  selectorMayMatchTargetOrDirection,
  storeElementIsValue,
  SVG_NAMESPACE,
  validateAndExtractElementName,
  validateAttributeName,
  requireArguments
} from "./node-helpers.js";
import { parseXmlIntoDocument } from "./xml-parser.js";
import { chromiumEditingCommands } from "../window/window-support.js";
import { installNodeMixins, parentNodeMembers, Node } from "./node.js";
import {
  liveElementChildren,
  noteCreatedScript,
  runDynamicScript
} from "../html/script-running.js";
import { hitElements, ownedStyleSheets } from "./shadow-root.js";
import {
  CDATASection,
  Comment,
  DocumentFragment,
  DocumentType,
  Element,
  HTMLElement,
  ProcessingInstruction,
  ShadowRoot,
  Text,
  Window
} from "../index.js";

// Elements that are content of their own for a caret, without text.
const ATOMIC_CONTENT =
  "img, svg, video, canvas, iframe, embed, object, input, textarea, select, button, br, hr";

/**
 * Chromium's `AdjustForEditingBoundary` for a caret position found under a point: one at the
 * start of non-editable content in an editable element (an inline widget) moves before that
 * content, and one at its end after it.
 */
function adjustForEditingBoundary(node: Node, offset: number): [Node, number] {
  const editable = (n: Node | null): boolean => {
    const element = n && (n.nodeType === 1 ? (n as Element) : n.parentElement);
    return element !== null && isContentEditableElement(element);
  };
  if (editable(node)) {
    return [node, offset];
  }
  // The outermost non-editable element in an editable parent, around the position.
  let island: Node | null = node.nodeType === 1 ? node : node.parentNode;
  while (island && island.parentNode && !editable(island.parentNode)) {
    island = island.parentNode;
  }
  const parent = island?.parentNode;
  if (!island || !parent || island.nodeType !== 1) {
    return [node, offset];
  }
  // Whether the island has content (text or an element with a box of its own, such as an
  // image) before or after the position.
  const document = island.ownerDocument as Document;
  const hasContent = (start: [Node, number], end: [Node, number]): boolean => {
    const range = new Range(document);
    range.setStart(...start);
    range.setEnd(...end);
    // Only collapsible whitespace is empty: an island of &nbsp; has content, as in Chromium 158.
    if (/[^ \t\n\f\r]/.test(range.toString())) {
      return true;
    }
    for (const element of (island as Element).querySelectorAll(ATOMIC_CONTENT)) {
      if (range.intersectsNode(element) && !range.collapsed) {
        return true;
      }
    }
    return false;
  };
  const length = island.childNodes.length;
  const after = hasContent([node, offset], [island, length]);
  const before = hasContent([island, 0], [node, offset]);
  const index = Array.prototype.indexOf.call(parent.childNodes, island);
  // Chromium tries the position after first (MostForwardCaretPosition), then before.
  if (!after) {
    return [parent, index + 1];
  }
  if (!before) {
    return [parent, index];
  }
  return [node, offset];
}

// The commands queryCommandState and queryCommandValue answer for (besides styleWithCSS).
const STATE_COMMANDS = new Set([
  "bold",
  "italic",
  "underline",
  "strikethrough",
  "insertorderedlist",
  "insertunorderedlist"
]);

// Read both slots into locals before constructing a wrapper or recursing.
const wrapMetadata = new Float64Array(2);
/** Node ids past this aren't mirrored or marked, so their wrappers sit in a `Map`. */
const MAX_DENSE_NODE_ID = 0x7fffffff;
/** A node id's slot index plus one (`NodeId::to_js_number`). */
const NODE_ID_INDEX_MASK = 0xffffff;
/** Wrappers made between sweeps of detached trees (`#sweepDetachedWrappers`). */
const WRAPPER_SWEEP_INTERVAL = 4096;
/**
 * Wrappers made between asks whether the store's strings grew enough for an early sweep
 * (`wrapperSweepDue`): removed elements holding large text would otherwise wait for 4,096
 * wrappers. A power of two.
 */
const WRAPPER_SWEEP_BYTES_CHECK = 64;
/** Ancestors `#groupOfTree` reads before it asks native-core. */
const MAX_GROUP_WALK = 32;
/** Entries of the per-node caches (event paths, `textContent`) kept between two mutations. */
const NODE_CACHE_ENTRIES = 256;
/** Entries a selector result cache keeps between two mutations, as `#tagNameCache` does. */
const SELECTOR_CACHE_ENTRIES = 256;
/** Accessor pairs for window named properties kept for reuse across windows. */
const WINDOW_NAMED_DESCRIPTORS = 1024;

/**
 * An element whose HTML insertion steps `_runInsertionSteps` runs: an iframe gets its browsing
 * context, a link its style sheet, a style element its load event, a meta element its pragma.
 */
interface ElementWithInsertionSteps {
  /** `moved` when moveBefore() moved the element, which keeps an iframe's browsing context. */
  _insertionSteps(moved: boolean): void;
}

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

/** The next `Document._serial`. */
let nextDocumentSerial = 0;

/** Nodes per wrapper table chunk (256 slots keeps sparse wrapping overhead small). */
const WRAPPER_CHUNK_SHIFT = 8;
const WRAPPER_CHUNK_SIZE = 1 << WRAPPER_CHUNK_SHIFT;
const WRAPPER_CHUNK_MASK = WRAPPER_CHUNK_SIZE - 1;

/**
 * A document's internal fields are own, non-enumerable data properties: Chromium's document
 * has no own members but `location`, and code walks documents with `Object.keys`, for-in
 * and `JSON.stringify`. Each document defines them once, in one order, so documents share
 * one shape; a node's internals, set per node, are symbol keys instead (internal-symbols.ts).
 * `defaultView` and `implementation` are prototype accessors in Chromium; as own data
 * properties they stay a field load, and a Proxy of a document can still read them.
 */
const internalField: PropertyDescriptor = {
  value: undefined,
  writable: true,
  enumerable: false,
  configurable: true
};

function defineInternal(document: Document, key: string, value: unknown): void {
  internalField.value = value;
  Object.defineProperty(document, key, internalField);
  internalField.value = undefined;
}

function isAsciiString(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 0x7f) {
      return false;
    }
  }
  return true;
}

const SELECTOR_SYNC_FLAG_STYLE = 1;
const SELECTOR_SYNC_FLAG_PSEUDO = 2;
const selectorSyncFlagsCache = new Map<string, number>();
const SELECTOR_SYNC_FLAGS_CACHE_LIMIT = 512;

function selectorSyncFlags(selector: string): number {
  const cached = selectorSyncFlagsCache.get(selector);
  if (cached !== undefined) {
    return cached;
  }
  let flags = 0;
  if (selector.includes("[") && (selector.includes("\\") || /style/i.test(selector))) {
    flags |= SELECTOR_SYNC_FLAG_STYLE;
  }
  if (selector.includes(":")) {
    flags |= SELECTOR_SYNC_FLAG_PSEUDO;
  }
  if (selectorSyncFlagsCache.size >= SELECTOR_SYNC_FLAGS_CACHE_LIMIT) {
    selectorSyncFlagsCache.clear();
  }
  selectorSyncFlagsCache.set(selector, flags);
  return flags;
}

export class Document extends Node {
  /**
   * A number no other document of the process has, for caches that must tell documents
   * apart without holding one: a list whose owner was adopted keeps its old document's
   * serial, not the old document (collections.ts).
   */
  declare readonly _serial: number;
  #children: HTMLCollection<Element> | null = null;
  /** The domain document.domain's setter relaxed this document's to, if it did. */
  #domain: string | null = null;
  declare readonly defaultView: Window;
  declare readonly _associatedWindow: Window;
  declare readonly implementation: DOMImplementation;
  declare _native: NativeDocumentBinding;
  /** The native tree links, read without a napi call; replaced with `_native`. */
  declare _links: TreeLinks;
  /**
   * The nodes of this document with MutationObserver registrations, by native id and held
   * weakly, or null while there are none: the check every mutation path makes (mutation.ts).
   */
  declare _mutationObservedNodes: Map<number, WeakRef<Node>> | null;
  /** Transient registered observers on this document's nodes, by native id (mutation.ts). */
  declare _mutationTransients: Map<number, Registration[]> | null;
  /** Union of observed mutation flags (childList=1, attributes=2, characterData=4, subtree=8), or -1 when dirty. */
  declare _mutationMask: number;
  /** Cached single observed node id/ref/subtree when only one node is observed and no transients exist. */
  declare _mutationSingleId: number;
  declare _mutationSingleRef: WeakRef<Node> | null;
  declare _mutationSingleSubtree: boolean;
  /**
   * Set once script or editing has set the selection of a textarea of this document (or of
   * a document a node was adopted from). Until then no children change can move a
   * selection, so mutations skip the textarea checks (`textareaChildrenChanges`).
   */
  declare _textareaSelectionSet: boolean;
  /**
   * `DETAILS` and `DETAILS_OPEN_NAMED` (details-groups.ts), set once this document (or one a
   * node was adopted from) may hold a details element, and an open named one. Until then a
   * clone queues no toggle and an insertion runs no details exclusivity check.
   */
  declare _detailsFlags: number;
  /** Wrappers by slot index (`#wrapperFor`), chunked so sparse wrapping never allocates huge arrays. */
  #wrappers: ((Node | undefined)[] | undefined)[] = [];
  /**
   * Elements whose inline `style` declarations haven't serialized to the `style` attribute
   * yet, the first `#dirtyStyleCount` slots. A plain array reused across flushes: a Set's
   * delete and clear allocate a new table, which a style write per layout read paid each
   * time. An element that syncs on its own empties its slot (it keeps the index), so the
   * list holds only elements with a write still pending, which a removed element that
   * synced no longer has.
   */
  #dirtyStyleElements: (Element | undefined)[] | null = null;
  #dirtyStyleCount = 0;
  /** Wrappers of ids past the mirrored range, which have no dense slot. */
  #wideWrappers: Map<NodeId, Node> | null = null;
  /** Wrappers adopted into another document, by their old id here. */
  /**
   * Wrappers adopted into another document, held weakly under their old id here, which a
   * static list pinned before the adoption may still name (`_wrapperAdoptedAway`).
   */
  #adoptedWrappers: Map<NodeId, WeakRef<Node>> | null = null;
  /** Live entries of `#adoptedWrappers` after its last pruning, which the next one waits for. */
  #adoptedWrappersPruneSize = 64;
  /**
   * Wrappers of swept detached trees, held weakly (wrapper-groups.ts): chunked arrays of the
   * group of each slot's wrapper, and the wrapper's position in it.
   */
  #weakGroups: ((WeakRef<WrapperGroup | Node> | undefined)[] | undefined)[] = [];
  #weakPositions: (Uint32Array | undefined)[] = [];
  #weakCount = 0;
  #wrappersSinceSweep = 0;
  #groupRegistry: FinalizationRegistry<number[] | number> | null = null;
  /** The group of wrappers alone in their trees (`WrapperGroup.single`). */
  #singleGroup: WrapperGroup | null = null;
  /** Ids of collected groups, released to native-core in one call per batch. */
  #releasedIds: number[] = [];
  /** Whether a form has a wrapper, whose named properties insertions must then keep current. */
  #hasFormWrappers = false;
  #activeElement: Element | null = null;
  #pointerLockElement: Element | null = null;
  #selectorFocusIds: readonly NodeId[] = [];
  #selectorFocusVersion = -1;
  #selectorTargetId: NodeId | null = null;
  #selectorTargetHash: string | null = null;
  #selectorTargetVersion = -1;
  #selectorTargetHref: string | null = null;
  #documentNodeId: NodeId;
  #documentElementId: NodeId;
  #headId: NodeId;
  #bodyId: NodeId;
  #treeRootsVersion = -1;
  #mutationVersion = 0;
  /**
   * Counts the `normalize()` calls that merged text in the store, which rewrites character
   * data behind the wrappers' cached values (CharacterData._nodeValue).
   */
  #characterDataRewrites = 0;

  get _characterDataRewrites(): number {
    return this.#characterDataRewrites;
  }
  #focusFixupQueued = false;
  // The base URL baseURI last computed, for this mutation version and document URL.
  #baseUrl = "";
  #baseUrlFallback = "";
  #baseUrlVersion = -1;
  #styleVersion = 0;
  #treeVersion = 0;
  /**
   * The event paths `Node._eventPath` built at this mutation version, by target, and the
   * `textContent` values read at this tree version. Dropped when the version changes, so a
   * removed node's former ancestors and the text of removed content aren't kept after the
   * change, and bounded (`NODE_CACHE_ENTRIES`) for long read-only phases. Weak, so a node
   * read last doesn't stay for the cache.
   */
  #eventPaths: WeakMap<Node, (EventTarget | null)[]> | null = null;
  #eventPathsVersion = -1;
  #eventPathCount = 0;
  #textContents: WeakMap<Node, string> | null = null;
  #textContentsVersion = -1;
  #textContentCount = 0;
  #styleSheetOwners: Element[] = [];
  #styleSheetOwnersVersion = -1;
  #styleSheetList: StyleSheetList | null = null;
  #hasMetaElements = false;
  #pageColorSchemeVersion = -1;
  #eventHandlerAttributesVersion = -1;
  #mayHaveEventHandlerAttributes = true;
  // CSS animation frame state, which rendering.ts keeps (see noteStyleMutation there).
  /** Internal: some CSS text this document took mentions transitions or animations. */
  declare _mayAnimate: boolean;
  /** Internal: a listener, handler or getAnimations() can see CSS animation frames. */
  declare _animationObserved: boolean;
  /** Internal: counts animation frames, whose restyles no mutation caused. */
  declare _animationEpoch: number;
  /**
   * Internal: browser mode's mouse rests over this document (Window's stationary pointer),
   * so a style-relevant change asks for a rendering frame, as a change Chromium paints does.
   */
  declare _stationaryPointer: boolean;
  /** Internal: cached document timeline clock state (rendering.ts). */
  declare _clock: {
    source: number;
    time: number;
    serial: number;
    taskTime: number;
    presented: number;
    frame: number | null;
  } | null;
  /** Internal: true while a rendering step holds the document timeline pinned. */
  declare _framePinned: boolean;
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
  #queryOneCache = new SelectorResultCache<NodeId | null>(SELECTOR_CACHE_ENTRIES);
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
  #closestCache = new SelectorResultCache<NodeId | null>(SELECTOR_CACHE_ENTRIES);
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
   * connected, whether or not the window got a property for it, until no element has it
   * (`#dropLostWindowNames`): the names the environment global's named properties
   * object (`_installNamedPropertiesObject`) has accessors for. A superset; the lookup
   * reads the tree.
   */
  readonly #windowNamedCandidates = new Set<string>();
  /** The candidates that came from a `name` attribute, which the lookup also checks. */
  readonly #windowNameAttributeNames = new Set<string>();
  /**
   * Whether the native store records the names that may lose their last element
   * (`watchWindowNames`), which it does from the first candidate on.
   */
  #windowNamesWatched = false;
  /**
   * The store's one-word flag, 1 while it has recorded names that may be lost; null
   * without external buffers, when every check calls `takeLostWindowNames`.
   */
  #removedWindowNamesFlag: Uint32Array | null = null;
  static readonly #windowNamedPropertyDescriptors = new Map<string, PropertyDescriptor>();
  #hasWritten = false;
  /** Between `open()` (or the first `write()`) and `close()`. */
  #openedForWriting = false;
  #currentScript: HTMLScriptElement | null = null;
  #readyState: "interactive" | "complete" = "interactive";
  #initialAboutBlank = false;
  #contentType = "text/html";

  /**
   * `scripting` is the document's scripting flag: false for a document without a browsing
   * context. `browsingContext` false makes one (DOMParser's, createHTMLDocument()'s): it
   * shares `defaultView`'s window for its settings, but has no defaultView, is complete
   * and hidden from the start, and its events stop at the document.
   */
  constructor(defaultView?: Window, html = "", scripting = true, browsingContext = true) {
    // `new Document()` creates an empty XML document without a browsing
    // context, as in browsers.
    const constructed = !(defaultView instanceof Window);
    if (runtimeStats.enabled) {
      recordNativeCall("parseHtmlDocumentNative");
    }
    const native = prepareNativeDocument(
      parseHtmlDocumentNative(constructed ? "" : html, scripting)
    );
    const documentNodeId = native.documentNode();
    super(ownDocument, documentNodeId, "#document");
    Object.defineProperty(this, "location", documentLocationDescriptor);
    const window = constructed ? activeDocument()._associatedWindow : defaultView;
    const withoutBrowsingContext = constructed || !browsingContext;
    defineInternal(this, "defaultView", withoutBrowsingContext ? null : window);
    defineInternal(this, "_serial", nextDocumentSerial++);
    defineInternal(this, "_associatedWindow", window);
    defineInternal(this, "_native", native);
    defineInternal(this, "_links", new TreeLinks(native, documentNodeId));
    defineInternal(this, "_mutationObservedNodes", null);
    defineInternal(this, "_mutationTransients", null);
    defineInternal(this, "_mutationMask", 0);
    defineInternal(this, "_mutationSingleId", -1);
    defineInternal(this, "_mutationSingleRef", null);
    defineInternal(this, "_mutationSingleSubtree", false);
    defineInternal(this, "_textareaSelectionSet", false);
    defineInternal(this, "_detailsFlags", 0);
    defineInternal(this, "_mayAnimate", false);
    defineInternal(this, "_animationObserved", false);
    defineInternal(this, "_animationEpoch", 0);
    defineInternal(this, "_stationaryPointer", false);
    defineInternal(this, "_clock", null);
    defineInternal(this, "_framePinned", false);
    defineInternal(this, "_urlOverride", constructed ? "about:blank" : null);
    defineInternal(this, "_withoutBrowsingContext", withoutBrowsingContext);
    defineInternal(this, "_images", null);
    defineInternal(this, "_customElementConstructionSuppressed", 0);
    defineInternal(this, "_hasAdoptedCustomElements", false);
    defineInternal(this, "_hasScopedRegistries", false);
    this.#documentNodeId = documentNodeId;
    this.#documentElementId = native.documentElement();
    this.#headId = native.head();
    this.#bodyId = native.body();
    this.#cacheHtmlDocumentNamespaces();
    defineInternal(this, "implementation", new DOMImplementation(this));
    if (runtimeStats.enabled) {
      recordWrapperCreated("#document");
    }
    if (withoutBrowsingContext) {
      this.#readyState = "complete";
    }
    if (constructed) {
      this._replaceWithCreatedDocument(null, "", null);
    }
    if (withoutBrowsingContext) {
      // DOMParser's parse; a window's document finishes its parse in `_finishParsedInsertion`.
      if (html !== "" && !constructed && noteParsedDetails(this, html)) {
        detailsCreated(this, [documentNodeId], false);
      }
      return;
    }
    hostSetTimeout(() => {
      if (this.#readyState === "complete") {
        return;
      }
      this.#readyState = "complete";
      eventTargetDispatchEvent.call(this, trustedEvent(new Event("readystatechange")));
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
    const links = this._links;
    const rootLink = links.firstElementChild(this.#documentNodeId);
    const root = rootLink === undefined ? native.firstElementChild(this.#documentNodeId) : rootLink;
    this.#documentElementId = root ?? NO_NODE;
    this.#headId = NO_NODE;
    this.#bodyId = NO_NODE;
    // HTML's head and body are children of an html element in the HTML namespace, in any
    // document (an XHTML one too), and themselves in the HTML namespace: an SVG <body>
    // doesn't count.
    if (root == null || !this.#isHTMLElementNamed(root, "html")) {
      return;
    }
    const firstLink = links.firstElementChild(root);
    for (
      let child = firstLink === undefined ? native.firstElementChild(root) : firstLink;
      child != null;
    ) {
      if (this.#headId === NO_NODE && this.#isHTMLElementNamed(child, "head")) {
        this.#headId = child;
      } else if (
        this.#bodyId === NO_NODE &&
        (this.#isHTMLElementNamed(child, "body") || this.#isHTMLElementNamed(child, "frameset"))
      ) {
        this.#bodyId = child;
      }
      if (this.#headId !== NO_NODE && this.#bodyId !== NO_NODE) {
        return;
      }
      const nextLink = links.nextElementSibling(child);
      child = nextLink === undefined ? native.nextElementSibling(child) : nextLink;
    }
  }

  /** Whether `id` is an HTML-namespace element with this local name. */
  #isHTMLElementNamed(id: NodeId, localName: string): boolean {
    const existing = this.#wrapperFor(id);
    if (existing instanceof Element) {
      return existing.localName === localName && existing.namespaceURI === HTML_NAMESPACE;
    }
    const nodeName = this._native.nodeName(id);
    // The node name is the local name, uppercased in an HTML document, when there is no prefix.
    if (nodeName.length !== localName.length && !nodeName.includes(":")) {
      return false;
    }
    return (
      this._localNameFor(id, nodeName) === localName && this._namespaceFor(id) === HTML_NAMESPACE
    );
  }

  get children(): HTMLCollection<Element> {
    this.#children ??= liveElementChildren(
      this,
      () =>
        this._links.elementChildIds(this[NODE_ID]) ?? this._native.elementChildren(this[NODE_ID])
    );
    return this.#children;
  }

  get childElementCount(): number {
    return (
      this._links.childElementCount(this[NODE_ID]) ?? this._native.childElementCount(this[NODE_ID])
    );
  }

  get firstElementChild(): Element | null {
    const id = this._links.firstElementChild(this[NODE_ID]);
    if (id === undefined) {
      const nativeId = this._native.firstElementChild(this[NODE_ID]);
      return nativeId == null ? null : (this._wrap(nativeId) as Element);
    }
    return id === null ? null : (this._wrap(id) as Element);
  }

  get lastElementChild(): Element | null {
    const id = this._links.lastElementChild(this[NODE_ID]);
    if (id === undefined) {
      const nativeId = this._native.lastElementChild(this[NODE_ID]);
      return nativeId == null ? null : (this._wrap(nativeId) as Element);
    }
    return id === null ? null : (this._wrap(id) as Element);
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

  /** HTML's body setter: replaces the body element, or appends one to the html element. */
  set body(value: HTMLElement | null) {
    if (
      !(value instanceof HTMLElement) ||
      (value.localName !== "body" && value.localName !== "frameset")
    ) {
      throw new DOMException(
        `Failed to set the 'body' property on 'Document': The new body element is of type '${value instanceof Element ? value.tagName : "null"}'. It must be either a 'BODY' or 'FRAMESET' element.`,
        "HierarchyRequestError"
      );
    }
    const body = this.body;
    if (value === body) {
      return;
    }
    if (body !== null) {
      body.parentNode!.replaceChild(value, body);
      return;
    }
    const root = this.documentElement;
    if (root === null) {
      throw new DOMException(
        "Failed to set the 'body' property on 'Document': No document element exists.",
        "HierarchyRequestError"
      );
    }
    root.appendChild(value);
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

  /** The URL of a document whose URL isn't its window's (about:blank for a created one). */
  declare _urlOverride: string | null;

  get URL(): string {
    return this._urlOverride ?? locationHref(this._associatedWindow.location);
  }

  get documentURI(): string {
    return this.URL;
  }

  get domain(): string {
    const host = this.#urlHost();
    // native-dom keeps the document when the URL changes, so a relaxed domain lasts only
    // while it is still a suffix of the URL's host.
    const domain = this.#domain;
    if (domain !== null && host.endsWith(`.${domain}`)) return domain;
    this.#domain = null;
    return host;
  }

  /**
   * The host of the document's origin. An about:blank, about:srcdoc or blob: frame that has
   * its parent's origin has the parent document's domain, relaxed or not.
   */
  #urlHost(): string {
    const url = this.URL;
    if (inheritsCreatorOrigin(url) && this._urlOverride === null && this.defaultView !== null) {
      const window = this._associatedWindow;
      const owner = window._inheritsOrigin ? window._frameOwner : null;
      return owner === null ? "" : owner.ownerDocument!.domain;
    }
    try {
      return new globalThis.URL(url).hostname;
    } catch {
      return "";
    }
  }

  /** Drops the domain document.domain's setter relaxed to, for the next file (window-reset.ts). */
  _resetDomain(): void {
    this.#domain = null;
  }

  /**
   * Relaxes the document's domain to a suffix of it, with Chromium 158's checks and messages
   * (Document::setDomain). The getter then returns the new domain, as in Chromium. Without a
   * public suffix list, only a single-label domain counts as a top-level domain.
   */
  set domain(value: string) {
    const context = "Failed to set the 'domain' property on 'Document'";
    const fail = (message: string): never => {
      throw new DOMException(`${context}: ${message}`, "SecurityError");
    };
    if (this.defaultView === null || this._withoutBrowsingContext) {
      fail("A browsing context is required to set a domain.");
    }
    const current = this.domain;
    if (current === "") {
      fail(`Assignment is forbidden for the '${this.URL.split(":", 1)[0]}' scheme.`);
    }
    const raw = String(value);
    if (raw === "") fail("'' is an empty domain.");
    let domain = raw;
    if (!/[/?#\\:@]/.test(raw)) {
      try {
        domain = new globalThis.URL(`http://${raw}/`).hostname;
      } catch {
        // Not a host: no suffix of the current domain either.
      }
    }
    if (domain !== current) {
      if (!current.endsWith(`.${domain}`) || /^[\d.]+$|^\[/.test(current)) {
        fail(`'${domain}' is not a suffix of '${current}'.`);
      }
      if (!domain.includes(".")) fail(`'${domain}' is a top-level domain.`);
    }
    this.#domain = domain === this.#urlHost() ? null : domain;
  }

  // An own accessor from documentLocationDescriptor.
  declare readonly location: Location | null;
  declare onpointerlockchange: ((event: Event) => unknown) | null;
  declare onpointerlockerror: ((event: Event) => unknown) | null;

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
    const base = this.querySelector("base[href]");
    const href = base ? getAttributeOf(base, "href") : undefined;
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
    const meta = this.head?.querySelector("meta[charset]");
    const label = meta ? getAttributeOf(meta, "charset") : undefined;
    // The Encoding Standard's labels for UTF-8 all name "UTF-8".
    return label == null ||
      /^\s*(utf-?8|unicode-1-1-utf-8|unicode11utf8|unicode20utf8|x-unicode20utf8)\s*$/i.test(label)
      ? "UTF-8"
      : label;
  }

  get charset(): string {
    return this.characterSet;
  }

  /** "on" makes every element of the document editable (`:read-write`, isContentEditable). */
  get designMode(): "on" | "off" {
    return designModeDocuments.has(this) ? "on" : "off";
  }

  set designMode(value: string) {
    const mode = String(value).toLowerCase();
    if (mode !== "on" && mode !== "off") {
      return;
    }
    if ((mode === "on") === designModeDocuments.has(this)) {
      return;
    }
    if (mode === "on") {
      designModeDocuments.add(this);
    } else {
      designModeDocuments.delete(this);
    }
    this._native.setDesignMode(mode === "on");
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

  /**
   * The document's last modification, which a document without a Last-Modified header takes
   * as now: "MM/DD/YYYY hh:mm:ss" in local time.
   */
  get lastModified(): string {
    const now = new Date();
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${pad(now.getMonth() + 1)}/${pad(now.getDate())}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  }

  /** The document's FontFaceSet: with no font loading here, always loaded. */
  get fonts(): FontFaceSet {
    return fontsOf(this);
  }

  /** No element is ever shown full screen or picture-in-picture here. */
  get fullscreenElement(): Element | null {
    return null;
  }

  exitFullscreen(): Promise<void> {
    return Promise.reject(
      new TypeError("Failed to execute 'exitFullscreen' on 'Document': Not in fullscreen mode")
    );
  }

  get pictureInPictureElement(): Element | null {
    return null;
  }

  /** The root svg element of an SVG document, else null. */
  get rootElement(): Element | null {
    const root = this.documentElement;
    return root !== null && root.namespaceURI === SVG_NAMESPACE && root.localName === "svg"
      ? root
      : null;
  }

  get xmlEncoding(): string | null {
    return null;
  }

  get xmlVersion(): string | null {
    return this.#contentType === "text/html" ? null : "1.0";
  }

  get xmlStandalone(): boolean {
    return false;
  }

  get wasDiscarded(): boolean {
    return false;
  }

  get prerendering(): boolean {
    return false;
  }

  hasStorageAccess(): Promise<boolean> {
    return Promise.resolve(true);
  }

  // Legacy no-ops HTML keeps.
  captureEvents(): void {}

  releaseEvents(): void {}

  clear(): void {}

  get readyState(): string {
    return this.#readyState;
  }

  get visibilityState(): string {
    // A document without a browsing context is never shown.
    return this._withoutBrowsingContext ? "hidden" : "visible";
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
    // A document without a browsing context (createHTMLDocument(), DOMParser) is
    // cookie-averse: it reads and writes no cookies.
    if (this.defaultView === null || this.#cookies.size === 0) {
      return "";
    }
    const now = Date.now();
    const pairs: string[] = [];
    for (const [key, cookie] of this.#cookies) {
      if (cookie.expiresAt <= now) {
        this.#cookies.delete(key);
      } else {
        pairs.push(cookie.hasValue ? `${cookie.name}=${cookie.value}` : cookie.name);
      }
    }
    return pairs.join("; ");
  }

  set cookie(value: string) {
    if (this.defaultView === null) {
      return;
    }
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

  /** A live list: one object per document, which reads the sheets on each access. */
  get styleSheets(): StyleSheetList {
    return (this.#styleSheetList ??= createStyleSheetList(() => this._ownedStyleSheets()));
  }

  /** Internal: `styleSheets`, which rendering reads without the page-visible getter. */
  _ownedStyleSheets(): readonly CSSStyleSheet[] {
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

  /**
   * Internal: `text` (a style element's or style sheet's text, an inline style) now
   * applies to this document; once some text mentions transitions or animations, style
   * changes may start them (noteStyleMutation).
   */
  _noteAnimationText(text: string): void {
    if (!this._mayAnimate && (text.includes("transition") || text.includes("animation"))) {
      noteMayAnimate(this);
    }
  }

  // The document's collections are live and the same object on every read; their ids come
  // from the version-tagged selector cache, so a read after no change costs no native call.
  get links(): HTMLCollection<Element> {
    return this.#selectorCollection("a[href],area[href]", false);
  }

  /** The a elements with a name attribute. */
  get anchors(): HTMLCollection<Element> {
    return this.#selectorCollection("a[name]", false);
  }

  get embeds(): HTMLCollection<Element> {
    return this.#selectorCollection("embed", true);
  }

  /** The same collection as embeds, as in HTML. */
  get plugins(): HTMLCollection<Element> {
    return this.embeds;
  }

  /** Always empty: no element is an applet any more. */
  get applets(): HTMLCollection<Element> {
    return this.#selectorCollection(":not(*)", true);
  }

  get forms(): HTMLCollection<HTMLFormElement> {
    return this.#selectorCollection("form", true);
  }

  get images(): HTMLCollection<HTMLImageElement> {
    return this.#selectorCollection("img", true);
  }

  get scripts(): HTMLCollection<HTMLScriptElement> {
    return this.#selectorCollection("script", true);
  }

  /** The live list of the elements `selector` matches; `treeOnly` when no attribute counts. */
  #selectorCollection<T extends Element>(selector: string, treeOnly: boolean): HTMLCollection<T> {
    return cachedCollection(
      this,
      selector,
      () =>
        new HTMLCollection<T>(
          this,
          () => this._querySelectorAll(this.#documentNodeId, selector),
          undefined,
          { treeOnly }
        )
    );
  }

  hasFocus(): boolean {
    // A document without a browsing context, such as createHTMLDocument()'s, has no focus.
    return (
      this.defaultView !== null &&
      !unfocusedDocuments.has(this) &&
      this.documentElement?.isConnected === true
    );
  }

  // HTML's document.title: the SVG root's title child in an SVG document, else the first
  // HTML title element in the document, wherever it is.
  get title(): string {
    const title = this.#titleElement();
    if (title === null) {
      return "";
    }
    // The child text content, ASCII whitespace stripped and collapsed.
    return titleTextContent(title)
      .replace(/[\t\n\f\r ]+/g, " ")
      .replace(/^ | $/g, "");
  }

  set title(value: string) {
    const text = String(value);
    const root = this.documentElement;
    if (root !== null && root.namespaceURI === SVG_NAMESPACE && root.localName === "svg") {
      let title = this.#titleElement();
      if (title === null) {
        title = this.createElementNS(SVG_NAMESPACE, "title");
        root.insertBefore(title, root.firstChild);
      }
      title.textContent = text;
      return;
    }
    if (root === null || root.namespaceURI !== HTML_NAMESPACE) {
      return;
    }
    let title = this.#titleElement();
    if (title === null) {
      const head = this.head;
      if (head === null) {
        return;
      }
      title = this._createElementNSUnchecked(HTML_NAMESPACE, null, "title");
      head._appendChild(title);
    }
    title.textContent = text;
  }

  #titleElement(): Element | null {
    const root = this.documentElement;
    if (root === null) {
      return null;
    }
    if (root.namespaceURI === SVG_NAMESPACE && root.localName === "svg") {
      for (let child = root.firstElementChild; child !== null; child = child.nextElementSibling) {
        if (child.localName === "title" && child.namespaceURI === SVG_NAMESPACE) {
          return child;
        }
      }
      return null;
    }
    for (const id of this._elementsByQualifiedNameIds(this.#documentNodeId, "title")) {
      if (this._namespaceFor(id) === HTML_NAMESPACE) {
        return this._wrap(id) as Element;
      }
    }
    return null;
  }

  get ownerDocument(): null {
    return null;
  }

  #shadowRootCount = 0;
  #slotChangesQueued = false;
  readonly #takeSlotChanges = (): (() => void) | null => {
    this.#slotChangesQueued = false;
    return takeSlotChanges(this);
  };

  /** @internal Records that a shadow root was created in this document. */
  _noteShadowRoot(): void {
    this.#shadowRootCount++;
    // The parser's declarative shadow roots signal their slots without a later mutation.
    this._queueSlotChanges();
  }

  /**
   * @internal Queues the mutation observer microtask that takes this document's signal
   * slots, which the store fills as the tree changes (docs/design/shadow-dom.md).
   */
  _queueSlotChanges(): void {
    if (!this.#slotChangesQueued) {
      this.#slotChangesQueued = true;
      queueSlotChangeSteps(this.#takeSlotChanges);
    }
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

  get pointerLockElement(): Element | null {
    const element = this._pointerLockElementRaw();
    return element === null ? null : documentActiveElement(element);
  }

  exitPointerLock(): void {
    exitPointerLock(this);
  }

  get currentScript(): HTMLScriptElement | null {
    return this.#currentScript;
  }

  get scrollingElement(): Element {
    return this.documentElement;
  }

  querySelector(selector: string): Element | null {
    if (arguments.length === 0) {
      requireArguments(0, 1, "querySelector", "Document");
    }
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
    if (arguments.length === 0) {
      requireArguments(0, 1, "querySelectorAll", "Document");
    }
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

  createElement(localName: string, options?: ElementCreationOptions): HTMLElement {
    if (runtimeStats.enabled) {
      recordOperation("createElement");
    }
    localName = String(localName);
    // XML delegates conversion of the options to the namespace-aware path.
    if (
      this.#contentType !== "text/html" &&
      !localName.includes(":") &&
      isValidElementLocalName(localName)
    ) {
      return this.createElementNS(
        this.#contentType === "application/xhtml+xml" ? HTML_NAMESPACE : null,
        localName,
        options
      ) as HTMLElement;
    }
    const requested = options?.customElementRegistry;
    const is = creationIsValue(options, requested);
    // The common case: a tag name seen before, which is valid and already lowercase.
    if (this.#contentType === "text/html") {
      const nodeName = htmlNodeNames.get(localName);
      if (nodeName !== undefined) {
        return this.#createHTMLElement(localName, nodeName, requested, is, true);
      }
    }
    if (!isValidElementLocalName(localName)) {
      throw new DOMException(
        `Failed to execute 'createElement' on 'Document': The tag name provided ('${localName}') is not a valid name.`,
        "InvalidCharacterError"
      );
    }
    const normalizedName = asciiLowercase(localName);
    const nodeName = asciiUppercase(normalizedName);
    // Only an ASCII name is its node name in lowercase, which lets the element keep its
    // names on the wrapper (see #createHTMLElement); the cache holds only those.
    const ascii = isAsciiString(normalizedName);
    if (
      normalizedName === localName &&
      ascii &&
      htmlNodeNames.size < 512 &&
      normalizedName !== "xmlns" &&
      !normalizedName.includes(":")
    ) {
      htmlNodeNames.set(normalizedName, nodeName);
    }
    return this.#createHTMLElement(normalizedName, nodeName, requested, is, ascii);
  }

  /**
   * `namesOnWrapper`: the local name is the node name in lowercase, so the element can
   * keep its namespace and local name on the wrapper instead of in this document's maps,
   * which would otherwise gain two long-lived entries per created element.
   */
  #createHTMLElement(
    normalizedName: string,
    nodeName: string,
    requested: CustomElementRegistry | null | undefined,
    is: string | undefined,
    namesOnWrapper: boolean
  ): HTMLElement {
    const registry = this.#creationRegistry(requested, is);
    const id = this._native.createElement(normalizedName);
    const hyphenated = normalizedName.includes("-");
    const definition =
      hyphenated || is !== undefined
        ? this.#customElementDefinitionForCreation(normalizedName, is, registry)
        : undefined;
    if (definition || !namesOnWrapper) {
      // A custom element's constructor can read its names before it has a wrapper.
      this.#namespaces.set(id, HTML_NAMESPACE);
      this.#localNames.set(id, normalizedName);
    }
    if (definition) {
      const element = storeElementIsValue(
        this.#constructCreatedCustomElement(id, nodeName, definition),
        is
      ) as HTMLElement;
      markCustomElementCandidateSubtree(element);
      return element;
    }
    const wrapper = this._wrapCreatedHTMLElement(id, nodeName);
    wrapper[RECORDED_NAMESPACE] = HTML_NAMESPACE;
    if (namesOnWrapper && this.contentType === "text/html") {
      wrapper._initHtmlNames(normalizedName, nodeName, this._serial);
    }
    const element = storeElementIsValue(wrapper, is) as HTMLElement;
    if (registry !== undefined) {
      setRegistryOverride(element, registry);
    }
    if (hyphenated || is?.includes("-")) {
      markCustomElementCandidateSubtree(element);
    }
    return element;
  }

  createElementNS(
    namespaceURI: string | null,
    qualifiedName: string,
    options?: ElementCreationOptions
  ): Element {
    const namespace =
      namespaceURI === null || namespaceURI === undefined ? null : String(namespaceURI);
    const name = String(qualifiedName);
    const requested = options?.customElementRegistry;
    const is = creationIsValue(options, requested);
    // Cached names are valid in HTML with or without namespace processing.
    // Still read the creation options on every call, including a parent's registry.
    if (namespace === HTML_NAMESPACE && this.#contentType === "text/html") {
      const nodeName = htmlNodeNames.get(name);
      if (nodeName !== undefined) {
        if (runtimeStats.enabled) recordOperation("createElementNS");
        return this.#createHTMLElement(name, nodeName, requested, is, true);
      }
    }
    const validated = validateAndExtractElementName(namespace, name, "createElementNS");
    return this._createElementNSUnchecked(
      validated.namespace,
      validated.prefix,
      validated.localName,
      requested,
      is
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
    requested?: CustomElementRegistry | null,
    is?: string
  ): Element {
    if (runtimeStats.enabled) {
      recordOperation("createElementNS");
    }
    const name = elementPrefix === null ? elementLocalName : `${elementPrefix}:${elementLocalName}`;
    const nodeName = namespaceURI === HTML_NAMESPACE ? asciiUppercase(name) : name;
    if (
      namespaceURI === HTML_NAMESPACE &&
      elementPrefix === null &&
      this.#contentType === "text/html" &&
      LOWERCASE_ASCII_NAME.test(elementLocalName)
    ) {
      // Unchecked callers can supply parser-created names. Only cache names
      // that the public namespace and local-name checks would also accept.
      if (htmlNodeNames.size < 512 && name !== "xmlns" && isValidElementLocalName(name)) {
        htmlNodeNames.set(name, nodeName);
      }
      return this.#createHTMLElement(elementLocalName, nodeName, requested, is, true);
    }
    const registry = this.#creationRegistry(requested, is);
    const id = this._native.createElementNS(name, namespaceURI || null);
    // The qualified name keeps the prefix; the local name is the part after it.
    const prefix = elementPrefix;
    const localName = elementLocalName;
    if (
      (namespaceURI === SVG_NAMESPACE || namespaceURI === MATHML_NAMESPACE) &&
      prefix === null &&
      LOWERCASE_ASCII_NAME.test(localName) &&
      !(namespaceURI === SVG_NAMESPACE && SVG_ADJUSTED_TAG_NAMES.has(localName))
    ) {
      // An SVG or MathML element whose local name is its node name in lowercase keeps its
      // namespace on the wrapper, as #createHTMLElement does, not in this document's maps.
      // An SVG name the parser camel-cases (clippath) is recorded below instead: the store
      // can't tell it from a parsed <clipPath>, and Chromium makes it a plain SVGElement.
      const element = this.#createElementWrapper(id, nodeName, namespaceURI) as Element;
      if (registry !== undefined) setRegistryOverride(element, registry);
      element[RECORDED_NAMESPACE] = namespaceURI;
      this.#remember(id, element);
      if (runtimeStats.enabled) {
        recordWrapperCreated(nodeName);
      }
      if (name.includes("-") || is?.includes("-")) {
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
      const definition = this.#customElementDefinitionForCreation(localName, is, registry);
      if (definition) {
        const element = storeElementIsValue(
          this.#constructCreatedCustomElement(id, nodeName, definition),
          is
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
        if (registry !== undefined) setRegistryOverride(element, registry);
        storeElementIsValue(element, is);
        if (name.includes("-") || is?.includes("-")) {
          markCustomElementCandidateSubtree(element);
        }
        return element;
      }
    }
    const element = (
      registry !== undefined && namespaceURI === HTML_NAMESPACE
        ? wrapWithoutConstruction(this, id)
        : this._wrap(id, nodeName)
    ) as Element;
    if (registry !== undefined) setRegistryOverride(element, registry);
    if (namespaceURI === HTML_NAMESPACE) {
      storeElementIsValue(element, is);
    }
    if (name.includes("-") || is?.includes("-")) {
      markCustomElementCandidateSubtree(element);
    }
    return element;
  }

  createTextNode(value?: unknown): Text {
    if (arguments.length === 0) {
      requireArguments(0, 1, "createTextNode", "Document");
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
      requireArguments(0, 1, "createComment", "Document");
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
    if (arguments.length === 0) {
      requireArguments(0, 1, "createCDATASection", "Document");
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
      requireArguments(arguments.length, 2, "createProcessingInstruction", "Document");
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
    const id = this._native.createProcessingInstruction(normalizedTarget, normalizedData);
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
      requireArguments(0, 1, "createEvent", "Document");
    }
    // Chromium's table (checked in Chromium 158): the DOM standard's legacy interface names
    // plus KeyboardEvents, TransitionEvent, DeviceMotionEvent and DeviceOrientationEvent.
    // Chromium accepts TouchEvent only while it exposes the ontouch* handlers; desktop Chromium
    // exposes neither (see globalEventHandlers in events/event.ts), so this runtime rejects it.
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

  getSelection(): Selection | null {
    // A document without a browsing context has no selection.
    return this._withoutBrowsingContext ? null : this._associatedWindow.getSelection();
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

  /**
   * A new HTML document parsed from `html` with declarative shadow roots attached and no
   * scripting, as Chromium's `Document.parseHTMLUnsafe()`. Like DOMParser's, it has no
   * browsing context.
   */
  static parseHTMLUnsafe(html: string): Document {
    if (arguments.length === 0) {
      requireArguments(0, 1, "parseHTMLUnsafe", "Document");
    }
    return parseHTMLUnsafeDocument(String(html), activeDocument());
  }

  importNode<T extends Node>(
    node: T,
    subtree: boolean | { selfOnly?: boolean; customElementRegistry?: CustomElementRegistry } = false
  ): T {
    const options = typeof subtree === "object" && subtree !== null ? subtree : undefined;
    const deep = options ? !options.selfOnly : Boolean(subtree);
    const registry = options?.customElementRegistry;
    if (registry === null) throw new TypeError("importNode requires a non-null registry.");
    if (registry !== undefined) validateRegistry(this, registry);
    if (node instanceof Attr) {
      // An Attr is cloned with its namespace, prefix and value, as the DOM standard has it.
      return new Attr(node.name, node.namespaceURI, node.value, this) as unknown as T;
    }
    if (node instanceof Document || node instanceof ShadowRoot) {
      throw new DOMException(
        `Failed to execute 'importNode' on 'Document': The node provided is a ${node instanceof Document ? "document" : "shadow root"}, which may not be imported.`,
        "NotSupportedError"
      );
    }
    // The DOM Standard's clone into this document: one native copy, from another
    // document's store too, with the copy's upgrade reactions.
    return node._cloneInto(this, deep, false, registry) as T;
  }

  adoptNode<T extends Node>(node: T): T {
    if (customElementsDefined()) {
      return withCustomElementReactions(() => this.#adoptNode(node));
    }
    return this.#adoptNode(node);
  }

  #adoptNode<T extends Node>(node: T): T {
    if (node instanceof Document) {
      throw new DOMException("Document nodes cannot be adopted.", "NotSupportedError");
    }
    if (node instanceof Attr) {
      return adoptAttr(this, node) as unknown as T;
    }
    if (node.ownerDocument === this) {
      node.parentNode?._removeChild(node);
      return node;
    }

    return adoptNodeIntoDocument(this, node);
  }

  // getElementsBy*() return one live list per name, as Chromium caches them per node.
  getElementsByTagName(qualifiedName: string): HTMLCollection<Element> {
    const name = String(qualifiedName);
    return weaklyCachedCollection(this, `t\u0000${name}`, () =>
      this._elementsByQualifiedName(this.#documentNodeId, name)
    );
  }

  getElementsByTagNameNS(namespace: string | null, localName: string): HTMLCollection<Element> {
    const name = String(localName);
    const namespaceKey = namespace === null || namespace === undefined ? "" : String(namespace);
    return weaklyCachedCollection(this, `n\u0000${namespaceKey}\u0000${name}`, () =>
      this._elementsByNamespace(this.#documentNodeId, namespace, name)
    );
  }

  getElementsByClassName(classNames: string): HTMLCollection<Element> {
    const rootId = this.#documentNodeId;
    const names = String(classNames);
    // Live: the ids are read again once the document changes.
    return weaklyCachedCollection(
      this,
      `c\u0000${names}`,
      () => new HTMLCollection(this, () => this._elementsByClassName(rootId, names))
    );
  }

  getElementsByName(elementName: string): NativeNodeList<Element> {
    const rootId = this.#documentNodeId;
    const name = String(elementName);
    // Live: the HTML elements whose name attribute is `name`.
    return weaklyCachedCollection(
      this,
      `m\u0000${name}`,
      () => new NativeNodeList(this, () => this._native.elementsByName(rootId, name))
    );
  }

  // The editing commands run as in Chromium: insertText, delete, forwardDelete,
  // insertParagraph, insertLineBreak and insertHTML in the focused text control or
  // editing host (input fires, beforeinput doesn't), the formatting, link, block, list
  // and indent commands in an editing host (editing/formatting.ts), undo and redo over
  // the user's edits (editing/editing.ts), selectAll, and copy and cut of the selection
  // (the clipboard events fire and the window's clipboard takes the content). The others
  // (paste, removeFormat, ...) run none and return false; queryCommandSupported() gives
  // Chromium's answers, so feature checks see the commands Chrome has and then take the
  // fallback that false leads to.
  execCommand(commandId: string, showUI?: boolean, value?: string): boolean {
    requireArguments(arguments.length, 1, "execCommand", "Document");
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
      case "insertparagraph":
        return userEdit(this, "insertParagraph", null, true) === true;
      case "insertlinebreak":
        return userEdit(this, "insertLineBreak", null, true) === true;
      case "inserthtml":
        return (
          userEdit(this, "insertHTML", value === undefined ? "" : String(value), true) === true
        );
      case "copy":
      case "cut": {
        const command = String(commandId).toLowerCase() as "copy" | "cut";
        // The document's own window (in browser mode `defaultView` is the page's global,
        // not the Window that holds the hook), whose user-input hook runs the clipboard
        // events synchronously.
        const view = this._associatedWindow as unknown as Record<
          symbol,
          ((input: object) => unknown) | undefined
        >;
        const hook = view?.[USER_INPUT_SYMBOL];
        if (typeof hook !== "function" || !canCopy(this, command === "cut")) {
          return false;
        }
        void hook.call(view, { type: "clipboard", command });
        return true;
      }
      case "bold":
      case "italic":
      case "underline":
      case "strikethrough":
      case "createlink":
      case "unlink":
      case "formatblock":
      case "insertorderedlist":
      case "insertunorderedlist":
      case "indent":
      case "outdent":
        return formatCommand(this, String(commandId).toLowerCase(), value);
      case "stylewithcss":
        setStyleWithCss(this, value);
        return true;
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
    requireArguments(arguments.length, 1, "queryCommandEnabled", "Document");
    switch (String(commandId).toLowerCase()) {
      case "inserttext":
      case "delete":
      case "forwarddelete":
      case "insertparagraph":
      case "insertlinebreak":
      case "inserthtml":
        return canEdit(this);
      case "copy":
        return canCopy(this, false);
      case "cut":
        return canCopy(this, true);
      case "bold":
      case "italic":
      case "underline":
      case "strikethrough":
      case "createlink":
      case "unlink":
      case "formatblock":
      case "insertorderedlist":
      case "insertunorderedlist":
      case "indent":
      case "outdent":
        return canFormat(this, String(commandId).toLowerCase());
      case "stylewithcss":
        return true;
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
    requireArguments(arguments.length, 1, "queryCommandIndeterm", "Document");
    void commandId;
    return false;
  }

  queryCommandState(commandId: string): boolean {
    requireArguments(arguments.length, 1, "queryCommandState", "Document");
    const command = String(commandId).toLowerCase();
    if (command === "stylewithcss") {
      return usesCss(this);
    }
    return STATE_COMMANDS.has(command) && formatState(this, command);
  }

  queryCommandSupported(commandId: string): boolean {
    requireArguments(arguments.length, 1, "queryCommandSupported", "Document");
    return chromiumEditingCommands.has(String(commandId).toLowerCase());
  }

  // Chromium gives a state command's state as "true" or "false", and formatBlock's element.
  queryCommandValue(commandId: string): string {
    requireArguments(arguments.length, 1, "queryCommandValue", "Document");
    const command = String(commandId).toLowerCase();
    if (command === "formatblock") {
      return formatBlockOf(this);
    }
    return STATE_COMMANDS.has(command) ? String(formatState(this, command)) : "";
  }

  elementFromPoint(x: number, y: number): Element | null {
    return hitElements(this, this, x, y, false)[0] ?? null;
  }

  elementsFromPoint(x: number, y: number): Element[] {
    return hitElements(this, this, x, y, true);
  }

  caretPositionFromPoint(
    x: number,
    y: number,
    options?: { shadowRoots?: ShadowRoot[] }
  ): CaretPosition | null {
    if (arguments.length < 2) {
      requireArguments(arguments.length, 2, "caretPositionFromPoint", "Document");
    }
    [x, y] = [Number(x), Number(y)];
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new TypeError(
        "Failed to execute 'caretPositionFromPoint' on 'Document': The provided double value is non-finite."
      );
    }
    const found = this.#caretFromPoint(x, y, options?.shadowRoots ?? []);
    if (!found) {
      return null;
    }
    const { node, offset, hit } = found;
    // Over a text control: the offset in its value (Chromium 158).
    if (hit && isTextControl(hit)) {
      const multiline = hit.localName === "textarea";
      const at = controlOffsetAt(hit, shownControlText(hit), x, y, multiline);
      if (at !== undefined) {
        return new CaretPosition(ILLEGAL_CONSTRUCTOR_SYMBOL, hit, at);
      }
    }
    return new CaretPosition(ILLEGAL_CONSTRUCTOR_SYMBOL, node, offset);
  }

  // Chromium's legacy API: `long` coordinates, 0 when missing; positions in shadow trees and
  // text controls are before their hosts.
  caretRangeFromPoint(x?: number, y?: number): Range | null {
    const found = this.#caretFromPoint(Number(x) | 0, Number(y) | 0, []);
    if (!found) {
      return null;
    }
    let { node, offset } = found;
    const { hit } = found;
    if (hit && isTextControl(hit) && hit.parentNode) {
      [node, offset] = [
        hit.parentNode,
        Array.prototype.indexOf.call(hit.parentNode.childNodes, hit)
      ];
    }
    const range = new Range(this);
    range.setStart(node, offset);
    return range;
  }

  // The caret position under a client point, moved out of shadow trees other than
  // `shadowRoots` to before their hosts, with the element hit (retargeted the same way).
  #caretFromPoint(
    x: number,
    y: number,
    shadowRoots: readonly ShadowRoot[]
  ): { node: Node; offset: number; hit: Element | null } | null {
    const found = caretFromPoint(this, x, y, designModeDocuments.has(this));
    if (!found) {
      return null;
    }
    let [node, offset] = adjustForEditingBoundary(
      this._wrap(found.node as NodeId) as Node,
      found.offset
    );
    let hit = found.hit ? (this._wrap(found.hit as NodeId) as Element) : null;
    for (let root = node.getRootNode(); root instanceof ShadowRoot; root = node.getRootNode()) {
      if (shadowRoots.includes(root)) {
        break;
      }
      const host = root.host;
      const parent = host.parentNode;
      if (!parent) {
        return null;
      }
      [node, offset] = [parent, Array.prototype.indexOf.call(parent.childNodes, host)];
    }
    for (
      let root = hit?.getRootNode();
      hit && root instanceof ShadowRoot;
      root = hit.getRootNode()
    ) {
      if (shadowRoots.includes(root)) {
        break;
      }
      hit = root.host;
    }
    return { node, offset, hit };
  }

  open(): Document {
    this.#openForWriting();
    this.#hasWritten = false;
    return this;
  }

  close(): void {
    // An opened document nothing was written to gets the empty document's elements once its
    // parser ends, as in Chromium.
    if (this.#openedForWriting && !this.#hasWritten) {
      this._replaceWithHtml("");
    }
    this.#openedForWriting = false;
  }

  write(...markup: string[]): void {
    const html = markup.map((part) => String(part)).join("");
    if (!this.#hasWritten) {
      // The first write opens the document, unless open() did.
      if (!this.#openedForWriting) {
        this.#openForWriting();
      }
      // Set first: the parsed elements' insertion steps can run script that writes again.
      this.#hasWritten = true;
      this._replaceWithHtml(html);
      return;
    }

    this.body._appendChild(fragmentFromHtml(this, html));
  }

  writeln(...markup: string[]): void {
    this.write(...markup, "\n");
  }

  /**
   * The start of `document.open()`: erases the event listeners and handlers of the document,
   * its connected nodes and its window, then removes its children, as script removing them
   * would (mutation records, ranges). The removed nodes keep their wrappers and ids.
   */
  #openForWriting(): void {
    // document.open() ends the initial about:blank state (HTML, "document open steps").
    this.#initialAboutBlank = false;
    const destroy = Symbol.for("destroy");
    type Erasable = { [destroy]?: () => void };
    for (const chunk of this.#wrappers) {
      if (chunk === undefined) {
        continue;
      }
      for (let i = 0; i < chunk.length; i++) {
        const node = chunk[i];
        // Connected nodes' wrappers are always held strongly.
        if (node !== undefined && node.isConnected) {
          (node as unknown as Erasable)[destroy]?.();
        }
      }
    }
    this.#wideWrappers?.forEach((node) => {
      if (node.isConnected) {
        (node as unknown as Erasable)[destroy]?.();
      }
    });
    (this as unknown as Erasable)[destroy]?.();
    const window = this.defaultView as unknown as Erasable | null;
    if (window !== null && window !== undefined) {
      window[destroy]?.();
    }
    this.replaceChildren();
    this.#openedForWriting = true;
    this.#readyState = "interactive";
  }

  cloneNode(deep = false): Document {
    // A shallow clone has no children, so it can be given its own document
    // element; a deep one copies every child, the doctype and comments too.
    // A clone has no browsing context; it shares this document's window rather than making one.
    const clone = new Document(this._associatedWindow, "", false, false);
    clone._urlOverride = this.URL;
    // A clone keeps its source's allow declarative shadow roots, which a document with
    // scripting has (the store allows them while scripting is on).
    if (this._native.isScriptingEnabled()) {
      clone._native.allowDeclarativeShadowRoots();
    }
    clone._replaceWithEmptyDocument(this.contentType);
    if (deep) {
      for (const child of this.childNodes) {
        clone._appendChild(clone.importNode(child, true));
      }
    }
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
  #focusVisibleRequested = false;
  #focusVisibleShown = true;

  _noteUserInput(input: UserFocusInput): void {
    if (input === "keyboard") {
      // Chromium decides focus appearance as it styles (Element::ShouldHaveFocusAppearance):
      // after a key press, the element a pointer press focused shows a focus ring too.
      // focus({ focusVisible: false }) keeps it hidden.
      if (
        !this.#keyboardSincePress &&
        this.#focusedByPointer &&
        !this.#focusVisibleRequested &&
        !this.#focusVisibleShown &&
        this.#activeElement !== null
      ) {
        this._setFocusVisible(true);
        // As a focus change: styles change (:focus-visible), the tree doesn't.
        this._bumpMutationVersion(true, false);
      }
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

  /** `requested`: focus({ focusVisible }) decided it, which a later key press doesn't change. */
  _setFocusVisible(visible: boolean, requested = false): void {
    this.#focusVisibleRequested = requested;
    this.#focusVisibleShown = visible;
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
    // Focus changes styles (:focus, :focus-within) but not the tree, so tree-keyed caches
    // (style sheet owners, rendered-ness, tag name lists, ranges) stay valid.
    this._bumpMutationVersion(true, false);
  }

  /**
   * Internal: mirrors the focus into the native store before styles are computed, as
   * selector queries do before matching.
   */
  _syncSelectorFocusForStyle(): void {
    this.#syncSelectorFocus(":focus");
  }

  /** Lists `element` and returns its slot, for `_unnoteDirtyStyleElement`. */
  _noteDirtyStyleElement(element: Element): number {
    const slot = this.#dirtyStyleCount++;
    (this.#dirtyStyleElements ??= [])[slot] = element;
    if (this.#dirtyStyleCount > 256) {
      this._flushDirtyStyles();
    }
    return slot;
  }

  _unnoteDirtyStyleElement(element: Element, slot: number): void {
    const dirty = this.#dirtyStyleElements;
    // The slot may have been flushed and reused since (or the element adopted from here).
    if (dirty === null || slot < 0 || slot >= this.#dirtyStyleCount || dirty[slot] !== element) {
      return;
    }
    dirty[slot] = undefined;
    // Only the last slot shrinks the list: a flush in progress has emptied the slots below
    // its index, and the list must not shrink past them while it runs.
    if (slot === this.#dirtyStyleCount - 1) {
      this.#dirtyStyleCount = slot;
    }
  }

  _hasDirtyStyles(): boolean {
    return this.#dirtyStyleCount !== 0;
  }

  _flushDirtyStyles(): void {
    const dirty = this.#dirtyStyleElements;
    if (dirty === null) {
      return;
    }
    // A flush can note more elements; they flush in this loop too.
    for (let i = 0; i < this.#dirtyStyleCount; i++) {
      const element = dirty[i];
      dirty[i] = undefined;
      element?._flushDirtyStyle();
    }
    this.#dirtyStyleCount = 0;
  }

  #syncSelectorState(selector: string, subject?: NodeId): void {
    const syncFlags = selectorSyncFlags(selector);
    if ((syncFlags & SELECTOR_SYNC_FLAG_STYLE) !== 0 && this.#dirtyStyleCount !== 0) {
      this._flushDirtyStyles();
    }
    // Each sync is for a pseudo-class; most selectors have none, and role queries
    // match every element against about a hundred selectors.
    if ((syncFlags & SELECTOR_SYNC_FLAG_PSEUDO) === 0) {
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
   * Before a style read: `:target` for stylesheets, which read it as an element state.
   * A URL with no fragment has no target, so most style reads stop at one string compare.
   */
  _syncSelectorTargetForStyle(): void {
    const location = (this.defaultView as Window | null)?.location;
    if (!location) {
      return;
    }
    const href = location.href;
    if (
      href === this.#selectorTargetHref &&
      (this.#selectorTargetVersion === this.#mutationVersion ||
        (this.#selectorTargetId === null && !href.includes("#")))
    ) {
      return;
    }
    this.#selectorTargetHref = href;
    this.#syncSelectorTarget(":target");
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
    let root = active.getRootNode();
    if (root === this) {
      // The usual case, focus outside shadow trees: no list to build when it is unchanged.
      const id = active._nativeId;
      if (this.#selectorFocusIds.length !== 1 || this.#selectorFocusIds[0] !== id) {
        const ids = [id];
        this._native.setSelectorFocus(ids);
        this.#selectorFocusIds = ids;
      }
      this.#selectorFocusVersion = this.#mutationVersion;
      return;
    }
    const ids = [active._nativeId];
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

  /** The element holding the pointer lock; removing it from the document exits the lock. */
  _pointerLockElementRaw(): Element | null {
    const element = this.#pointerLockElement;
    if (element !== null && (element.ownerDocument !== this || !element.isConnected)) {
      this.#pointerLockElement = null;
      queuePointerLockEvent(this, "pointerlockchange");
      return null;
    }
    return element;
  }

  _setPointerLockElement(element: Element | null): void {
    this.#pointerLockElement = element;
  }

  _setCurrentScript(script: HTMLScriptElement | null): void {
    this.#currentScript = script;
  }

  /**
   * Marks an iframe's initial about:blank document loaded. Chromium creates it
   * synchronously and complete, so script never sees it loading and no
   * readystatechange fires.
   */
  _completeInitialAboutBlank(): void {
    this.#readyState = "complete";
    this.#initialAboutBlank = true;
  }

  /** Whether this is an iframe's initial about:blank document (`_completeInitialAboutBlank`). */
  _isInitialAboutBlank(): boolean {
    return this.#initialAboutBlank;
  }

  /**
   * Ends the initial about:blank state when script navigates the window to another
   * document, which native-dom shows by changing this document's URL (Location).
   */
  _endInitialAboutBlank(): void {
    this.#initialAboutBlank = false;
  }

  /**
   * Wraps the shadow roots the parser attached from `<template shadowrootmode>` (declarative
   * shadow DOM): a whole-document parse attaches them natively, before any script runs.
   */
  _adoptDeclarativeShadowRoots(): void {
    const roots = this._native.takeDeclarativeShadowRoots();
    for (let index = 0; index < roots.length; index += 3) {
      const host = this._wrap(roots[index]) as Element;
      const flags = roots[index + 2];
      host._adoptDeclarativeShadowRoot(roots[index + 1], {
        mode: flags & 1 ? "closed" : "open",
        clonable: (flags & 2) !== 0,
        serializable: (flags & 4) !== 0,
        delegatesFocus: (flags & 8) !== 0,
        slotAssignment: flags & 16 ? "manual" : "named"
      });
    }
  }

  /**
   * Parses `html` as the whole document into this document's own store, as the parser
   * `document.open()` starts does: the document's old nodes stay in the store, detached, so
   * wrappers of them keep naming them, and the parsed nodes take other ids.
   */
  _replaceWithHtml(html: string): void {
    if (runtimeStats.enabled) {
      recordNativeCall("parseHtmlDocumentInto");
    }
    this._native.parseHtmlDocumentInto(html);
    this._adoptDeclarativeShadowRoots();
    this.#activeElement = null;
    this.#selectorFocusIds = [];
    this.#selectorTargetId = null;
    this.#selectorTargetVersion = -1;
    this.#documentElementId = this._native.documentElement();
    this.#headId = this._native.head();
    this.#bodyId = this._native.body();
    this.#cacheHtmlDocumentNamespaces();
    this.#tagNameCache.clear();
    this.#resetForNewTree();
    this.#resetWindowNamedProperties();
    if (noteParsedDetails(this, html)) {
      detailsCreated(this, [this._documentNodeId()], false);
    }
    this._runInsertionSteps(this._noteInsertedNodes(this._documentNodeId(), null, null));
  }

  /** Parses `xml` into this emptied document; false when it wasn't well-formed. */
  _replaceWithXml(xml: string, contentType = "application/xml"): boolean {
    this.#resetDocumentForReplacement(contentType);
    const wellFormed = parseXmlIntoDocument(this, xml);
    // The document element, head and body follow from the parsed tree (#refreshTreeRoots).
    this.#treeRootsVersion = -1;
    return wellFormed;
  }

  /**
   * Empties this document and fills it with a copy of `parsed`'s children, as parsing the
   * markup `parsed` came from would: DOMParser's repeat of an XML parse (document-io.ts).
   */
  _replaceWithXmlCopy(parsed: Document, contentType: string): void {
    this.#resetDocumentForReplacement(contentType);
    for (let child = parsed.firstChild; child !== null; child = child.nextSibling) {
      this._appendChild(child._cloneInto(this, true, false));
    }
    this.#treeRootsVersion = -1;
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
    }
    // Head and body follow from the new root (#refreshTreeRoots).
    this.#treeRootsVersion = -1;
  }

  /** The state both replacements reset: readiness, versions and the tree's query caches. */
  #resetForNewTree(): void {
    // A document without a browsing context has nothing to load.
    this.#readyState = this._withoutBrowsingContext ? "complete" : "interactive";
    this.#mutationVersion++;
    this.#styleVersion++;
    this.#treeVersion++;
    this.#eventPaths = null;
    this.#textContents = null;
    this.#queryAllCache.clear();
    this.#queryOneCache.clear();
    this.#classNameCache.clear();
    this.#matchesCache.clear();
    this.#closestCache.clear();
    this.#lastQueryAllRootId = null;
    this.#lastQueryOneRootId = null;
    this.#lastClassNameRootId = null;
    this.#lastClosestId = null;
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
    this.#resetForNewTree();
    this.#lastContainsAncestorId = null;
    this.#lastContainsNodeId = null;
    this.#lastCompareLeftId = null;
    this.#lastCompareRightId = null;
    this.#customElementRegistryVersion = -1;
    this.#hasCustomElementDefinitions = false;
    (this as unknown as { [NODE_ID]: NodeId })[NODE_ID] = this.#documentNodeId;
    this.#resetWindowNamedProperties();
  }

  _mutationVersion(): number {
    return this.#mutationVersion;
  }

  /** The event path cached for `node` at this mutation version, if any. */
  _cachedEventPath(node: Node): (EventTarget | null)[] | undefined {
    return this.#eventPathsVersion === this.#mutationVersion
      ? this.#eventPaths?.get(node)
      : undefined;
  }

  _cacheEventPath(node: Node, path: (EventTarget | null)[]): void {
    let paths = this.#eventPaths;
    if (
      paths === null ||
      this.#eventPathsVersion !== this.#mutationVersion ||
      this.#eventPathCount >= NODE_CACHE_ENTRIES
    ) {
      paths = this.#eventPaths = new WeakMap();
      this.#eventPathsVersion = this.#mutationVersion;
      this.#eventPathCount = 0;
    }
    paths.set(node, path);
    this.#eventPathCount++;
  }

  /** The `textContent` cached for `node` at this tree version, if any. */
  _cachedTextContent(node: Node): string | undefined {
    return this.#textContentsVersion === this.#treeVersion
      ? this.#textContents?.get(node)
      : undefined;
  }

  _cacheTextContent(node: Node, value: string): void {
    let values = this.#textContents;
    if (
      values === null ||
      this.#textContentsVersion !== this.#treeVersion ||
      this.#textContentCount >= NODE_CACHE_ENTRIES
    ) {
      values = this.#textContents = new WeakMap();
      this.#textContentsVersion = this.#treeVersion;
      this.#textContentCount = 0;
    }
    values.set(node, value);
    this.#textContentCount++;
  }

  /** Drops what the caches above keep for `node`, which is moving to another document. */
  #forgetCachedNode(node: Node): void {
    this.#eventPaths?.delete(node);
    this.#textContents?.delete(node);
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
    const status = this._links.mayHaveEventHandlers();
    if (status !== undefined) {
      return status;
    }
    if (this.#eventHandlerAttributesVersion !== this.#mutationVersion) {
      this.#mayHaveEventHandlerAttributes = this._native.mayHaveEventHandlerAttributes();
      this.#eventHandlerAttributesVersion = this.#mutationVersion;
    }
    return this.#mayHaveEventHandlerAttributes;
  }

  /** Whether any element in this document's native store may currently be checked. */
  _mayHaveCheckedElements(): boolean {
    return this._links.mayHaveChecked() ?? this._native.mayHaveCheckedElements();
  }

  /** Whether any element in this document's native store has a `disabled` attribute. */
  _mayHaveDisabledAttribute(): boolean {
    return this._links.mayHaveDisabled() ?? true;
  }

  /** Whether this document's native store contains any `<fieldset>` element. */
  _mayHaveFieldset(): boolean {
    return this._links.mayHaveFieldset() ?? true;
  }

  /** Whether this document's native store contains any `<form>` element. */
  _mayHaveForm(): boolean {
    return this._links.mayHaveForm() ?? true;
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
    const node = this.#wrappers[index >>> WRAPPER_CHUNK_SHIFT]?.[index & WRAPPER_CHUNK_MASK];
    if (node !== undefined && (node as unknown as { [NODE_ID]: NodeId })[NODE_ID] === id) {
      return node;
    }
    if (this.#weakCount !== 0) {
      const weak = this.#weakWrapperFor(id, index);
      if (weak !== undefined) {
        return weak;
      }
    }
    return this.#adoptedWrappers === null ? undefined : this.#adoptedWrappers.get(id)?.deref();
  }

  #strongWrapperAt(index: number): Node | undefined {
    return this.#wrappers[index >>> WRAPPER_CHUNK_SHIFT]?.[index & WRAPPER_CHUNK_MASK];
  }

  #setStrongWrapperAt(index: number, node: Node | undefined): void {
    const chunkIndex = index >>> WRAPPER_CHUNK_SHIFT;
    const wrappers = this.#wrappers;
    let chunk = wrappers[chunkIndex];
    if (chunk === undefined) {
      if (node === undefined) {
        return;
      }
      while (wrappers.length < chunkIndex) {
        wrappers.push(undefined);
      }
      chunk = new Array<Node | undefined>(WRAPPER_CHUNK_SIZE).fill(undefined);
      wrappers[chunkIndex] = chunk;
    }
    chunk[index & WRAPPER_CHUNK_MASK] = node;
  }

  #weakWrapperFor(id: NodeId, index: number): Node | undefined {
    const chunkIndex = index >>> WRAPPER_CHUNK_SHIFT;
    const slot = index & WRAPPER_CHUNK_MASK;
    const target = this.#weakGroups[chunkIndex]?.[slot]?.deref();
    if (target === undefined) {
      return undefined;
    }
    const node =
      target instanceof WrapperGroup
        ? (target.nodes[this.#weakPositions[chunkIndex]![slot]!] as Node | undefined)
        : target;
    return node !== undefined && (node as unknown as { [NODE_ID]: NodeId })[NODE_ID] === id
      ? node
      : undefined;
  }

  #setWeakEntryAt(
    index: number,
    ref: WeakRef<WrapperGroup | Node> | undefined,
    position: number
  ): void {
    const chunkIndex = index >>> WRAPPER_CHUNK_SHIFT;
    const slot = index & WRAPPER_CHUNK_MASK;
    const groups = this.#weakGroups;
    let groupChunk = groups[chunkIndex];
    if (groupChunk === undefined) {
      if (ref === undefined) {
        return;
      }
      while (groups.length < chunkIndex) {
        groups.push(undefined);
        this.#weakPositions.push(undefined);
      }
      groupChunk = new Array<WeakRef<WrapperGroup | Node> | undefined>(WRAPPER_CHUNK_SIZE).fill(
        undefined
      );
      groups[chunkIndex] = groupChunk;
      this.#weakPositions[chunkIndex] = new Uint32Array(WRAPPER_CHUNK_SIZE);
    }
    groupChunk[slot] = ref;
    this.#weakPositions[chunkIndex]![slot] = position;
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
    this.#setStrongWrapperAt(index, node);
    this._links.hold(id);
    const sinceSweep = ++this.#wrappersSinceSweep;
    if (
      sinceSweep >= WRAPPER_SWEEP_INTERVAL ||
      ((sinceSweep & (WRAPPER_SWEEP_BYTES_CHECK - 1)) === 0 &&
        (this._links.sweepDue() ?? this._native.wrapperSweepDue?.() === true))
    ) {
      this._sweepDetachedWrappers();
    }
  }

  /**
   * `#remember` for a node that may be in a tree whose wrappers the document holds weakly:
   * the new wrapper joins that tree's group, so it lives and dies with the others.
   */
  #rememberFound(id: NodeId, node: Node): void {
    this.#remember(id, node);
    if (
      this.#weakCount !== 0 &&
      !this.#wrappingNewTree &&
      id <= MAX_DENSE_NODE_ID &&
      node[LIFETIME_GROUP] === null
    ) {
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
   * Keeps `node`, a wrapper moving to another document, as the wrapper of its old id here
   * while it lives, which a static list may still name. Its id is about to change. The old
   * copy's id goes back to the store as if the wrapper had been collected, so the store
   * frees that copy unless a pin, a live range or an iterator still holds it.
   */
  _wrapperAdoptedAway(node: Node): void {
    // The caches are keyed by this document's versions, which can't carry over.
    this.#forgetCachedNode(node);
    const id = node._nativeId;
    if (this.#wrapperFor(id) !== node) {
      return;
    }
    const group = node[LIFETIME_GROUP];
    if (group !== null) {
      this._dissolveWrapperGroup(group, node);
    }
    if (id <= MAX_DENSE_NODE_ID) {
      this.#setStrongWrapperAt((id & NODE_ID_INDEX_MASK) - 1, undefined);
      const adopted = (this.#adoptedWrappers ??= new Map());
      adopted.set(id, new WeakRef(node));
      if (adopted.size >= this.#adoptedWrappersPruneSize) {
        for (const [oldId, ref] of adopted) {
          if (ref.deref() === undefined) {
            adopted.delete(oldId);
          }
        }
        this.#adoptedWrappersPruneSize = Math.max(64, adopted.size * 2);
      }
      this.#queueReleasedId(id);
    }
  }

  /**
   * Keeps `node`, wrapped just now, with `anchor`'s tree: in `anchor`'s group when the
   * document holds that tree weakly (a shadow root attached to a grouped host).
   */
  _keepWithTree(anchor: Node, node: Node): void {
    if (
      anchor[LIFETIME_GROUP] !== null &&
      node[LIFETIME_GROUP] === null &&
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
    const parentGroup = parent[LIFETIME_GROUP];
    if (node === null) {
      // A string: `#toNode` makes its text node join the parent's group.
      return;
    }
    const nodeGroup = node[LIFETIME_GROUP];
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
            const wrapper = this.#strongWrapperAt((other & NODE_ID_INDEX_MASK) - 1);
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
   * holds weakly (wrapper-groups.ts). Runs every `WRAPPER_SWEEP_INTERVAL` wrappers, or
   * sooner when the store's strings grew (`wrapperSweepDue`).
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
      const strong = this.#strongWrapperAt(index);
      if (strong !== undefined && strong._nativeId === id) {
        nodes.push(strong);
        groupIds.push(id);
        continue;
      }
      const weak = this.#weakCount === 0 ? undefined : this.#weakWrapperFor(id, index);
      const group =
        weak === undefined || weak[LIFETIME_GROUP] === null ? null : this.#groupFor(weak);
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
      group = new WrapperGroup(this, nodes, groupIds);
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
    this.#groupRegistry ??= new FinalizationRegistry((ids) => this.#releaseGroup(ids));
    return this.#groupRegistry;
  }

  #registerGroup(group: WrapperGroup): void {
    this.#registry().register(group, group.ids, group);
  }

  /** Holds `node`, the only wrapper in its detached tree, weakly without a group object. */
  #holdAlone(id: NodeId, node: Node): void {
    const index = (id & NODE_ID_INDEX_MASK) - 1;
    node[LIFETIME_GROUP] = this.#singleGroup ??= new WrapperGroup(this, [], [], true);
    this.#setStrongWrapperAt(index, undefined);
    this.#setWeakEntryAt(index, new WeakRef(node), 0);
    this.#weakCount++;
    this._links.setGrouped(id, true);
    this.#registry().register(node, id, node);
  }

  /** The group of `node`, which the document holds weakly: its own once it is alone no more. */
  #groupFor(node: Node): WrapperGroup {
    const group = node[LIFETIME_GROUP]!;
    if (!group.single) {
      return group;
    }
    this.#groupRegistry?.unregister(node);
    const id = node._nativeId;
    const own = new WrapperGroup(this, [node], [id]);
    this.#weakCount--;
    this.#holdWeakly(id, node, own, 0);
    this.#registerGroup(own);
    return own;
  }

  /** Moves `node`, at `position` in `group`, from its strong entry to a weak one. */
  #holdWeakly(id: NodeId, node: Node, group: WrapperGroup, position: number): void {
    const index = (id & NODE_ID_INDEX_MASK) - 1;
    node[LIFETIME_GROUP] = group;
    this.#setStrongWrapperAt(index, undefined);
    this.#setWeakEntryAt(index, group.ref, position);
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
      const strong = this.#strongWrapperAt(index);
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
      const wrapper = this.#strongWrapperAt(index);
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
      if (node[LIFETIME_GROUP] === group) {
        node[LIFETIME_GROUP] = null;
        this.#holdUngrouped(node, node._nativeId);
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
      const ids = current.ids;
      const nodes = current.nodes as Node[];
      for (let position = 0; position < nodes.length; position++) {
        const node = nodes[position]!;
        if (node[LIFETIME_GROUP] !== current) {
          continue;
        }
        node[LIFETIME_GROUP] = null;
        this.#holdUngrouped(node, ids[position]!);
      }
      if (current.links !== null) {
        pending.push(...current.links);
      }
    }
  }

  /** Holds `node`, whose group dissolved, strongly again if the store still has it weakly. */
  #holdUngrouped(node: Node, id: NodeId): void {
    const index = (id & NODE_ID_INDEX_MASK) - 1;
    if (this.#weakWrapperFor(id, index) === node) {
      this.#setWeakEntryAt(index, undefined, 0);
      this.#weakCount--;
      this.#setStrongWrapperAt(index, node);
      this._links.setGrouped(id, false);
    }
  }

  /** A group's finalizer: its wrappers are gone, so the store may free their nodes. */
  #releaseGroup(held: number[] | number): void {
    const ids = typeof held === "number" ? [held] : held;
    const released = this.#releasedIds;
    if (released.length === 0) {
      // Finalizers run together after a collection: release them in one call.
      hostQueueMicrotask(() => this.#flushReleasedIds());
    }
    for (const id of ids) {
      const index = (id & NODE_ID_INDEX_MASK) - 1;
      const groupChunk = this.#weakGroups[index >>> WRAPPER_CHUNK_SHIFT];
      const slot = index & WRAPPER_CHUNK_MASK;
      const weak = groupChunk?.[slot];
      if (weak !== undefined && weak.deref() === undefined) {
        groupChunk![slot] = undefined;
        this.#weakCount--;
      }
      // A wrapper made since for the same node keeps it.
      const strong = this.#strongWrapperAt(index);
      if (strong !== undefined && strong._nativeId === id) {
        continue;
      }
      released.push(id);
    }
  }

  /** Releases `id`, whose wrapper left this document, with the next batch of collected ones. */
  #queueReleasedId(id: NodeId): void {
    const released = this.#releasedIds;
    if (released.length === 0) {
      hostQueueMicrotask(() => this.#flushReleasedIds());
    }
    released.push(id);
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
    if (previous !== undefined && previous[LIFETIME_GROUP] !== null) {
      this._dissolveWrapperGroup(previous[LIFETIME_GROUP], previous);
    }
    if (node[LIFETIME_GROUP] !== null) {
      node[LIFETIME_GROUP].document._dissolveWrapperGroup(node[LIFETIME_GROUP], node);
    }
    if (
      previous !== node &&
      previous instanceof Element &&
      node instanceof Element &&
      node[RECORDED_NAMESPACE] === undefined
    ) {
      node[RECORDED_NAMESPACE] = previous[RECORDED_NAMESPACE];
    }
    this.#rememberFound(id, node);
    if (node instanceof HTMLFormElement) {
      this.#hasFormWrappers = true;
    }
  }

  /**
   * Set for a document without a browsing context that shares a window, as
   * DOMParser's do. It starts without a custom element registry.
   */
  declare _withoutBrowsingContext: boolean;
  /** Its images' available sizes and loads in flight (image-loading.ts), made on first load. */
  declare _images: DocumentImages | null;

  /** Above zero while nodes are copied, when custom elements are not constructed. */
  declare _customElementConstructionSuppressed: number;

  /** Set once a node is adopted from a document with custom element definitions. */
  declare _hasAdoptedCustomElements: boolean;

  /** Whether registry associations can differ from the window default. */
  declare _hasScopedRegistries: boolean;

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
    if (!customElementsDefined()) return false;
    if (this._hasScopedRegistries) return true;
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
    if (definition.scopedRegistry) setRegistryOverride(unknown, definition.scopedRegistry);
    this.#remember(id, unknown);
    return unknown;
  }

  get customElementRegistry(): CustomElementRegistry | null {
    return this._withoutBrowsingContext ? registryOf(this) : this._associatedWindow.customElements;
  }

  #creationRegistry(
    registry: CustomElementRegistry | null | undefined,
    is: string | undefined
  ): CustomElementRegistry | null | undefined {
    if (registry === undefined)
      return this._withoutBrowsingContext ? (this.customElementRegistry ?? undefined) : undefined;
    if (is !== undefined) {
      throw new DOMException("Incompatible custom element registry.", "NotSupportedError");
    }
    if (!this._withoutBrowsingContext && registry === this._associatedWindow.customElements)
      return undefined;
    validateRegistry(this, registry);
    return registry;
  }

  #customElementDefinitionForCreation(
    localName: string,
    is: string | undefined,
    override: CustomElementRegistry | null | undefined
  ): CustomElementDefinition | undefined {
    if (
      this._customElementConstructionSuppressed > 0 ||
      (override === undefined && !this._hasCustomElementDefinitions())
    ) {
      return undefined;
    }
    const registry = override === undefined ? this.customElementRegistry : override;
    if (!registry) return undefined;
    // An autonomous definition wins even when an is value was supplied.
    if (localName.includes("-")) {
      const autonomous = registry._definitionFor(localName);
      if (autonomous && autonomous.extends === undefined) return autonomous;
    }
    if (is === undefined) return undefined;
    const definition = registry._definitionFor(is);
    return definition?.extends === localName ? definition : undefined;
  }

  /**
   * The first part of the HTML insertion steps for the children of `parentId` from `firstId`
   * through `lastId` (null for the first or the last child), just inserted: the window's named
   * properties. Returns the elements with insertion or post-connection steps in shadow-including
   * tree order, wrapped so they stay alive, for `_runInsertionSteps` once the insertion's own
   * bookkeeping is done (an iframe's steps fire load synchronously, which runs page script).
   * Null when there are none or `parentId` isn't connected.
   */
  _noteInsertedNodes(
    parentId: NodeId,
    firstId: NodeId | null,
    lastId: NodeId | null
  ): Element[] | null {
    let inserted: InsertedNodes | null;
    try {
      // Null, without allocating, when they have no ids, forms or elements with steps.
      inserted = this._native.connectedInsertedNodes(parentId, firstId, lastId);
    } catch {
      return null;
    }
    if (inserted === null) {
      return null;
    }
    this.#installWindowNamedProperties(inserted);
    const ids = inserted.stepElementIds;
    return ids.length === 0 ? null : ids.map((id) => this._wrap(id) as Element);
  }

  /**
   * Runs the insertion steps of `elements` (from `_noteInsertedNodes`), as Chromium runs them
   * for every inserted element, not only the inserted root: the link and style elements' first,
   * as each is inserted, then the iframe, meta and script elements' in tree order. An
   * element that an earlier step disconnected is skipped. `moved` when moveBefore() moved them.
   */
  _runInsertionSteps(elements: readonly Element[] | null, moved = false): void {
    if (elements === null) {
      return;
    }
    for (const late of [false, true]) {
      for (const element of elements) {
        const localName = element.localName;
        if (
          (localName === "iframe" || localName === "meta" || localName === "script") !== late ||
          !element.isConnected
        ) {
          continue;
        }
        if (localName === "script") {
          runDynamicScript(this, element);
        } else {
          (element as Element & Partial<ElementWithInsertionSteps>)._insertionSteps?.(moved);
        }
      }
    }
  }

  /**
   * The steps after parsing `markup` inserted the children of `parentId` between
   * `previousSiblingId` and `referenceId` (null for the start or the end), shared by
   * innerHTML, outerHTML, insertAdjacentHTML, a shadow root's innerHTML and a new window's
   * document: the window's named properties, the wrapped forms' named properties, the
   * radios a checked one unchecks, and the images to load. Returns the elements whose own
   * insertion steps the caller runs with `_runInsertionSteps` once its bookkeeping is done.
   */
  _finishParsedInsertion(
    parentId: NodeId,
    previousSiblingId: NodeId | null,
    referenceId: NodeId | null,
    markup: string
  ): Element[] | null {
    const firstId =
      previousSiblingId === null ? null : this._siblingId(previousSiblingId, LINK_NEXT_SIBLING);
    const lastId =
      referenceId === null ? null : this._siblingId(referenceId, LINK_PREVIOUS_SIBLING);
    // Nothing was inserted between the two.
    if (
      (previousSiblingId !== null && (firstId === null || firstId === referenceId)) ||
      (referenceId !== null && (lastId === null || lastId === previousSiblingId))
    ) {
      return null;
    }
    const steps = this._noteInsertedNodes(parentId, firstId, lastId);
    if (this.#hasFormWrappers) {
      this._addFormNamedPropertiesForInsertion(
        parentId,
        this.#childIdsBetween(parentId, previousSiblingId, referenceId)
      );
    }
    if (this._mayHaveCheckedElements()) {
      this._uncheckRadiosForInsertion(parentId, firstId, lastId);
    }
    loadParsedImages(this._wrap(parentId), markup);
    if (noteParsedDetails(this, markup)) {
      detailsCreated(this, this.#childIdsBetween(parentId, previousSiblingId, referenceId), true);
    }
    return steps;
  }

  /** `id`'s next or previous sibling (`slot`), from the link mirror when it has the node. */
  _siblingId(
    id: NodeId,
    slot: typeof LINK_NEXT_SIBLING | typeof LINK_PREVIOUS_SIBLING
  ): NodeId | null {
    const linked = this._links.read(id, slot);
    if (linked !== undefined) {
      return linked;
    }
    return (
      (slot === LINK_NEXT_SIBLING
        ? this._native.nextSibling(id)
        : this._native.previousSibling(id)) ?? null
    );
  }

  #installWindowNamedProperties({ names, nameValues, formIds, hasFrames }: InsertedNodes): void {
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
    // An inserted iframe gives the window an index (`window[0]`). Not through defaultView,
    // which a test environment replaces with its global.
    const window = this._associatedWindow;
    if (hasFrames && !this._withoutBrowsingContext && window.document === this) {
      window._installChildFrameIndices();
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

  /** Whether some form has a wrapper, so insertions may need to update its named properties. */
  _hasFormWrappers(): boolean {
    return this.#hasFormWrappers;
  }

  _installWindowNamedProperty(name: string, fromNameAttribute = false): void {
    const property = String(name);
    // A document without a browsing context shares a window it isn't shown in.
    if (!property || this._withoutBrowsingContext) {
      return;
    }
    if (fromNameAttribute) {
      this.#windowNameAttributeNames.add(property);
    }
    if (!this.#windowNamedCandidates.has(property)) {
      if (!this.#windowNamesWatched) {
        this._native.watchWindowNames();
        this.#removedWindowNamesFlag = this._native.removedWindowNamesFlag();
        this.#windowNamesWatched = true;
      }
      this.#windowNamedCandidates.add(property);
      this._associatedWindow._addNamedPropertyName(property);
    }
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
    this.#windowNamedProperties.add(property);
  }

  /**
   * Drops the window's named properties for the names no element in the document tree
   * has any more, which the native store reports once lost (`takeLostWindowNames`):
   * Chromium's `"name" in window` is false then. Called after mutations while the store's
   * flag is up.
   */
  #dropLostWindowNames(): void {
    const names = this._native.takeLostWindowNames();
    if (names === null) {
      return;
    }
    const window = this._associatedWindow;
    const windowObject = window as unknown as Record<PropertyKey, unknown>;
    for (const name of names) {
      if (!this.#windowNamedCandidates.has(name)) {
        continue;
      }
      this.#windowNamedCandidates.delete(name);
      this.#windowNameAttributeNames.delete(name);
      if (this.#windowNamedProperties.delete(name)) {
        delete windowObject[name];
      }
      // A frame index's accessor stays while the window has that frame.
      if (window._indexedFrame(name) === undefined) {
        window._removeNamedPropertyName(name);
      }
    }
  }

  /** Whether the window has an own property for `name` that this document installed. */
  _isWindowNamedProperty(name: string): boolean {
    return this.#windowNamedProperties.has(name);
  }

  /**
   * One accessor pair per name, shared by every window so that installing it keeps the window
   * on a shared hidden class (see `windowOwnScrollProperties`). The getter reads the named
   * objects of the window's document, the one that installed the name. The cache of pairs is
   * bounded (`WINDOW_NAMED_DESCRIPTORS`): ids generated per render or per test would otherwise
   * keep a pair each for the life of the process, every window and file of a worker included.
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
        if (!(this instanceof Window)) {
          return undefined;
        }
        // An index names the window's frame before an element with that id or name.
        const owner = this.document;
        const frame = this._indexedFrame(name);
        if (frame !== undefined) {
          return frame;
        }
        return owner.#windowNamedProperties.has(name)
          ? owner.#windowNamedElementValue(name)
          : undefined;
      },
      set(this: object, value: unknown): void {
        if (this instanceof Window) {
          this.document.#windowNamedProperties.delete(name);
        }
        Object.defineProperty(this, name, {
          configurable: true,
          enumerable: true,
          writable: true,
          value
        });
      }
    };
    const descriptors = Document.#windowNamedPropertyDescriptors;
    if (descriptors.size >= WINDOW_NAMED_DESCRIPTORS) {
      descriptors.clear();
    }
    descriptors.set(name, descriptor);
    return descriptor;
  };

  #resetWindowNamedProperties(): void {
    const windowObject = this._associatedWindow as unknown as Record<PropertyKey, unknown>;
    for (const property of this.#windowNamedProperties) {
      delete windowObject[property];
    }
    this.#windowNamedProperties.clear();
    this.#windowNamedCandidates.clear();
    this.#windowNameAttributeNames.clear();
    if (!this._withoutBrowsingContext) {
      this._associatedWindow._resetNamedPropertyNames();
    }
  }

  /** The names the environment globals' named properties objects have accessors for. */
  _windowNamedCandidates(): Iterable<string> {
    return this.#windowNamedCandidates;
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
  _noteCharacterDataRewritten(): void {
    this.#characterDataRewrites++;
  }

  _bumpMutationVersion(styleRelevant = true, treeChanged = true): void {
    if (runtimeStats.enabled) {
      recordOperation("mutationBumps");
    }
    this.#mutationVersion++;
    this.#eventPaths = null;
    if (styleRelevant) {
      this.#styleVersion++;
      notifyIntersectionObservers();
      noteStyleMutation(this);
      // A frame, whose start may re-hit-test the resting mouse. Only while browser mode's
      // mouse has a position over a laid-out page; otherwise one false check, which costs
      // nothing measurable: a class toggle on a 2,000-element page took 646 ns (median) with
      // it, 718 ns without and 696 ns in an A/A copy (15 interleaved runs, release binding,
      // t790).
      if (this._stationaryPointer) {
        this._associatedWindow._scheduleRenderingFrame();
      }
    }
    // A change in a document with shadow trees can signal slots (slotchange).
    if (this.#shadowRootCount !== 0 && !this.#slotChangesQueued) {
      this._queueSlotChanges();
    }
    // A change can leave the focused element unfocusable (focus fixup).
    if (this.#activeElement !== null && !this.#focusFixupQueued) {
      this.#focusFixupQueued = true;
      queueFocusFixup(this);
    }
    // An element left the tree or lost an id or name: the window may lose named properties.
    if (
      this.#windowNamesWatched &&
      (this.#removedWindowNamesFlag === null || this.#removedWindowNamesFlag[0] !== 0)
    ) {
      this.#dropLostWindowNames();
    }
    if (treeChanged) {
      this.#treeVersion++;
      this.#textContents = null;
      // A removal can take the pointer-lock element out of the document.
      if (this.#pointerLockElement !== null) {
        this._pointerLockElementRaw();
      }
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
    return new HTMLCollection(
      this,
      () => this._elementsByQualifiedNameIds(rootId, qualifiedName),
      undefined,
      { namedItemMode: "first", treeOnly: true }
    );
  }

  /**
   * The ids behind `_elementsByQualifiedName`. An element's list reads them from its
   * owner's current id and document on every read, so it keeps its root alive and
   * follows it when it is adopted.
   */
  _elementsByQualifiedNameIds(rootId: NodeId, qualifiedName: string): readonly NodeId[] {
    const html = this.contentType === "text/html";
    if (qualifiedName === "*" || (html && /^[a-z][a-z0-9-]*$/.test(qualifiedName))) {
      // Collections for the same name share their ids until the tree changes.
      const key = `${rootId}\u0000${qualifiedName}`;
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
            !this.#prefixes.has(id) && (this.#localNames.get(id) ?? qualifiedName) === qualifiedName
        );
      }
      // A parsed SVG element the parser camel-cases (clipPath) is stored as "clippath", which
      // the name must match exactly, as Chromium has it.
      if (SVG_ADJUSTED_TAG_NAMES.has(qualifiedName)) {
        ids = ids.filter((id) => this._localNameFor(id, qualifiedName) === qualifiedName);
      }
      if (this.#tagNameCache.size > 256) {
        this.#tagNameCache.clear();
      }
      this.#tagNameCache.set(key, { version: this.#treeVersion, ids });
      return ids;
    }
    const lowercase = asciiLowercase(qualifiedName);
    return this.#elementIdsMatching(rootId, (id, namespace, localName) => {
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
    return new HTMLCollection(
      this,
      () => this._elementsByNamespaceIds(rootId, namespace, localName),
      undefined,
      { namedItemMode: "first", treeOnly: true }
    );
  }

  /** The ids behind `_elementsByNamespace`, read as `_elementsByQualifiedNameIds` are. */
  _elementsByNamespaceIds(
    rootId: NodeId,
    namespace: string | null,
    localName: string
  ): readonly NodeId[] {
    const wanted =
      namespace === null || namespace === undefined || namespace === "" ? null : String(namespace);
    return this.#elementIdsMatching(
      rootId,
      (_id, elementNamespace, elementLocalName) =>
        (wanted === "*" || elementNamespace === wanted) &&
        (localName === "*" || elementLocalName === localName)
    );
  }

  #elementIdsMatching(
    rootId: NodeId,
    matches: (id: NodeId, namespace: string | null, localName: string) => boolean
  ): readonly NodeId[] {
    return this._native
      .documentOrderIdsByFilter(rootId, 1)
      .filter(
        (id) =>
          id !== rootId &&
          matches(id, this._namespaceFor(id), this._localNameFor(id, this._native.nodeName(id)))
      );
  }

  /** The namespace recorded for `id`, else the one the store's namespace `code` names. */
  #recordedOrStoreNamespace(id: NodeId, code: number): string | null {
    const recorded = this.#namespaces.get(id);
    return recorded !== undefined ? recorded : this.#storeNamespace(code);
  }

  _namespaceFor(id: NodeId): string | null {
    const namespace = this.#namespaces.get(id);
    if (namespace !== undefined) {
      return namespace;
    }
    // The mirrored flags hold an HTML, SVG or MathML element's namespace code, which a
    // wrapper's recorded namespace always matches; another namespace is recorded.
    const flags = this._links.flags(id);
    if (flags !== undefined) {
      const known = NATIVE_NAMESPACE_URIS[(flags & FLAG_NAMESPACE_MASK) >>> 4];
      if (known !== undefined) {
        return known;
      }
    }
    const recorded = this.#wrapperNamespace(id);
    if (recorded !== undefined) {
      return recorded;
    }
    return this.#storeNamespace(this._native.elementNamespaceCode(id));
  }

  /** The namespace an element created by createElement keeps on its wrapper. */
  #wrapperNamespace(id: NodeId): string | null | undefined {
    const wrapper = this.#wrapperFor(id);
    return wrapper instanceof Element ? wrapper[RECORDED_NAMESPACE] : undefined;
  }

  _localNameFor(id: NodeId, nodeName: string): string {
    const recorded = this.#localNames.get(id);
    if (recorded !== undefined) {
      return recorded;
    }
    const localName = nodeName.toLowerCase();
    // The store keeps names in lowercase; a parsed SVG element (or a clone of one) has the
    // parser's camel case (clipPath). One createElementNS made keeps its names on the wrapper.
    const adjusted = SVG_ADJUSTED_TAG_NAMES.get(localName);
    return adjusted !== undefined &&
      this.#wrapperNamespace(id) === undefined &&
      this._namespaceFor(id) === SVG_NAMESPACE
      ? adjusted
      : localName;
  }

  /** The local name createElementNS recorded for `id`, if any (parsed elements have none). */
  _recordedLocalName(id: NodeId): string | undefined {
    return this.#localNames.get(id);
  }

  _prefixFor(id: NodeId): string | null {
    return this.#prefixes.get(id) ?? null;
  }

  /** Whether any element has a name recorded here (`createElementNS` and the like). */
  _hasRecordedElementNames(): boolean {
    return this.#localNames.size > 0;
  }

  /**
   * Records, for the copies `importNodeFrom` made from `source`'s store, the names `source`
   * recorded for the originals. `pairs` holds every copied node's ids, after the root copy's.
   */
  _copyImportedElementNames(source: Document, pairs: readonly NodeId[]): void {
    for (let index = 1; index < pairs.length; index += 2) {
      const names = source._recordedElementName(pairs[index]);
      if (names === undefined) {
        continue;
      }
      const copy = pairs[index + 1];
      this.#localNames.set(copy, names.localName);
      this.#namespaces.set(copy, names.namespaceURI);
      if (names.prefix !== null) this.#prefixes.set(copy, names.prefix);
    }
  }

  _recordedElementName(
    id: NodeId
  ): { localName: string; namespaceURI: string | null; prefix: string | null } | undefined {
    const localName = this.#localNames.get(id);
    return localName === undefined
      ? undefined
      : {
          localName,
          namespaceURI: this.#namespaces.get(id) ?? null,
          prefix: this.#prefixes.get(id) ?? null
        };
  }

  _copyClonedElementNames(source: NodeId, clone: NodeId, deep: boolean): void {
    // Native cloneNode copies the native node data, not the explicit names and
    // namespace URIs stored here. Copy them before creating any clone wrappers. Most
    // documents record none, and skip the two id lists.
    if (this.#localNames.size === 0) {
      return;
    }
    const copy = (sourceId: NodeId, cloneId: NodeId): void => {
      const localName = this.#localNames.get(sourceId);
      if (localName !== undefined) {
        this.#localNames.set(cloneId, localName);
        this.#namespaces.set(cloneId, this.#namespaces.get(sourceId) ?? null);
        const prefix = this.#prefixes.get(sourceId);
        if (prefix !== undefined) this.#prefixes.set(cloneId, prefix);
      }
      // An element that keeps its namespace on its wrapper (createElement) is in the HTML,
      // SVG or MathML namespace, whose code the native clone copies (`#storeNamespace`), and
      // its local name is its node name in lowercase, which the clone shares.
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

  /**
   * The namespace of an element the document keeps no URI for, from the native store's code
   * (`elementNamespaceCode`): the parser, cloneNode and createElement record it there. The
   * store keeps no URI for another namespace; createElementNS and a fragment parse in such a
   * context (`_recordParsedOtherNamespaces`) keep it in #namespaces, so code 3 here is none.
   */
  #storeNamespace(code: number): string | null {
    return NATIVE_NAMESPACE_URIS[code] ?? (code === 3 ? null : HTML_NAMESPACE);
  }

  /**
   * The namespace URI a fragment parse in the context of element `id` passes to the native
   * parser: that of an element outside HTML, SVG and MathML ("" for none), which the store
   * doesn't keep; undefined for any other element.
   */
  _fragmentContextNamespace(id: NodeId): string | undefined {
    const namespace = this.#namespaces.get(id);
    if (
      namespace === undefined ||
      namespace === HTML_NAMESPACE ||
      namespace === SVG_NAMESPACE ||
      namespace === MATHML_NAMESPACE
    ) {
      return undefined;
    }
    return namespace ?? "";
  }

  /**
   * After a fragment parse in a context outside HTML, SVG and MathML (`namespace`, "" for
   * none), records that namespace for the elements under `rootId` it made in it: the parser
   * gives them the context's namespace, whose URI the store doesn't keep.
   */
  _recordParsedOtherNamespaces(rootId: NodeId, namespace: string): void {
    const uri = namespace === "" ? null : namespace;
    for (const id of this._native.documentOrderIdsByFilter(rootId, 1)) {
      if (!this.#namespaces.has(id) && this._native.elementNamespaceCode(id) === 3) {
        this.#namespaces.set(id, uri);
      }
    }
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
      // Bounded between two mutations, as a read-only phase can query many selectors.
      if (this.#queryAllCache.size >= SELECTOR_CACHE_ENTRIES) {
        this.#queryAllCache.clear();
      }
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
    if (this.#classNameCache.size >= SELECTOR_CACHE_ENTRIES) {
      this.#classNameCache.clear();
    }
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
    // Only custom element candidates can be form-associated custom elements: the store
    // lists them without a wrapper for every element of the document.
    const candidateIds = this._native.customElementCandidateIds(rootId) ?? [];
    if (candidateIds.length === 0) {
      return nativeIds;
    }
    // Wrapping may run constructors that remove later ones.
    this._holdIds(candidateIds);
    for (const id of candidateIds) {
      if (nativeIdSet.has(id)) {
        continue;
      }
      const element = this._wrap(id);
      if (
        element instanceof HTMLElement &&
        isFormAssociatedElement(element) &&
        // native-core lists the built-in controls; an image button isn't listed.
        element.localName !== "input" &&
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
    return this._matchesSelectorNoSync(id, selector);
  }

  /** `_matchesSelector` when the caller already proved `selector` needs no style/pseudo sync. */
  _matchesSelectorNoSync(id: NodeId, selector: string): boolean {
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
    return this._closestNoSync(id, selector);
  }

  /** `_closest` when the caller already proved `selector` needs no style/pseudo sync. */
  _closestNoSync(id: NodeId, selector: string): NodeId | null {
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
    const wrapper = createBuiltinHTMLElementWrapper(this, id, nodeName);
    this.#remember(id, wrapper);
    if (nodeName === "SCRIPT") {
      noteCreatedScript(this, wrapper);
    }
    // A new form has no controls, so its named properties wait for the first insertion.
    if (nodeName === "FORM") {
      this.#hasFormWrappers = true;
    }
    if (runtimeStats.enabled) {
      recordWrapperCreated(nodeName);
    }
    return wrapper;
  }

  /** Set while `_wrapNewTree` wraps a node no other wrapper shares a tree with. */
  #wrappingNewTree = false;

  /**
   * Wraps `id`, the root of a tree the store just made (a clone), which holds no wrapped node:
   * no wrapper group can hold the tree, so there is none to look up.
   */
  _wrapNewTree(id: NodeId): Node {
    this.#wrappingNewTree = true;
    try {
      return this._wrap(id);
    } finally {
      this.#wrappingNewTree = false;
    }
  }

  _wrap(id: NodeId, knownNodeName: string | null = null): Node {
    if (id === this.#documentNodeId) {
      if (runtimeStats.enabled) {
        runtimeStats.wrappers.documentHits++;
      }
      return this;
    }

    // Inline the dense strong-wrapper hit path to avoid a #wrapperFor call on hot
    // parentNode/parentElement/sibling reads.
    if (id <= MAX_DENSE_NODE_ID) {
      const index = (id & NODE_ID_INDEX_MASK) - 1;
      const node = this.#wrappers[index >>> WRAPPER_CHUNK_SHIFT]?.[index & WRAPPER_CHUNK_MASK];
      if (node !== undefined && (node as unknown as { [NODE_ID]: NodeId })[NODE_ID] === id) {
        if (runtimeStats.enabled) {
          runtimeStats.wrappers.cacheHits++;
        }
        return node;
      }
    }

    const existing = this.#wrapperFor(id);
    if (existing) {
      if (runtimeStats.enabled) {
        runtimeStats.wrappers.cacheHits++;
      }
      return existing;
    }

    let nodeName: string;
    let wrapper: Node;
    if (knownNodeName != null) {
      nodeName = knownNodeName;
      wrapper =
        nodeName === "#text"
          ? new Text(this, id, nodeName)
          : nodeName === "#cdata-section"
            ? new CDATASection(this, id, nodeName)
            : nodeName === "#comment"
              ? new Comment(this, id, nodeName)
              : nodeName === "#document-fragment"
                ? new DocumentFragment(this, id, nodeName)
                : this.#createElementWrapper(id, nodeName, this._namespaceFor(id));
    } else {
      // The mirror answers without a napi call for text, comments, fragments and the HTML
      // elements whose name code it carries; anything else asks the store.
      const flags = this._links.flags(id);
      const mirroredType = flags === undefined ? 0 : flags & FLAG_NODE_TYPE_MASK;
      const mirroredName =
        mirroredType === Node.ELEMENT_NODE
          ? (flags! & FLAG_NAMESPACE_MASK) === 0
            ? this._links.htmlName(id)
            : undefined
          : mirroredType === Node.TEXT_NODE
            ? "#text"
            : mirroredType === Node.COMMENT_NODE
              ? "#comment"
              : mirroredType === Node.DOCUMENT_FRAGMENT_NODE
                ? "#document-fragment"
                : undefined;
      let nodeType: number;
      let namespaceCode: number;
      if (mirroredName !== undefined) {
        nodeName = mirroredName;
        nodeType = mirroredType;
        namespaceCode = 0;
      } else {
        nodeName = this._native.readNodeMetadata(id, wrapMetadata);
        nodeType = wrapMetadata[0]!;
        namespaceCode = wrapMetadata[1]!;
      }
      wrapper =
        nodeType === Node.TEXT_NODE
          ? new Text(this, id, nodeName)
          : nodeType === Node.CDATA_SECTION_NODE
            ? new CDATASection(this, id, nodeName)
            : nodeType === Node.COMMENT_NODE
              ? new Comment(this, id, nodeName)
              : nodeType === Node.PROCESSING_INSTRUCTION_NODE
                ? new ProcessingInstruction(this, id, nodeName)
                : nodeType === Node.DOCUMENT_TYPE_NODE
                  ? new DocumentType(this, id, nodeName)
                  : nodeType === Node.DOCUMENT_FRAGMENT_NODE
                    ? new DocumentFragment(this, id, nodeName)
                    : this.#createElementWrapper(
                        id,
                        nodeName,
                        // Same as `_namespaceFor(id)`, reusing the namespace code read above.
                        this.#recordedOrStoreNamespace(id, namespaceCode)
                      );
    }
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
    // An element in any other namespace, or in none, is a plain Element (DOM Standard,
    // "create an element"), as in Chromium.
    return namespace === HTML_NAMESPACE
      ? createHTMLElementWrapper(this, id, nodeName)
      : namespace === SVG_NAMESPACE
        ? createSVGElementWrapper(this, id, nodeName)
        : namespace === MATHML_NAMESPACE
          ? new MathMLElement(this, id, nodeName)
          : new Element(this, id, nodeName);
  }
}

export const HTMLDocument = Document;
export const XMLDocument = Document;
// Chromium 158's Document handlers: GlobalEventHandlers, Element's own, and then freeze and
// resume from Page Lifecycle, prerenderingchange from Prerendering.
defineEventHandlerAttributes(Document.prototype, globalEventHandlers);
defineEventHandlerAttributes(Document.prototype, elementEventHandlers);
defineEventHandlerAttributes(Document.prototype, [
  "freeze",
  "pointerlockchange",
  "pointerlockerror",
  "prerenderingchange",
  "readystatechange",
  "resume",
  "visibilitychange"
]);

installNodeMixins(Document.prototype, parentNodeMembers);

// Web IDL reads the dictionary members once in order. The dictionary may
// itself be a DOM node, and either member may be an observable getter.
function creationIsValue(
  options: ElementCreationOptions | undefined,
  requested: CustomElementRegistry | null | undefined
): string | undefined {
  if (requested != null && !(requested instanceof CustomElementRegistry)) {
    throw new TypeError("Expected a CustomElementRegistry or null.");
  }
  const is = options?.is;
  if (is === undefined) return undefined;
  if (typeof is === "symbol") throw new TypeError("Cannot convert a Symbol value to a string");
  return String(is);
}
