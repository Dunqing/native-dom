// The document element and metadata content: html, head, title, base, link, meta, style.
import type { NativeDocument as NativeDocumentBinding } from "@native-dom/native-core";
import { getAttributeOf, hasAttributeOf, setAttributeOf } from "../attribute-access.js";
import { nodeTextContent } from "../dom/node.js";
import { DOMTokenList } from "../attributes.js";
import { hostScheduleTask } from "../window/host-timers.js";
import { defineHTMLElementForwarders, HTMLElement } from "./html-element.js";
import { fetchPriorityOf, readBlobStylesheet, readLinkedStylesheet } from "./resource-loading.js";
import { createOwnedStyleSheet, type CSSStyleSheet } from "../css/cssom.js";
import { bumpCssMutationVersion } from "../css/css-namespace.js";
import { resolveElementUrl, resolveUrlAgainst } from "../dom-utils.js";
import { defineEventHandlerAttributes, Event, trustedEvent } from "../events/event.js";
import { toggleBooleanAttribute } from "../html-helpers.js";
import { happyDOMApiOf, NODE_DOCUMENT, NODE_ID, CREATION_ORDER } from "../internal-symbols.js";
import { flushPendingElementInit } from "../pending-element-init.js";
import { titleTextContent } from "../title-text.js";

let styleOwnerOrder = 0;

/**
 * A counter for style sheet owners. Node ids no longer follow creation order once
 * removed nodes' slots are reused (docs/design/memory.md).
 */
export function nextStyleOwnerOrder(): number {
  return styleOwnerOrder++;
}

export class HTMLHtmlElement extends HTMLElement {}

export class HTMLHeadElement extends HTMLElement {}

export class HTMLBaseElement extends HTMLElement {
  get href(): string {
    // Against the document's URL, the fallback base URL, rather than the base URL.
    const url = this.ownerDocument?.URL ?? "about:blank";
    const href = getAttributeOf(this, "href");
    return href === null ? url : resolveUrlAgainst(href, url);
  }

  set href(value: string) {
    setAttributeOf(this, "href", String(value));
  }

  get target(): string {
    return getAttributeOf(this, "target") ?? "";
  }

  set target(value: string) {
    setAttributeOf(this, "target", String(value));
  }
}

export class HTMLMetaElement extends HTMLElement {
  /**
   * Internal: the insertion steps (Document's `_runInsertionSteps`), which apply the
   * element's pragma directive and let the document track its color scheme
   * (`#syncPageColorScheme`).
   * Of the pragmas only content-language has an effect: as in Chromium, its content,
   * taken as it is, becomes the language `:lang()` matches without a lang attribute. Only a
   * meta element in the document tree counts, not one in a shadow tree (Chromium).
   */
  _insertionSteps(): void {
    if (this.getRootNode() !== this[NODE_DOCUMENT]) {
      return;
    }
    this[NODE_DOCUMENT]._noteMetaElement();
    const content = getAttributeOf(this, "content");
    if (
      content !== null &&
      getAttributeOf(this, "http-equiv")?.toLowerCase() === "content-language"
    ) {
      this[NODE_DOCUMENT]._native.setContentLanguage(content);
      // Which elements :lang() matches changed, though the tree didn't.
      this[NODE_DOCUMENT]._bumpMutationVersion(true, false);
    }
  }

  get content(): string {
    return getAttributeOf(this, "content") ?? "";
  }

  set content(value: string) {
    setAttributeOf(this, "content", String(value));
  }

  get httpEquiv(): string {
    return getAttributeOf(this, "http-equiv") ?? "";
  }

  set httpEquiv(value: string) {
    setAttributeOf(this, "http-equiv", String(value));
  }

  get scheme(): string {
    return getAttributeOf(this, "scheme") ?? "";
  }

  set scheme(value: string) {
    setAttributeOf(this, "scheme", String(value));
  }
}

defineHTMLElementForwarders(HTMLMetaElement.prototype, ["name"]);

export class HTMLTitleElement extends HTMLElement {
  get text(): string {
    return titleTextContent(this);
  }

  set text(value: string) {
    this.textContent = String(value);
  }
}

export class HTMLLinkElement extends HTMLElement {
  /** When the wrapper was made, which orders style sheets by owner (`activeSheets`). */
  readonly [CREATION_ORDER] = nextStyleOwnerOrder();
  declare onerror: ((event: Event) => unknown) | null;
  declare onload: ((event: Event) => unknown) | null;

  #relList: DOMTokenList | null = null;
  // The style sheet (see _processStylesheet): what it was loaded from, the document and
  // mutation version last checked, and the disabled attribute then.
  #sheet: CSSStyleSheet | null = null;
  #sheetSource: string | null = null;
  /** The blob: read in progress (#loadBlobStylesheet); a newer load or source replaces it. */
  #blobLoad: object | null = null;
  /** The checked document's `_serial`, so an adopted link doesn't keep its old document. */
  #sheetCheckedIn = -1;
  #sheetCheckedAt = -1;
  #sheetDisabledAttribute = false;

  get href(): string {
    return resolveElementUrl(this, getAttributeOf(this, "href"));
  }

  set href(value: string) {
    setAttributeOf(this, "href", String(value));
  }

  get hreflang(): string {
    return getAttributeOf(this, "hreflang") ?? "";
  }

  set hreflang(value: string) {
    setAttributeOf(this, "hreflang", String(value));
  }

  get rel(): string {
    return getAttributeOf(this, "rel") ?? "";
  }

  set rel(value: string) {
    setAttributeOf(this, "rel", String(value));
  }

  get relList(): DOMTokenList {
    // The link types Chromium 158 supports (relList.supports()).
    this.#relList ??= new DOMTokenList(this, "rel", [
      "alternate",
      "allowed-alt-sxg",
      "apple-touch-icon",
      "apple-touch-icon-precomposed",
      "canonical",
      "compression-dictionary",
      "dns-prefetch",
      "icon",
      "manifest",
      "modulepreload",
      "next",
      "prefetch",
      "preconnect",
      "preload",
      "prerender",
      "stylesheet"
    ]);
    return this.#relList;
  }

  set relList(value: string | DOMTokenList) {
    setAttributeOf(this, "rel", String(value));
  }

  get as(): string {
    return getAttributeOf(this, "as") ?? "";
  }

  set as(value: string) {
    setAttributeOf(this, "as", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get media(): string {
    return getAttributeOf(this, "media") ?? "";
  }

  set media(value: string) {
    setAttributeOf(this, "media", String(value));
  }

  get crossOrigin(): string {
    return getAttributeOf(this, "crossorigin") ?? "";
  }

  set crossOrigin(value: string) {
    setAttributeOf(this, "crossorigin", String(value));
  }

  get referrerPolicy(): string {
    return getAttributeOf(this, "referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    setAttributeOf(this, "referrerpolicy", String(value));
  }

  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get fetchPriority(): string {
    return fetchPriorityOf(this);
  }

  set fetchPriority(value: string) {
    setAttributeOf(this, "fetchpriority", String(value));
  }

  get sheet(): CSSStyleSheet | null {
    this._processStylesheet();
    this.#sheet?._syncOwnerAttributes(getAttributeOf(this, "media"), getAttributeOf(this, "title"));
    return this.#sheet;
  }

  /** Internal: the insertion steps (Document's `_runInsertionSteps`). */
  _insertionSteps(): void {
    this._processStylesheet();
  }

  /**
   * Brings the link's style sheet up to date, as Chromium does when a
   * `rel="stylesheet"` link is connected or its href, rel or type changes: the old sheet
   * goes, the new resource loads, and load or error fires in a task. Only resources the
   * environment can read without the network load (see `readLinkedStylesheet`), and
   * synchronously, so styles don't wait for the event; a blob: sheet is read
   * asynchronously (#loadBlobStylesheet). Runs when the link is inserted
   * and whenever its sheet is read (the document's sheets are collected for styles).
   */
  _processStylesheet(): void {
    const document = this[NODE_DOCUMENT];
    const version = document._mutationVersion();
    if (document._serial === this.#sheetCheckedIn && version === this.#sheetCheckedAt) {
      return;
    }
    this.#sheetCheckedIn = document._serial;
    this.#sheetCheckedAt = version;
    const disabledAttribute = hasAttributeOf(this, "disabled");
    let source = this.#stylesheetSource();
    if (source !== null && source === this.#sheetSource) {
      // As in Chromium, the disabled attribute disables a loaded sheet in place.
      if (disabledAttribute !== this.#sheetDisabledAttribute) {
        this.#sheetDisabledAttribute = disabledAttribute;
        if (this.#sheet) {
          this.#sheet.disabled = disabledAttribute;
        }
      }
      return;
    }
    // A link disabled before it loads doesn't load.
    if (disabledAttribute) {
      source = null;
    }
    if (source === this.#sheetSource) {
      return;
    }
    this.#sheetSource = source;
    this.#sheetDisabledAttribute = disabledAttribute;
    this.#blobLoad = null;
    this.#sheet?._setOwnerNode(null);
    this.#sheet = null;
    if (source === null) {
      return;
    }
    const window = document.defaultView!;
    const settings = happyDOMApiOf(window)?.settings as
      | { disableCSSFileLoading?: boolean; handleDisabledFileLoadingAsSuccess?: boolean }
      | undefined;
    const url = source.slice(1);
    const quirks = document.compatMode === "BackCompat";
    if (!settings?.disableCSSFileLoading && url.startsWith("blob:")) {
      const read = readBlobStylesheet(url, quirks);
      if (read !== null) {
        this.#loadBlobStylesheet(read, url, source);
        return;
      }
    }
    const text = settings?.disableCSSFileLoading
      ? null
      : readLinkedStylesheet(url, document.URL, quirks, window._servedFile);
    if (text !== null) {
      this.#installSheet(url, source, text);
    }
    const event = text !== null || settings?.handleDisabledFileLoadingAsSuccess ? "load" : "error";
    window.setTimeout(() => {
      if (this.#sheetSource === source && this.isConnected) {
        this.dispatchEvent(trustedEvent(new Event(event)));
      }
    }, 0);
  }

  /** Makes `text` the link's sheet, loaded from `url` for `source` (#stylesheetSource). */
  #installSheet(url: string, source: string, text: string): void {
    // Before the sheet exists, as a style element's text is noted before its sheet is
    // parsed: text that mentions an animation or transition styles a never-styled
    // document now (noteMayAnimate), so the sheet's changes have a style to transition
    // from. That pass reads this link's sheet as null (_processStylesheet returns early
    // at this version); _replaceText's version bump below makes the next pass collect
    // it. Noted after the bump, the pass recorded the sheet list without the sheet, and
    // the sheet stayed out of the cascade until the next change (Trilium's ckeditor5.css).
    this[NODE_DOCUMENT]._noteAnimationText(text);
    // The href goes first: the sheet's @import rules resolve against it.
    const sheet = createOwnedStyleSheet("", this);
    sheet.href = url;
    sheet._replaceText(text);
    if (source[0] === "a") {
      // Chromium disables an alternate style sheet until script enables it.
      sheet._markAlternate();
      sheet.disabled = true;
    }
    this.#sheet = sheet;
  }

  /**
   * A blob: sheet loads as in Chromium 158: the URL was resolved when the load started (a
   * revoke after that doesn't stop it), the link has no sheet until the read finishes, and
   * the sheet and load come together. Node's Blob has no synchronous read, so this is
   * the one linked sheet that waits for its event. A change of source meanwhile (or the
   * window closing) drops the read without an event, as Chromium cancels the load.
   */
  #loadBlobStylesheet(read: Promise<string>, url: string, source: string): void {
    const token = {};
    this.#blobLoad = token;
    const window = this[NODE_DOCUMENT]._associatedWindow;
    const finish = (text: string | null): void => {
      // A closed window's document starts no load, so check before processing below.
      if (this.#blobLoad !== token || window.closed) {
        return;
      }
      if (!this.isConnected) {
        // Removing the link cancelled the load, as in Chromium 158: forget the source, so
        // inserting the link again starts a new load (no removal steps clear it).
        this.#blobLoad = null;
        this.#sheetSource = null;
        this.#sheetCheckedIn = -1;
        return;
      }
      // An href, rel or type change is processed when the sheet is next read; process it
      // now, so a load the change replaced ends here (it clears #blobLoad).
      this._processStylesheet();
      if (this.#blobLoad !== token) {
        return;
      }
      this.#blobLoad = null;
      if (text !== null) {
        this.#installSheet(url, source, text);
        if (this.#sheetDisabledAttribute) {
          this.#sheet!.disabled = true;
        }
      }
      this.dispatchEvent(trustedEvent(new Event(text !== null ? "load" : "error")));
    };
    const loaded = read.then(finish, () => finish(null));
    // So waitUntilComplete() waits for it. In Vitest's browser mode the document's window
    // can lack _trackAsyncTask (calling defaultView's threw there), so check, as custom
    // element callbacks do (custom-element-lifecycle.ts).
    const trackAsyncTask = window._trackAsyncTask as unknown;
    if (typeof trackAsyncTask === "function") {
      trackAsyncTask.call(window, loaded);
    }
  }

  /**
   * What the link's sheet loads from: "s" or (for an alternate sheet) "a" and the URL;
   * null when it has none: not connected to a document with a browsing context, not a
   * stylesheet link, an alternate one without a title, a type other than text/css, or no
   * href.
   */
  #stylesheetSource(): string | null {
    if (!this.isConnected || !this[NODE_DOCUMENT].defaultView) {
      return null;
    }
    const rel = getAttributeOf(this, "rel");
    if (rel === null) {
      return null;
    }
    const tokens = rel.toLowerCase().split(/[\t\n\f\r ]+/);
    if (!tokens.includes("stylesheet")) {
      return null;
    }
    const alternate = tokens.includes("alternate");
    if (alternate && !getAttributeOf(this, "title")) {
      return null;
    }
    const type = getAttributeOf(this, "type");
    if (type && type.trim().toLowerCase() !== "text/css") {
      return null;
    }
    if (!getAttributeOf(this, "href")) {
      return null;
    }
    return (alternate ? "a" : "s") + this.href;
  }
}

defineEventHandlerAttributes(HTMLLinkElement.prototype, ["error", "load"]);

export class HTMLStyleElement extends HTMLElement {
  /** When the wrapper was made, which orders style sheets by owner (`activeSheets`). */
  readonly [CREATION_ORDER] = nextStyleOwnerOrder();
  #sheet: CSSStyleSheet | null = null;
  #sheetStamp = -1;
  #sheetStore: NativeDocumentBinding | null = null;
  #loadQueued = false;

  // As in Chromium, `disabled` is the sheet's flag: false and ignored without a sheet.
  get disabled(): boolean {
    return this.sheet?.disabled ?? false;
  }

  set disabled(value: boolean) {
    const sheet = this.sheet;
    if (sheet) {
      sheet.disabled = Boolean(value);
    }
  }

  get media(): string {
    return getAttributeOf(this, "media") ?? "";
  }

  set media(value: string) {
    setAttributeOf(this, "media", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get textContent(): string {
    return nodeTextContent.get!.call(this) as string;
  }

  set textContent(value: string) {
    nodeTextContent.set!.call(this, value);
    this._queueLoadEvent();
  }

  get sheet(): CSSStyleSheet | null {
    // As in Chromium, a type other than CSS (case-insensitively) leaves no sheet.
    if (!this.isConnected || !isCssStyleType(getAttributeOf(this, "type"))) {
      this.#discardSheet();
      return null;
    }
    // The text changes only with the element's children, so skip reading it
    // (all of a framework's stylesheet, often) after unrelated mutations.
    flushPendingElementInit(this);
    const store = this[NODE_DOCUMENT]._native;
    const stamp = store.childrenStamp(this[NODE_ID]);
    if (this.#sheet === null || stamp !== this.#sheetStamp || store !== this.#sheetStore) {
      // The HTML Standard's "update a style block", which Chromium follows: a change to
      // the children replaces the sheet, even one that leaves the text as it was.
      this.#sheet?._setOwnerNode(null);
      this.#sheet = createOwnedStyleSheet(this.textContent, this);
      this.#sheetStamp = stamp;
      this.#sheetStore = store;
    }
    this.#sheet._syncOwnerAttributes(getAttributeOf(this, "media"), getAttributeOf(this, "title"));
    return this.#sheet;
  }

  #discardSheet(): void {
    if (this.#sheet === null) return;
    this.#sheet._setOwnerNode(null);
    this.#sheet = null;
    this.#sheetStore = null;
    bumpCssMutationVersion();
  }

  /** Internal: the insertion steps (Document's `_runInsertionSteps`). */
  _insertionSteps(): void {
    this.#discardSheet();
    this._queueLoadEvent();
  }

  /**
   * Internal: fires load in a task once the element is connected or its text is set, as
   * Chromium does after parsing a style block's sheet. Changes before the task fire one
   * load. The sheet's @import rules don't load, so error never fires. `text` is the text
   * that changed, when not all of it.
   */
  _queueLoadEvent(text?: string): void {
    if (!this.isConnected) {
      return;
    }
    // The text applies to the document now (the sheet is parsed when styles are read).
    if (!this[NODE_DOCUMENT]._mayAnimate) {
      this[NODE_DOCUMENT]._noteAnimationText(text ?? this.textContent);
    }
    if (this.#loadQueued) {
      return;
    }
    const window = this[NODE_DOCUMENT].defaultView;
    if (!window) {
      return;
    }
    this.#loadQueued = true;
    // A task of the host's own, as fake timers don't hold back a browser's tasks.
    hostScheduleTask(() => {
      this.#loadQueued = false;
      if (!window.closed && this.isConnected && isCssStyleType(getAttributeOf(this, "type"))) {
        this.dispatchEvent(trustedEvent(new Event("load")));
      }
    });
  }
}

/** Whether a style element's type attribute names CSS: absent, empty or "text/css". */
function isCssStyleType(type: string | null): boolean {
  return type === null || type === "" || type.toLowerCase() === "text/css";
}
