import { isNodeListIndex } from "./collections.js";
import { getAttributeOf, hasAttributeOf } from "./attribute-access.js";
import {
  customElementFormDataEntries,
  isFormAssociatedCustomElement
} from "./element-internals.js";
import { File } from "./file.js";
import { setSelectorFormState } from "./html-state.js";
import { URL } from "./platform.js";
import {
  Element,
  HTMLButtonElement,
  HTMLElement,
  HTMLInputElement,
  HTMLLabelElement,
  sharedHTMLElementMember,
  type Document,
  type NodeId
} from "./index.js";

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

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

export function activateLabelControlForClick(target: HTMLElement): void {
  const label = target instanceof HTMLLabelElement ? target : target.closest("label");
  if (!(label instanceof HTMLLabelElement)) {
    return;
  }
  const control = label.control;
  if (
    !(control instanceof HTMLElement) ||
    control === target ||
    control.contains(target) ||
    isDisabledFormElement(control)
  ) {
    return;
  }
  // A click on interactive content inside the label is that content's own.
  for (
    let node: Element | null = target;
    node !== null && node !== label;
    node = node.parentElement
  ) {
    if (isInteractiveContent(node)) {
      return;
    }
  }
  control.click();
}

/** The HTML Standard's interactive content, which a label's activation skips. */
function isInteractiveContent(element: Element): boolean {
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

export function activateDetailsForClick(target: HTMLElement): void {
  const summary = target.localName === "summary" ? target : target.closest("summary");
  if (!(summary instanceof HTMLElement)) {
    return;
  }
  const details = summary.parentElement;
  if (!(details instanceof HTMLElement) || details.localName !== "details") {
    return;
  }
  details.open = !details.open;
}

/**
 * A link's activation behavior, for same-document URLs: a click on `<a href="#x">` (or
 * `<area>`) that nothing canceled updates the URL's fragment, which fires hashchange, and
 * scrolls to the element the fragment indicates (the top for `#` and `#top`). native-dom
 * does not navigate to other documents, so other links do nothing.
 */
export function activateHyperlinkForClick(clicked: HTMLElement): void {
  // The activation target is the nearest element with activation behavior.
  const target = clicked.closest(
    "a[href], area[href], button, input, label, select, summary, textarea"
  );
  if (!target || (target.localName !== "a" && target.localName !== "area")) {
    return;
  }
  const browsingContext = (target.getAttribute("target") ?? "").trim().toLowerCase();
  if (
    target.hasAttribute("download") ||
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
    url = new URL(target.getAttribute("href") ?? "", document.baseURI);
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

export function activateFormControlForClick(clicked: HTMLElement): void {
  // The activation target is the nearest element on the event path with activation
  // behavior: a click on a button's content activates the button.
  const target =
    clicked instanceof HTMLButtonElement || clicked instanceof HTMLInputElement
      ? clicked
      : clicked.closest("button");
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
  form.requestSubmit(target);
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
  if (hasAttributeOf(element, "disabled")) {
    return true;
  }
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

export function submitFormToLocation(form: HTMLElement, submitter: HTMLElement | null): void {
  const method = (submitter?.formMethod || form.getAttribute("method") || "get").toLowerCase();
  if (method !== "get") {
    return;
  }
  const action =
    submitter?.getAttribute("formaction") ||
    form.getAttribute("action") ||
    form.ownerDocument?.URL ||
    "";
  if (!action) {
    return;
  }
  let url: URL;
  try {
    url = new URL(action, form.ownerDocument?.URL ?? "about:blank");
  } catch {
    return;
  }
  url.search = "";
  for (const [name, value] of successfulFormEntries(form, submitter)) {
    url.searchParams.append(name, value);
  }
  const window = form.ownerDocument?.defaultView;
  if (window) {
    window.location.href = url.href;
  }
}

function successfulFormEntries(
  form: HTMLElement,
  submitter: HTMLElement | null
): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const control of form.elements ?? []) {
    if (!isSuccessfulFormControl(control, submitter)) {
      continue;
    }
    // FormData entries exclude submit buttons unless a submitter is supplied separately.
    if (control === submitter && isSubmitButton(control)) {
      entries.push([control.name, control.value]);
      continue;
    }
    if (control.localName === "select") {
      for (const option of control.selectedOptions ?? []) {
        entries.push([control.name, option.value]);
      }
      continue;
    }
    for (const [name, value] of formDataEntriesFor(control)) {
      entries.push([name, String(value)]);
    }
  }
  if (
    submitter &&
    submitter.form === form &&
    submitter.name &&
    ![...(form.elements ?? [])].includes(submitter) &&
    isSubmitButton(submitter)
  ) {
    entries.push([submitter.name, submitter.value]);
  }
  return entries;
}

function isSuccessfulFormControl(control: HTMLElement, submitter: HTMLElement | null): boolean {
  if (isFormAssociatedCustomElement(control)) {
    return Boolean(control.getAttribute("name")) && !isDisabledFormElement(control);
  }
  if (!control.name || isDisabledFormElement(control)) {
    return false;
  }
  if (control instanceof HTMLButtonElement || isSubmitButton(control)) {
    return control === submitter;
  }
  if (control instanceof HTMLInputElement) {
    const type = control.type.toLowerCase();
    if (type === "button" || type === "reset") return false;
    if (type === "checkbox" || type === "radio") return control.checked;
  }
  return true;
}

function isSubmitButton(element: HTMLElement): boolean {
  if (element instanceof HTMLButtonElement) {
    return element.type === "submit";
  }
  return (
    element instanceof HTMLInputElement && ["submit", "image"].includes(element.type.toLowerCase())
  );
}

export function isBarredFromConstraintValidation(element: HTMLElement): boolean {
  if (isDisabledFormElement(element)) {
    return true;
  }
  // Reads attributes rather than IDL members: form-associated custom elements
  // have neither `readOnly` nor `type`.
  const { localName } = element;
  if (
    element.hasAttribute("readonly") &&
    (localName === "input" || localName === "textarea" || isFormAssociatedCustomElement(element))
  ) {
    return true;
  }
  if (localName === "fieldset" || localName === "object" || localName === "output") {
    return true;
  }
  if (element instanceof HTMLInputElement) {
    if (["hidden", "reset", "button"].includes(element.type.toLowerCase())) {
      return true;
    }
  } else if (element instanceof HTMLButtonElement) {
    if (["reset", "button"].includes(element.type.toLowerCase())) {
      return true;
    }
  }
  // A control inside a datalist only supplies its options.
  return element.closest("datalist") !== null;
}

export const hasValidityState = isFormAssociatedElement;

const FORM_ASSOCIATED_LOCAL_NAMES = new Set(["fieldset", "object", "output", "select", "textarea"]);

export function isFormAssociatedElement(element: Element): element is HTMLElement {
  // The kind checks come first: they are cheaper than the namespace lookup, and most
  // elements fail them.
  return (
    element instanceof HTMLElement &&
    (element instanceof HTMLInputElement ||
      element instanceof HTMLButtonElement ||
      FORM_ASSOCIATED_LOCAL_NAMES.has(element.localName) ||
      isFormAssociatedCustomElement(element)) &&
    element.namespaceURI === HTML_NAMESPACE
  );
}

const formNamedProperties = new WeakMap<HTMLElement, Set<string>>();

export function syncAssociatedFormNamedProperties(element: HTMLElement): void {
  const form = sharedHTMLElementMember(element, "form");
  if (form instanceof HTMLElement) {
    syncFormNamedProperties(form);
  }
}

export function syncFormNamedProperties(form: HTMLElement, ids?: readonly NodeId[]): void {
  const document = form.ownerDocument;
  if (form.localName !== "form" || !document) {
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

const formNamedPropertyDescriptors = new Map<string, PropertyDescriptor>();

/**
 * One getter per name, shared by every form: defining an accessor with a different getter than
 * other objects of the same hidden class makes V8 switch the form to dictionary mode.
 */
function formNamedPropertyDescriptor(name: string): PropertyDescriptor {
  let descriptor = formNamedPropertyDescriptors.get(name);
  if (!descriptor) {
    descriptor = {
      configurable: true,
      enumerable: false,
      get(this: HTMLElement): HTMLElement | HTMLElement[] | undefined {
        return this.elements?.namedItem(name) ?? undefined;
      }
    };
    formNamedPropertyDescriptors.set(name, descriptor);
  }
  return descriptor;
}

/** Whether `descriptor` is the accessor `syncFormNamedProperties` installs for `key`. */
export function isFormNamedPropertyDescriptor(
  key: PropertyKey,
  descriptor: PropertyDescriptor
): boolean {
  return (
    typeof key === "string" &&
    descriptor.get !== undefined &&
    descriptor.get === formNamedPropertyDescriptors.get(key)?.get
  );
}

function wrappedControlNames(document: Document, ids: readonly NodeId[]): string[] {
  const names: string[] = [];
  for (const id of ids) {
    const control = document._wrap(id);
    if (control instanceof HTMLElement) {
      names.push(control.getAttribute("name") ?? "", control.id);
    }
  }
  return names;
}

export function formDataEntriesFor(element: HTMLElement): Array<[string, string | File]> {
  if (isFormAssociatedCustomElement(element)) {
    return customElementFormDataEntries(element);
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
      const file = (element as { files?: ArrayLike<unknown> }).files?.[0];
      return [[element.name, file instanceof File ? file : new File([], "")]];
    }
    if ((type === "checkbox" || type === "radio") && !element.checked) {
      return [];
    }
    if ((type === "checkbox" || type === "radio") && !element.hasAttribute("value")) {
      return [[element.name, "on"]];
    }
  }

  return [[element.name, element.value]];
}

export function formDataEntryFor(element: HTMLElement): [string, string | File] | null {
  return formDataEntriesFor(element)[0] ?? null;
}
