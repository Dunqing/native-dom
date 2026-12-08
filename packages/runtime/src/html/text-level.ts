// Text-level elements: a, span, br, data, time, q (and blockquote), ins and del.
import { getAttributeOf, setAttributeOf } from "../attribute-access.js";
import { DOMTokenList } from "../attributes.js";
import { defineHTMLElementForwarders, HTMLElement } from "./html-element.js";
import { resolveElementUrl } from "../dom-utils.js";
import type { Event } from "../events/event.js";
import { elementHrefUrl, mutateElementHrefUrl } from "../url-elements.js";

// Elements whose interfaces add nothing native-dom implements still get their
// own classes, so `instanceof` tells them apart as it does in browsers.
/** The rel tokens Chromium 158 supports on a, area and form elements. */
export const HYPERLINK_REL_TOKENS = ["noreferrer", "noopener", "opener"];

export class HTMLBRElement extends HTMLElement {}

export class HTMLSpanElement extends HTMLElement {}

export class HTMLAnchorElement extends HTMLElement {
  #relList: DOMTokenList | null = null;

  get [Symbol.toStringTag](): string {
    return "HTMLAnchorElement";
  }

  get download(): string {
    return getAttributeOf(this, "download") ?? "";
  }

  set download(value: string) {
    setAttributeOf(this, "download", String(value));
  }

  get href(): string {
    return resolveElementUrl(this, getAttributeOf(this, "href") ?? "");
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

  get ping(): string {
    return getAttributeOf(this, "ping") ?? "";
  }

  set ping(value: string) {
    setAttributeOf(this, "ping", String(value));
  }

  get referrerPolicy(): string {
    return getAttributeOf(this, "referrerpolicy") ?? "";
  }

  set referrerPolicy(value: string) {
    setAttributeOf(this, "referrerpolicy", String(value));
  }

  get rel(): string {
    return getAttributeOf(this, "rel") ?? "";
  }

  set rel(value: string) {
    setAttributeOf(this, "rel", String(value));
  }

  get relList(): DOMTokenList {
    this.#relList ??= new DOMTokenList(this, "rel", HYPERLINK_REL_TOKENS);
    return this.#relList;
  }

  set relList(value: string | DOMTokenList) {
    this.rel = String(value);
  }

  get target(): string {
    return getAttributeOf(this, "target") ?? "";
  }

  set target(value: string) {
    setAttributeOf(this, "target", String(value));
  }

  get type(): string {
    return getAttributeOf(this, "type") ?? "";
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get text(): string {
    return this.textContent;
  }

  set text(value: string) {
    this.textContent = String(value);
  }

  get tabIndex(): number {
    return super.tabIndex;
  }

  set tabIndex(value: number) {
    super.tabIndex = value;
  }

  get origin(): string {
    return elementHrefUrl(this)?.origin ?? "";
  }

  get protocol(): string {
    return elementHrefUrl(this)?.protocol ?? ":";
  }

  set protocol(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.protocol = String(value);
    });
  }

  get username(): string {
    return elementHrefUrl(this)?.username ?? "";
  }

  set username(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.username = String(value);
    });
  }

  get password(): string {
    return elementHrefUrl(this)?.password ?? "";
  }

  set password(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.password = String(value);
    });
  }

  get host(): string {
    return elementHrefUrl(this)?.host ?? "";
  }

  set host(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.host = String(value);
    });
  }

  get hostname(): string {
    return elementHrefUrl(this)?.hostname ?? "";
  }

  set hostname(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.hostname = String(value);
    });
  }

  get port(): string {
    return elementHrefUrl(this)?.port ?? "";
  }

  set port(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.port = String(value);
    });
  }

  get pathname(): string {
    return elementHrefUrl(this)?.pathname ?? "";
  }

  set pathname(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.pathname = String(value);
    });
  }

  get search(): string {
    return elementHrefUrl(this)?.search ?? "";
  }

  set search(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.search = String(value);
    });
  }

  get hash(): string {
    return elementHrefUrl(this)?.hash ?? "";
  }

  set hash(value: string) {
    mutateElementHrefUrl(this, (url) => {
      url.hash = String(value);
    });
  }

  toString(): string {
    return this.href;
  }

  dispatchEvent(event: Event): boolean {
    return super.dispatchEvent(event);
  }
}

defineHTMLElementForwarders(HTMLAnchorElement.prototype, ["name"]);

export class HTMLDataElement extends HTMLElement {
  get value(): string {
    return getAttributeOf(this, "value") ?? "";
  }

  set value(value: string) {
    setAttributeOf(this, "value", String(value));
  }
}

export class HTMLTimeElement extends HTMLElement {
  get dateTime(): string {
    return getAttributeOf(this, "datetime") ?? "";
  }

  set dateTime(value: string) {
    setAttributeOf(this, "datetime", String(value));
  }
}

export class HTMLModElement extends HTMLElement {
  get cite(): string {
    return resolveElementUrl(this, getAttributeOf(this, "cite") ?? "");
  }

  set cite(value: string) {
    setAttributeOf(this, "cite", String(value));
  }

  get dateTime(): string {
    return getAttributeOf(this, "datetime") ?? "";
  }

  set dateTime(value: string) {
    setAttributeOf(this, "datetime", String(value));
  }
}

export class HTMLQuoteElement extends HTMLElement {
  get cite(): string {
    return resolveElementUrl(this, getAttributeOf(this, "cite") ?? "");
  }

  set cite(value: string) {
    setAttributeOf(this, "cite", String(value));
  }
}
