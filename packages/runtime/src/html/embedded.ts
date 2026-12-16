// Embedded content: iframe, img, picture, embed, object, param, and image maps (map, area).
import {
  getAttributeOf,
  hasAttributeOf,
  removeAttributeOf,
  setAttributeOf
} from "../attribute-access.js";
import { DOMTokenList } from "../attributes.js";
import { cachedCollection, HTMLCollection } from "../collections.js";
import { constructFrameWindow, Window } from "../window/window.js";
import { inheritsCreatorOrigin } from "../platform/platform.js";
import { asciiLowercase } from "../element-names.js";
import { removeNode } from "../dom/node.js";
import type { Document } from "../dom/document.js";
import { defineHTMLElementForwarders, HTMLElement } from "./html-element.js";
import { parseNonNegativeInteger, resolveElementUrl } from "../dom-utils.js";
import {
  defineEventHandlerAttributes,
  Event,
  trustedEvent,
  windowEventTargets
} from "../events/event.js";
import {
  connectFocusedFrame,
  disconnectFocusedFrame,
  frameOwners,
  unfocusedDocuments
} from "../html-interaction.js";
import { toggleBooleanAttribute } from "../html-helpers.js";
import { HAPPY_DOM_API, NODE_DOCUMENT, NODE_ID } from "../internal-symbols.js";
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
}

// Chromium defines HTMLHyperlinkElementUtils, download, ping, referrerPolicy, rel, relList and
// target on HTMLAreaElement.prototype as well as HTMLAnchorElement.prototype. The area's
// copies are the anchor's accessors, not `super` forwarders (performance.md: no `super` member
// reads in element-interface methods).
for (const name of [
  "download",
  "href",
  "ping",
  "referrerPolicy",
  "rel",
  "relList",
  "target",
  "origin",
  "protocol",
  "username",
  "password",
  "host",
  "hostname",
  "port",
  "pathname",
  "search",
  "hash",
  "toString"
]) {
  Object.defineProperty(
    HTMLAreaElement.prototype,
    name,
    Object.getOwnPropertyDescriptor(HTMLAnchorElement.prototype, name)!
  );
}

// The Vitest browser plugin already owns the tester's window. Adopt it on
// the initial insertion only, so subsequent frame navigations work normally.
const testerWindows = new WeakMap<HTMLIFrameElement, Window>();

export function prepareTesterFrame(window: Window) {
  const document = window.document;
  const view = document.defaultView;
  if (view !== window) windowEventTargets.set(view, window);
  unfocusedDocuments.add(document);
  let frame: HTMLIFrameElement | undefined;
  let parent: Window | undefined;
  function releaseParent(): void {
    if (!frame) return;
    const oldFrame = frame;
    const oldParent = parent;
    frame = undefined;
    parent = undefined;
    frameOwners.delete(document);
    try {
      oldFrame._detachTesterWindow(view);
    } finally {
      oldParent?.close();
    }
  }
  return {
    get frame(): HTMLIFrameElement {
      if (!frame) {
        parent = new Window({ url: window.location.href });
        frame = parent.document.createElement("iframe") as HTMLIFrameElement;
        frame.style.cssText = "position:fixed;inset:0;border:0";
        testerWindows.set(frame, view);
        parent.document.body.appendChild(frame);
      }
      return frame;
    },
    reset() {
      releaseParent();
      unfocusedDocuments.add(document);
    },
    close() {
      windowEventTargets.delete(view);
      releaseParent();
    }
  };
}

/** Frame windows created at about:srcdoc (HTMLIFrameElement's src setter). */
const srcdocWindows = new WeakSet<Window>();

export class HTMLIFrameElement extends HTMLElement {
  declare onerror: ((event: Event) => unknown) | null;
  declare onload: ((event: Event) => unknown) | null;

  #contentWindow: Window | null = null;
  /** Whether src was set since insertion, so an about:blank frame isn't the initial one. */
  #navigatedSinceInsertion = false;
  #windowFocused = false;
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

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src"));
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
    if (this.isConnected) this.#navigatedSinceInsertion = true;
    // srcdoc wins over src, so a frame at about:srcdoc stays there, as in Chromium 158 (HTML,
    // "process the iframe attributes"). A srcdoc attribute set with setAttribute() left the
    // frame at its old src, so that frame is rebuilt at about:srcdoc.
    const keepsSrcdoc =
      this.#contentWindow !== null &&
      srcdocWindows.has(this.#contentWindow) &&
      hasAttributeOf(this, "srcdoc");
    if (!keepsSrcdoc) this.#contentWindow = null;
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
    if (!this.isConnected || this[NODE_DOCUMENT].defaultView === null) {
      return null;
    }
    if (!this.#contentWindow) {
      // A srcdoc attribute wins over src, even an empty one, as in Chromium 158. A missing or
      // empty src navigates to about:blank, not to the base URL `src` reflects.
      const url = hasAttributeOf(this, "srcdoc")
        ? "about:srcdoc"
        : getAttributeOf(this, "src")
          ? this.src
          : "about:blank";
      const parent = this[NODE_DOCUMENT]._associatedWindow;
      // A frame loads the style sheets the dev server serves, as the page around it does,
      // including those its srcdoc markup links.
      const frame = constructFrameWindow(
        parent?._servedFile ?? null,
        () => new Window(this.srcdoc, url)
      );
      // A frame's documents lay out like its parent's.
      frame._nativeLayout = parent?._nativeLayout ?? false;
      if (this.#showsInitialAboutBlank()) {
        frame.document._completeInitialAboutBlank();
        // Setting src navigates to a new about:blank document, which isn't the initial one,
        // so its fragment navigations add entries, as in Chromium 158.
        if (this.#navigatedSinceInsertion) frame.document._endInitialAboutBlank();
      }
      if (url === "about:srcdoc") srcdocWindows.add(frame);
      if (!this.#windowFocused) {
        unfocusedDocuments.add(frame.document);
      }
      this.#adoptFrame(frame);
    }
    // With layout, the frame's viewport is the iframe's content box (300x150 by default).
    const frame = this.#contentWindow!;
    if (frame._nativeLayout && hasNativeLayout(this) && layoutBoxOf(this)) {
      const width = this.clientWidth;
      const height = this.clientHeight;
      if (width !== frame._viewportWidth || height !== frame._viewportHeight) {
        frame[HAPPY_DOM_API].setViewport({ width, height });
      }
    }
    return frame;
  }

  _detachTesterWindow(view: Window): void {
    // Also when the iframe shows another window now: the tester stays usable on its own.
    const tester = view.document._associatedWindow;
    if (tester._frameOwner === this) tester._frameOwner = null;
    if (this.#contentWindow !== view) return;
    disconnectFocusedFrame(this);
    this.#windowFocused = false;
    this.#contentWindow = null;
    removeNode(this);
  }

  // Reading contentDocument can create a window or force layout during blur.
  _focusedDocument(): Document | null {
    return this.#windowFocused ? (this.#contentWindow?.document ?? null) : null;
  }

  // Chromium moves window focus while the iframe is still the active element, before
  // its own focus or blur. A listener may move focus again, even back into this method.
  _setWindowFocus(focused: boolean, removing = false): void {
    if (this.#windowFocused === focused) {
      return;
    }
    const child = this.#contentWindow ?? this.contentWindow;
    const parent = this[NODE_DOCUMENT].defaultView;
    if (!child || !parent) {
      return;
    }
    this.#windowFocused = focused;
    if (focused) {
      unfocusedDocuments.delete(child.document);
    } else {
      unfocusedDocuments.add(child.document);
    }
    const from = focused ? parent : child;
    const to = focused ? child : parent;
    from.dispatchEvent(trustedEvent(new Event("blur")));
    if (!removing && this.#windowFocused === focused) {
      to.dispatchEvent(trustedEvent(new Event("focus")));
    }
  }

  /** Whether the frame shows `document` now (it is the frame's current document). */
  _showsFrameDocument(document: Document): boolean {
    return this.#contentWindow?.document === document;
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
    if (!this.isConnected || this[NODE_DOCUMENT].defaultView === null) {
      return;
    }
    const parent = this[NODE_DOCUMENT]._associatedWindow;
    const frame = constructFrameWindow(parent?._servedFile ?? null, () => new Window("", url));
    frame._nativeLayout = parent?._nativeLayout ?? false;
    if (!this.#windowFocused) {
      unfocusedDocuments.add(frame.document);
    }
    this.#adoptFrame(frame);
    this.dispatchEvent(trustedEvent(new Event("load")));
  }

  /**
   * Makes `frame` this iframe's window. A frame that starts at about:blank, about:srcdoc or
   * a host blob: URL has the parent document's origin, unless the sandbox attribute leaves out
   * allow-same-origin.
   */
  #adoptFrame(frame: Window): void {
    frameOwners.set(frame.document, this);
    frame._frameOwner = this;
    frame._inheritsOrigin =
      inheritsCreatorOrigin(frame.location.href) &&
      allowsSameOrigin(getAttributeOf(this, "sandbox"));
    this.#contentWindow = frame;
  }

  /**
   * The iframe's insertion steps (Document's `_runInsertionSteps`): it gets a browsing
   * context and loads its document. Chromium fires load synchronously for the initial
   * about:blank document, and in a task for srcdoc and src documents. moveBefore() keeps
   * the frame (`moved`).
   */
  _insertionSteps(moved: boolean): void {
    // Only a document with a browsing context gives the frame one (see contentWindow).
    if (moved || this[NODE_DOCUMENT].defaultView === null) {
      return;
    }
    const tester = testerWindows.get(this);
    if (tester) {
      testerWindows.delete(this);
      this.#contentWindow = tester;
      frameOwners.set(tester.document, this);
      // The tester's own Window, which its Location and History check (`view` can be the
      // test environment's global).
      tester.document._associatedWindow._frameOwner = this;
      this.#windowFocused = !unfocusedDocuments.has(tester.document);
      if (this.#windowFocused) connectFocusedFrame(this);
      return;
    }
    this.#contentWindow = null;
    this.#navigatedSinceInsertion = false;
    const fireLoad = (): void => {
      if (this.isConnected && this.contentWindow) {
        this.dispatchEvent(trustedEvent(new Event("load")));
      }
    };
    if (this.#showsInitialAboutBlank()) {
      fireLoad();
      return;
    }
    this[NODE_DOCUMENT]._associatedWindow.setTimeout(fireLoad, 0);
  }

  /**
   * Whether the frame keeps its initial about:blank document, with no srcdoc or src
   * document to navigate to.
   */
  #showsInitialAboutBlank(): boolean {
    const src = getAttributeOf(this, "src");
    return !hasAttributeOf(this, "srcdoc") && (src === null || src === "" || src === "about:blank");
  }
}

defineEventHandlerAttributes(HTMLIFrameElement.prototype, ["error", "load"]);

/**
 * Whether a sandbox attribute value (null for none) keeps the frame's origin: its tokens
 * match ASCII case-insensitively (HTML, "parse a sandboxing directive"), unlike
 * DOMTokenList's contains().
 */
function allowsSameOrigin(sandbox: string | null): boolean {
  if (sandbox === null) return true;
  for (const token of sandbox.split(/[\t\n\f\r ]+/)) {
    if (asciiLowercase(token) === "allow-same-origin") return true;
  }
  return false;
}

export class HTMLImageElement extends HTMLElement {
  get alt(): string {
    return getAttributeOf(this, "alt") ?? "";
  }

  set alt(value: string) {
    setAttributeOf(this, "alt", String(value));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src"));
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
    return resolveElementUrl(this, getAttributeOf(this, "src"));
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
    return resolveElementUrl(this, getAttributeOf(this, "data"));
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
          this[NODE_DOCUMENT],
          () => this[NODE_DOCUMENT]._querySelectorAll(this[NODE_ID], "area"),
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
