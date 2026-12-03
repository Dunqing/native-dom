import { DOMException } from "./errors.js";
import { setActiveWindowResolver } from "./events/event.js";
import { Document, Window, type Node } from "./index.js";

/** Windows in creation order, held weakly: `activeDocument` falls back to the newest open one. */
let windows: WeakRef<Window>[] = [];
/** The window whose globals a test environment installed last (`createWindowGlobals`). */
let installedWindow: WeakRef<Window> | null = null;

/** Records a new window for `activeDocument` (the Window constructor calls it). */
export function noteWindowCreated(window: Window): void {
  // Drop closed and collected windows now and then, so windows made and dropped in a long
  // run (by tests, or internally by clones, parsers and frames) don't pile up.
  if (windows.length >= 64) {
    windows = windows.filter((entry) => {
      const listed = entry.deref();
      return listed !== undefined && !listed.closed;
    });
  }
  windows.push(new WeakRef(window));
}

/** Records the window whose globals a test environment installs. */
export function noteWindowInstalled(window: Window): void {
  installedWindow = new WeakRef(window);
}

/**
 * The document of the window a constructor such as `new Text()` belongs to. The interface
 * objects are shared by every window, so it is the global `document` when it is one of
 * ours, else the window whose globals a test environment installed (Jest loads the runtime
 * outside the test's context, where `globalThis.document` is unset), else the newest open
 * window, as code that makes a window and then uses its constructors expects. A window the
 * runtime makes for itself (a cloned document's, DOMParser's, a frame's) counts too, so a
 * node made after one belongs to that window's document until it is inserted elsewhere,
 * which adopts it. A new window is made only when no window is open.
 */
export function activeDocument(): Document {
  const candidate = (globalThis as { document?: unknown }).document;
  if (candidate instanceof Document) {
    return candidate;
  }
  // Registers itself, so later calls reuse it.
  return (openWindow() ?? new Window()).document;
}

/**
 * The window a runtime callback's exception with no window of its own is reported to: the
 * global document's, the installed one, or the newest open window with a browsing context
 * (not one the runtime made for a document without one). Null when there is none.
 */
export function activeWindow(): Window | null {
  const candidate = (globalThis as { document?: unknown }).document;
  if (candidate instanceof Document && candidate.defaultView) {
    return candidate.defaultView;
  }
  const installed = installedWindow?.deref();
  if (installed !== undefined && !installed.closed) {
    return installed;
  }
  for (let index = windows.length - 1; index >= 0; index--) {
    const window = windows[index]!.deref();
    if (window !== undefined && !window.closed && window.document.defaultView === window) {
      return window;
    }
  }
  return null;
}

setActiveWindowResolver(activeWindow);

function openWindow(): Window | null {
  const installed = installedWindow?.deref();
  if (installed !== undefined && !installed.closed) {
    return installed;
  }
  while (windows.length > 0) {
    const window = windows[windows.length - 1]!.deref();
    if (window !== undefined && !window.closed) {
      return window;
    }
    windows.pop();
  }
  return null;
}

// XML 1.0's NameStartChar and NameChar productions.
const xmlNameStartChars =
  ":A-Z_a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u02FF\u0370-\u037D\u037F-\u1FFF\u200C-\u200D" +
  "\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}";
const xmlNamePattern = new RegExp(
  `^[${xmlNameStartChars}][${xmlNameStartChars}\\-.0-9\u00B7\u0300-\u036F\u203F-\u2040]*$`,
  "u"
);

/** Whether `value` matches XML's Name production, as a processing instruction target must. */
export function isValidXmlName(value: string): boolean {
  return xmlNamePattern.test(value);
}

// WebIDL's conversion to unsigned long, which offsets and counts use.
export function toUnsignedLong(value: unknown): number {
  const number = Math.trunc(Number(value));
  return Number.isFinite(number) ? ((number % 2 ** 32) + 2 ** 32) % 2 ** 32 : 0;
}

export function normalizeCharacterDataOffset(data: string, offset: number): number {
  const normalized = toUnsignedLong(offset);
  if (normalized > data.length) {
    throw new DOMException("The index is outside the allowed range.", "IndexSizeError");
  }
  return normalized;
}

export function normalizeCharacterDataCount(count: number): number {
  return toUnsignedLong(count);
}

export function substringCharacterData(data: string, offset: number, count: number): string {
  const start = normalizeCharacterDataOffset(data, offset);
  const normalizedCount = normalizeCharacterDataCount(count);
  return data.slice(start, start + normalizedCount);
}

// A Text node in the DOM Standard's sense, which includes CDATA sections (types 3 and 4).
export function isTextNode(node: Node): boolean {
  return node.nodeType === 3 || node.nodeType === 4;
}
