// HTMLElement and the members its subclasses share.
import { beginPrototypeSetup } from "../prototype-setup.js";
import { activeDocument } from "../character-data-utils.js";
import {
  cachedCollection,
  defineCollectionMembers,
  HTMLCollection,
  NativeNodeList
} from "../collections.js";
import {
  customElementsDefined,
  definitionForConstructor,
  setCustomElementDefinition
} from "../custom-element-definitions.js";
import {
  currentCustomElementConstruction,
  setRegistryOverride,
  notifyCustomElementFormReset,
  withCustomElementReactions
} from "../custom-element-lifecycle.js";
import { DOMException } from "../errors.js";
import {
  attachElementInternals,
  customElementValidationMessage,
  customElementValidity,
  type ElementInternals
} from "../element-internals.js";
import {
  ACTIVATION_LOCAL_NAMES,
  checkValidityOf,
  hasValidityState,
  formEnctypeKeyword,
  formMethodKeyword,
  hasActivationBehavior,
  isBarredFromConstraintValidation,
  nativeValidityFlags,
  isClickDisabledFormControl,
  isDisabledFormElement,
  isFormAssociatedElement,
  isLabelableElement,
  isSubmitButton,
  radioGroupElementsFor,
  reportValidityOf,
  runActivationBehavior,
  setCheckedness,
  submitForm,
  syncFormNamedProperties
} from "../forms.js";
import {
  defineEventHandlerAttributes,
  Event,
  globalEventHandlers,
  setClickActivation,
  setElementDispatchSteps,
  trustedEvent
} from "../events/event.js";
import { MouseEvent, PointerEvent } from "../events/ui-events.js";
import {
  getAttributeOf,
  hasAttributeOf,
  removeAttributeOf,
  setAttributeOf
} from "../attribute-access.js";
import { toDOMString } from "../dom/node-helpers.js";
import { isContentEditableElement } from "../html-helpers.js";
import { ValidityState, type ValidityStateFlags } from "../layout/geometry.js";
import { AUTOCAPITALIZE_INHERITING_ELEMENTS, AUTOCAPITALIZE_STATES } from "../html-constants.js";
import {
  installHTMLElementIDLAttributes,
  nonNegativeLongAttributeValue,
  reflectedLong,
  reflectedNonNegativeLong,
  renderedTextFragment,
  toIDLLong
} from "../idl-reflection.js";
import {
  getHTMLElementState,
  htmlElementState,
  htmlElementToStringTag,
  type SelectionDirection,
  setSelectorFormState
} from "../html-state.js";
import {
  blurElement,
  clampSelectionOffset,
  focusElement,
  clearPendingChange,
  defaultTabIndexFor,
  isAttributeBackedInputType,
  isTextSelectionElement,
  isTextSelectionInputType,
  isValidContentEditableValue,
  noteInputModality,
  noteSelectEvent,
  noteSelectionChange,
  selectionKey,
  setSelectionToEnd,
  textareaChildrenChanged,
  syncSelectionForCurrentValue,
  updateSelectionAtomically,
  exposedSelectionDirection
} from "../html-interaction.js";
import { noteSelectionMoved, noteWholeTextSelected } from "../editing/editing.js";
import { moveSelectionIntoTextControl } from "../range.js";
import {
  afterKeydown,
  buttonCommand,
  closeDialog,
  commandForElementOf,
  dialogClosedBy,
  hidePopover,
  popoverState,
  popoverTargetElementOf,
  requestCloseDialog,
  runButtonCommand,
  runPopoverTargetActivation,
  showDialog,
  showPopover,
  togglePopover
} from "../top-layer.js";
import {
  inputDateToValue,
  inputNumberToValue,
  inputValueAsDate,
  inputValueAsNumber,
  sanitizeInputValue,
  stepInputValue
} from "../input-values.js";
import {
  sharedHTMLElementMember,
  sharedHTMLElementMembers
} from "../shared-html-element-members.js";
import type { NodeId } from "../node-id.js";
import {
  hasNativeLayout,
  layoutBoxOf,
  layoutOffset,
  layoutOffsetParent,
  cssomPx
} from "../layout/layout.js";
import { renderedInnerText } from "../layout/rendering.js";
import {
  optionElementsFor,
  optionExplicitSelected,
  optionSelectedness,
  isOptionDisabled,
  ownerSelectOf,
  selectDisplaySize,
  selectedIndexOfSingleSelect,
  syncOwnerSelectAfterOptionSelected
} from "../select-options.js";
import { FileList } from "../platform/platform.js";
import { flushPendingElementInit } from "../pending-element-init.js";
import {
  type HTMLButtonElement,
  HTMLInputElement,
  type HTMLOutputElement,
  type HTMLSelectElement,
  HTMLUnknownElement
} from "../index.js";
import { hostClearTimeout, hostSetTimeout } from "../window/host-timers.js";
import {
  childTextContent,
  chromiumValidationMessage,
  cleanInputValueBase,
  forgetCleanInputValue,
  formActionUrl,
  labelsLists,
  optionsCollections,
  optionText,
  outputDefaultValueOverrides,
  selectedOptionsLists,
  setOptionAtIndex,
  throwSelectionNotSupported
} from "./form-controls.js";
import type { Document } from "../dom/document.js";
import { Element, focusWithOptions } from "../dom/element.js";
import { NODE_DOCUMENT, NODE_ID } from "../internal-symbols.js";
import { elementIsValueSymbol } from "../element-symbols.js";

/** Element.autocapitalize's own state for an attribute value: "" when missing or empty. */
function autocapitalizeState(value: string | null): string {
  if (!value) {
    return "";
  }
  return AUTOCAPITALIZE_STATES.get(value.toLowerCase()) ?? "sentences";
}

/** The form whose autocapitalize state an element without its own inherits, if any. */
function autocapitalizeFormOwner(element: Element): HTMLElement | null {
  return AUTOCAPITALIZE_INHERITING_ELEMENTS.has(element.localName)
    ? sharedHTMLElementMember(element as HTMLElement, "form")
    : null;
}

/**
 * The end of every selection change through the selection APIs: records the value length the
 * selection was set for, then notes the change for editing, selectionchange and select.
 */
function commitSelectionChange(
  element: HTMLElement,
  state: { selectionValueLength?: number },
  before: string,
  length: number
): void {
  state.selectionValueLength = length;
  // Setting a focused control's selection moves the page's selection into it, as in Chromium.
  if (element.ownerDocument?._activeElementRaw() === element) {
    moveSelectionIntoTextControl(element);
  }
  noteSelectionMoved(element);
  noteSelectionChange(element, before);
  noteSelectEvent(element, before);
}

/** A select's selected index over `options`, its list of options. */
function selectedIndexOf(select: HTMLElement, options: readonly HTMLElement[]): number {
  if (!hasAttributeOf(select, "multiple")) {
    return selectedIndexOfSingleSelect(select, options);
  }
  for (let index = 0; index < options.length; index++) {
    if (optionExplicitSelected(options[index]!)) {
      return index;
    }
  }
  return -1;
}

// Nonces script set through the nonce property, which the attribute doesn't show, with the
// attribute value at the time; few elements have one, so it isn't a field on every element.
const nonceOverrides = new WeakMap<Element, { attribute: string | null; nonce: string }>();

// Elements whose click() is dispatching its click event (HTML's click in progress flag).
const clickInProgress = new WeakSet<HTMLElement>();

/**
 * click()'s steps, and those of the click a user's key's default action fires (Enter on a
 * button or link, Space on a button, an arrow key's radio), which is `trusted`. HTML's click in progress flag (Chromium: nodes_dispatching_simulated_clicks
 * in EventDispatcher::DispatchSimulatedClick): a click on an element whose simulated click
 * is still dispatching returns without firing.
 */
export function simulatedClick(element: HTMLElement, trusted: boolean): void {
  if (clickInProgress.has(element) || isClickDisabledFormControl(element)) {
    return;
  }
  clickInProgress.add(element);
  try {
    const event = new PointerEvent("click", { bubbles: true, cancelable: true, composed: true });
    element.dispatchEvent(trusted ? trustedEvent(event) : event);
  } finally {
    clickInProgress.delete(element);
  }
}

const validityStates = new WeakMap<HTMLElement, ValidityState>();

function textControlInterfaceName(element: HTMLElement): string {
  return element.localName === "textarea" ? "HTMLTextAreaElement" : "HTMLInputElement";
}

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

  constructor(document?: Document, id?: NodeId, nodeName: string | null = null) {
    if (document && id !== undefined) {
      super(document, id, nodeName);
      return;
    }
    const construction = currentCustomElementConstruction();
    if (construction && Object.is(construction.definition.constructor, new.target)) {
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
        if (construction.definition.scopedRegistry) {
          setRegistryOverride(this, construction.definition.scopedRegistry);
        }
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
    const defined = definitionForConstructor(new.target);
    if (!defined) throw new TypeError("Illegal constructor");
    const definition = defined.definition;
    const active = defined.document ?? activeDocument();
    const localName = definition?.extends ?? definition?.name ?? "div";
    const elementId = active._native.createElement(localName);
    super(active, elementId, null);
    active._storeWrapper(elementId, this);
    if (definition) {
      setCustomElementDefinition(this, definition);
    }
    if (definition?.extends !== undefined) {
      (this as unknown as Record<symbol, unknown>)[elementIsValueSymbol] = definition.name;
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
      return box ? cssomPx(box.width, box) : 0;
    }
    return 0;
  }

  get offsetHeight(): number {
    const box = layoutBoxOf(this);
    if (box !== undefined) {
      return box ? cssomPx(box.height, box) : 0;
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
    // HTML's set the inner text steps: a value without line breaks is a single text node;
    // otherwise each CRLF, CR or LF becomes a br (Chromium does the same).
    const text = String(value);
    if (text.indexOf("\n") === -1 && text.indexOf("\r") === -1) {
      this.textContent = text;
      return;
    }
    this.replaceChildren(renderedTextFragment(this.ownerDocument!, text));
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
    return isContentEditableElement(this);
  }

  get autocapitalize(): string {
    const own = autocapitalizeState(getAttributeOf(this, "autocapitalize"));
    if (own !== "") {
      return own;
    }
    const form = autocapitalizeFormOwner(this);
    return form ? autocapitalizeState(getAttributeOf(form, "autocapitalize")) : "";
  }

  set autocapitalize(value: string) {
    setAttributeOf(this, "autocapitalize", String(value));
  }

  get hidden(): boolean | "until-found" {
    const value = getAttributeOf(this, "hidden");
    return value?.toLowerCase() === "until-found" ? "until-found" : value !== null;
  }

  set hidden(value: boolean | number | string | null | undefined) {
    // Web IDL preserves booleans and numbers, and converts other non-null
    // values to DOMString. Only the property setter treats "" as visible.
    if (value == null || typeof value === "boolean" || typeof value === "number") {
      this.#toggleBooleanAttribute("hidden", Boolean(value));
      return;
    }
    const text = toDOMString(value);
    if (text.toLowerCase() === "until-found") {
      setAttributeOf(this, "hidden", "until-found");
    } else {
      this.#toggleBooleanAttribute("hidden", text !== "");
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
    return formActionUrl(this, getAttributeOf(this, "formaction"));
  }

  set formAction(value: string) {
    setAttributeOf(this, "formaction", String(value));
  }

  get formEnctype(): string {
    return formEnctypeKeyword(getAttributeOf(this, "formenctype"), "");
  }

  set formEnctype(value: string) {
    setAttributeOf(this, "formenctype", String(value));
  }

  get formMethod(): string {
    return formMethodKeyword(getAttributeOf(this, "formmethod"), "");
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
    return reflectedNonNegativeLong(getAttributeOf(this, "minlength"));
  }

  set minLength(value: number) {
    setAttributeOf(
      this,
      "minlength",
      nonNegativeLongAttributeValue(value, "minLength", textControlInterfaceName(this))
    );
  }

  get maxLength(): number {
    return reflectedNonNegativeLong(getAttributeOf(this, "maxlength"));
  }

  set maxLength(value: number) {
    setAttributeOf(
      this,
      "maxlength",
      nonNegativeLongAttributeValue(value, "maxLength", textControlInterfaceName(this))
    );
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
      const type = this.type.toLowerCase();
      if (type === "file") {
        const file = getHTMLElementState(this).files?.[0];
        const name =
          typeof file === "object" && file !== null ? (file as { name?: unknown }).name : "";
        // The HTML Standard's filename mode: browsers hide the real path.
        return typeof name === "string" && name ? `C:\\fakepath\\${name}` : "";
      }
      const stateValue = htmlElementState.get(this)?.value;
      if (stateValue !== undefined && stateValue !== null) {
        // Setting or removing `multiple` sanitizes an email input's value again.
        return type === "email" ? sanitizeInputValue(this, stateValue) : stateValue;
      }
      if (isAttributeBackedInputType(type)) {
        return (
          getAttributeOf(this, "value") ?? (type === "checkbox" || type === "radio" ? "on" : "")
        );
      }
      return sanitizeInputValue(this, cleanInputValueBase(this));
    }
    return htmlElementState.get(this)?.value ?? this.defaultValue;
  }

  set value(value: string) {
    if (this.localName === "select") {
      const options = optionElementsFor(this);
      // A value no option has deselects every option (HTML, the select's value setter).
      const index = options.findIndex((option) => option.value === String(value));
      this.selectedIndex = index;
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
      editState.rawEdit = undefined;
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
    if (this[NODE_DOCUMENT]._ownsWrapper(this) && this.localName === "option") {
      syncOwnerSelectAfterOptionSelected(this, selected);
    }
  }

  get selectedIndex(): number {
    if (this.localName !== "select") {
      return -1;
    }
    return selectedIndexOf(this, optionElementsFor(this));
  }

  set selectedIndex(value: number) {
    const selectedIndex = Number(value);
    if (!Number.isFinite(selectedIndex)) {
      return;
    }
    const options = optionElementsFor(this);
    const inRange = selectedIndex >= 0 && selectedIndex < options.length;
    setSelectorFormState(this, "selectedIndex", inRange ? selectedIndex : -1);
    // Every other option's selectedness becomes false. One without state or a selected
    // attribute already is, and stays free to follow a selected attribute set later, as an
    // option whose dirtiness is false does.
    for (let index = 0; index < options.length; index++) {
      const option = options[index]!;
      if (inRange && index === selectedIndex) {
        setSelectorFormState(option, "selected", true);
      } else if (optionExplicitSelected(option)) {
        setSelectorFormState(option, "selected", false);
      }
    }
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
    // The list of options depends on the tree only: selectedness changes keep it.
    const list = new HTMLCollection(
      this[NODE_DOCUMENT],
      () => this[NODE_DOCUMENT]._native.optionElementIds(this[NODE_ID]),
      undefined,
      { setIndex: (index, value) => setOptionAtIndex(this, index, value), treeOnly: true }
    ) as HTMLCollection<HTMLElement> & { selectedIndex: number };
    optionsCollections.set(this, list);
    // On the target: through the proxy, an option whose id or name is one of these
    // members would make the definition throw.
    defineCollectionMembers(list, {
      selectedIndex: {
        configurable: true,
        enumerable: false,
        get: () => this.selectedIndex,
        set: (value: number) => {
          this.selectedIndex = value;
        }
      },
      add: {
        configurable: true,
        enumerable: false,
        value: (element: HTMLElement, before?: HTMLElement | number | null) => {
          (this as unknown as HTMLSelectElement).add(element, before);
        }
      },
      remove: {
        configurable: true,
        enumerable: false,
        value: (index: number) => {
          (this as unknown as HTMLSelectElement).remove(index);
        }
      },
      length: {
        configurable: true,
        enumerable: false,
        get: () => optionElementsFor(this).length,
        set: (value: number) => {
          (this as unknown as HTMLSelectElement).length = value;
        }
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
        this[NODE_DOCUMENT],
        () => {
          const options = optionElementsFor(this);
          const ids: NodeId[] = [];
          if (hasAttributeOf(this, "multiple")) {
            for (const option of options) {
              if (optionExplicitSelected(option)) {
                ids.push(option._nativeId);
              }
            }
          } else {
            const option = options[selectedIndexOfSingleSelect(this, options)];
            if (option !== undefined) {
              ids.push(option._nativeId);
            }
          }
          return ids;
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
    // Read again: converting `value` can run its valueOf, which can set the value.
    const length = this.value.length;
    const end = clampSelectionOffset(state.selectionEnd, length);
    state.selectionStart = start;
    state.selectionEnd = Math.max(start, end);
    commitSelectionChange(this, state, before, length);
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
    // Read again: converting `value` can run its valueOf, which can set the value.
    const length = this.value.length;
    const start = clampSelectionOffset(state.selectionStart, length);
    state.selectionEnd = end;
    state.selectionStart = Math.min(start, end);
    commitSelectionChange(this, state, before, length);
  }

  get selectionDirection(): SelectionDirection | null {
    if (!isTextSelectionElement(this)) return null;
    return exposedSelectionDirection(
      htmlElementState.get(this)?.selectionDirection
    ) as SelectionDirection;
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
    // Chromium focuses the control first, whatever its type (HTMLInputElement::select,
    // TextControlElement::select).
    if (this.localName === "input" || this.localName === "textarea") {
      focusElement(this);
    }
    if (!isTextSelectionElement(this)) {
      // Email and number fields have no selection API, but select() still selects their
      // text for the next edit.
      if (this.localName === "input" && /^(email|number)$/i.test(this.type)) {
        noteWholeTextSelected(this);
      }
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
    // The value is read again after each argument's conversion, whose valueOf can set it.
    state.selectionStart = clampSelectionOffset(start, this.value.length);
    state.selectionEnd = clampSelectionOffset(end, this.value.length);
    if (state.selectionEnd < state.selectionStart) {
      state.selectionStart = state.selectionEnd;
    }
    state.selectionDirection =
      direction === "backward" || direction === "forward" ? direction : "none";
    commitSelectionChange(this, state, before, this.value.length);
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
    if (number === Infinity || number === -Infinity) {
      throw new TypeError(
        "Failed to set the 'valueAsNumber' property on 'HTMLInputElement': The value provided is infinite."
      );
    }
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
    // Versions count per document: an adopted control checks which document it read.
    const document = this[NODE_DOCUMENT];
    // Only a form in the control's document can own it (performance.md).
    if (!document._mayHaveForm()) {
      return null;
    }
    const mutationVersion = document._mutationVersion();
    const existingRare = this._rareDataIfAny();
    if (
      existingRare !== null &&
      existingRare.formOwnerCacheVersion === mutationVersion &&
      existingRare.formOwnerCacheDocumentSerial === document._serial
    ) {
      return existingRare.formOwnerCache;
    }
    const formId = getAttributeOf(this, "form");
    let form: HTMLElement | null;
    // The HTML Standard's reset the form owner: a connected control with a
    // form attribute takes the form with that ID (none for an empty one);
    // any other takes its nearest ancestor form.
    if (formId !== null && this.isConnected) {
      const candidate = formId === "" ? null : document.getElementById(formId);
      form = candidate instanceof HTMLElement && candidate.localName === "form" ? candidate : null;
    } else {
      // The form the parser associated the control with (`<table><form><tr><td><input>`),
      // while that holds, or else the nearest form ancestor.
      const formNode = document._native.formOwnerWithoutFormAttribute(this[NODE_ID]);
      const candidate = formNode == null ? null : document._wrap(formNode);
      form = candidate instanceof HTMLElement ? candidate : null;
    }
    const rare = existingRare ?? this._rareData();
    rare.formOwnerCache = form;
    rare.formOwnerCacheVersion = mutationVersion;
    rare.formOwnerCacheDocumentSerial = document._serial;
    return form;
  }

  get elements(): HTMLCollection<HTMLElement> | undefined {
    if (this.localName !== "form") {
      return undefined;
    }
    flushPendingElementInit(this);
    // Skipped when nothing changed since the last sync (forms.ts).
    syncFormNamedProperties(this);
    // Live and the same object on every read.
    return cachedCollection(
      this,
      "elements",
      () =>
        new HTMLCollection<HTMLElement>(
          this[NODE_DOCUMENT],
          () => this[NODE_DOCUMENT]._formControlIds(this[NODE_ID]),
          undefined,
          { namedItemMode: "radio", owner: this }
        )
    );
  }

  get control(): HTMLElement | null {
    if (this.localName !== "label") {
      return null;
    }
    flushPendingElementInit(this);
    const id = this[NODE_DOCUMENT]._native.labelControlId(this[NODE_ID]);
    const control = id == null ? null : this[NODE_DOCUMENT]._wrap(id);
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
      this[NODE_DOCUMENT],
      () =>
        isLabelableElement(this)
          ? this[NODE_DOCUMENT]._native.labelIdsForControl(this[NODE_ID])
          : [],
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
    // The same object on every read, with live flags (Chromium).
    let validity = validityStates.get(this);
    if (!validity) {
      const element = this;
      validity = new ValidityState(() => element.#validityFlags());
      validityStates.set(this, validity);
    }
    return validity;
  }

  /** A built-in control's validity flags; native-core computes them for :valid and :invalid too. */
  #validityFlags(): ValidityStateFlags {
    const flags = nativeValidityFlags(this);
    return {
      badInput: (flags & 256) !== 0,
      customError: (flags & 512) !== 0,
      patternMismatch: (flags & 4) !== 0,
      rangeOverflow: (flags & 64) !== 0,
      rangeUnderflow: (flags & 32) !== 0,
      stepMismatch: (flags & 128) !== 0,
      tooLong: (flags & 8) !== 0,
      tooShort: (flags & 16) !== 0,
      typeMismatch: (flags & 2) !== 0,
      valueMissing: (flags & 1) !== 0
    };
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
    // One snapshot of the flags for the message, rather than a native read per flag.
    return chromiumValidationMessage(this, this.#validityFlags());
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
    return checkValidityOf(this, null);
  }

  reportValidity(): boolean {
    return reportValidityOf(this);
  }

  click(): void {
    simulatedClick(this, false);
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
    if (submitter !== null) {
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
    submitForm(this, submitter, false);
  }

  reset(): void {
    if (this.localName !== "form") {
      return;
    }
    const event = trustedEvent(new Event("reset", { bubbles: true, cancelable: true }));
    if (!this.dispatchEvent(event)) {
      return;
    }
    const resetControls = () => {
      for (const element of this.elements ?? []) {
        element.#resetFormValue();
        notifyCustomElementFormReset(element);
      }
    };
    // reset() is [CEReactions]: formResetCallback runs once every control is reset.
    if (customElementsDefined()) {
      withCustomElementReactions(resetControls);
    } else {
      resetControls();
    }
  }

  focus(options?: FocusOptions): void {
    // Not `super.focus`: user-event redefines focus on this shared prototype in every test
    // file (see setElementDispatchSteps in events/event.ts).
    focusWithOptions(this, options);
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
      state.rawEdit = undefined;
      forgetCleanInputValue(this);
      // A file input's reset empties its selection.
      if (state.files && state.files.length > 0) {
        state.files = new FileList();
      }
      setSelectorFormState(this, "checked", null);
      return;
    }
    if (this.localName === "textarea") {
      getHTMLElementState(this).value = null;
      // The value returns to the default value, and the selection is clamped to it.
      textareaChildrenChanged(this);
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
        let selectedIndex = options.findIndex((option) => hasAttributeOf(option, "selected"));
        // The selectedness setting algorithm: a drop-down with no selected option selects
        // its first option that isn't disabled; a list box selects none.
        if (selectedIndex === -1 && selectDisplaySize(this) === 1) {
          selectedIndex = options.findIndex((option) => !isOptionDisabled(option));
        }
        this.selectedIndex = selectedIndex;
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

installHTMLElementIDLAttributes(HTMLElement.prototype, autocapitalizeFormOwner);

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

export function defineHTMLElementForwarders(prototype: object, names: readonly string[]): void {
  beginPrototypeSetup(prototype);
  for (const name of names) {
    const descriptor =
      sharedHTMLElementMembers.get(name) ??
      Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
    if (!descriptor) {
      throw new Error(`Missing HTMLElement prototype member: ${name}`);
    }
    if ("value" in descriptor && typeof descriptor.value === "function") {
      Object.defineProperty(prototype, name, {
        configurable: true,
        enumerable: descriptor.enumerable,
        writable: descriptor.writable,
        value(this: HTMLElement, ...args: unknown[]): unknown {
          return descriptor.value.apply(this, args);
        }
      });
    } else {
      Object.defineProperty(prototype, name, {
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
      });
    }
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
      details.dispatchEvent(trustedEvent(new Event("toggle")));
    }, 0)
  );
}

// nonce belongs to the HTMLOrSVGElement mixin, which SVG and MathML elements include too.
export const nonceDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "nonce")!;

/**
 * An HTML element's steps around a dispatch at it, run by EventTarget.dispatchEvent: input
 * modality, a user edit's mark on an input or textarea, and a keydown's default actions.
 */
setElementDispatchSteps({
  before(target, event) {
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    noteInputModality(target, event);
    const eventType = event._internalType;
    if (
      eventType === "input" &&
      (target.localName === "input" || target.localName === "textarea")
    ) {
      getHTMLElementState(target).valueEditedByUser = true;
    }
    return eventType === "keydown";
  },
  after(target, event, notCanceled) {
    afterKeydown((target as HTMLElement).ownerDocument!, event, notCanceled);
  }
});

/**
 * A click's activation behavior (DOM's activation target), for a click dispatched at any
 * node: one click activates one element, the nearest on its path with activation behavior
 * (`hasActivationBehavior`), even when the click targets a descendant such as an SVG icon
 * or a text node.
 */
setClickActivation({
  // Read at the click: forms.ts may not have run yet when this module registers the hook.
  get localNames() {
    return ACTIVATION_LOCAL_NAMES;
  },
  has: (target) => target instanceof HTMLElement && hasActivationBehavior(target),
  run(target, clicked, event, dispatch) {
    // The DOM Standard's activation events are MouseEvent clicks.
    if (!(event instanceof MouseEvent)) {
      return dispatch();
    }
    const element = target as HTMLElement;
    const type = element instanceof HTMLInputElement ? element.type.toLowerCase() : "";
    if (type !== "checkbox" && type !== "radio") {
      const result = dispatch();
      if (result) {
        runActivationBehavior(element, clicked, event);
        if (
          (element.localName === "button" || element.localName === "input") &&
          !isDisabledFormElement(element)
        ) {
          // A button's commandfor element takes the place of its popover target.
          const commanded =
            element.localName === "button" &&
            (hasAttributeOf(element, "commandfor") ||
              htmlElementState.get(element)?.commandForElement) &&
            !(
              (element as HTMLButtonElement).form &&
              (element as HTMLButtonElement).type === "submit"
            ) &&
            runButtonCommand(element);
          if (
            !commanded &&
            (hasAttributeOf(element, "popovertarget") ||
              htmlElementState.get(element)?.popoverTargetElement)
          ) {
            runPopoverTargetActivation(
              element,
              clicked as Parameters<typeof runPopoverTargetActivation>[1]
            );
          }
        }
      }
      return result;
    }

    // Chromium (HTMLInputElement::PreDispatchEventHandler): only a primary-button click
    // toggles a checkbox or radio.
    if (event.button !== 0) {
      return dispatch();
    }
    // A checkbox or radio's legacy-pre-activation behavior toggles it before dispatch,
    // and a canceled click restores it.
    const group =
      type === "radio"
        ? radioGroupElementsFor(element).map((radio) => [radio, radio.checked] as const)
        : [];
    const previousChecked = element.checked;
    const previousIndeterminate = element.indeterminate;
    // Like browsers, activation changes checkedness without going through the
    // `checked` and `indeterminate` setters, which pages may wrap per instance.
    // React's value tracker does, and only reports a change it did not see set.
    setCheckedness(element, type === "checkbox" ? !previousChecked : true);
    getHTMLElementState(element).indeterminate = false;
    const result = dispatch();
    if (!result) {
      if (type === "radio") {
        for (const [radio, checked] of group) {
          setSelectorFormState(radio, "checked", checked);
        }
      } else {
        setSelectorFormState(element, "checked", previousChecked);
      }
      getHTMLElementState(element).indeterminate = previousIndeterminate;
      return result;
    }
    // Read again: a listener may have changed the type.
    const typeAfterDispatch = element.type.toLowerCase();
    if (typeAfterDispatch !== "checkbox" && typeAfterDispatch !== "radio") {
      // A listener changed the input's type: as in Chromium, the new type's
      // activation behavior runs (WPT form-double-submit-input-type-change.html).
      runActivationBehavior(element, clicked, event);
    } else if (element.checked !== previousChecked && element.isConnected) {
      // Chromium: input is composed, so a host sees it from its shadow tree; both are trusted.
      element.dispatchEvent(trustedEvent(new Event("input", { bubbles: true, composed: true })));
      element.dispatchEvent(trustedEvent(new Event("change", { bubbles: true })));
    }
    return result;
  }
});
// So does dataset, which an element outside HTML, SVG and MathML doesn't have.
export const datasetDescriptor = Object.getOwnPropertyDescriptor(Element.prototype, "dataset")!;
Reflect.deleteProperty(Element.prototype, "dataset");
Object.defineProperty(HTMLElement.prototype, "dataset", datasetDescriptor);
defineEventHandlerAttributes(HTMLElement.prototype, globalEventHandlers);
