// Obsolete elements HTML still defines interfaces for: dir, font, frame, frameset, marquee.
import type { Window } from "../window/window.js";
import type { Document } from "../dom/document.js";
import { HTMLElement } from "./html-element.js";
import { defineEventHandlerAttributes } from "../events/event.js";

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
