// Puts a window's own state back as a test file starts with it, so one window can serve
// several test files in a reused worker (Vitest's `isolate: false`). See
// docs/design/vitest-integration.md, "Running files in one worker".
import { abortImageLoads } from "./html/image-loading.js";
import { clearHighlights } from "./css/highlight.js";
import { getAttributeOf, removeAttributeOf } from "./attribute-access.js";
import type { Document, Element, Window } from "./index.js";
import { EMULATE_DEVICE_SYMBOL, happyDOMApiOf } from "./internal-symbols.js";
import { invalidateHashChanges, setLocationHref } from "./platform/platform.js";

/** Work a window has scheduled and not run yet, by kind. */
export interface WindowPendingTasks {
  timeouts: number;
  intervals: number;
  animationFrames: number;
  idleCallbacks: number;
  /** Promises returned by timer and event callbacks that have not settled. */
  asyncTasks: number;
}

interface WindowInternals {
  pendingTasks(window: Window): WindowPendingTasks;
  initialState(window: Window): { readonly url: string; width: number; height: number };
}

let internals: WindowInternals;

/** Called once by Window's static block, which can read its private fields. */
export function setWindowInternals(value: WindowInternals): void {
  internals = value;
}

/**
 * Returns the window's own state to how it started, for the next test file: the document
 * back to an empty `<html><head></head><body></body></html>` (keeping the same document,
 * `<html>`, `<head>` and `<body>` objects, and the style sheets in `<head>`), the starting
 * URL with a one-entry history, empty storage and cookies, no selection, custom highlights
 * or focus, and the starting scroll position and viewport. Returns the work still
 * scheduled, which it leaves alone.
 *
 * It resets only state that test code sets and libraries don't keep in module state. A
 * reused worker keeps its modules, so what libraries set up lazily, on first use, must
 * survive: listeners, observers, timers, patched globals. Undoing any of those broke later
 * files in the real-world suites (Ariakit hung on a cancelled timer, tldraw's command
 * palette lost its observer, vueuse's mocked fetch was unpatched); see
 * research/browser-mode/data/2026-11-29-reused-workers/ on the research branch.
 */
export function resetWindow(window: Window): WindowPendingTasks {
  const pending = internals.pendingTasks(window);
  const document = window.document;

  window.getSelection().removeAllRanges();
  // Its highlights hold ranges over the last file's nodes, as the selection does.
  clearHighlights(window);
  const active = document.activeElement as (Element & { blur?: () => void }) | null;
  if (active && active !== document.body) {
    active.blur?.();
  }
  // Through the runtime's own scroll offset, not scrollX/scrollY/scrollTo: test code replaces
  // those (reka-ui defines window.scrollY, and a read-only HTMLElement.prototype.scrollTop,
  // without restoring them), and a throwing setter here skipped the rest of the reset.
  document.documentElement?._setScrollOffset(0, 0);
  resetDocumentTree(document);
  // The removed images' loads and the list of available images belong to the last file.
  abortImageLoads(document);
  document._clearCookies();
  document._resetDomain();

  const initial = internals.initialState(window);
  invalidateHashChanges(window);
  setLocationHref(window.location, initial.url);
  window.history._reset();
  window.name = "";
  window.localStorage.clear();
  window.sessionStorage.clear();
  // Browser mode's CDP emulation belongs to the last file, as a new window has none.
  // Media query lists whose result this changes fire change, as after the viewport reset.
  const api = happyDOMApiOf(window)!;
  if (api.emulation !== null) {
    window[EMULATE_DEVICE_SYMBOL](null);
  }
  if (
    window._viewportWidth !== initial.width ||
    window._viewportHeight !== initial.height ||
    window.devicePixelRatio !== 1
  ) {
    api.setViewport({
      width: initial.width,
      height: initial.height,
      devicePixelRatio: 1
    });
  }
  return pending;
}

const htmlNamespace = "http://www.w3.org/1999/xhtml";

function resetDocumentTree(document: Document): void {
  let html: Element | null = document.documentElement;
  if (html && (html.localName !== "html" || html.namespaceURI !== htmlNamespace)) {
    html.remove();
    html = null;
  }
  for (const child of [...document.childNodes]) {
    if (child !== html && child.nodeType !== 10) {
      child.remove();
    }
  }
  if (!document.doctype) {
    document._insertBefore(
      document.implementation.createDocumentType("html", "", ""),
      document.firstChild
    );
  }
  if (!html) {
    html = document.createElement("html");
    document._appendChild(html);
  }
  clearAttributes(html);

  let head: Element | null = null;
  let body: Element | null = null;
  for (const child of [...html.childNodes]) {
    const name = (child as Element).localName;
    if (!head && name === "head") {
      head = child as Element;
    } else if (!body && name === "body") {
      body = child as Element;
    } else {
      child.remove();
    }
  }
  head ??= html._insertBefore(document.createElement("head"), html.firstChild);
  body ??= html._appendChild(document.createElement("body"));
  if (head.nextSibling !== body) {
    html._insertBefore(head, body);
  }

  clearAttributes(head);
  // Style sheets stay: CSS-in-JS libraries (Emotion, styled-components) record what they
  // inserted in module state that a reused worker keeps, and would not insert it again.
  for (const child of [...head.childNodes]) {
    if (!isStyleSheetOwner(child as Element)) {
      child.remove();
    }
  }
  clearAttributes(body);
  body.replaceChildren();
}

function clearAttributes(element: Element): void {
  for (const name of element.getAttributeNames()) {
    removeAttributeOf(element, name);
  }
}

function isStyleSheetOwner(node: Element): boolean {
  if (node.nodeType !== 1) {
    return false;
  }
  if (node.localName === "style") {
    return true;
  }
  return (
    node.localName === "link" && /(^|\s)stylesheet(\s|$)/i.test(getAttributeOf(node, "rel") ?? "")
  );
}
