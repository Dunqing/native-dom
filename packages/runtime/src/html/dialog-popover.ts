// The dialog and details elements.
import { defineHTMLElementForwarders, HTMLElement } from "./html-element.js";
import { defineEventHandlerAttributes, type Event } from "../events/event.js";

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
