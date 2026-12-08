// Embedded content: iframe, img, picture, embed, object, param, and image maps (map, area).
import {
  getAttributeOf,
  hasAttributeOf,
  removeAttributeOf,
  setAttributeOf
} from "../attribute-access.js";
import { DOMTokenList } from "../attributes.js";
import { cachedCollection, HTMLCollection } from "../collections.js";
import { Window } from "../window/window.js";
import type { Document } from "../dom/document.js";
import { defineHTMLElementForwarders, HTMLElement } from "./html-element.js";
import { parseNonNegativeInteger, resolveElementUrl } from "../dom-utils.js";
import { defineEventHandlerAttributes, Event } from "../events/event.js";
import { toggleBooleanAttribute } from "../html-helpers.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";
import { hasNativeLayout, layoutBoxOf } from "../layout/layout.js";
import { HTMLAnchorElement } from "./text-level.js";
import {
  decodeImage,
  imageComplete,
  imageCurrentSrc,
  imageSourceChanged,
  naturalImageHeight,
  naturalImageWidth,
  type ImageRequest
} from "./image-loading.js";

export class HTMLPictureElement extends HTMLElement {}

export class HTMLAreaElement extends HTMLAnchorElement {
  get [Symbol.toStringTag](): string {
    return "HTMLAreaElement";
  }

  get alt(): string {
    return getAttributeOf(this, "alt") ?? "";
  }

  set alt(value: string) {
    setAttributeOf(this, "alt", String(value));
  }

  get coords(): string {
    return getAttributeOf(this, "coords") ?? "";
  }

  set coords(value: string) {
    setAttributeOf(this, "coords", String(value));
  }

  get shape(): string {
    return getAttributeOf(this, "shape") ?? "";
  }

  set shape(value: string) {
    setAttributeOf(this, "shape", String(value));
  }

  get download(): string {
    return super.download;
  }

  set download(value: string) {
    super.download = value;
  }

  get href(): string {
    return super.href;
  }

  set href(value: string) {
    super.href = value;
  }

  get ping(): string {
    return super.ping;
  }

  set ping(value: string) {
    super.ping = value;
  }

  get referrerPolicy(): string {
    return super.referrerPolicy;
  }

  set referrerPolicy(value: string) {
    super.referrerPolicy = value;
  }

  get rel(): string {
    return super.rel;
  }

  set rel(value: string) {
    super.rel = value;
  }

  get relList(): DOMTokenList {
    return super.relList;
  }

  set relList(value: string | DOMTokenList) {
    super.relList = value;
  }

  get target(): string {
    return super.target;
  }

  set target(value: string) {
    super.target = value;
  }

  get origin(): string {
    return super.origin;
  }

  get protocol(): string {
    return super.protocol;
  }

  set protocol(value: string) {
    super.protocol = value;
  }

  get username(): string {
    return super.username;
  }

  set username(value: string) {
    super.username = value;
  }

  get password(): string {
    return super.password;
  }

  set password(value: string) {
    super.password = value;
  }

  get host(): string {
    return super.host;
  }

  set host(value: string) {
    super.host = value;
  }

  get hostname(): string {
    return super.hostname;
  }

  set hostname(value: string) {
    super.hostname = value;
  }

  get port(): string {
    return super.port;
  }

  set port(value: string) {
    super.port = value;
  }

  get pathname(): string {
    return super.pathname;
  }

  set pathname(value: string) {
    super.pathname = value;
  }

  get search(): string {
    return super.search;
  }

  set search(value: string) {
    super.search = value;
  }

  get hash(): string {
    return super.hash;
  }

  set hash(value: string) {
    super.hash = value;
  }

  get tabIndex(): number {
    return super.tabIndex;
  }

  set tabIndex(value: number) {
    super.tabIndex = value;
  }

  toString(): string {
    return super.toString();
  }

  dispatchEvent(event: Event): boolean {
    return super.dispatchEvent(event);
  }
}

export class HTMLIFrameElement extends HTMLElement {
  declare onerror: ((event: Event) => unknown) | null;
  declare onload: ((event: Event) => unknown) | null;

  #contentWindow: Window | null = null;
  #sandbox: DOMTokenList | null = null;

  get allow(): string {
    return getAttributeOf(this, "allow") ?? "";
  }

  set allow(value: string) {
    setAttributeOf(this, "allow", String(value));
  }

  get height(): string {
    return getAttributeOf(this, "height") ?? "";
  }

  set height(value: string) {
    setAttributeOf(this, "height", String(value));
  }

  get width(): string {
    return getAttributeOf(this, "width") ?? "";
  }

  set width(value: string) {
    setAttributeOf(this, "width", String(value));
  }

  get name(): string {
    return getAttributeOf(this, "name") ?? "";
  }

  set name(value: string) {
    setAttributeOf(this, "name", String(value));
  }

  get referrerPolicy(): string {
    return getAttributeOf(this, "referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    setAttributeOf(this, "referrerpolicy", String(value));
  }

  get tabIndex(): number {
    return super.tabIndex;
  }

  set tabIndex(value: number) {
    super.tabIndex = value;
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
    this.#contentWindow = null;
  }

  get sandbox(): DOMTokenList {
    // The sandbox keywords Chromium 158 supports (sandbox.supports()).
    this.#sandbox ??= new DOMTokenList(this, "sandbox", [
      "allow-downloads",
      "allow-forms",
      "allow-modals",
      "allow-orientation-lock",
      "allow-pointer-lock",
      "allow-popups",
      "allow-popups-to-escape-sandbox",
      "allow-presentation",
      "allow-same-origin",
      "allow-same-site-none-cookies",
      "allow-scripts",
      "allow-storage-access-by-user-activation",
      "allow-top-navigation",
      "allow-top-navigation-by-user-activation"
    ]);
    return this.#sandbox;
  }

  set sandbox(value: string | DOMTokenList) {
    setAttributeOf(this, "sandbox", String(value));
  }

  get srcdoc(): string {
    return getAttributeOf(this, "srcdoc") ?? "";
  }

  set srcdoc(value: string) {
    setAttributeOf(this, "srcdoc", String(value));
    this.#contentWindow = null;
  }

  get contentWindow(): Window | null {
    // Only an iframe in a document with a browsing context gets one (not one from DOMParser
    // or createHTMLDocument()).
    if (!this.isConnected || this._document.defaultView === null) {
      return null;
    }
    if (!this.#contentWindow) {
      this.#contentWindow = new Window(this.srcdoc || "", this.src || "about:blank");
      // A frame's documents lay out like its parent's.
      this.#contentWindow._nativeLayout = this._document._associatedWindow?._nativeLayout ?? false;
    }
    // With layout, the frame's viewport is the iframe's content box (300x150 by default).
    const frame = this.#contentWindow;
    if (frame._nativeLayout && hasNativeLayout(this) && layoutBoxOf(this)) {
      const width = this.clientWidth;
      const height = this.clientHeight;
      if (width !== frame._viewportWidth || height !== frame._viewportHeight) {
        frame[HAPPY_DOM_API].setViewport({ width, height });
      }
    }
    return frame;
  }

  get contentDocument(): Document | null {
    return this.contentWindow?.document ?? null;
  }

  /**
   * Navigates the frame to `url`, as a form submission targeting it does: the frame
   * gets an empty document at that URL, and the iframe fires load. native-dom fetches
   * nothing, so the document's URL is what a test can read.
   */
  _navigate(url: string): void {
    if (!this.isConnected || this._document.defaultView === null) {
      return;
    }
    const frame = new Window("", url);
    frame._nativeLayout = this._document._associatedWindow?._nativeLayout ?? false;
    this.#contentWindow = frame;
    this.dispatchEvent(new Event("load"));
  }

  /**
   * The iframe's insertion steps: it gets a browsing context and loads its
   * document. Chromium fires load synchronously for the initial about:blank
   * document, and in a task for srcdoc and src documents.
   */
  _loadInitialDocument(): void {
    const fireLoad = (): void => {
      if (this.isConnected && this.contentWindow) {
        this.dispatchEvent(new Event("load"));
      }
    };
    const src = getAttributeOf(this, "src");
    if (!hasAttributeOf(this, "srcdoc") && (src === null || src === "" || src === "about:blank")) {
      fireLoad();
      return;
    }
    this._document._associatedWindow.setTimeout(fireLoad, 0);
  }
}

defineEventHandlerAttributes(HTMLIFrameElement.prototype, ["error", "load"]);

export class HTMLImageElement extends HTMLElement {
  get alt(): string {
    return getAttributeOf(this, "alt") ?? "";
  }

  set alt(value: string) {
    setAttributeOf(this, "alt", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get currentSrc(): string {
    return imageCurrentSrc(this);
  }

  get srcset(): string {
    return getAttributeOf(this, "srcset") ?? "";
  }

  set srcset(value: string) {
    setAttributeOf(this, "srcset", String(value));
  }

  get sizes(): string {
    return getAttributeOf(this, "sizes") ?? "";
  }

  set sizes(value: string) {
    setAttributeOf(this, "sizes", String(value));
  }

  get useMap(): string {
    return getAttributeOf(this, "useMap") ?? "";
  }

  set useMap(value: string) {
    setAttributeOf(this, "useMap", String(value));
  }

  get isMap(): boolean {
    return hasAttributeOf(this, "isMap");
  }

  set isMap(value: boolean) {
    toggleBooleanAttribute(this, "isMap", value);
  }

  // Without a rendered box: the attribute, else the natural size (Chromium).
  get width(): number {
    const value = getAttributeOf(this, "width");
    return value === null ? naturalImageWidth(this) : parseNonNegativeInteger(value, 0);
  }

  set width(value: number) {
    setAttributeOf(this, "width", String(Math.max(0, Number(value) || 0)));
  }

  get height(): number {
    const value = getAttributeOf(this, "height");
    return value === null ? naturalImageHeight(this) : parseNonNegativeInteger(value, 0);
  }

  set height(value: number) {
    setAttributeOf(this, "height", String(Math.max(0, Number(value) || 0)));
  }

  get naturalWidth(): number {
    return naturalImageWidth(this);
  }

  get naturalHeight(): number {
    return naturalImageHeight(this);
  }

  get complete(): boolean {
    return imageComplete(this);
  }

  get loading(): string {
    const value = getAttributeOf(this, "loading");
    return value === "eager" || value === "lazy" ? value : "auto";
  }

  set loading(value: string) {
    setAttributeOf(this, "loading", String(value));
  }

  get decoding(): string {
    return getAttributeOf(this, "decoding") ?? "auto";
  }

  set decoding(value: string) {
    setAttributeOf(this, "decoding", String(value));
  }

  get crossOrigin(): string | null {
    return getAttributeOf(this, "crossorigin");
  }

  set crossOrigin(value: string | null) {
    if (value === null) {
      removeAttributeOf(this, "crossorigin");
      return;
    }
    setAttributeOf(this, "crossorigin", String(value));
  }

  get referrerPolicy(): string {
    return getAttributeOf(this, "referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    setAttributeOf(this, "referrerpolicy", String(value));
  }

  get x(): number {
    return 0;
  }

  get y(): number {
    return 0;
  }

  decode(): Promise<void> {
    return decodeImage(this);
  }

  _imageSourceChanged(name: string): void {
    imageSourceChanged(this, name);
  }
}

// The element's image request, made when it first loads (html/image-loading.ts).
(HTMLImageElement.prototype as unknown as { _imageRequest: ImageRequest | null })._imageRequest =
  null;

defineHTMLElementForwarders(HTMLImageElement.prototype, ["name"]);

export class HTMLEmbedElement extends HTMLElement {
  get height(): string {
    return getAttributeOf(this, "height") ?? "";
  }

  set height(value: string) {
    setAttributeOf(this, "height", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src") ?? "");
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get width(): string {
    return getAttributeOf(this, "width") ?? "";
  }

  set width(value: string) {
    setAttributeOf(this, "width", String(value));
  }
}

defineHTMLElementForwarders(HTMLEmbedElement.prototype, ["name"]);

export class HTMLObjectElement extends HTMLElement {
  get contentDocument(): null {
    return null;
  }

  get contentWindow(): null {
    return null;
  }

  get data(): string {
    return resolveElementUrl(this, getAttributeOf(this, "data") ?? "");
  }

  set data(value: string) {
    setAttributeOf(this, "data", String(value));
  }

  get height(): string {
    return getAttributeOf(this, "height") ?? "";
  }

  set height(value: string) {
    setAttributeOf(this, "height", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get width(): string {
    return getAttributeOf(this, "width") ?? "";
  }

  set width(value: string) {
    setAttributeOf(this, "width", String(value));
  }
}

defineHTMLElementForwarders(HTMLObjectElement.prototype, [
  "checkValidity",
  "form",
  "name",
  "reportValidity",
  "setCustomValidity",
  "tabIndex",
  "validationMessage",
  "validity",
  "willValidate"
]);

export class HTMLParamElement extends HTMLElement {
  get value(): string {
    return getAttributeOf(this, "value") ?? "";
  }

  set value(value: string) {
    setAttributeOf(this, "value", String(value));
  }
}

defineHTMLElementForwarders(HTMLParamElement.prototype, ["name", "type"]);

export class HTMLMapElement extends HTMLElement {
  get areas(): HTMLCollection<HTMLAreaElement> {
    // Live and the same object on every read.
    return cachedCollection(
      this,
      "areas",
      () =>
        new HTMLCollection<HTMLAreaElement>(
          this._document,
          () => this._document._querySelectorAll(this._id, "area"),
          undefined,
          { treeOnly: true, owner: this }
        )
    );
  }

  get name(): string {
    return getAttributeOf(this, "name") ?? "";
  }

  set name(value: string) {
    setAttributeOf(this, "name", String(value));
  }
}
