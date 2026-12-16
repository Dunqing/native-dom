// Loading linked style sheets.
import { isStyleRelevantAttribute } from "../css/css-namespace.js";
import { setImportedSheetReader } from "../css/cssom.js";
import { getAttributeOf } from "../attribute-access.js";
import { reflectedKeyword } from "../idl-reflection.js";
import { happyDOMApiOf } from "../internal-symbols.js";
import { URL } from "../platform/platform.js";
import { HTMLMetaElement } from "../index.js";
import { require } from "../dom/node-helpers.js";
import { resolveBlob } from "./image-loading.js";
import type { Node } from "../dom/node.js";
import type { Element } from "../dom/element.js";
import type { ServedFileResolver } from "../window-options.js";

/**
 * Whether changing attribute `name` on `element` can change computed styles: a meta
 * element's name and content can change the page's color scheme.
 */
export function styleRelevantAttribute(
  name: string,
  element: Element,
  alreadyLowercase = false
): boolean {
  return (
    isStyleRelevantAttribute(name, element, alreadyLowercase) ||
    ((name === "content" || name === "name") && element instanceof HTMLMetaElement)
  );
}

const FETCH_PRIORITIES = ["high", "low", "auto"];

/** The fetchpriority attribute as its enumerated IDL value, "auto" when invalid. */
export function fetchPriorityOf(element: Element): string {
  return reflectedKeyword(getAttributeOf(element, "fetchpriority"), FETCH_PRIORITIES, "auto");
}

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
    : readLinkedStylesheet(
        url,
        document.URL,
        document.compatMode === "BackCompat",
        window._servedFile
      );
});

/**
 * The text of a linked style sheet the environment can read without the network:
 * a `data:` URL, a `file:` URL in a `file:` document (same origin), or a `.css` file a dev
 * server serves at a URL on its origin (`servedFile`, browser mode only). As in Chromium
 * 158's no-quirks mode, a `data:` URL whose type isn't text/css is an empty sheet, and a
 * file without the `.css` extension is refused. Null when it can't be read; other network
 * URLs never are.
 */
export function readLinkedStylesheet(
  url: string,
  documentUrl: string,
  quirks: boolean,
  servedFile: ServedFileResolver | null = null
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
      // Chromium 158 fires load with an empty sheet (`data:,...`, `data:text/plain,...`).
      return "";
    }
    const bytes = percentDecode(url.slice(comma + 1));
    if (meta.includes("base64")) {
      return Buffer.from(bytes.toString("latin1").replace(/[\t\n\f\r ]/g, ""), "base64").toString(
        "utf8"
      );
    }
    return bytes.toString("utf8");
  }
  if (servedFile !== null && /^https?:/i.test(url)) {
    return readServedStylesheet(url, servedFile);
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

/**
 * The text of a `blob:` link's sheet, read from the host's registry (URL.createObjectURL is
 * the host's, platform.ts), or null when the URL names no blob (revoked, unknown, or the
 * fallback's blob:native-dom: URL): Chromium 158 fires error then. Like Chromium, a blob
 * whose type is neither empty nor text/css loads as an empty sheet in no-quirks mode.
 * Blob.text() decodes UTF-8 and drops a byte order mark.
 */
export function readBlobStylesheet(url: string, quirks: boolean): Promise<string> | null {
  const blob = resolveBlob(url);
  if (blob === undefined) {
    return null;
  }
  const essence = blob.type.split(";")[0]!.trim().toLowerCase();
  if (!quirks && essence !== "" && essence !== "text/css") {
    return Promise.resolve("");
  }
  return blob.text();
}

// A dev server serves the file as written for a `.css` path, whatever the mode: other
// extensions (Sass, Less, Stylus) are compiled by the server, which isn't asked here.
function readServedStylesheet(url: string, servedFile: ServedFileResolver): string | null {
  // The resolver answers only for the dev server's origin (window.ts, sameOriginResolver).
  const path = servedFile(url);
  if (path === null || !/\.css$/i.test(path)) {
    return null;
  }
  try {
    const fs = require("node:fs") as typeof import("node:fs");
    return fs.readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export function percentDecode(text: string): Buffer {
  const encoded = Buffer.from(text, "utf8");
  if (!encoded.includes(0x25)) {
    return encoded;
  }
  const bytes = Buffer.allocUnsafe(encoded.length);
  let length = 0;
  for (let index = 0; index < encoded.length; index++) {
    const byte = encoded[index];
    if (byte === 0x25) {
      const high = hexDigit(encoded[index + 1]);
      const low = hexDigit(encoded[index + 2]);
      if (high !== -1 && low !== -1) {
        bytes[length++] = high * 16 + low;
        index += 2;
        continue;
      }
    }
    bytes[length++] = byte;
  }
  return bytes.subarray(0, length);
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
