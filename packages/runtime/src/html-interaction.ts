import { getAttributeOf, hasAttributeOf } from "./attribute-access.js";
import { isShadowIncludingInclusiveAncestor } from "./dom-utils.js";
import { designModeDocuments, isContentEditableElement } from "./html-helpers.js";
import { blurActive, removeActive, removeActiveChildren } from "./events/active-state.js";
import { Event, trustedEvent } from "./events/event.js";
import { FocusEvent } from "./events/ui-events.js";
import { HAPPY_DOM_API, NODE_DOCUMENT } from "./internal-symbols.js";
import { isDisabledFormElement, isMainSummary } from "./forms.js";
import { getHTMLElementState, htmlElementState } from "./html-state.js";
import { elementShadowRootSymbol } from "./element-symbols.js";
import {
  Element,
  HTMLElement,
  HTMLIFrameElement,
  HTMLTextAreaElement,
  Node,
  ShadowRoot,
  Text,
  type Document
} from "./index.js";
import { moveSelectionIntoTextControl, queueDocumentSelectionChange } from "./range.js";
import { hasManualSlotAssignments } from "./slots.js";
import {
  computedStyleFor,
  sheetlessIsRendered,
  styloCheckVisibility,
  uncontainedDisplays,
  updateStyleAfterFocus
} from "./layout/rendering.js";
import {
  flatParent,
  nativeScrolling,
  resetRemovedScrollOffsets,
  scrollIntoViewIfNeeded
} from "./layout/scrolling.js";
import { hostSetTimeout } from "./window/host-timers.js";
import { hostOS } from "./profile/navigator.js";

/**
 * What the :focus-visible heuristics track of the user's input: a key press, a pointer
 * press, and a focus move made by a pointer press or by the keyboard (Tab).
 */
export type UserFocusInput = "keyboard" | "pointerPress" | "pointerFocus" | "keyboardFocus";

/**
 * Records a keydown the user made, for the focus-visible heuristics. As Chromium, a
 * key pressed with Control, Meta or Alt (those keys included) doesn't count; Shift and
 * CapsLock do.
 */
export function noteUserKeyboardInput(
  document: Document,
  key: { key?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }
): void {
  if (key.ctrlKey || key.metaKey || key.altKey) {
    return;
  }
  if (key.key === "Control" || key.key === "Meta" || key.key === "Alt") {
    return;
  }
  document._noteUserInput("keyboard");
}

/**
 * Records the user's input for the focus-visible heuristics. Only trusted events are the
 * user's: Chromium ignores dispatched (untrusted) keydown, pointerdown and mousedown there,
 * so script focus after `fireEvent` or user-event still shows a focus ring. Automation
 * that stands for real input (the browser-mode shim) reports it through Window's
 * user-input hook instead.
 */
export function noteInputModality(target: Element, event: Event): void {
  if (!event._trustedFlag) {
    return;
  }
  const document = target.ownerDocument;
  if (!document) {
    return;
  }
  const type = event._internalType;
  if (type === "keydown") {
    noteUserKeyboardInput(
      document,
      event as unknown as Parameters<typeof noteUserKeyboardInput>[1]
    );
  } else if (type === "mousedown") {
    document._noteUserInput("pointerPress");
  }
}

// The element a press is focusing, and whether script set its selection meanwhile, to the
// same range included: Chromium 158 keeps a selection that a press's focus handlers set.
let pressFocusTarget: Element | null = null;
let pressFocusSelectionSet = false;

/** Script set `control`'s selection (html-element.ts commitSelectionChange). */
export function noteSelectionWrite(control: Element): void {
  if (control === pressFocusTarget) pressFocusSelectionSet = true;
}

/**
 * The default action of the user's primary pointer press, after a mousedown nobody
 * cancelled: Chromium forgets earlier key presses, then focuses the pressed focusable
 * area (`focusTarget`) without a focus ring, or, pressing elsewhere, blurs the focused
 * element. Returns whether the focus's handlers set `focusTarget`'s text selection.
 */
export function notePointerPress(
  document: Document,
  focusTarget: Element | null,
  pressed?: Node | null
): boolean {
  document._noteUserInput("pointerPress");
  // A press on content that can't take focus is where Tab goes on from.
  if (!focusTarget && pressed?.isConnected) {
    setSequentialFocusStartingPoint(pressed);
  }
  if (focusTarget) {
    if (document._activeElementRaw() === focusTarget) {
      moveSelectionIntoTextControl(focusTarget);
      return false;
    }
    const outerTarget = pressFocusTarget;
    const outerSet = pressFocusSelectionSet;
    pressFocusTarget = focusTarget;
    pressFocusSelectionSet = false;
    try {
      focusElement(focusTarget, undefined, true);
      return pressFocusSelectionSet;
    } finally {
      // A press the focus handlers ran keeps the outer press's watch.
      pressFocusTarget = outerTarget;
      pressFocusSelectionSet = outerSet || (outerTarget === focusTarget && pressFocusSelectionSet);
    }
  }
  const active = document._activeElementRaw();
  if (active && active !== document.body) {
    (active as HTMLElement).blur();
  }
  return false;
}

const TEXT_ENTRY_INPUT_TYPES = new Set([
  "text",
  "search",
  "url",
  "tel",
  "email",
  "password",
  "number"
]);

/**
 * Chromium's :focus-visible heuristics: focus({ focusVisible }) decides when given; an
 * element that takes text input always shows focus; focus a pointer press moves doesn't;
 * script focus does unless the user's last focus move was a pointer press with no key
 * pressed since (Document._scriptFocusVisible). Only the user's input counts (see
 * noteInputModality).
 */
function focusVisibleFor(
  element: Element,
  requested: boolean | undefined,
  byPointer: boolean
): boolean {
  if (requested !== undefined) {
    return requested;
  }
  const html = element as unknown as { type?: string };
  // The name checks first: isContentEditableElement walks the ancestors.
  if (
    element.localName === "textarea" ||
    (element.localName === "input" &&
      TEXT_ENTRY_INPUT_TYPES.has((html.type ?? "text").toLowerCase())) ||
    isContentEditableElement(element)
  ) {
    return true;
  }
  return !byPointer && (element.ownerDocument?._scriptFocusVisible() ?? true);
}

// Child documents start without focus. Removing the active frame also leaves its
// parent without focus until a focusable area next takes focus (Chromium).
export const unfocusedDocuments = new WeakSet<Document>();
// The iframe showing each frame document (set by HTMLIFrameElement as it makes the frame).
export const frameOwners = new WeakMap<Document, HTMLIFrameElement>();
// Chromium distinguishes focusing the iframe element by script from entering
// its child window by mouse or by focus() on an element inside it. All set
// activeElement, only the first fires focus/blur events on the iframe element itself.
const pointerFocusedFrames = new WeakSet<HTMLIFrameElement>();

// Window.focus() enters the browsing context without focusing the iframe
// element. Repeated calls leave a focused control in that window alone.
export function focusWindow(document: Document): void {
  const active = document._activeElementRaw();
  if (active instanceof HTMLIFrameElement) {
    blurFocusedElement(active, null);
  } else if (unfocusedDocuments.has(document)) {
    focusDocument(document);
  }
}

// The tester may already have taken focus by the time its parent is first
// observed. Reflect that state without replaying any window or frame events.
export function connectFocusedFrame(frame: HTMLIFrameElement): void {
  frame.ownerDocument!._setActiveElement(frame);
  pointerFocusedFrames.add(frame);
}

// Reset is not a user focus change. Disconnect without dispatching into the
// reused tester or allowing the old iframe to blur its next document.
export function disconnectFocusedFrame(frame: HTMLIFrameElement): void {
  pointerFocusedFrames.delete(frame);
  const parent = frame.ownerDocument;
  if (parent?._activeElementRaw() === frame) parent._setActiveElement(null);
}

/** Focuses `target`, as script does or, with `byPointer`, as the user's pointer press does. */
export function focusElement(target: Element, focusVisible?: boolean, byPointer = false): void {
  const document = target.ownerDocument;
  if (!document || !isConnectedForFocus(target)) {
    return;
  }
  // Chromium (HTMLLabelElement::Focus): a label that can't take focus (no tabindex, or not
  // rendered) passes it to its labeled control.
  if (
    !byPointer &&
    target.localName === "label" &&
    target.namespaceURI === HTML_NAMESPACE &&
    !canFocus(target)
  ) {
    const control = (target as unknown as { control: Element | null }).control;
    if (control) {
      focusElement(control, focusVisible);
    }
    return;
  }
  // The HTML focusing steps: a shadow host that delegates focus passes it to
  // its focus delegate, unless focus is already inside it; otherwise focus()
  // on an element that is not a focusable area does nothing.
  let element: Element | null = target;
  if (delegatingShadowRoot(target)) {
    const focused = document._activeElementRaw();
    if (focused && isShadowIncludingInclusiveAncestor(target, focused)) {
      return;
    }
    element = focusDelegateFor(target);
    if (!element) {
      return;
    }
  } else if (!isFocusableArea(target)) {
    return;
  }
  if (isDisabledOrInert(element) || !isRenderedForFocus(element)) {
    return;
  }

  if (unfocusedDocuments.has(document)) {
    // A window focus handler may move focus or disable the requested target.
    const before = document._activeElementRaw();
    if (!focusDocument(document)) return;
    const after = document._activeElementRaw();
    if (
      (after !== null && after !== before) ||
      !isConnectedForFocus(element) ||
      !canFocus(element)
    ) {
      return;
    }
  }
  const previous = document._activeElementRaw();
  if (previous === element) {
    return;
  }
  const relatedTarget = previous && isConnectedForFocus(previous) ? previous : null;
  // An iframe the user or a focus() inside it entered is the activeElement without being
  // focused (Chromium: FocusedFrameOwnerElement), so it is no relatedTarget.
  const eventRelatedTarget =
    relatedTarget instanceof HTMLIFrameElement && pointerFocusedFrames.has(relatedTarget)
      ? null
      : relatedTarget;
  if (previous && relatedTarget === null) {
    document._setActiveElement(null);
  }
  if (relatedTarget) {
    const version = document._mutationVersion();
    blurFocusedElement(relatedTarget, element);
    // Chromium (Document::SetFocusedElement): a blur or focusout handler that moved focus, or
    // that left the target unfocusable (removed, disabled), cancels this focus change.
    if (
      document._activeElementRaw() !== null ||
      (document._mutationVersion() !== version &&
        (!isConnectedForFocus(element) || !canFocus(element)))
    ) {
      return;
    }
  }

  if (byPointer) {
    document._noteUserInput("pointerFocus");
  }
  document._setFocusVisible(
    focusVisibleFor(element, focusVisible, byPointer),
    focusVisible !== undefined
  );
  document._setActiveElement(element);
  clearSequentialFocusStartingPoint(document);
  if (element instanceof HTMLIFrameElement) {
    if (byPointer) pointerFocusedFrames.add(element);
    element._setWindowFocus(true);
    if (document._activeElementRaw() !== element) {
      return;
    }
    if (byPointer) {
      updateStyleAfterFocus(document);
      return;
    }
  }
  // Focus events the user agent fires are trusted, as in Chromium.
  element.dispatchEvent(
    trustedEvent(new FocusEvent("focus", { composed: true, relatedTarget: eventRelatedTarget }))
  );
  // A focus handler that moved focus elsewhere skips focusin, as in Chromium.
  if (document._activeElementRaw() !== element) {
    return;
  }
  element.dispatchEvent(
    trustedEvent(
      new FocusEvent("focusin", {
        bubbles: true,
        composed: true,
        relatedTarget: eventRelatedTarget
      })
    )
  );
  // Chromium restores a focused text control's selection after the focus events, moving the
  // page's selection into the control.
  if (document._activeElementRaw() === element) {
    moveSelectionIntoTextControl(element, true);
  }
  updateStyleAfterFocus(document);
}

/**
 * Moves focus into the frame showing `document`, as focusing an element in it does, when the
 * frame's parent document has focus: Chromium (FocusController::SetFocusedElement) blurs the
 * parent's focused element, with no relatedTarget, then moves window focus to the frame, and
 * the parent's activeElement becomes the iframe (FocusedFrameOwnerElement) with no focus event
 * on it, as when a pointer press enters the frame. A frame inside a frame enters the outer one
 * first. A redirect or a stale frame document cancels the change.
 */
function focusDocument(document: Document): boolean {
  const owner = frameOwners.get(document);
  if (!owner) {
    // Also covers the tester before its parent is first observed.
    unfocusedDocuments.delete(document);
    document.defaultView.dispatchEvent(trustedEvent(new Event("focus")));
    return !unfocusedDocuments.has(document);
  }
  const parent = owner.ownerDocument;
  const current = () =>
    owner.ownerDocument === parent && owner.isConnected && owner._showsFrameDocument(document);
  if (!parent || !current()) return false;
  // Entering an ancestor fires focus handlers that can remove or navigate the frame.
  if (unfocusedDocuments.has(parent) && (!focusDocument(parent) || !current())) return false;
  const previous = parent._activeElementRaw();
  if (previous !== owner) {
    if (previous && isConnectedForFocus(previous)) {
      blurFocusedElement(previous, null);
      // A blur or focusout handler that moved focus cancels this change, as in focusElement.
      if (parent._activeElementRaw() !== null || !current()) return false;
    }
    parent._setActiveElement(owner);
    clearSequentialFocusStartingPoint(parent);
    pointerFocusedFrames.add(owner);
  }
  owner._setWindowFocus(true);
  updateStyleAfterFocus(parent);
  return !unfocusedDocuments.has(document);
}

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/**
 * Whether `element` is a focusable area: it has a valid tabindex, or it is
 * focusable by default (links with an href, form controls other than hidden
 * inputs, iframes, media with controls, a details element's summary, and
 * editing hosts). Disabled and inert elements are excluded by the caller.
 */
export function isFocusableArea(element: Element): boolean {
  const tabIndex = getAttributeOf(element, "tabindex");
  if (tabIndex !== null && /^\s*[+-]?\d+/.test(tabIndex)) {
    return true;
  }
  const namespace = element.namespaceURI;
  if (namespace === SVG_NAMESPACE) {
    return (
      element.localName === "a" &&
      (hasAttributeOf(element, "href") || element.hasAttributeNS(XLINK_NAMESPACE, "href"))
    );
  }
  if (namespace !== HTML_NAMESPACE) {
    return false;
  }
  switch (element.localName) {
    case "a":
    case "area":
      return hasAttributeOf(element, "href");
    case "button":
    case "select":
    case "textarea":
    case "iframe":
      return true;
    // Chromium makes a dialog focusable (HTMLDialogElement::SupportsFocus): script can
    // focus an open one, and the dialog focusing steps focus it when nothing inside can.
    case "dialog":
      return true;
    case "input":
      return (getAttributeOf(element, "type") ?? "").trim().toLowerCase() !== "hidden";
    case "audio":
    case "video":
      return hasAttributeOf(element, "controls");
    case "summary":
      return isMainSummary(element);
    default:
      return element instanceof HTMLElement && isEditingHost(element);
  }
}

const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";

function isEditingHost(element: HTMLElement): boolean {
  if (!isContentEditableElement(element)) {
    return false;
  }
  const parent = element.parentElement;
  return !(parent instanceof HTMLElement && isContentEditableElement(parent));
}

function delegatingShadowRoot(host: Element): ShadowRoot | null {
  const shadowRoot = shadowRootOf(host);
  return shadowRoot?.delegatesFocus ? shadowRoot : null;
}

/** Whether `element` is a disabled form control or inert, so it can take focus in no way. */
function isDisabledOrInert(element: Element): boolean {
  return (
    (element instanceof HTMLElement && isDisabledFormElement(element)) || isInertElement(element)
  );
}

/**
 * A host's focus delegate: the first focusable area in its shadow tree, in
 * tree order, where a nested host that delegates focus stands for its own
 * delegate. Disabled and inert elements are skipped.
 */
function focusDelegateFor(host: Element): Element | null {
  const shadowRoot = delegatingShadowRoot(host);
  if (!shadowRoot) {
    return null;
  }
  for (const candidate of shadowRoot.querySelectorAll("*")) {
    if (isDisabledOrInert(candidate)) {
      continue;
    }
    if (delegatingShadowRoot(candidate)) {
      const nested = focusDelegateFor(candidate);
      if (nested) {
        return nested;
      }
    } else if (isFocusableArea(candidate)) {
      return candidate;
    }
  }
  return null;
}

/** Whether `element` could take focus now (focusElement's checks). */
function canFocus(element: Element): boolean {
  if (delegatingShadowRoot(element)) {
    return focusDelegateFor(element) !== null;
  }
  return isFocusableArea(element) && !isDisabledOrInert(element) && isRenderedForFocus(element);
}

/**
 * The first element in `root`'s subtree (after `root`, shadow trees included, a host's
 * shadow tree before its children) that `accept` takes.
 */
function firstInFlatSubtree(root: Element, accept: (element: Element) => boolean): Element | null {
  const shadowRoot = shadowRootOf(root);
  if (shadowRoot) {
    for (let child = shadowRoot.firstElementChild; child; child = child.nextElementSibling) {
      const found = accept(child) ? child : firstInFlatSubtree(child, accept);
      if (found) {
        return found;
      }
    }
  }
  for (let child = root.firstElementChild; child; child = child.nextElementSibling) {
    const found = accept(child) ? child : firstInFlatSubtree(child, accept);
    if (found) {
      return found;
    }
  }
  return null;
}

/**
 * What the dialog focusing steps focus, as Chromium 158 picks it: the first focusable
 * descendant with an autofocus attribute, else the first focusable descendant (any
 * focusable area, tabindex=-1 included; shadow trees included). Null for none: the
 * dialog itself takes focus then.
 */
export function dialogFocusDelegate(dialog: Element): Element | null {
  return popoverAutofocusDelegate(dialog) ?? firstInFlatSubtree(dialog, canFocus);
}

/** A popover's autofocus delegate: its first focusable descendant with autofocus. */
export function popoverAutofocusDelegate(popover: Element): Element | null {
  return firstInFlatSubtree(
    popover,
    (element) => hasAttributeOf(element, "autofocus") && canFocus(element)
  );
}

export function blurElement(element: Element): void {
  const document = element.ownerDocument;
  const focused = document?._activeElementRaw();
  if (!document || !focused) {
    return;
  }
  // Chromium (Element::blur): the focused element retargeted to this element's tree, so a
  // shadow host's blur() blurs the element focused in its shadow tree.
  if (focused !== element && retargetInto(focused, element.getRootNode()) !== element) {
    return;
  }
  if (!isConnectedForFocus(focused)) {
    document._setActiveElement(null);
    return;
  }
  blurFocusedElement(focused, null);
}

/**
 * Chromium: before `node` leaves the document, or moves within it, with the focused element in it (at any
 * shadow-including depth), focus moves to the body and the element gets blur, then a
 * bubbling focusout, while still connected, with no relatedTarget. The HTML Standard's
 * focus fixup fires no events.
 */
export function blurRemovedFocus(node: Node): boolean {
  // This runs before every removal of `node`, so the removal resets scroll offsets here too.
  resetRemovedScrollOffsets(node, false);
  removeActive(node);
  const document = node.ownerDocument;
  const focused = document?._activeElementRaw();
  if (!focused || !node.isConnected || !isShadowIncludingInclusiveAncestor(node, focused)) {
    return false;
  }
  // Tab goes on from where the focused element was.
  setSequentialFocusStartingPoint(documentActiveElement(node as Element), true);
  blurFocusedElement(focused, null, true);
  return true;
}

/**
 * Chromium's focus fixup: at the end of the next rendering step after a DOM change
 * (after animation frame callbacks and resize observations), a focused element that is
 * no longer focusable (disabled, itself or through a fieldset; inert; no longer a
 * focusable area, such as a div that lost its tabindex or an input that became
 * type=hidden; or no longer rendered, under display: none or with visibility: hidden)
 * loses focus to the body, firing blur and then a bubbling focusout with no
 * relatedTarget. The HTML Standard's focus fixup fires no events.
 */
export function queueFocusFixup(document: Document): void {
  document._associatedWindow._scheduleFocusFixup(document);
}

/** The rendering step's part of queueFocusFixup. */
export function runFocusFixup(document: Document): void {
  const focused = document._activeElementRaw();
  if (focused && isConnectedForFocus(focused) && !isStillFocusable(focused)) {
    blurFocusedElement(focused, null);
  }
}

const DISABLEABLE_CONTROLS = new Set(["button", "input", "select", "textarea"]);

/** The checks focusElement makes, for an element that has focus. */
function isStillFocusable(element: Element): boolean {
  return (
    isFocusableArea(element) &&
    !(
      element instanceof HTMLElement &&
      DISABLEABLE_CONTROLS.has(element.localName) &&
      isDisabledFormElement(element)
    ) &&
    !isInertElement(element) &&
    isRenderedForFocus(element)
  );
}

/**
 * Chromium blurs the focused element at once, not at the next rendering step, when it
 * gets a `hidden` attribute (even one its style overrides), and when a change to its
 * `tabindex` or `contenteditable` leaves it unfocusable.
 */
export function blurAfterFocusAttributeChange(
  element: Element,
  name: string,
  removed: boolean
): void {
  if (
    ((name === "hidden" && !removed) ||
      ((name === "tabindex" || name === "contenteditable") && !isStillFocusable(element))) &&
    element.ownerDocument?._activeElementRaw() === element &&
    isConnectedForFocus(element)
  ) {
    blurFocusedElement(element, null);
  }
}

/**
 * Chromium blurs a focused form control in a fieldset that becomes disabled at once,
 * not at the next rendering step as for the control's own `disabled`.
 */
export function blurFocusInDisabledFieldset(fieldset: Element): void {
  const focused = fieldset.ownerDocument?._activeElementRaw();
  if (
    focused instanceof HTMLElement &&
    focused !== fieldset &&
    fieldset.contains(focused) &&
    isConnectedForFocus(focused) &&
    isDisabledFormElement(focused)
  ) {
    blurFocusedElement(focused, null);
  }
}

/** blurRemovedFocus for all of `parent`'s children, as innerHTML and replaceChildren remove. */
export function blurRemovedFocusInChildren(parent: Node): void {
  // This runs before removing every child of `parent`: their scroll offsets go too.
  resetRemovedScrollOffsets(parent, true);
  removeActiveChildren(parent);
  const focused = parent.ownerDocument?._activeElementRaw();
  if (!focused || !parent.isConnected) {
    return;
  }
  // The child of `parent` the focused element is in; `parent`'s own shadow tree stays.
  for (let current: Node | null = focused; current;) {
    if (current.parentNode === parent) {
      blurFocusedElement(focused, null, true);
      return;
    }
    current = current instanceof ShadowRoot ? current.host : current.parentNode;
  }
}

function blurFocusedElement(
  element: Element,
  relatedTarget: Element | null,
  removing = false
): void {
  // Focus moving to another element updates styles once it moved (focusElement).
  const moving = relatedTarget !== null;
  // A text control the user edited fires change as it loses focus, before blur.
  commitPendingChange(element);
  if (element instanceof HTMLIFrameElement && !removing) {
    // When leaving a frame Chromium blurs its focused control first, while
    // both documents still have focus. A blur handler can redirect focus.
    const child = element._focusedDocument();
    const active = child?._activeElementRaw();
    if (active && child) {
      blurFocusedElement(active, null);
      if (element.ownerDocument?._activeElementRaw() !== element || child._activeElementRaw())
        return;
    }
  }
  if (element instanceof HTMLIFrameElement && pointerFocusedFrames.delete(element)) {
    element.ownerDocument?._setActiveElement(null);
    if (removing && element.ownerDocument) unfocusedDocuments.add(element.ownerDocument);
    element._setWindowFocus(false, removing);
    if (!moving && element.ownerDocument) updateStyleAfterFocus(element.ownerDocument);
    return;
  }
  if (removing && element instanceof HTMLIFrameElement && element.ownerDocument) {
    element.ownerDocument._setActiveElement(null);
    unfocusedDocuments.add(element.ownerDocument);
    element._setWindowFocus(false, true);
  } else {
    if (element instanceof HTMLIFrameElement) {
      element._setWindowFocus(false);
      if (element.ownerDocument?._activeElementRaw() !== element) {
        return;
      }
    }
    element.ownerDocument?._setActiveElement(null);
  }
  // Chromium's <button>, checkbox and radio stop being :active as they lose focus.
  blurActive(element);
  element.dispatchEvent(trustedEvent(new FocusEvent("blur", { composed: true, relatedTarget })));
  // When a blur handler moved focus, focusout has no relatedTarget (Chromium).
  if (relatedTarget && element.ownerDocument?._activeElementRaw()) {
    relatedTarget = null;
  }
  element.dispatchEvent(
    trustedEvent(new FocusEvent("focusout", { bubbles: true, composed: true, relatedTarget }))
  );
  if (!moving && element.ownerDocument) {
    updateStyleAfterFocus(element.ownerDocument);
  }
}

/**
 * Whether an element with this computed style skips its contents' rendering:
 * `content-visibility: hidden` on a box that can be size-contained. Chromium 158 leaves the
 * contents of other boxes rendered (and focusable).
 */
export function hidesContents(style: {
  display: string;
  getPropertyValue(name: string): string;
}): boolean {
  return (
    style.getPropertyValue("content-visibility") === "hidden" &&
    !uncontainedDisplays.has(style.display)
  );
}

/**
 * A focusable area must be being rendered, as Chromium requires: not under display: none
 * or another element's content-visibility: hidden, with visibility: visible, and with a
 * box of its own (Chromium 158 doesn't focus an element with display: contents, though
 * its children can take focus). An area element has no box; Chromium focuses it when an
 * image that uses its map is rendered. Reads the runtime's computed styles, not the
 * page-replaceable getComputedStyle.
 */
function isRenderedForFocus(element: Element): boolean {
  if (element.localName === "area" && element.namespaceURI === HTML_NAMESPACE) {
    const image = imageUsingMap(element);
    return image !== null && isRenderedForFocus(image);
  }
  if (!hasManualSlotAssignments()) {
    const fast = sheetlessIsRendered(element);
    if (fast !== null) {
      return fast;
    }
  }
  const own = computedStyleFor(element);
  // The same checks as checkVisibility({ visibilityProperty: true }) without layout boxes
  // (display: contents or a visibility other than visible on it, display: none on it or a
  // flat-tree ancestor, content-visibility: hidden on an ancestor), which Stylo answers in
  // one native call instead of a computed style per ancestor. native-core's flat tree
  // doesn't follow manual slot assignment (HTMLSlotElement.assign), so once a page uses
  // it, the walk below follows assignedSlot instead.
  if (!hasManualSlotAssignments()) {
    const visible = styloCheckVisibility(own, 1 | 4);
    if (visible !== null) {
      return visible;
    }
  }
  if (own.visibility === "hidden" || own.visibility === "collapse" || own.display === "contents") {
    return false;
  }
  for (let current: Element | null = element; current; current = flatParent(current)) {
    const style = current === element ? own : computedStyleFor(current);
    if (style.display === "none") {
      return false;
    }
    if (current !== element && hidesContents(style)) {
      return false;
    }
  }
  return true;
}

/** The first img element in `area`'s tree whose usemap names the area's map. */
function imageUsingMap(area: Element): Element | null {
  const map = area.closest("map");
  const name = (map && getAttributeOf(map, "name")) || map?.id;
  if (!map || !name) {
    return null;
  }
  const root = map.getRootNode() as unknown as { querySelectorAll?(s: string): Iterable<Element> };
  for (const image of root.querySelectorAll?.("img[usemap]") ?? []) {
    if (getAttributeOf(image, "usemap") === `#${name}`) {
      return image;
    }
  }
  return null;
}

export function isConnectedForFocus(element: Element): boolean {
  if (element.isConnected) {
    return true;
  }
  const root = element.getRootNode();
  return root instanceof ShadowRoot && isConnectedForFocus(root.host);
}

export function documentActiveElement(element: Element): Element {
  let active = element;
  let root = active.getRootNode();
  while (root instanceof ShadowRoot) {
    active = root.host;
    root = active.getRootNode();
  }
  return active;
}

export function isValidContentEditableValue(value: string): boolean {
  return value === "true" || value === "false" || value === "plaintext-only" || value === "inherit";
}

/** The elements whose tabIndex defaults to 0. */
const DEFAULT_FOCUSABLE_ELEMENTS = new Set([
  "button",
  "input",
  "select",
  "textarea",
  "iframe",
  "area",
  "audio",
  "object",
  "a",
  "video"
]);

export function defaultTabIndexFor(element: HTMLElement): number {
  const localName = element.localName;
  if (DEFAULT_FOCUSABLE_ELEMENTS.has(localName)) {
    return 0;
  }
  // The summary for its parent details, its first summary child, is focusable.
  return localName === "summary" && isMainSummary(element) ? 0 : -1;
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

export function reportInvalidIframeSandboxFlags(element: HTMLElement, value: string): void {
  const invalid = Array.from(new Set(value.split(/\s+/).filter(Boolean))).filter(
    (flag) => !validIframeSandboxFlags.has(flag)
  );
  if (invalid.length === 0) {
    return;
  }
  const quoted = invalid.map((flag) => `'${flag}'`).join(", ");
  const description =
    invalid.length === 1
      ? `${quoted} is an invalid sandbox flag.`
      : `${quoted} are invalid sandbox flags.`;
  const printer = element.ownerDocument?._associatedWindow[HAPPY_DOM_API].virtualConsolePrinter;
  printer?._clear();
  printer?._write(`Error while parsing the 'sandbox' attribute: ${description}`);
}

/** Documents that ever showed a modal dialog, so other documents skip the inert check. */
const modalDocuments = new WeakSet<Document>();

export function noteModalDocument(document: Document): void {
  modalDocuments.add(document);
}

/** The topmost modal dialog, which blocks the rest of the document. */
export function topmostModalDialog(document: Document): Element | null {
  const ids: number[] = document._native.topLayer();
  for (let index = ids.length - 1; index >= 0; index--) {
    if (ids[index]! < 0) {
      return document._wrap(-ids[index]!) as Element;
    }
  }
  return null;
}

/**
 * Whether a modal dialog blocks `element`: while one is open, everything outside the
 * topmost modal dialog's subtree is inert, popovers shown above it included (Chromium
 * 158). Costs one native call, only in documents that ever showed a modal dialog.
 */
export function isBlockedByModalDialog(element: Element): boolean {
  const document = element.ownerDocument;
  if (!document || !modalDocuments.has(document)) {
    return false;
  }
  const modal = topmostModalDialog(document);
  return modal !== null && !isShadowIncludingInclusiveAncestor(modal, element);
}

/**
 * Whether `element` is inert: under an inert attribute, or outside the topmost modal
 * dialog while one is open.
 */
function isInertElement(element: Element): boolean {
  if (isBlockedByModalDialog(element)) {
    return true;
  }
  let current: Element | null = element;
  while (current) {
    // The attribute, not the `inert` property, which a page can replace (Base UI's
    // FloatingFocusManager tests set HTMLElement.prototype.inert).
    if (current instanceof HTMLElement && hasAttributeOf(current, "inert")) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

const ATTRIBUTE_BACKED_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "hidden",
  "image",
  "radio",
  "reset",
  "submit"
]);
const TEXT_SELECTION_INPUT_TYPES = new Set(["password", "search", "tel", "text", "url"]);

export function isAttributeBackedInputType(type: string): boolean {
  return ATTRIBUTE_BACKED_INPUT_TYPES.has(type);
}

export function isTextSelectionInputType(type: string): boolean {
  return TEXT_SELECTION_INPUT_TYPES.has(type);
}

export function isTextSelectionElement(element: HTMLElement): boolean {
  if (element.localName === "textarea") {
    return true;
  }
  return element.localName === "input" && isTextSelectionInputType(element.type.toLowerCase());
}

/**
 * A selection offset clamped to `length`. An offset that was never set is
 * 0; others convert as WebIDL's unsigned long, so -1 is 2^32 - 1.
 */
export function clampSelectionOffset(value: unknown, length: number): number {
  // A control's selection starts at offset 0, as in Chromium, until script
  // sets the value (which moves it to the end) or the selection.
  if (value === undefined) {
    return 0;
  }
  return Math.min(Number(value) >>> 0, length);
}

/**
 * Moves the caret to the end of a text control's new value. With
 * `previousValue`, a value that did not change keeps the selection, as the
 * HTML value setter does.
 */
export function setSelectionToEnd(element: HTMLElement, previousValue?: string): void {
  const length = element.value.length;
  if (previousValue !== undefined && previousValue === element.value) {
    return;
  }
  const state = getHTMLElementState(element);
  const before = selectionKey(state);
  state.selectionStart = length;
  state.selectionEnd = length;
  state.selectionDirection = "none";
  state.selectionValueLength = length;
  noteSelectionChange(element, before);
}

const hostIsMac = hostOS() === "darwin";

/**
 * A text control's selection direction as script reads it. Chromium off macOS has no
 * directionless selection, so "none" reads "forward" there (its editing behavior, which
 * follows the real platform, not the user agent; the HTML Standard allows it). The stored
 * "none" still marks a caret the value setter put at the end (syncSelectionForCurrentValue).
 */
export function exposedSelectionDirection(direction: string | undefined): string {
  const value = direction ?? "none";
  return value === "none" && !hostIsMac ? "forward" : value;
}

/**
 * The selection of `state` as script sees it, for telling whether an update changed it:
 * "none" and "forward" off macOS are the same selection, with no select or
 * selectionchange between them.
 */
export function selectionKey(state: {
  selectionStart?: number;
  selectionEnd?: number;
  selectionDirection?: string;
}): string {
  return `${state.selectionStart},${state.selectionEnd},${exposedSelectionDirection(state.selectionDirection)}`;
}

const pendingSelectionChanges = new WeakSet<HTMLElement>();
let selectionChangesHeld = 0;

const pendingSelectEvents = new WeakSet<HTMLElement>();
const UNSET_SELECTION = selectionKey({});
const COLLAPSED_AT_START = selectionKey({ selectionStart: 0, selectionEnd: 0 });

/**
 * Fires `select` at a text control whose selection an API call changed
 * from `before`, on a later task: like Chromium, a trusted event that
 * bubbles, once for any number of changes before it fires, and none when
 * the selection stayed as it was.
 */
export function noteSelectEvent(element: HTMLElement, before: string): void {
  const state = htmlElementState.get(element);
  // For select, a selection never set counts as the caret at 0
  // (`clampSelectionOffset`): Chromium fires no select for select() on an
  // empty, untouched control (it does fire selectionchange).
  if (before === UNSET_SELECTION) {
    before = COLLAPSED_AT_START;
  }
  if (!state || selectionKey(state) === before || pendingSelectEvents.has(element)) {
    return;
  }
  pendingSelectEvents.add(element);
  hostSetTimeout(() => {
    pendingSelectEvents.delete(element);
    element.dispatchEvent(trustedEvent(new Event("select", { bubbles: true })));
  }, 0);
}

/**
 * Fires `selectionchange` at a text control whose selection differs from
 * `before`, on a later task. Like Chromium, it bubbles, and a control with an
 * event already pending gets no second one; a control in a shadow tree fires
 * it at its document instead, without bubbling. Host timers carry it, so fake
 * timers do not hold it back.
 */
export function noteSelectionChange(element: HTMLElement, before: string): void {
  // Every write of a textarea's selection notes it here.
  if (element.localName === "textarea") {
    element[NODE_DOCUMENT]._textareaSelectionSet = true;
  }
  const state = htmlElementState.get(element);
  if (selectionChangesHeld > 0 || !state || selectionKey(state) === before) {
    return;
  }
  queueTextControlSelectionChange(element);
}

/**
 * Queues `selectionchange` for a text control, as noteSelectionChange does for a changed
 * selection. The page's selection moving into the control (range.ts) fires it too, as in
 * Chromium 158.
 */
export function queueTextControlSelectionChange(element: HTMLElement): void {
  // Checked before the control's own pending event, which it may have
  // queued before it moved into the shadow tree.
  if (element.getRootNode() instanceof ShadowRoot) {
    queueDocumentSelectionChange(element.ownerDocument!);
    return;
  }
  if (pendingSelectionChanges.has(element)) {
    return;
  }
  pendingSelectionChanges.add(element);
  hostSetTimeout(() => {
    pendingSelectionChanges.delete(element);
    element.dispatchEvent(trustedEvent(new Event("selectionchange", { bubbles: true })));
  }, 0);
}

/**
 * Runs `update` without noting selection changes, then notes one if the
 * selection ends up different: Chromium fires `selectionchange` for
 * setRangeText() only when the selection moved, not for the steps between.
 */
export function updateSelectionAtomically(element: HTMLElement, update: () => void): void {
  syncSelectionForCurrentValue(element);
  const before = selectionKey(getHTMLElementState(element));
  selectionChangesHeld += 1;
  try {
    update();
  } finally {
    selectionChangesHeld -= 1;
  }
  noteSelectionChange(element, before);
}

/** A clean textarea a mutation may change, with its value and the length between steps. */
export interface TextareaChildrenChange {
  textarea: HTMLElement;
  value: string;
  /** The value's length after the removals of a remove-then-insert step, or -1. */
  through: number;
}

/**
 * The value of a textarea whose value follows its children (not dirty) and whose
 * selection was set, else undefined: no other textarea's selection can move.
 */
function cleanTextareaValue(node: Node | null): string | undefined {
  if (!(node instanceof HTMLTextAreaElement)) {
    return undefined;
  }
  const state = htmlElementState.get(node);
  if (
    state === undefined ||
    (state.value !== undefined && state.value !== null) ||
    (state.selectionStart === undefined && state.selectionEnd === undefined)
  ) {
    return undefined;
  }
  return node.value;
}

/**
 * Before a mutation of `parent`'s children, the clean textareas it changes: `parent`,
 * and any textarea a moved Text node leaves. `inserted` is the node or nodes going in,
 * `replaced` the child replaceChild() takes out; `replaceAll` removes every child first
 * (innerHTML, replaceChildren(), textContent). Chromium runs a textarea's children
 * changed steps after each removal and insertion, so a replacement clamps the selection
 * to the value between them. Pass the result, unless null, to
 * `textareasChildrenChanged` after the mutation. Call only while the document's
 * `_textareaSelectionSet` is set.
 */
export function textareaChildrenChanges(
  parent: Node | null,
  inserted: Node | readonly (Node | string)[] | null,
  replaced: Node | null,
  replaceAll: boolean
): TextareaChildrenChange[] | null {
  const value = cleanTextareaValue(parent);
  let through = value === undefined ? -1 : replaceAll ? 0 : value.length;
  if (value !== undefined && !replaceAll && replaced instanceof Text) {
    through -= valueLength(replaced.data);
  }
  let changes: TextareaChildrenChange[] | null = null;
  const count = inserted === null ? 0 : inserted instanceof Node ? 1 : inserted.length;
  for (let index = 0; index < count; index++) {
    const node = inserted instanceof Node ? inserted : inserted![index];
    // replaceChild(node, node) takes the node out and puts it back: one removal.
    if (!(node instanceof Text) || node === replaced) {
      continue;
    }
    // A Text node moved here leaves its parent first.
    const from = node.parentNode;
    if (from === null) {
      continue;
    }
    if (from === parent) {
      if (value !== undefined && !replaceAll) {
        through -= valueLength(node.data);
      }
      continue;
    }
    const fromValue = cleanTextareaValue(from);
    if (fromValue !== undefined) {
      (changes ??= []).push({ textarea: from as HTMLElement, value: fromValue, through: -1 });
    }
  }
  if (value !== undefined) {
    (changes ??= []).push({
      textarea: parent as HTMLElement,
      value,
      through: through === value.length ? -1 : through
    });
  }
  return changes;
}

/** The length `text` adds to a textarea's API value, which turns CRLF and CR into LF. */
export function valueLength(text: string): number {
  return text.includes("\r") ? text.replace(/\r\n?/g, "\n").length : text.length;
}

/** After a mutation, runs the children changed steps `textareaChildrenChanges` found. */
export function textareasChildrenChanged(changes: readonly TextareaChildrenChange[]): void {
  for (const change of changes) {
    textareaChildrenChanged(change.textarea, change.value, change.through);
  }
}

/**
 * A textarea's children changed (the HTML "children changed steps"). A dirty value
 * doesn't follow them, so its selection stays where it is. A clean value follows the
 * child text content: when a step changed it, Chromium clamps the selection to the new
 * value (to `through` first, the value between a removal and an insertion) and resets
 * its direction; a change that leaves the value as it was keeps the selection. Without
 * `previousValue` (a form reset), the selection is clamped. A selection never set stays
 * unset: it already reads as 0, and Chromium fires no selectionchange for it.
 */
export function textareaChildrenChanged(
  textarea: HTMLElement,
  previousValue?: string,
  through = -1
): void {
  const state = getHTMLElementState(textarea);
  if (
    (state.value !== undefined && state.value !== null) ||
    (state.selectionStart === undefined && state.selectionEnd === undefined)
  ) {
    return;
  }
  const value = textarea.value;
  if (through < 0 && value === previousValue) {
    return;
  }
  const length = value.length;
  const bound = through < 0 ? length : Math.min(through, length);
  const before = selectionKey(state);
  const start = clampSelectionOffset(state.selectionStart, bound);
  state.selectionStart = start;
  state.selectionEnd = Math.max(start, clampSelectionOffset(state.selectionEnd, bound));
  state.selectionDirection = "none";
  state.selectionValueLength = length;
  noteSelectionChange(textarea, before);
}

export function syncSelectionForCurrentValue(element: HTMLElement): void {
  // A textarea's value changes only through its value setter, editing, which set the
  // selection themselves, or its children, which keep it (textareaChildrenChanged).
  if (element.localName === "textarea") {
    return;
  }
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

// --- Sequential focus navigation (Tab, Shift+Tab) ---

/**
 * Where sequential navigation starts when nothing is focused: the node the user's
 * pointer pressed, or where the focused element was removed from (Chromium's sequential
 * focus navigation starting point). A position in `parent` just after `after` (at its
 * start for null), held as plain references (no live range to update on every mutation)
 * and checked when Tab reads it: content inserted later after the position stays after
 * it, as with Chromium's live range. One per document, set by such a press or removal.
 */
interface StartingPoint {
  parent: Node;
  after: Node | null;
}

const startingPoints = new WeakMap<Document, StartingPoint>();

/** Sets the starting point at the start of `node`, or where it is with `before`. */
export function setSequentialFocusStartingPoint(node: Node, before = false): void {
  const document = node.ownerDocument;
  if (!document) {
    return;
  }
  if (before) {
    if (node.parentNode) {
      startingPoints.set(document, { parent: node.parentNode, after: node.previousSibling });
    }
    return;
  }
  startingPoints.set(document, { parent: node, after: null });
}

function clearSequentialFocusStartingPoint(document: Document): void {
  if (startingPoints.has(document)) {
    startingPoints.delete(document);
  }
}

/** The starting point, if it's still a position in the document. */
function startingPointFor(document: Document): StartingPoint | null {
  const point = startingPoints.get(document);
  if (!point || !point.parent.isConnected) {
    return null;
  }
  return point.after && point.after.parentNode !== point.parent
    ? { parent: point.parent, after: null }
    : point;
}

/** Whether `element` comes before `point` in tree order (shadow content at its host). */
function precedesPoint(element: Element, point: StartingPoint): boolean {
  const node = retargetInto(element, point.parent.getRootNode());
  if (!node) {
    return false;
  }
  const PRECEDING = 2;
  const reference = point.after ?? point.parent;
  return (
    node === reference ||
    (point.after !== null && point.after.contains(node)) ||
    (reference.compareDocumentPosition(node) & PRECEDING) !== 0
  );
}

/** An element's tabindex, or its default (0 for a focusable area); null when it has none. */
function sequentialTabIndex(element: Element): number | null {
  const attribute = getAttributeOf(element, "tabindex");
  if (attribute !== null && /^\s*[+-]?\d+/.test(attribute)) {
    return Number.parseInt(attribute, 10);
  }
  return isFocusableArea(element) || isKeyboardFocusableScroller(element) ? 0 : null;
}

/**
 * Chromium 158 makes a scroll container keyboard focusable when it has scrollable
 * overflow and nothing focusable inside (KeyboardFocusableScrollers). Without layout
 * nothing overflows, so none is.
 */
function isKeyboardFocusableScroller(element: Element): boolean {
  if (!(element instanceof HTMLElement)) {
    return false;
  }
  const style = computedStyleFor(element);
  const scrolls = (value: string) => value === "auto" || value === "scroll";
  if (
    !scrolls(style.getPropertyValue("overflow-x")) &&
    !scrolls(style.getPropertyValue("overflow-y"))
  ) {
    return false;
  }
  if (element.scrollHeight <= element.clientHeight && element.scrollWidth <= element.clientWidth) {
    return false;
  }
  return firstInFlatSubtree(element, (child) => isFocusableArea(child) && canFocus(child)) === null;
}

function shadowRootOf(element: Element): ShadowRoot | null {
  const shadowRoot = (element as unknown as Record<symbol, unknown>)[elementShadowRootSymbol];
  return shadowRoot instanceof ShadowRoot ? shadowRoot : null;
}

function isScopeSlot(element: Element): boolean {
  return (
    element.localName === "slot" &&
    element.namespaceURI === HTML_NAMESPACE &&
    element.getRootNode() instanceof ShadowRoot
  );
}

interface ScopeEntry {
  element: Element;
  tabIndex: number;
}

/**
 * Collects a focus scope's entries in tree order: its elements with a tabindex, and the
 * shadow hosts and slots that open scopes of their own (whose light children belong to
 * the slots they're assigned to, not here).
 */
function collectScope(nodes: Iterable<Node>, entries: ScopeEntry[]): void {
  for (const element of scopeCandidates(nodes)) {
    const tabIndex = sequentialTabIndex(element);
    if (shadowRootOf(element) || isScopeSlot(element)) {
      if (tabIndex === null || tabIndex >= 0) {
        entries.push({ element, tabIndex: tabIndex ?? 0 });
      }
    } else if (tabIndex !== null && tabIndex >= 0) {
      entries.push({ element, tabIndex });
    }
  }
}

/**
 * The elements of `nodes`' inclusive subtrees that collectScope checks, in tree order:
 * the hosts and slots that open scopes of their own (whose subtrees are left out) and the
 * elements that can have a sequential tabindex. native-core picks them in one call from
 * their names, attributes and overflow styles, instead of a walk over every element's
 * wrapper. In designMode every element is editable, so the walk checks them all.
 */
function scopeCandidates(nodes: Iterable<Node>): Element[] {
  const list = [...nodes];
  const document = list[0]?.ownerDocument;
  if (!document) {
    return [];
  }
  if (designModeDocuments.has(document)) {
    const all: Element[] = [];
    walkScope(list, all);
    return all;
  }
  // The style syncs getComputedStyle makes (focus, form controls) before native-core
  // reads overflow styles.
  const root = document.documentElement;
  if (root) {
    computedStyleFor(root);
  }
  const ids = document._native.focusScopeCandidates(
    list.map((node) => node._nativeId),
    document._styleVersion()
  );
  return ids.map((id) => document._wrap(id) as Element);
}

function walkScope(nodes: Iterable<Node>, out: Element[]): void {
  for (const node of nodes) {
    if (node.nodeType !== 1) {
      continue;
    }
    const element = node as Element;
    out.push(element);
    if (!shadowRootOf(element) && !isScopeSlot(element)) {
      walkScope(element.childNodes, out);
    }
  }
}

/**
 * A scope's elements in sequential navigation order (positive tabindex values first,
 * ascending, then the rest in tree order), each nested scope in its owner's place.
 */
function scopeOrder(nodes: Iterable<Node>, order: Element[]): void {
  const entries: ScopeEntry[] = [];
  collectScope(nodes, entries);
  const positive = entries.filter((entry) => entry.tabIndex > 0);
  positive.sort((a, b) => a.tabIndex - b.tabIndex);
  for (const { element } of [...positive, ...entries.filter((entry) => entry.tabIndex === 0)]) {
    const shadowRoot = shadowRootOf(element);
    if (shadowRoot) {
      // A host that delegates focus is skipped for its contents.
      // canFocus() checks isFocusableArea() first for a host that doesn't delegate focus.
      if (!shadowRoot.delegatesFocus && canFocus(element)) {
        order.push(element);
      }
      scopeOrder(shadowRoot.childNodes, order);
    } else if (isScopeSlot(element)) {
      const assigned = (element as unknown as { assignedNodes(): Node[] }).assignedNodes();
      scopeOrder(assigned.length ? assigned : element.childNodes, order);
    } else if (canFocus(element)) {
      order.push(element);
    }
  }
}

function radioGroupKey(element: Element): string | null {
  if (element.localName !== "input" || element.namespaceURI !== HTML_NAMESPACE) {
    return null;
  }
  const input = element as unknown as { type: string; name: string };
  return input.type.toLowerCase() === "radio" && input.name ? input.name : null;
}

/**
 * Radio buttons in a named group take one Tab stop, as in Chromium: the checked one;
 * with none checked, any of them unless focus is already in the group.
 */
function filterRadioGroups(order: Element[], active: Element | null): Element[] {
  const groups = new Map<string, Element[]>();
  for (const element of order) {
    const name = radioGroupKey(element);
    if (name !== null) {
      const form = (element as unknown as { form: Element | null }).form;
      const key = `${name}\u0000`;
      const members = groups.get(key) ?? [];
      // Groups are per form owner and tree.
      if (
        members.length &&
        ((members[0] as unknown as { form: Element | null }).form !== form ||
          members[0].getRootNode() !== element.getRootNode())
      ) {
        groups.set(`${key}${groups.size}`, [element]);
      } else {
        members.push(element);
        groups.set(key, members);
      }
    }
  }
  if (!groups.size) {
    return order;
  }
  const skip = new Set<Element>();
  for (const members of groups.values()) {
    const checked = members.find((member) => (member as unknown as { checked: boolean }).checked);
    for (const member of members) {
      if (
        checked
          ? member !== checked
          : active !== null && members.includes(active) && member !== active
      ) {
        skip.add(member);
      }
    }
  }
  return order.filter((element) => !skip.has(element));
}

/**
 * `node` retargeted against `root`'s tree: `node`, or the host of its tree, repeatedly,
 * until in it; null when no host is.
 */
function retargetInto(node: Node, root: Node): Node | null {
  for (let current: Node | null = node; current;) {
    const currentRoot = current.getRootNode();
    if (currentRoot === root) {
      return current;
    }
    current = currentRoot instanceof ShadowRoot ? currentRoot.host : null;
  }
  return null;
}

/**
 * Tab (or Shift+Tab with `backward`) as Chromium's default action: focus moves from
 * the focused element, or from the sequential focus navigation starting point, to the
 * next element in sequential navigation order, with a focus ring, selecting an input's
 * text. Past the last element focus leaves the page (the body is active); the next Tab
 * starts again from the first. Returns the element focused, if any.
 */
export function sequentialFocusNavigation(document: Document, backward: boolean): Element | null {
  let active: Element | null = document._activeElementRaw();
  while (active) {
    const inner = shadowRootOf(active)?.activeElement ?? null;
    if (!inner || inner === active) {
      break;
    }
    active = inner;
  }
  if (active === document.body) {
    active = null;
  }
  const order = filterRadioGroups(sequentialOrder(document), active);
  let target: Element | null = null;
  const index = active ? order.indexOf(active) : -1;
  if (index !== -1) {
    target = order[index + (backward ? -1 : 1)] ?? null;
  } else {
    let point: StartingPoint | null = null;
    if (active) {
      const host = retargetInto(active, document);
      if (host?.parentNode) {
        point = { parent: host.parentNode, after: host.previousSibling };
      }
    } else {
      point = startingPointFor(document);
    }
    if (!point) {
      target = (backward ? order[order.length - 1] : order[0]) ?? null;
    } else if (backward) {
      for (let i = order.length - 1; i >= 0 && !target; i--) {
        if (precedesPoint(order[i], point)) {
          target = order[i];
        }
      }
    } else {
      target = order.find((element) => !precedesPoint(element, point!)) ?? null;
    }
  }
  document._noteUserInput("keyboardFocus");
  if (!target) {
    const focused = document._activeElementRaw();
    if (focused && focused !== document.body) {
      blurElement(focused);
    }
    clearSequentialFocusStartingPoint(document);
    return null;
  }
  const before = document._activeElementRaw();
  focusElement(target, true);
  // Chromium scrolls the newly focused element into view, as focus() does.
  if (document._activeElementRaw() === target && target !== before && nativeScrolling(target)) {
    scrollIntoViewIfNeeded(target);
  }
  // Chromium selects all of an input's text on Tab (a textarea keeps its selection).
  if (
    target.localName === "input" &&
    target instanceof HTMLElement &&
    isTextSelectionElement(target) &&
    document._activeElementRaw() !== null
  ) {
    (target as unknown as { select(): void }).select();
  }
  return target;
}

function sequentialOrder(document: Document): Element[] {
  const order: Element[] = [];
  scopeOrder(document.childNodes, order);
  return order;
}

// --- change for the user's edits ---

// Text controls the user edited since their last change event, with the value they had
// then. Created by the first user edit (editing/editing.ts).
let pendingChanges: WeakMap<Element, string> | null = null;

/** The user edited `element`, whose value was `before`: change fires when it's committed. */
export function notePendingChange(element: Element, before: string): void {
  pendingChanges ??= new WeakMap();
  if (!pendingChanges.has(element)) {
    pendingChanges.set(element, before);
  }
}

/** The value `element` had at its last change event, while the user's edits are pending. */
export function pendingChangeValue(element: Element): string | undefined {
  return pendingChanges?.get(element);
}

/** Script set the value: no change event for the edits before it. */
export function clearPendingChange(element: Element): void {
  pendingChanges?.delete(element);
}

/**
 * Commits the user's edits to `element` (focus leaving it, Enter in an input): change
 * fires if its value differs from the last committed one. With `later`, the entry is
 * taken now and the returned function fires it.
 */
export function commitPendingChange(element: Element): void;
export function commitPendingChange(element: Element, later: true): () => void;
export function commitPendingChange(element: Element, later = false): (() => void) | void {
  const before = pendingChanges?.get(element);
  if (before === undefined) {
    return later ? () => {} : undefined;
  }
  pendingChanges!.delete(element);
  const fire = () => {
    if ((element as unknown as { value: string }).value !== before) {
      element.dispatchEvent(trustedEvent(new Event("change", { bubbles: true })));
    }
  };
  if (later) {
    return fire;
  }
  fire();
}
