import { FocusEvent } from "./events.js";
import { isDisabledFormElement } from "./forms.js";
import { getHTMLElementState, htmlElementState } from "./html-state.js";
import { Element, HTMLElement, ShadowRoot } from "./index.js";

export function focusElement(target: Element): void {
  const document = target.ownerDocument;
  if (!document || !isConnectedForFocus(target)) {
    return;
  }
  // As in browsers, focus() on an element that is not a focusable area does
  // nothing.
  if (!isFocusableArea(target)) {
    return;
  }
  const element = target;
  if (
    (element instanceof HTMLElement && isDisabledFormElement(element)) ||
    isInertElement(element)
  ) {
    return;
  }

  const previous = document._activeElementRaw();
  if (previous === element) {
    return;
  }
  const relatedTarget = previous && isConnectedForFocus(previous) ? previous : null;
  if (previous && !isConnectedForFocus(previous)) {
    document._setActiveElement(null);
  }
  if (relatedTarget) {
    blurFocusedElement(relatedTarget, element);
  }

  document._setActiveElement(element);
  element.dispatchEvent(new FocusEvent("focus", { composed: true, relatedTarget }));
  element.dispatchEvent(
    new FocusEvent("focusin", { bubbles: true, composed: true, relatedTarget })
  );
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
  const tabIndex = element.getAttribute("tabindex");
  if (tabIndex !== null && /^\s*[+-]?\d+/.test(tabIndex)) {
    return true;
  }
  const namespace = element.namespaceURI;
  if (namespace === SVG_NAMESPACE) {
    return (
      element.localName === "a" &&
      (element.hasAttribute("href") || element.hasAttributeNS(XLINK_NAMESPACE, "href"))
    );
  }
  if (namespace !== HTML_NAMESPACE) {
    return false;
  }
  switch (element.localName) {
    case "a":
    case "area":
      return element.hasAttribute("href");
    case "button":
    case "select":
    case "textarea":
    case "iframe":
      return true;
    case "input":
      return (element.getAttribute("type") ?? "").trim().toLowerCase() !== "hidden";
    case "audio":
    case "video":
      return element.hasAttribute("controls");
    case "summary": {
      const details = element.parentElement;
      return (
        details?.localName === "details" &&
        details.namespaceURI === HTML_NAMESPACE &&
        firstSummaryChild(details) === element
      );
    }
    default:
      return element instanceof HTMLElement && isEditingHost(element);
  }
}

const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";

function firstSummaryChild(details: Element): Element | null {
  for (let child = details.firstElementChild; child; child = child.nextElementSibling) {
    if (child.localName === "summary" && child.namespaceURI === HTML_NAMESPACE) {
      return child;
    }
  }
  return null;
}

function isEditingHost(element: HTMLElement): boolean {
  if (!element.isContentEditable) {
    return false;
  }
  const parent = element.parentElement;
  return !(parent instanceof HTMLElement && parent.isContentEditable);
}

export function blurElement(element: Element): void {
  const document = element.ownerDocument;
  if (!document || document._activeElementRaw() !== element) {
    return;
  }
  if (!isConnectedForFocus(element)) {
    document._setActiveElement(null);
    return;
  }
  blurFocusedElement(element, null);
}

function blurFocusedElement(element: Element, relatedTarget: Element | null): void {
  element.ownerDocument?._setActiveElement(null);
  element.dispatchEvent(new FocusEvent("blur", { composed: true, relatedTarget }));
  element.dispatchEvent(
    new FocusEvent("focusout", { bubbles: true, composed: true, relatedTarget })
  );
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

export function parseReflectedInteger(value: string | null, fallback: number): number {
  if (value === null) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function isValidContentEditableValue(value: string): boolean {
  return value === "true" || value === "false" || value === "plaintext-only" || value === "inherit";
}

export function defaultTabIndexFor(element: HTMLElement): number {
  if (
    ["button", "input", "select", "textarea"].includes(element.localName) ||
    element.localName === "iframe" ||
    element.localName === "area" ||
    element.localName === "audio" ||
    element.localName === "object" ||
    element.localName === "a" ||
    element.localName === "video"
  ) {
    return 0;
  }
  return -1;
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
  const printer = element.ownerDocument?._associatedWindow.happyDOM.virtualConsolePrinter;
  printer?._clear();
  printer?._write(`Error while parsing the 'sandbox' attribute: ${description}`);
}

function isInertElement(element: Element): boolean {
  let current: Element | null = element;
  while (current) {
    if (current instanceof HTMLElement && current.inert) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

export function normalizeReflectedInteger(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

export function isAttributeBackedInputType(type: string): boolean {
  return ["button", "checkbox", "hidden", "image", "radio", "reset", "submit"].includes(type);
}

export function isTextSelectionInputType(type: string): boolean {
  return ["password", "search", "tel", "text", "url"].includes(type);
}

export function isTextSelectionElement(element: HTMLElement): boolean {
  if (element.localName === "textarea") {
    return true;
  }
  return element.localName === "input" && isTextSelectionInputType(element.type.toLowerCase());
}

export function clampSelectionOffset(value: unknown, length: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return length;
  }
  return Math.max(0, Math.min(Math.trunc(parsed), length));
}

export function setSelectionToEnd(element: HTMLElement): void {
  const state = getHTMLElementState(element);
  const length = element.value.length;
  state.selectionStart = length;
  state.selectionEnd = length;
  state.selectionDirection = "none";
  state.selectionValueLength = length;
}

export function syncSelectionForCurrentValue(element: HTMLElement): void {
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
