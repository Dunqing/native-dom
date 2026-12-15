import { isNodeListIndex } from "./collections.js";
import { getAttributeOf, hasAttributeOf } from "./attribute-access.js";
import {
  customElementFormDataEntries,
  customElementValidationAnchor,
  isFormAssociatedCustomElement
} from "./element-internals.js";
import { Event, eventTargetDispatchEvent, trustedEvent } from "./events/event.js";
import { FormDataEvent, type MouseEvent, PointerEvent, SubmitEvent } from "./events/ui-events.js";
import { File } from "./platform/file.js";
import { FormData, setFormEntryList } from "./platform/form-data.js";
import { setSelectorFormState, styloDirtyControls } from "./html-state.js";
import { flushStyloControls } from "./layout/rendering.js";
import { flushPendingElementInit, hasPendingElementInit } from "./pending-element-init.js";
import { isOptionDisabled } from "./select-options.js";
import { setLocationHref, URL } from "./platform/platform.js";
import {
  Element,
  HTMLButtonElement,
  type HTMLDetailsElement,
  HTMLElement,
  HTMLInputElement,
  HTMLLabelElement,
  type Document
} from "./index.js";
import type { NodeId } from "./node-id.js";
import { sharedHTMLElementMember } from "./shared-html-element-members.js";
import { reflectedKeyword } from "./idl-reflection.js";

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

export const FORM_ENCTYPES = [
  "application/x-www-form-urlencoded",
  "multipart/form-data",
  "text/plain"
] as const;

/** A form's or submitter's enctype: the enumerated attribute, the URL-encoded state if invalid. */
export function formEnctypeKeyword(value: string | null, missing: string): string {
  return reflectedKeyword(value, FORM_ENCTYPES, missing, FORM_ENCTYPES[0]);
}

/** A form's or submitter's method: the enumerated attribute, the GET state if invalid. */
export function formMethodKeyword(value: string | null, missing: string): string {
  return reflectedKeyword(value, ["get", "post", "dialog"], missing, "get");
}

/**
 * Returns the radio button group `input` belongs to, `input` included. As in
 * browsers, a radio without a name, or with an empty one, is in no group, and
 * a group only spans one form owner and one tree (document, shadow root, or
 * detached subtree).
 */
export function radioGroupElementsFor(input: HTMLElement): HTMLElement[] {
  const name = input.name;
  if (!name) {
    return [input];
  }
  const form = input.form;
  const root = input.getRootNode();
  let candidates: Iterable<Element>;
  if (form) {
    candidates = form.elements ?? [];
  } else if (root === input.ownerDocument) {
    candidates = input.ownerDocument.getElementsByName(name);
  } else if (root instanceof Element) {
    candidates = [root, ...root.querySelectorAll("input")];
  } else {
    const scope = root as unknown as { querySelectorAll?(selectors: string): Iterable<Element> };
    candidates = scope.querySelectorAll?.("input") ?? [input];
  }
  const group: HTMLElement[] = [];
  for (const element of candidates) {
    if (
      element instanceof HTMLInputElement &&
      element.type.toLowerCase() === "radio" &&
      element.name === name &&
      element.form === form &&
      (element === input || element.getRootNode() === root)
    ) {
      group.push(element);
    }
  }
  return group;
}

/**
 * Sets an input's checkedness the way the `checked` setter and click activation
 * do: checking a radio unchecks the rest of its group.
 */
export function setCheckedness(input: HTMLElement, checked: boolean): void {
  setSelectorFormState(input, "checked", checked);
  if (
    checked &&
    input.ownerDocument?._ownsWrapper(input) &&
    input instanceof HTMLInputElement &&
    input.type.toLowerCase() === "radio"
  ) {
    for (const radio of radioGroupElementsFor(input)) {
      if (radio !== input) {
        setSelectorFormState(radio, "checked", false);
      }
    }
  }
}

/**
 * A label's activation behavior for a click on `clicked`, the label or a node inside it:
 * focus and click its labeled control.
 */
export function activateLabelControlForClick(
  label: HTMLElement,
  clicked: EventTarget,
  click: MouseEvent
): void {
  if (!(label instanceof HTMLLabelElement)) {
    return;
  }
  const control = label.control;
  // The clicked node: the label, an element or text inside it.
  const clickedNode = clicked as Element | { parentElement: Element | null };
  if (
    !(control instanceof HTMLElement) ||
    control === clickedNode ||
    control.contains(clickedNode as Element) ||
    isDisabledFormElement(control)
  ) {
    return;
  }
  // A click on interactive content inside the label is that content's own.
  for (
    let node: Element | null =
      clickedNode instanceof Element ? clickedNode : clickedNode.parentElement;
    node !== null && node !== label;
    node = node.parentElement
  ) {
    if (isInteractiveContent(node)) {
      return;
    }
  }
  // Chromium focuses the control, then clicks it (HTMLLabelElement::DefaultEventHandler),
  // through its own focusing steps, so an override of the control's focus() isn't called.
  HTMLElement.prototype.focus.call(control);
  // Chromium's simulated click carries the label click's modifier keys
  // (MouseEvent::Create from the underlying event), so ctrl-clicking a label
  // ctrl-clicks its control. Like the focus, it doesn't go through the control's click() or
  // a patched dispatchEvent.
  eventTargetDispatchEvent.call(
    control,
    new PointerEvent("click", {
      bubbles: true,
      cancelable: true,
      composed: true,
      ctrlKey: click.ctrlKey,
      shiftKey: click.shiftKey,
      altKey: click.altKey,
      metaKey: click.metaKey
    })
  );
}

/** The HTML Standard's interactive content, which a label's activation skips. */
function isInteractiveContent(element: Element): boolean {
  // Same-named elements outside HTML aren't (Chromium's HTMLElement::IsInteractiveContent).
  if (element.namespaceURI !== HTML_NAMESPACE) {
    return false;
  }
  switch (element.localName) {
    case "button":
    case "details":
    case "embed":
    case "iframe":
    case "label":
    case "select":
    case "textarea":
      return true;
    case "a":
      return hasAttributeOf(element, "href");
    case "audio":
    case "video":
      return hasAttributeOf(element, "controls");
    case "img":
      return hasAttributeOf(element, "usemap");
    case "input":
      return getAttributeOf(element, "type")?.toLowerCase() !== "hidden";
    default:
      return false;
  }
}

/**
 * Whether `element` is the summary for its parent details: an HTML `details` element's
 * first HTML `summary` child (Chromium's HTMLSummaryElement::IsMainSummary). Only that
 * summary is focusable by default and toggles the details on a click.
 */
export function isMainSummary(element: Element): boolean {
  const details = element.parentElement;
  if (
    details === null ||
    details.localName !== "details" ||
    details.namespaceURI !== HTML_NAMESPACE ||
    element.localName !== "summary" ||
    element.namespaceURI !== HTML_NAMESPACE
  ) {
    return false;
  }
  for (let child = details.firstElementChild; child; child = child.nextElementSibling) {
    if (child.localName === "summary" && child.namespaceURI === HTML_NAMESPACE) {
      return child === element;
    }
  }
  return false;
}

/** A summary's activation behavior: the main summary toggles its details; others do nothing. */
export function activateDetailsForClick(summary: HTMLElement): void {
  if (isMainSummary(summary)) {
    const details = summary.parentElement as HTMLDetailsElement;
    details.open = !details.open;
  }
}

/**
 * A link's activation behavior, for same-document URLs: a click on `<a href="#x">` (or
 * `<area>`) that nothing canceled updates the URL's fragment, which fires hashchange, and
 * scrolls to the element the fragment indicates (the top for `#` and `#top`). native-dom
 * does not navigate to other documents, so other links do nothing. `target` is the
 * click's activation target, an `a` or `area` element.
 */
export function activateHyperlinkForClick(target: HTMLElement): void {
  if (!hasAttributeOf(target, "href")) {
    return;
  }
  const browsingContext = (getAttributeOf(target, "target") ?? "").trim().toLowerCase();
  if (
    hasAttributeOf(target, "download") ||
    !["", "_self", "_top", "_parent"].includes(browsingContext)
  ) {
    return;
  }
  const document = target.ownerDocument;
  const window = (document as unknown as { _associatedWindow?: Window })._associatedWindow;
  if (!document || !window) {
    return;
  }
  let url: URL;
  try {
    url = new URL(getAttributeOf(target, "href") ?? "", document.baseURI);
  } catch {
    return;
  }
  const current = new URL(window.location.href);
  if (!url.href.includes("#") || url.href.split("#")[0] !== current.href.split("#")[0]) {
    return;
  }
  window.location.hash = url.hash;
  const fragment = url.hash.slice(1);
  let decoded = fragment;
  try {
    decoded = decodeURIComponent(fragment);
  } catch {
    // Keep the raw fragment.
  }
  const indicated =
    document.getElementById(fragment) ??
    document.getElementById(decoded) ??
    [...document.getElementsByName(decoded)].find((element) => element.localName === "a") ??
    null;
  if (indicated) {
    indicated.scrollIntoView();
  } else if (fragment === "" || decoded.toLowerCase() === "top") {
    window.scrollTo(0, 0);
  }
}

/** The lowercase local names of the elements `hasActivationBehavior` may accept. */
export const ACTIVATION_LOCAL_NAMES: ReadonlySet<string> = new Set([
  "a",
  "area",
  "button",
  "input",
  "label",
  "summary"
]);

/**
 * Whether `element` has activation behavior, so that a click on it or (bubbling) on its
 * descendants activates it (DOM's activation target, found in EventTarget.dispatchEvent).
 * One click activates one element, the nearest on its path, so a button inside a link
 * submits its form and doesn't follow the link. As in Chromium, links (`a` and `area` with
 * an `href`), `button`, `label`, `summary` and every `input` but a hidden one have
 * activation behavior, even one whose behavior then does nothing (a `type=button`
 * button), while a click on a link with no `href` inside a label still clicks the label's
 * control (WPT clicking-noninteractive-unlabelable-content.html).
 */
export function hasActivationBehavior(element: HTMLElement): boolean {
  // The name first: a click searches every ancestor, and few have one of these names,
  // while the namespace costs more to read.
  const localName = element.localName;
  if (
    localName !== "a" &&
    localName !== "area" &&
    localName !== "button" &&
    localName !== "input" &&
    localName !== "label" &&
    localName !== "summary"
  ) {
    return false;
  }
  if (element.namespaceURI !== HTML_NAMESPACE) {
    return false;
  }
  switch (localName) {
    case "a":
    case "area":
      return hasAttributeOf(element, "href");
    case "input":
      return getAttributeOf(element, "type")?.toLowerCase() !== "hidden";
    default:
      return true;
  }
}

/**
 * Runs the activation behavior of `target`, the activation target of a click on
 * `clicked` (itself or a node inside it) that nothing canceled. Checkboxes and radios
 * have their own pre-activation steps, so their activation runs in html-element.ts's
 * `setClickActivation` hook.
 */
export function runActivationBehavior(
  target: HTMLElement,
  clicked: EventTarget,
  click: MouseEvent
): void {
  switch (target.localName) {
    case "a":
    case "area":
      activateHyperlinkForClick(target);
      return;
    case "label":
      activateLabelControlForClick(target, clicked, click);
      return;
    case "summary":
      activateDetailsForClick(target);
      return;
    case "button":
    case "input":
      activateFormControl(target);
      return;
  }
}

/** A submit or reset button's activation behavior: submit or reset its form owner. */
function activateFormControl(target: HTMLElement): void {
  if (!(target instanceof HTMLButtonElement || target instanceof HTMLInputElement)) {
    return;
  }
  if (isDisabledFormElement(target)) {
    return;
  }
  const type = target.type.toLowerCase();
  if (type !== "submit" && type !== "image" && type !== "reset") {
    return;
  }
  const form = target.form;
  if (!(form instanceof HTMLElement)) {
    return;
  }
  if (type === "reset") {
    form.reset();
    return;
  }
  // Through requestSubmit, which runs the same steps for a submit button of the form:
  // test environments wrap it to route submissions into their own navigation (the
  // happy-dom upstream comparison's Browser frames).
  (form as HTMLElement & { requestSubmit(submitter: HTMLElement): void }).requestSubmit(target);
}

interface FormSubmissionState {
  /** The HTML Standard's "firing submission events" flag. */
  firingSubmissionEvents: boolean;
  /** The HTML Standard's "constructing entry list" flag. */
  constructingEntryList: boolean;
  /** The task of the form's planned navigation, which a later submission replaces. */
  plannedNavigation: number | null;
}

const formSubmissionStates = new WeakMap<HTMLElement, FormSubmissionState>();

function formSubmissionState(form: HTMLElement): FormSubmissionState {
  let state = formSubmissionStates.get(form);
  if (!state) {
    state = {
      firingSubmissionEvents: false,
      constructingEntryList: false,
      plannedNavigation: null
    };
    formSubmissionStates.set(form, state);
  }
  return state;
}

/**
 * The HTML Standard's form submission algorithm. `submit()` passes
 * `fromSubmitMethod`, which skips validation and the submit event. A submission
 * started while the form fires its submit event, or builds its entry list, does
 * nothing, and one that navigates a frame replaces the form's planned navigation, so
 * of several submissions in one task only the last one loads (WPT
 * form-double-submit-*.html).
 */
export function submitForm(
  form: HTMLElement,
  submitter: HTMLElement | null,
  fromSubmitMethod: boolean
): void {
  if (!form.isConnected) {
    return;
  }
  const state = formSubmissionState(form);
  if (state.constructingEntryList) {
    return;
  }
  if (!fromSubmitMethod) {
    if (state.firingSubmissionEvents) {
      return;
    }
    state.firingSubmissionEvents = true;
    try {
      const skipsValidation =
        hasAttributeOf(form, "novalidate") ||
        Boolean((submitter as HTMLButtonElement | null)?.formNoValidate);
      if (!skipsValidation && !reportValidityOf(form)) {
        return;
      }
      const event = new SubmitEvent("submit", {
        bubbles: true,
        cancelable: true,
        // requestSubmit() without a submitter (and implicit submission without a
        // default button) submit with a null submitter, as in Chromium.
        submitter
      });
      if (!form.dispatchEvent(event)) {
        return;
      }
    } finally {
      state.firingSubmissionEvents = false;
    }
    if (!form.isConnected) {
      return;
    }
  }
  const entries = constructEntryList(form, submitter);
  if (!form.isConnected) {
    return;
  }
  const method = (
    (submitter && hasAttributeOf(submitter, "formmethod")
      ? (submitter as HTMLButtonElement).formMethod
      : "") || formMethodKeyword(getAttributeOf(form, "method"), "get")
  ).toLowerCase();
  if (method === "dialog") {
    const dialog = form.closest("dialog") as HTMLElement | null;
    dialog?.close((submitter as HTMLButtonElement | null)?.value ?? "");
    return;
  }
  if (method !== "get") {
    return;
  }
  const url = submissionUrl(form, submitter, entries);
  if (!url) {
    return;
  }
  const document = form.ownerDocument;
  const window = document?.defaultView;
  if (!document || !window) {
    return;
  }
  if (state.plannedNavigation !== null) {
    window.clearTimeout(state.plannedNavigation);
    state.plannedNavigation = null;
  }
  const targetName = submissionTargetName(form, submitter);
  const lowered = targetName.toLowerCase();
  if (lowered === "" || lowered === "_self" || lowered === "_parent" || lowered === "_top") {
    // native-dom loads no other document: the submission only updates the URL, and doesn't
    // throw as script navigation does, since it runs as a click's default action.
    setLocationHref(window.location, url);
    return;
  }
  const frame = namedFrame(document, targetName);
  if (!frame) {
    // Browsers open a new window for any other name; native-dom has none to open.
    return;
  }
  state.plannedNavigation = window.setTimeout(() => {
    state.plannedNavigation = null;
    (frame as unknown as { _navigate(url: string): void })._navigate(url);
  }, 0);
}

/**
 * Builds the entry list for a submission, firing `formdata` with it as the HTML
 * Standard's "constructing the entry list" does. Files submit their names in a GET
 * URL.
 */
function constructEntryList(
  form: HTMLElement,
  submitter: HTMLElement | null
): Array<[string, string]> {
  const formData = new FormData();
  for (const [name, value] of successfulFormEntries(form, submitter)) {
    formData.append(name, value);
  }
  fireFormDataEvent(form, formData);
  const entries: Array<[string, string]> = [];
  for (const [name, value] of formData) {
    entries.push([name, typeof value === "string" ? value : value.name]);
  }
  return entries;
}

/** Whether `form` is building an entry list, during which `new FormData(form)` throws. */
function isConstructingEntryList(form: HTMLElement): boolean {
  return formSubmissionStates.get(form)?.constructingEntryList ?? false;
}

/** Fires `formdata` at `form` with the FormData being built, under the constructing flag. */
function fireFormDataEvent(form: HTMLElement, formData: FormData): void {
  const state = formSubmissionState(form);
  state.constructingEntryList = true;
  try {
    form.dispatchEvent(new FormDataEvent("formdata", { bubbles: true, formData }));
  } finally {
    state.constructingEntryList = false;
  }
}

setFormEntryList({
  entries: successfulFormEntries,
  isSubmitButton,
  isConstructing: isConstructingEntryList,
  fireFormDataEvent
});

function submissionUrl(
  form: HTMLElement,
  submitter: HTMLElement | null,
  entries: Array<[string, string]>
): string | null {
  const action =
    (submitter && getAttributeOf(submitter, "formaction")) ||
    getAttributeOf(form, "action") ||
    form.ownerDocument?.URL ||
    "";
  if (!action) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(action, form.ownerDocument?.baseURI ?? form.ownerDocument?.URL ?? "about:blank");
  } catch {
    return null;
  }
  url.search = "";
  for (const [name, value] of entries) {
    url.searchParams.append(name, value);
  }
  return url.href;
}

/** A submitter's `formtarget`, else the form's `target`, else the first `base` element's. */
function submissionTargetName(form: HTMLElement, submitter: HTMLElement | null): string {
  if (submitter && submitter !== form && hasAttributeOf(submitter, "formtarget")) {
    return getAttributeOf(submitter, "formtarget") ?? "";
  }
  if (hasAttributeOf(form, "target")) {
    return getAttributeOf(form, "target") ?? "";
  }
  const base = form.ownerDocument?.querySelector("base[target]");
  return (base ? getAttributeOf(base, "target") : null) ?? "";
}

/** The first connected `iframe` of `document` named `name`, the frame a target names. */
function namedFrame(document: Document, name: string): HTMLElement | null {
  for (const frame of document.querySelectorAll("iframe")) {
    if (getAttributeOf(frame, "name") === name) {
      return frame as HTMLElement;
    }
  }
  return null;
}

export function isLabelableElement(element: Element): element is HTMLElement {
  if (!(element instanceof HTMLElement) || element.namespaceURI !== HTML_NAMESPACE) {
    return false;
  }
  if (isFormAssociatedCustomElement(element)) {
    return true;
  }
  if (element.localName === "input") {
    return element instanceof HTMLInputElement && element.type.toLowerCase() !== "hidden";
  }
  return ["button", "meter", "output", "progress", "select", "textarea"].includes(
    element.localName
  );
}

/**
 * The HTML Standard's disabled form control: its own disabled attribute, or a
 * disabled fieldset ancestor, unless the control is inside that fieldset's
 * first legend child.
 */
export function isDisabledFormElement(element: HTMLElement): boolean {
  // Only these can be disabled: a span[disabled] stays focusable and enabled.
  const { localName } = element;
  if (
    localName !== "button" &&
    localName !== "input" &&
    localName !== "select" &&
    localName !== "textarea" &&
    localName !== "fieldset" &&
    !isFormAssociatedCustomElement(element)
  ) {
    return false;
  }
  const document = element.ownerDocument;
  if (
    document !== null &&
    !hasPendingElementInit(element) &&
    !document._mayHaveDisabledAttribute()
  ) {
    return false;
  }
  if (hasAttributeOf(element, "disabled")) {
    return true;
  }
  if (document !== null && !document._mayHaveFieldset()) {
    return false;
  }
  let child: Element = element;
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    if (parent.localName === "fieldset" && hasAttributeOf(parent, "disabled")) {
      let firstLegend: Element | null = parent.firstElementChild;
      while (firstLegend !== null && firstLegend.localName !== "legend") {
        firstLegend = firstLegend.nextElementSibling;
      }
      if (firstLegend !== child) {
        return true;
      }
    }
    child = parent;
  }
  return false;
}

/**
 * Whether click() on `element` returns without firing: the HTML Standard's "form control
 * that is disabled". As in Chromium (Element::IsDisabledFormControl), that covers buttons,
 * inputs, selects, textareas, options, optgroups and form-associated custom elements, but
 * not a disabled fieldset itself, whose click() still fires.
 */
export function isClickDisabledFormControl(element: HTMLElement): boolean {
  switch (element.localName) {
    case "button":
    case "input":
    case "select":
    case "textarea":
      return isDisabledFormElement(element);
    case "option":
      return isOptionDisabled(element);
    case "optgroup":
      return hasAttributeOf(element, "disabled");
    default:
      return isFormAssociatedCustomElement(element) && isDisabledFormElement(element);
  }
}

/**
 * The HTML Standard's constructing the entry list's entries, with `submitter` at its place in
 * tree order: an image button submitter (which form.elements leaves out) as name.x and name.y.
 */
export function successfulFormEntries(
  form: HTMLElement,
  submitter: HTMLElement | null
): Array<[string, string | File]> {
  const entries: Array<[string, string | File]> = [];
  let submitterPending = submitter !== null;
  for (const control of form.elements ?? []) {
    if (
      submitterPending &&
      control !== submitter &&
      submitter!.compareDocumentPosition(control) & DOCUMENT_POSITION_FOLLOWING
    ) {
      submitterPending = false;
      pushSubmitterEntries(entries, submitter!);
    }
    if (control === submitter) {
      submitterPending = false;
      pushSubmitterEntries(entries, submitter);
      continue;
    }
    for (const entry of formDataEntriesFor(control)) {
      entries.push(entry);
    }
  }
  if (submitterPending) {
    pushSubmitterEntries(entries, submitter!);
  }
  return entries;
}

const DOCUMENT_POSITION_FOLLOWING = 4;

function pushSubmitterEntries(entries: Array<[string, string | File]>, submitter: HTMLElement) {
  if (isDisabledFormElement(submitter)) {
    return;
  }
  const name = getAttributeOf(submitter, "name") ?? "";
  if (submitter instanceof HTMLInputElement && submitter.type.toLowerCase() === "image") {
    // The selected coordinate; the FormData constructor and requestSubmit() have none (0, 0).
    const prefix = name ? `${name}.` : "";
    entries.push([`${prefix}x`, "0"], [`${prefix}y`, "0"]);
    return;
  }
  if (name && isSubmitButton(submitter)) {
    entries.push([name, (submitter as HTMLButtonElement).value]);
  }
}

export function isSubmitButton(element: HTMLElement): boolean {
  if (element instanceof HTMLButtonElement) {
    return element.type === "submit";
  }
  return (
    element instanceof HTMLInputElement && ["submit", "image"].includes(element.type.toLowerCase())
  );
}

export function isBarredFromConstraintValidation(element: HTMLElement): boolean {
  return (nativeValidityFlags(element) & BARRED_FROM_VALIDATION) !== 0;
}

/** The bit native-core's validityFlags sets for an element barred from constraint validation. */
const BARRED_FROM_VALIDATION = 1 << 16;

/**
 * native-core's validity flags for `element`: the ValidityState bits `:valid` and
 * `:invalid` use, and BARRED_FROM_VALIDATION, so willValidate, validity and the
 * selectors decide in one place.
 */
export function nativeValidityFlags(element: HTMLElement): number {
  flushPendingElementInit(element);
  if (styloDirtyControls.size > 0) {
    flushStyloControls();
  }
  return element.ownerDocument!._native.validityFlags(element._nativeId);
}

export const hasValidityState = isFormAssociatedElement;

/**
 * Checks the validity of `element`, or of each control a form owns, firing a
 * cancelable, non-bubbling `invalid` at each invalid control (HTML "check validity"
 * steps). Invalid controls whose event wasn't canceled go into `unhandled`.
 */
export function checkValidityOf(element: HTMLElement, unhandled: HTMLElement[] | null): boolean {
  if (element.localName === "form") {
    let valid = true;
    for (const control of element.elements ?? []) {
      valid = checkValidityOf(control, unhandled) && valid;
    }
    return valid;
  }
  if (!hasValidityState(element) || isBarredFromConstraintValidation(element)) {
    return true;
  }
  if (sharedHTMLElementMember(element, "validity")?.valid ?? true) {
    return true;
  }
  // Trusted and not bubbling, as in Chromium.
  if (element.dispatchEvent(trustedEvent(new Event("invalid", { cancelable: true })))) {
    unhandled?.push(element);
  }
  return false;
}

/**
 * reportValidity() and interactive validation (form submission): checks validity as
 * checkValidityOf does, then focuses the validation anchor of the first unhandled
 * invalid control that can take focus, as Chromium does before showing its bubble
 * (ListedElement::ValidationAnchorOrHostIsFocusable): a form-associated custom
 * element's setValidity() anchor, or the control itself.
 */
export function reportValidityOf(element: HTMLElement): boolean {
  const unhandled: HTMLElement[] = [];
  if (checkValidityOf(element, unhandled)) {
    return true;
  }
  for (const control of unhandled) {
    if (!control.isConnected) {
      continue;
    }
    const anchor = customElementValidationAnchor(control) ?? control;
    if (focusForValidation(anchor) || (anchor !== control && focusForValidation(control))) {
      break;
    }
  }
  return false;
}

function focusForValidation(element: HTMLElement): boolean {
  element.focus();
  return (element.getRootNode() as { activeElement?: Element | null }).activeElement === element;
}

const FORM_ASSOCIATED_LOCAL_NAMES = new Set([
  "button",
  "fieldset",
  "input",
  "object",
  "output",
  "select",
  "textarea"
]);

export function isFormAssociatedElement(element: Element): element is HTMLElement {
  // Most elements (div, span, li, p) fail the cached localName check in one hash lookup,
  // avoiding three instanceof checks and a namespace lookup.
  const localName = element.localName;
  if (FORM_ASSOCIATED_LOCAL_NAMES.has(localName)) {
    return element instanceof HTMLElement && element.namespaceURI === HTML_NAMESPACE;
  }
  return (
    localName.includes("-") &&
    element instanceof HTMLElement &&
    isFormAssociatedCustomElement(element) &&
    element.namespaceURI === HTML_NAMESPACE
  );
}

const formNamedProperties = new WeakMap<HTMLElement, Set<string>>();

/**
 * The document and mutation version each form's named properties were last synced at.
 * Every change that can move a form's control names (insertions, removals, name, id and form
 * attributes) advances the mutation version, so a later sync at the same version would find
 * the same names: form.elements and form.length reads skip it.
 */
const formNamedPropertiesSynced = new WeakMap<
  HTMLElement,
  { document: Document; mutationVersion: number }
>();

// What `noteFormControlRename` read before a control's name or id changed, for the
// `syncAssociatedFormNamedProperties` call after it.
let renamedControl: HTMLElement | null = null;
let renamedControlForm: unknown = null;
let renamedOldValue: string | null = null;
// The mutation version the form's named properties were synced at, or -1 when they weren't
// synced just before the change.
let renamedSyncedVersion = -1;

/**
 * Runs before `element`'s `attributeName` (name or id) is set. A form whose named properties
 * were synced at the current version then changes by this control's old and new value only, so
 * `syncAssociatedFormNamedProperties` updates those two names instead of rereading the names of
 * every control (react-hook-form renames field-array inputs in forms of 20 or more).
 */
export function noteFormControlRename(
  element: HTMLElement,
  attributeName: string,
  document: Document
): void {
  const form = sharedHTMLElementMember(element, "form");
  renamedControl = element;
  renamedControlForm = form;
  renamedSyncedVersion = -1;
  if (!(form instanceof HTMLElement) || document._hasCustomElementDefinitions()) {
    return;
  }
  const synced = formNamedPropertiesSynced.get(form);
  const version = document._mutationVersion();
  if (synced?.mutationVersion === version && synced.document === document) {
    renamedOldValue = getAttributeOf(element, attributeName);
    renamedSyncedVersion = version;
  }
}

/**
 * Runs after a control's name or id change. `newValue` is the value just set after
 * `noteFormControlRename`, and undefined for a removal or a change it didn't see.
 */
export function syncAssociatedFormNamedProperties(element: HTMLElement, newValue?: string): void {
  // Runs after a name or id change: a checked radio that a new name puts in a group with
  // another checked radio unchecks it, as in Chromium.
  if (
    element instanceof HTMLInputElement &&
    element.type === "radio" &&
    element.checked &&
    element.name
  ) {
    setCheckedness(element, true);
  }
  let form: unknown;
  const noted = renamedControl === element;
  if (noted) {
    form = renamedControlForm;
    renamedControl = null;
    renamedControlForm = null;
  }
  if (noted && newValue !== undefined) {
    // An id or name change doesn't move the control to another form.
    const syncedVersion = renamedSyncedVersion;
    if (
      syncedVersion !== -1 &&
      form instanceof HTMLElement &&
      renameFormNamedProperty(form, element, renamedOldValue, newValue, syncedVersion)
    ) {
      return;
    }
  } else {
    form = sharedHTMLElementMember(element, "form");
  }
  if (form instanceof HTMLElement) {
    syncFormNamedProperties(form);
  }
}

/**
 * Updates `form`'s named properties for `control`'s name or id changing from `oldValue` to
 * `newValue`, as `syncFormNamedProperties` would, when they were synced at `syncedVersion` and
 * only this change has happened since. Returns false, changing nothing, otherwise.
 */
function renameFormNamedProperty(
  form: HTMLElement,
  control: HTMLElement,
  oldValue: string | null,
  newValue: string,
  syncedVersion: number
): boolean {
  const document = form.ownerDocument;
  const synced = formNamedPropertiesSynced.get(form);
  const names = formNamedProperties.get(form);
  if (
    !document ||
    synced === undefined ||
    names === undefined ||
    synced.document !== document ||
    synced.mutationVersion !== syncedVersion ||
    document._mutationVersion() !== syncedVersion + 1
  ) {
    return false;
  }
  if (oldValue && names.has(oldValue)) {
    // The old name stays while another control, or this one's other attribute, has it.
    const controlNames = document._formControlNames(form._nativeId as NodeId);
    if (controlNames === null) {
      return false;
    }
    if (!controlNames.includes(oldValue)) {
      delete (form as unknown as Record<string, unknown>)[oldValue];
      names.delete(oldValue);
    }
  }
  if (
    newValue &&
    !names.has(newValue) &&
    !isNodeListIndex(newValue, Number.MAX_SAFE_INTEGER) &&
    !(newValue in form) &&
    // An image button isn't one of the form's controls.
    !(control instanceof HTMLInputElement && control.type === "image")
  ) {
    Object.defineProperty(form, newValue, formNamedPropertyDescriptor(newValue));
    names.add(newValue);
  }
  synced.mutationVersion = syncedVersion + 1;
  return true;
}

/**
 * Reinstalls `form`'s named properties after an upgrade gave it a class,
 * dropping those whose names the class now defines.
 */
export function resyncUpgradedFormNamedProperties(form: HTMLElement): void {
  const previousNames = formNamedProperties.get(form);
  if (!previousNames) {
    return;
  }
  for (const name of previousNames) {
    delete (form as unknown as Record<string, unknown>)[name];
  }
  formNamedProperties.delete(form);
  formNamedPropertiesSynced.delete(form);
  syncFormNamedProperties(form);
}

export function syncFormNamedProperties(form: HTMLElement, ids?: readonly NodeId[]): void {
  const document = form.ownerDocument;
  if (form.localName !== "form" || !document) {
    return;
  }
  const mutationVersion = document._mutationVersion();
  const synced = formNamedPropertiesSynced.get(form);
  if (synced?.mutationVersion === mutationVersion && synced.document === document) {
    return;
  }
  const formId = form._nativeId as NodeId;
  const controlNames =
    document._formControlNames(formId) ??
    wrappedControlNames(document, ids ?? document._formControlIds(formId));
  const previousNames = formNamedProperties.get(form) ?? new Set<string>();
  const nextNames = new Set<string>();
  for (const name of controlNames) {
    if (
      name &&
      !isNodeListIndex(name, Number.MAX_SAFE_INTEGER) &&
      (!(name in form) || previousNames.has(name))
    ) {
      nextNames.add(name);
    }
  }

  for (const name of previousNames) {
    if (!nextNames.has(name)) {
      delete (form as unknown as Record<string, unknown>)[name];
    }
  }

  for (const name of nextNames) {
    if (previousNames.has(name)) {
      continue;
    }
    Object.defineProperty(form, name, formNamedPropertyDescriptor(name));
  }
  formNamedProperties.set(form, nextNames);
  if (synced === undefined) {
    formNamedPropertiesSynced.set(form, { document, mutationVersion });
  } else {
    synced.document = document;
    synced.mutationVersion = mutationVersion;
  }
}

/** The names of the controls an insertion adds to the wrapped forms above it. */
export interface FormNamedPropertiesInsertion {
  readonly forms: readonly HTMLElement[];
  readonly names: readonly string[];
}

/**
 * Installs the named properties of controls just inserted below `forms`. An insertion only adds
 * controls to the forms above it, so this skips rereading each form's controls.
 */
export function addFormNamedProperties({ forms, names }: FormNamedPropertiesInsertion): void {
  for (const form of forms) {
    for (const name of names) {
      if (name in form || isNodeListIndex(name, Number.MAX_SAFE_INTEGER)) {
        continue;
      }
      Object.defineProperty(form, name, formNamedPropertyDescriptor(name));
      let trackedNames = formNamedProperties.get(form);
      if (!trackedNames) {
        trackedNames = new Set();
        formNamedProperties.set(form, trackedNames);
      }
      trackedNames.add(name);
    }
  }
}

// One getter per name, shared by every form: defining an accessor with a different getter than
// other objects of the same hidden class makes V8 switch the form to dictionary mode. Forms
// that have the property hold its getter; the cache holds it weakly and forgets the name once
// it is collected, so names of controls long gone don't stay for the process's life.
type FormNamedGetter = (this: HTMLElement) => HTMLElement | HTMLElement[] | undefined;
const formNamedGetters = new Map<string, WeakRef<FormNamedGetter>>();
const formNamedGetterCollected = new FinalizationRegistry<string>((name) => {
  if (formNamedGetters.get(name)?.deref() === undefined) {
    formNamedGetters.delete(name);
  }
});

function formNamedPropertyDescriptor(name: string): PropertyDescriptor {
  let get = formNamedGetters.get(name)?.deref();
  if (get === undefined) {
    get = function (this: HTMLElement): HTMLElement | HTMLElement[] | undefined {
      return this.elements?.namedItem(name) ?? undefined;
    };
    formNamedGetters.set(name, new WeakRef(get));
    formNamedGetterCollected.register(get, name);
  }
  return { configurable: true, enumerable: false, get };
}

/** @internal The number of names the getter cache holds, for tests. */
export function formNamedGetterCount(): number {
  return formNamedGetters.size;
}

function wrappedControlNames(document: Document, ids: readonly NodeId[]): string[] {
  const names: string[] = [];
  for (const id of ids) {
    const control = document._wrap(id);
    if (control instanceof HTMLElement) {
      names.push(getAttributeOf(control, "name") ?? "", control.id);
    }
  }
  return names;
}

/** The entries a control other than the submitter adds to its form's entry list. */
function formDataEntriesFor(element: HTMLElement): Array<[string, string | File]> {
  if (isFormAssociatedCustomElement(element)) {
    return isDisabledFormElement(element) ? [] : customElementFormDataEntries(element);
  }
  if (
    !isFormAssociatedElement(element) ||
    !["input", "select", "textarea"].includes(element.localName)
  ) {
    return [];
  }
  if (isDisabledFormElement(element) || !element.name) {
    return [];
  }

  if (element instanceof HTMLInputElement) {
    const type = element.type.toLowerCase();
    if (["button", "image", "reset", "submit"].includes(type)) {
      return [];
    }
    if (type === "file") {
      // Every selected file; with none, one empty file of type application/octet-stream.
      const entries: Array<[string, File]> = [];
      for (const file of Array.from((element as { files?: ArrayLike<unknown> }).files ?? [])) {
        if (file instanceof File) {
          entries.push([element.name, file]);
        }
      }
      if (entries.length === 0) {
        entries.push([element.name, new File([], "", { type: "application/octet-stream" })]);
      }
      return entries;
    }
    if ((type === "checkbox" || type === "radio") && !element.checked) {
      return [];
    }
    if ((type === "checkbox" || type === "radio") && !hasAttributeOf(element, "value")) {
      return [[element.name, "on"]];
    }
  }
  if (element.localName === "select") {
    // Every selected option that isn't disabled, as the HTML Standard and Chromium do.
    const entries: Array<[string, string]> = [];
    for (const option of element.selectedOptions ?? []) {
      if (!isOptionDisabled(option)) {
        entries.push([element.name, (option as HTMLOptionLike).value]);
      }
    }
    return entries;
  }

  return [[element.name, element.value]];
}

type HTMLOptionLike = HTMLElement & { value: string };
