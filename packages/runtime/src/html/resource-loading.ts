// Loading linked style sheets.
import { isStyleRelevantAttribute } from "../css/css-namespace.js";
import { setImportedSheetReader } from "../css/cssom.js";
import { getAttributeOf } from "../attribute-access.js";
import { happyDOMApiOf } from "../internal-symbols.js";
import { URL } from "../platform/platform.js";
import { HTMLMetaElement } from "../index.js";
import { require } from "../dom/node-helpers.js";
import type { Node } from "../dom/node.js";
import type { Element } from "../dom/element.js";

/**
 * Whether changing attribute `name` on `element` can change computed styles: a meta
 * element's name and content can change the page's color scheme.
 */
export function styleRelevantAttribute(name: string, element: Element): boolean {
  return (
    isStyleRelevantAttribute(name, element) ||
    ((name === "content" || name === "name") && element instanceof HTMLMetaElement)
  );
}

/** The fetchpriority attribute as its enumerated IDL value, "auto" when invalid. */
export function fetchPriorityOf(element: Element): string {
  const value = getAttributeOf(element, "fetchpriority")?.toLowerCase();
  return value === "high" || value === "low" || value === "auto" ? value : "auto";
}

/**
 * The text of a linked style sheet the environment can read without the network:
 * a `data:` URL, or a `file:` URL in a `file:` document (same origin). Like Chromium in
 * no-quirks mode, a resource that isn't text/css (a `data:` URL's type, a file's `.css`
 * extension) is refused. Null when it can't be read; network URLs never are.
 */
// An @import rule in a style or link element's sheet loads like a <link> sheet.
setImportedSheetReader((url, root) => {
  const document = (root.ownerNode as Node | null)?.ownerDocument;
  const window = document?.defaultView;
  if (!document || !window) {
    return null;
  }
  const settings = happyDOMApiOf(window)?.settings as
    | { disableCSSFileLoading?: boolean }
    | undefined;
  return settings?.disableCSSFileLoading
    ? null
    : readLinkedStylesheet(url, document.URL, document.compatMode === "BackCompat");
});

export function readLinkedStylesheet(
  url: string,
  documentUrl: string,
  quirks: boolean
): string | null {
  if (url.startsWith("data:")) {
    const comma = url.indexOf(",");
    if (comma === -1) {
      return null;
    }
    const meta = url
      .slice(5, comma)
      .split(";")
      .map((part) => part.trim().toLowerCase());
    if (!quirks && meta[0] !== "text/css") {
      return null;
    }
    const bytes = percentDecode(url.slice(comma + 1));
    if (meta.includes("base64")) {
      return Buffer.from(bytes.toString("latin1").replace(/[\t\n\f\r ]/g, ""), "base64").toString(
        "utf8"
      );
    }
    return bytes.toString("utf8");
  }
  if (url.startsWith("file:") && documentUrl.startsWith("file:")) {
    if (!quirks && !/\.css$/i.test(new URL(url).pathname)) {
      return null;
    }
    try {
      const fs = require("node:fs") as typeof import("node:fs");
      return fs.readFileSync(new URL(url), "utf8");
    } catch {
      return null;
    }
  }
  return null;
}

export function percentDecode(text: string): Buffer {
  const encoded = Buffer.from(text, "utf8");
  const bytes: number[] = [];
  for (let index = 0; index < encoded.length; index++) {
    const high = hexDigit(encoded[index + 1]);
    const low = hexDigit(encoded[index + 2]);
    if (encoded[index] === 0x25 && high !== -1 && low !== -1) {
      bytes.push(high * 16 + low);
      index += 2;
    } else {
      bytes.push(encoded[index]);
    }
  }
  return Buffer.from(bytes);
}

function hexDigit(byte: number | undefined): number {
  if (byte === undefined) {
    return -1;
  }
  if (byte >= 0x30 && byte <= 0x39) {
    return byte - 0x30;
  }
  const lower = byte | 0x20;
  return lower >= 0x61 && lower <= 0x66 ? lower - 0x61 + 10 : -1;
}
