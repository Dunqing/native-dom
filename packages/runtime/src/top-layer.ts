/**
 * `<dialog>` and popovers: showModal()/show()/close()/requestClose(), the popover
 * states with showPopover()/hidePopover()/togglePopover(), beforetoggle/toggle/cancel/
 * close events, the top layer (`:modal`, `:popover-open`), modal focus and inertness,
 * and the user's close requests (Escape) and light dismiss. Behavior follows Chromium
 * 158 where it and the HTML Standard differ; those places are labeled.
 *
 * Memory: native-core keeps the top layer (one ordered list, empty until a test shows a
 * dialog or popover). The runtime keeps nothing for an element until it is shown
 * (`elementStates`, a WeakMap entry freed with the element) and nothing for a document
 * until its user input reaches an open dialog or popover (`documentStates`).
 */
import {
  getAttributeOf,
  hasAttributeOf,
  removeAttributeOf,
  setAttributeOf
} from "./attribute-access.js";
import { HTML_NAMESPACE } from "./dom/node-helpers.js";
import { isShadowIncludingInclusiveAncestor } from "./dom-utils.js";
import { DOMException } from "./errors.js";
import { Event, trustedEvent } from "./events/event.js";
import {
  dialogFocusDelegate,
  focusElement,
  noteModalDocument,
  topmostModalDialog,
  isConnectedForFocus,
  popoverAutofocusDelegate
} from "./html-interaction.js";
import { HTMLElement, type Document, type Element, type Node } from "./index.js";
import { NODE_DOCUMENT, NODE_ID } from "./internal-symbols.js";
import { flatParent } from "./layout/scrolling.js";

const hostSetTimeout = globalThis.setTimeout.bind(globalThis);
const hostClearTimeout = globalThis.clearTimeout.bind(globalThis);

export interface ToggleEventInit {
  bubbles?: boolean;
  cancelable?: boolean;
  composed?: boolean;
  oldState?: string;
  newState?: string;
  source?: Element | null;
}

export class ToggleEvent extends Event {
  #oldState: string;
  #newState: string;
  #source: Element | null;

  constructor(type: string, init?: ToggleEventInit | null) {
    super(type, init ?? undefined);
    this.#oldState = String(init?.oldState ?? "");
    this.#newState = String(init?.newState ?? "");
    this.#source = init?.source ?? null;
  }

  get oldState(): string {
    return this.#oldState;
  }

  get newState(): string {
    return this.#newState;
  }

  get source(): Element | null {
    return this.#source;
  }

  get [Symbol.toStringTag](): string {
    return "ToggleEvent";
  }
}

export interface CommandEventInit {
  bubbles?: boolean;
  cancelable?: boolean;
  composed?: boolean;
  command?: string;
  source?: Element | null;
}

export class CommandEvent extends Event {
  #command: string;
  #source: Element | null;

  constructor(type: string, init?: CommandEventInit | null) {
    super(type, init ?? undefined);
    this.#command = String(init?.command ?? "");
    this.#source = init?.source ?? null;
  }

  get source(): Element | null {
    return this.#source;
  }

  get command(): string {
    return this.#command;
  }

  get [Symbol.toStringTag](): string {
    return "CommandEvent";
  }
}

/** What the runtime keeps for a dialog or popover once it has been shown. */
interface TopLayerElementState {
  /** The element focused when it was shown, to restore on close or hide. */
  previouslyFocused: Element | null;
  /** The popover's invoker (`source`, or the button whose popovertarget showed it). */
  invoker: Element | null;
  /** The queued toggle event: its timer and the old state it carries. */
  toggleTimer: ReturnType<typeof setTimeout> | undefined;
  toggleOldState: string;
  toggleNewState: string;
  /** Inside showPopover/hidePopover's beforetoggle, to refuse a nested show or hide. */
  changing: boolean;
  /** The user activation count when a cancel event last fired for this open dialog. */
  cancelAtActivation: number;
}

/** What the runtime keeps for a document once user input reaches its top layer. */
interface TopLayerDocumentState {
  /** Counts the user's activation-triggering input (presses, keys other than Escape). */
  activations: number;
  /** The topmost clicked popover at the user's last pointerdown, for light dismiss. */
  pointerdownPopover: Element | null;
  /** The dialog the user's last pointerdown was in, for dialog light dismiss. */
  pointerdownDialog: Element | null;
  /** An Escape keydown from automation that stands for the user's is being dispatched. */
  userEscape: boolean;
}

const elementStates = new WeakMap<Element, TopLayerElementState>();
const documentStates = new WeakMap<Document, TopLayerDocumentState>();

function elementState(element: Element): TopLayerElementState {
  let state = elementStates.get(element);
  if (!state) {
    state = {
      previouslyFocused: null,
      invoker: null,
      toggleTimer: undefined,
      toggleOldState: "",
      toggleNewState: "",
      changing: false,
      cancelAtActivation: -1
    };
    elementStates.set(element, state);
  }
  return state;
}

function documentState(document: Document): TopLayerDocumentState {
  let state = documentStates.get(document);
  if (!state) {
    state = {
      activations: 0,
      pointerdownPopover: null,
      pointerdownDialog: null,
      userEscape: false
    };
    documentStates.set(document, state);
  }
  return state;
}

function nativeId(element: Element): number {
  return (element as unknown as { [NODE_ID]: number })[NODE_ID];
}

function nativeOf(element: Element) {
  return (element as unknown as { [NODE_DOCUMENT]: Document })[NODE_DOCUMENT]._native;
}

/** An HTML element's popover attribute state, or null for no popover. */
export function popoverState(element: Element): "auto" | "manual" | "hint" | null {
  if (element.namespaceURI !== HTML_NAMESPACE) {
    return null;
  }
  const value = getAttributeOf(element, "popover");
  if (value === null) {
    return null;
  }
  return stateOf(value);
}

export function isPopoverShowing(element: Element): boolean {
  return nativeOf(element).isPopoverOpen(nativeId(element));
}

export function isModalDialog(element: Element): boolean {
  return nativeOf(element).isDialogModal(nativeId(element));
}

/** The document's top layer, bottom first, as [element, modal] pairs. */
function topLayer(document: Document): Array<[Element, boolean]> {
  const ids: number[] = document._native.topLayer();
  const entries: Array<[Element, boolean]> = [];
  for (const id of ids) {
    entries.push([document._wrap(Math.abs(id)) as Element, id < 0]);
  }
  return entries;
}

/** The showing auto and hint popovers, bottom first. */
function showingAutoPopovers(document: Document): Element[] {
  const popovers: Element[] = [];
  for (const id of document._native.topLayer() as number[]) {
    // Negative ids are modal dialogs.
    if (id < 0) {
      continue;
    }
    const element = document._wrap(id) as Element;
    const state = popoverState(element);
    if (state === "auto" || state === "hint") {
      popovers.push(element);
    }
  }
  return popovers;
}

/** Fills `hints` and `autos` with the showing hint and auto popovers, bottom first. */
function showingPopoverStacks(document: Document, hints: Element[], autos: Element[]): void {
  for (const id of document._native.topLayer() as number[]) {
    if (id < 0) {
      continue;
    }
    const element = document._wrap(id) as Element;
    const state = popoverState(element);
    if (state === "hint") {
      hints.push(element);
    } else if (state === "auto") {
      autos.push(element);
    }
  }
}

/**
 * Documents that ever showed a dialog or popover: the user's input (Escape, presses)
 * reaches the top layer code only in these.
 */
const activeDocuments = new WeakSet<Document>();

function domException(method: string, iface: string, message: string, name: string) {
  return new DOMException(`Failed to execute '${method}' on '${iface}': ${message}`, name);
}

function fireToggleEvent(
  element: Element,
  oldState: string,
  newState: string,
  cancelable: boolean,
  source: Element | null
): boolean {
  return element.dispatchEvent(
    trustedEvent(new ToggleEvent("beforetoggle", { cancelable, oldState, newState, source }))
  );
}

/**
 * Queues the toggle event as a task. Changes before it fires coalesce into one event
 * that keeps the first old state (as Chromium, it fires even when the states end up the
 * same). The host's timer is used so a test's fake timers don't hold it back.
 */
function queueToggleEvent(
  element: Element,
  oldState: string,
  newState: string,
  source: Element | null
): void {
  const state = elementState(element);
  if (state.toggleTimer !== undefined) {
    hostClearTimeout(state.toggleTimer);
  } else {
    state.toggleOldState = oldState;
  }
  state.toggleNewState = newState;
  state.toggleTimer = hostSetTimeout(() => {
    state.toggleTimer = undefined;
    element.dispatchEvent(
      trustedEvent(
        new ToggleEvent("toggle", {
          oldState: state.toggleOldState,
          newState: state.toggleNewState,
          source
        })
      )
    );
  }, 0);
}

// A details element's queued toggle event (HTML "details toggle task tracker"): its
// task and the old state of the first change it coalesces.
const detailsToggleTasks = new WeakMap<
  Element,
  { timer: ReturnType<typeof hostSetTimeout>; oldState: string }
>();

/**
 * The details element's attribute change steps for `open`: queues the toggle event as a task,
 * as in Chromium. Changes before it fires coalesce into one event that keeps the first old
 * state. The host's timer is used so a test's fake timers don't hold it back.
 */
export function queueDetailsToggleEvent(
  details: Element,
  oldState: string,
  newState: string
): void {
  const pending = detailsToggleTasks.get(details);
  if (pending !== undefined) {
    hostClearTimeout(pending.timer);
  }
  const firstOldState = pending?.oldState ?? oldState;
  const timer = hostSetTimeout(() => {
    detailsToggleTasks.delete(details);
    details.dispatchEvent(
      trustedEvent(new ToggleEvent("toggle", { oldState: firstOldState, newState }))
    );
  }, 0);
  detailsToggleTasks.set(details, { timer, oldState: firstOldState });
}

// Popovers ---------------------------------------------------------------------------

/** The HTML Standard's "check popover validity". */
function checkPopoverValidity(
  element: Element,
  expectedShowing: boolean,
  method: string | null
): boolean {
  if (popoverState(element) === null) {
    if (method) {
      throw domException(
        method,
        "HTMLElement",
        method === "hidePopover"
          ? 'Not supported on elements that are not popovers. This might have been the result of the "beforetoggle" event handler changing the state of this popover.'
          : "Not supported on elements that are not popovers.",
        "NotSupportedError"
      );
    }
    return false;
  }
  if (isPopoverShowing(element) !== expectedShowing) {
    return false;
  }
  if (!element.isConnected) {
    if (method) {
      throw domException(
        method,
        "HTMLElement",
        "Invalid on disconnected popover elements.",
        "InvalidStateError"
      );
    }
    return false;
  }
  if (element.localName === "dialog" && isModalDialog(element)) {
    if (method) {
      throw domException(
        method,
        "HTMLElement",
        "The dialog is already open as a dialog, and therefore cannot be opened as a popover.",
        "InvalidStateError"
      );
    }
    return false;
  }
  return true;
}

/**
 * The topmost popover ancestor of a popover being shown: the highest in the stack of
 * the showing popovers among its flat-tree ancestors and its invoker's inclusive ones.
 */
function topmostPopoverAncestor(element: Element, invoker: Element | null): Element | null {
  const document = element.ownerDocument!;
  const stack = showingAutoPopovers(document);
  if (stack.length === 0) {
    return null;
  }
  let best = -1;
  const consider = (start: Element | null) => {
    for (let node: Element | null = start; node; node = flatParent(node)) {
      const index = stack.indexOf(node);
      if (index > best) {
        best = index;
      }
    }
  };
  consider(flatParent(element));
  consider(invoker);
  return best >= 0 ? stack[best]! : null;
}

/**
 * Hides popovers above `endpoint`, topmost first, keeping Chromium's two stacks: for a
 * hint popover, the hint popovers above it; for an auto popover, every hint popover and
 * the auto popovers above it; for the document (null), all of them. With `hintsOnly`,
 * only hint popovers.
 */
function hideAllPopoversUntil(
  document: Document,
  endpoint: Element | null,
  focusPrevious: boolean,
  fireEvents: boolean,
  hintsOnly = false
): void {
  if (endpoint && !isPopoverShowing(endpoint)) {
    return;
  }
  const endpointIsHint = endpoint !== null && popoverState(endpoint) === "hint";
  // Events can show or hide popovers, so read the stack again after each hide.
  for (let guard = 0; guard < 1000; guard++) {
    const hints: Element[] = [];
    const autos: Element[] = [];
    showingPopoverStacks(document, hints, autos);
    if (endpoint && !hints.includes(endpoint) && !autos.includes(endpoint)) {
      return;
    }
    let top: Element | undefined;
    if (endpointIsHint) {
      const index = hints.indexOf(endpoint!);
      top = index < hints.length - 1 ? hints[hints.length - 1] : undefined;
    } else if (hints.length > 0) {
      top = hints[hints.length - 1];
    } else if (!hintsOnly) {
      const index = endpoint ? autos.indexOf(endpoint) : -1;
      top = index < autos.length - 1 ? autos[autos.length - 1] : undefined;
    }
    if (!top) {
      return;
    }
    hidePopover(top, focusPrevious, fireEvents, null);
  }
}

/** Hides the showing auto (not hint) popovers, topmost first, leaving hint popovers. */
function hideAutoPopoversKeepingHints(document: Document): void {
  for (let guard = 0; guard < 1000; guard++) {
    const autos: Element[] = [];
    showingPopoverStacks(document, [], autos);
    const top = autos[autos.length - 1];
    if (!top) {
      return;
    }
    hidePopover(top, false, true, null, null, true);
  }
}

export function showPopover(
  element: Element,
  method: string | null,
  invoker: Element | null
): void {
  if (!checkPopoverValidity(element, false, method)) {
    return;
  }
  const document = element.ownerDocument!;
  const state = elementState(element);
  if (state.changing) {
    if (method) {
      throw domException(
        method,
        "HTMLElement",
        "Invalid on popover elements that are being shown or hidden.",
        "InvalidStateError"
      );
    }
    return;
  }
  state.changing = true;
  let canceled: boolean;
  try {
    canceled = !fireToggleEvent(element, "closed", "open", true, invoker);
  } finally {
    state.changing = false;
  }
  if (canceled || !checkPopoverValidity(element, false, method)) {
    return;
  }
  let shouldRestoreFocus = false;
  const originalType = popoverState(element);
  if (originalType === "auto" || originalType === "hint") {
    const ancestor = topmostPopoverAncestor(element, invoker);
    if (originalType === "hint" && ancestor === null) {
      // A hint popover leaves the auto popovers open (Chromium 158).
      hideAllPopoversUntil(document, null, false, true, true);
    } else {
      if (originalType === "hint" && popoverState(ancestor!) === "hint") {
        // Chromium 158: a hint popover nested in another hides the auto popovers.
        hideAutoPopoversKeepingHints(document);
      }
      hideAllPopoversUntil(document, ancestor, false, true);
    }
    if (popoverState(element) !== originalType) {
      if (method) {
        throw domException(
          method,
          "HTMLElement",
          "The popover attribute was changed while the popover was being shown.",
          "InvalidStateError"
        );
      }
      return;
    }
    if (!checkPopoverValidity(element, false, method)) {
      return;
    }
    shouldRestoreFocus = showingAutoPopovers(document).length === 0;
  }
  const originallyFocused = document._activeElementRaw();
  activeDocuments.add(document);
  document._native.setPopoverOpen(nativeId(element), true);
  document._bumpMutationVersion(true, false);
  state.invoker = invoker;
  state.previouslyFocused = null;
  popoverFocusingSteps(element);
  if (shouldRestoreFocus && popoverState(element) !== null) {
    state.previouslyFocused = originallyFocused;
  }
  queueToggleEvent(element, "closed", "open", invoker);
}

function popoverFocusingSteps(element: Element): void {
  if (element.localName === "dialog" && element.namespaceURI === HTML_NAMESPACE) {
    dialogFocusingSteps(element);
    return;
  }
  const control = hasAttributeOf(element, "autofocus")
    ? element
    : popoverAutofocusDelegate(element);
  if (control) {
    focusElement(control);
  }
}

export function hidePopover(
  element: Element,
  focusPrevious: boolean,
  fireEvents: boolean,
  method: string | null,
  source: Element | null = null,
  keepHints = false
): void {
  if (!checkPopoverValidity(element, true, method)) {
    return;
  }
  const document = element.ownerDocument!;
  const state = elementState(element);
  if (state.changing) {
    if (method) {
      throw domException(
        method,
        "HTMLElement",
        "Invalid on popover elements that are being shown or hidden.",
        "InvalidStateError"
      );
    }
    return;
  }
  const type = popoverState(element);
  const cascade = (type === "auto" && !keepHints) || type === "hint";
  if (cascade) {
    hideAllPopoversUntil(document, element, focusPrevious, fireEvents);
    if (!checkPopoverValidity(element, true, method)) {
      return;
    }
  }
  if (fireEvents) {
    state.changing = true;
    try {
      // As Chromium, a hide from a popovertarget button carries it as the source.
      fireToggleEvent(element, "open", "closed", false, source);
    } finally {
      state.changing = false;
    }
    if (cascade) {
      hideAllPopoversUntil(document, element, focusPrevious, fireEvents);
    }
    if (!checkPopoverValidity(element, true, null)) {
      return;
    }
  }
  finishHidingPopover(element, document, state, focusPrevious, fireEvents);
}

/** Hides a popover past its events, restoring focus when it held it. */
function finishHidingPopover(
  element: Element,
  document: Document,
  state: TopLayerElementState,
  focusPrevious: boolean,
  fireEvents: boolean
): void {
  document._native.setPopoverOpen(nativeId(element), false);
  document._bumpMutationVersion(true, false);
  state.invoker = null;
  if (fireEvents) {
    queueToggleEvent(element, "open", "closed", null);
  }
  const previous = state.previouslyFocused;
  state.previouslyFocused = null;
  if (previous && focusPrevious) {
    const focused = document._activeElementRaw();
    if (focused && isShadowIncludingInclusiveAncestor(element, focused)) {
      focusElement(previous);
    }
  }
}

/** togglePopover(options): returns whether the popover is showing afterwards. */
export function togglePopover(element: Element, options: unknown): boolean {
  let force: boolean | undefined;
  let source: Element | null = null;
  if (typeof options === "boolean") {
    force = options;
  } else if (options !== undefined && options !== null && typeof options === "object") {
    const dict = options as { force?: unknown; source?: Element | null };
    force = dict.force === undefined ? undefined : Boolean(dict.force);
    source = dict.source ?? null;
  }
  const showing = isPopoverShowing(element);
  if (showing && force !== true) {
    hidePopover(element, true, true, "togglePopover");
  } else if (!showing && force !== false) {
    showPopover(element, "togglePopover", source);
  } else {
    // Only the validity checks run (they throw for a non-popover or a disconnected one).
    checkPopoverValidity(element, showing, "togglePopover");
  }
  return isPopoverShowing(element);
}

/**
 * The popover attribute changed. A showing popover whose state changes is hidden, with
 * events and focus restored.
 */
export function popoverAttributeChanged(element: Element, oldValue: string | null): void {
  if (!isPopoverShowing(element)) {
    return;
  }
  const oldState = oldValue === null ? null : stateOf(oldValue);
  if (oldState !== popoverState(element)) {
    // The validity check needs the popover attribute; Chromium hides it as its old type.
    hideChangedPopover(element);
  }
}

function stateOf(value: string): "auto" | "manual" | "hint" {
  const lower = value.toLowerCase();
  return lower === "" || lower === "auto" ? "auto" : lower === "hint" ? "hint" : "manual";
}

function hideChangedPopover(element: Element): void {
  const document = element.ownerDocument!;
  const state = elementState(element);
  fireToggleEvent(element, "open", "closed", false, null);
  if (!isPopoverShowing(element)) {
    return;
  }
  // Popovers above it in the stack were shown from it: hide them too.
  const stack = showingAutoPopovers(document);
  for (let i = stack.length - 1; i >= 0 && stack[i] !== element; i--) {
    hidePopover(stack[i]!, false, true, null);
  }
  finishHidingPopover(element, document, state, true, true);
}

/**
 * A button's popover target element: the explicitly set element, or the element its
 * popovertarget attribute names in its tree.
 */
export function popoverTargetElementOf(
  button: Element,
  explicit: HTMLElement | null | undefined
): HTMLElement | null {
  if (explicit) {
    return explicit;
  }
  const id = getAttributeOf(button, "popovertarget");
  if (!id) {
    return null;
  }
  const target = elementByIdInRoot(button, id);
  return target instanceof HTMLElement ? target : null;
}

/**
 * The popover target attribute activation behavior, after a button's activation
 * behavior (forms.ts): a button (or an input in the Button, Reset, Submit or Image
 * state) shows, hides or toggles its popover target, unless it is disabled or a submit
 * button with a form owner, which submitted instead.
 */
export function runPopoverTargetActivation(button: HTMLElement, eventTarget: Node): void {
  const localName = button.localName;
  if (localName !== "button" && localName !== "input") {
    return;
  }
  const control = button as unknown as { type: string; disabled: boolean; form: Element | null };
  const type = control.type.toLowerCase();
  if (
    (localName === "input" &&
      type !== "button" &&
      type !== "reset" &&
      type !== "submit" &&
      type !== "image") ||
    control.disabled ||
    ((type === "submit" || type === "image") && control.form)
  ) {
    return;
  }
  const popover = (button as unknown as { popoverTargetElement: HTMLElement | null })
    .popoverTargetElement;
  if (!popover || popoverState(popover) === null) {
    return;
  }
  if (
    isShadowIncludingInclusiveAncestor(popover, eventTarget) &&
    isShadowIncludingInclusiveAncestor(button, popover) &&
    button !== popover
  ) {
    return;
  }
  const action = (button as unknown as { popoverTargetAction: string }).popoverTargetAction;
  const showing = isPopoverShowing(popover);
  if (showing && action !== "show") {
    hidePopover(popover, true, true, null, button);
  } else if (!showing && action !== "hide") {
    showPopover(popover, null, button);
  }
}

// Invoker commands --------------------------------------------------------------------

const BUILT_IN_COMMANDS = new Set([
  "toggle-popover",
  "show-popover",
  "hide-popover",
  "show-modal",
  "close",
  "request-close"
]);

/** A button's command attribute as its IDL attribute reflects it. */
export function buttonCommand(button: Element): string {
  const value = getAttributeOf(button, "command");
  if (value === null) {
    return "";
  }
  if (value.startsWith("--")) {
    return value;
  }
  const lower = value.toLowerCase();
  return BUILT_IN_COMMANDS.has(lower) ? lower : "";
}

/** A button's commandfor element: the explicitly set one, or the one its id names. */
export function commandForElementOf(
  button: Element,
  explicit: Element | null | undefined
): Element | null {
  if (explicit) {
    return explicit;
  }
  const id = getAttributeOf(button, "commandfor");
  if (!id) {
    return null;
  }
  return elementByIdInRoot(button, id);
}

/** The element with `id` in the tree `node` is in, when its root is a document or shadow root. */
function elementByIdInRoot(node: Element, id: string): Element | null {
  const root = node.getRootNode() as unknown as { getElementById?(id: string): Element | null };
  return root.getElementById?.(id) ?? null;
}

/**
 * A button's command steps, from its activation behavior: fires a cancelable command
 * event at its commandfor element, then runs a built-in command. A built-in command that
 * doesn't apply to the element (show-modal on a div) fires nothing (Chromium 158).
 * Returns whether the button has a commandfor element, which then replaces its
 * popovertarget.
 */
export function runButtonCommand(button: HTMLElement): boolean {
  const target = (button as unknown as { commandForElement: Element | null }).commandForElement;
  if (!target) {
    return false;
  }
  const command = buttonCommand(button);
  if (command === "") {
    return true;
  }
  const isDialog = target.localName === "dialog" && target.namespaceURI === HTML_NAMESPACE;
  if (command.endsWith("-popover") && popoverState(target) === null) {
    return true;
  }
  if (
    (command === "show-modal" || command === "close" || command === "request-close") &&
    !isDialog
  ) {
    return true;
  }
  const notCanceled = target.dispatchEvent(
    trustedEvent(new CommandEvent("command", { cancelable: true, command, source: button }))
  );
  if (!notCanceled || !target.isConnected) {
    return true;
  }
  const value = (button as unknown as { value: string }).value;
  switch (command) {
    case "toggle-popover":
      if (isPopoverShowing(target)) {
        hidePopover(target, true, true, null, button);
      } else {
        showPopover(target, null, button);
      }
      break;
    case "show-popover":
      showPopover(target, null, button);
      break;
    case "hide-popover":
      hidePopover(target, true, true, null, button);
      break;
    case "show-modal":
      if (!hasAttributeOf(target, "open") && !isPopoverShowing(target)) {
        showDialog(target, true);
      }
      break;
    case "close":
      closeDialog(target, value);
      break;
    case "request-close":
      requestCloseDialog(target, value, false);
      break;
  }
  return true;
}

// Dialogs ----------------------------------------------------------------------------

export function showDialog(dialog: Element, modal: boolean): void {
  const method = modal ? "showModal" : "show";
  const native = nativeOf(dialog);
  const id = nativeId(dialog);
  if (hasAttributeOf(dialog, "open")) {
    if (native.isDialogModal(id) === modal) {
      return;
    }
    throw domException(
      method,
      "HTMLDialogElement",
      modal
        ? "The dialog is already open as a non-modal dialog, and therefore cannot be opened as a modal dialog."
        : "The dialog is already open as a modal dialog, and therefore cannot be opened as a non-modal dialog.",
      "InvalidStateError"
    );
  }
  if (modal) {
    if (!dialog.isConnected) {
      throw domException(
        method,
        "HTMLDialogElement",
        "The element is not in a Document.",
        "InvalidStateError"
      );
    }
    if (native.isPopoverOpen(id)) {
      throw domException(
        method,
        "HTMLDialogElement",
        "The dialog is already open as a Popover, and therefore cannot be opened as a modal dialog.",
        "InvalidStateError"
      );
    }
  }
  // Chromium 158 fires beforetoggle and toggle for show() and showModal() (not for the
  // open attribute), and a cancelled beforetoggle keeps the dialog closed.
  if (!fireToggleEvent(dialog, "closed", "open", true, null)) {
    return;
  }
  if (hasAttributeOf(dialog, "open")) {
    return;
  }
  if (modal && (!dialog.isConnected || native.isPopoverOpen(id))) {
    return;
  }
  const document = dialog.ownerDocument!;
  activeDocuments.add(document);
  setAttributeOf(dialog, "open", "");
  const state = elementState(dialog);
  state.cancelAtActivation = -1;
  state.previouslyFocused = document._activeElementRaw();
  if (modal) {
    // The "is modal" flag, which `:modal` matches; the dialog enters the top layer.
    native.setDialogModal(id, true);
    document._bumpMutationVersion(true, false);
    noteModalDocument(document);
    // Showing a modal dialog hides the auto popovers (the dialog isn't in them).
    hideAllPopoversUntil(document, null, false, true);
  }
  queueToggleEvent(dialog, "closed", "open", null);
  dialogFocusingSteps(dialog);
}

/**
 * The dialog focusing steps as Chromium 158 runs them: the first focusable descendant
 * with autofocus, else the first focusable descendant (shadow trees included), else the
 * dialog itself. (Chromium ignores the dialog's own autofocus attribute here.)
 */
function dialogFocusingSteps(dialog: Element): void {
  const control = dialogFocusDelegate(dialog);
  if (control) {
    focusElement(control);
  } else {
    focusElement(dialog);
  }
}

/** close(result): `result` is null for none, which keeps returnValue. */
export function closeDialog(dialog: Element, result: string | null): void {
  if (!hasAttributeOf(dialog, "open")) {
    return;
  }
  const native = nativeOf(dialog);
  const id = nativeId(dialog);
  fireToggleEvent(dialog, "open", "closed", false, null);
  if (!hasAttributeOf(dialog, "open")) {
    return;
  }
  const document = dialog.ownerDocument!;
  const wasModal = native.isDialogModal(id);
  removeAttributeOf(dialog, "open");
  if (wasModal) {
    native.setDialogModal(id, false);
    document._bumpMutationVersion(true, false);
  }
  if (result !== null) {
    (dialog as unknown as { returnValue: string }).returnValue = result;
  }
  const state = elementState(dialog);
  state.cancelAtActivation = -1;
  const previous = state.previouslyFocused;
  state.previouslyFocused = null;
  if (previous) {
    const focused = document._activeElementRaw();
    if (
      wasModal ||
      !focused ||
      focused === document.body ||
      isShadowIncludingInclusiveAncestor(dialog, focused)
    ) {
      if (isConnectedForFocus(previous)) {
        focusElement(previous);
      }
    }
  }
  // Each close queues its own close event (no coalescing), before the toggle event.
  hostSetTimeout(() => dialog.dispatchEvent(trustedEvent(new Event("close"))), 0);
  queueToggleEvent(dialog, "open", "closed", null);
}

/**
 * Requests to close an open dialog: a cancel event, then closing it unless cancelled.
 * Script's requestClose() can always be cancelled; the user's close request (Escape,
 * light dismiss) only once until the user's next activation (Chromium 158's
 * anti-abuse rule: the second Escape closes the dialog).
 */
export function requestCloseDialog(dialog: Element, result: string | null, byUser: boolean): void {
  if (!hasAttributeOf(dialog, "open")) {
    return;
  }
  const state = elementState(dialog);
  const document = dialog.ownerDocument!;
  const activations = documentStates.get(document)?.activations ?? 0;
  const cancelable = !byUser || state.cancelAtActivation !== activations;
  state.cancelAtActivation = activations;
  const notCanceled = dialog.dispatchEvent(trustedEvent(new Event("cancel", { cancelable })));
  if (notCanceled || !cancelable) {
    closeDialog(dialog, result);
  }
}

/** The dialog's closedBy: its closedby attribute, else "closerequest" when modal. */
export function dialogClosedBy(dialog: Element): "any" | "closerequest" | "none" {
  const value = getAttributeOf(dialog, "closedby")?.toLowerCase();
  if (value === "any" || value === "closerequest" || value === "none") {
    return value;
  }
  return hasAttributeOf(dialog, "open") && isModalDialog(dialog) ? "closerequest" : "none";
}

// The user's input ---------------------------------------------------------------------

/** Notes the user's activation-triggering input (a press, or a key other than Escape). */
export function noteUserActivation(document: Document, key?: string): void {
  if (!activeDocuments.has(document)) {
    return;
  }
  const state = documentState(document);
  if (key === "Escape") {
    state.userEscape = true;
  } else {
    state.activations++;
  }
}

/**
 * After a keydown is dispatched: when it is the user's Escape and nobody cancelled it,
 * the user's close request closes the topmost dialog or popover (Chromium 158: a
 * cancelled keydown closes nothing; dispatched, untrusted keydowns never do).
 */
export function afterKeydown(document: Document, event: Event, notCanceled: boolean): void {
  if (!activeDocuments.has(document)) {
    return;
  }
  const state = documentStates.get(document);
  const byUser = event._trustedFlag || state?.userEscape === true;
  if (state) {
    state.userEscape = false;
  }
  if (!byUser || !notCanceled || (event as unknown as { key?: string }).key !== "Escape") {
    return;
  }
  processCloseWatchers(document);
}

function processCloseWatchers(document: Document): void {
  const layer = topLayer(document);
  for (let index = layer.length - 1; index >= 0; index--) {
    const [element, modal] = layer[index]!;
    if (modal) {
      if (dialogClosedBy(element) !== "none") {
        requestCloseDialog(element, null, true);
      }
      return;
    }
    const type = popoverState(element);
    if (type === "auto" || type === "hint") {
      hidePopover(element, true, true, null);
      return;
    }
  }
  // An open non-modal dialog with closedby="any" or "closerequest" also listens.
  const dialog = lastOpenNonModalClosableDialog(document);
  if (dialog) {
    requestCloseDialog(dialog, null, true);
  }
}

function lastOpenNonModalClosableDialog(document: Document): Element | null {
  const dialogs = document.querySelectorAll("dialog[open][closedby]");
  for (let index = dialogs.length - 1; index >= 0; index--) {
    const dialog = dialogs.item(index)!;
    if (dialogClosedBy(dialog) !== "none") {
      return dialog;
    }
  }
  return null;
}

/** The highest of `node`'s nearest showing popover and the popover its invoker shows. */
function topmostClickedPopover(document: Document, node: Element): Element | null {
  const stack = showingAutoPopovers(document);
  if (stack.length === 0) {
    return null;
  }
  let best = -1;
  for (let current: Element | null = node; current; current = flatParent(current)) {
    let index = stack.indexOf(current);
    if (index < 0 && (current.localName === "button" || current.localName === "input")) {
      const target = (current as unknown as { popoverTargetElement?: Element | null })
        .popoverTargetElement;
      index = target ? stack.indexOf(target) : -1;
    }
    if (index > best) {
      best = index;
    }
  }
  return best >= 0 ? stack[best]! : null;
}

function enclosingOpenDialog(node: Element): Element | null {
  for (let current: Element | null = node; current; current = flatParent(current)) {
    if (current.localName === "dialog" && hasAttributeOf(current, "open")) {
      return current;
    }
  }
  return null;
}

/**
 * Light dismiss from the user's primary pointer press (pointerdown) and release
 * (pointerup): when both land outside a showing auto popover (and its invokers), it and
 * the popovers above it hide; outside the topmost open dialog with closedby="any", it
 * gets a close request. As in Chromium, the dismissal happens at pointerup.
 */
export function lightDismiss(
  document: Document,
  type: "pointerdown" | "pointerup",
  target: Element
): void {
  if (!activeDocuments.has(document)) {
    return;
  }
  const state = documentState(document);
  if (type === "pointerdown") {
    state.activations++;
    state.pointerdownPopover = topmostClickedPopover(document, target);
    state.pointerdownDialog = enclosingOpenDialog(target);
    return;
  }
  const ancestor = topmostClickedPopover(document, target);
  const samePopover = ancestor === state.pointerdownPopover;
  const downDialog = state.pointerdownDialog;
  state.pointerdownPopover = null;
  state.pointerdownDialog = null;
  if (samePopover) {
    hideAllPopoversUntil(document, ancestor, false, true);
  }
  const dialog = topmostClosableDialog(document);
  if (dialog && dialogClosedBy(dialog) === "any") {
    const upDialog = enclosingOpenDialog(target);
    if (upDialog !== dialog && downDialog !== dialog) {
      requestCloseDialog(dialog, null, true);
    }
  }
}

function topmostClosableDialog(document: Document): Element | null {
  const modal = topmostModalDialog(document);
  return modal ?? lastOpenNonModalClosableDialog(document);
}
