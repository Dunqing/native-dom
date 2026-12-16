// Sections (body, headings), and HTMLUnknownElement for names HTML doesn't define.
import { getAttributeOf, setAttributeOf } from "../attribute-access.js";
import { Document } from "../dom/document.js";
import { HTMLElement } from "./html-element.js";
import {
  defineEventHandlerAttributes,
  defineWindowReflectingEventHandlers,
  type Event
} from "../events/event.js";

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

// Body's Window event handlers are the window's (HTML, "Window-reflecting body element
// event handler set"), as Chromium 158 forwards them. Chromium keeps the gamepad ones the
// element's own.
defineWindowReflectingEventHandlers(HTMLBodyElement.prototype);
defineEventHandlerAttributes(HTMLBodyElement.prototype, [
  "gamepadconnected",
  "gamepaddisconnected"
]);

export class HTMLUnknownElement extends HTMLElement {}

export class HTMLHeadingElement extends HTMLElement {}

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
