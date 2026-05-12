import type { Element } from "./index.js";

export class Location {
  #href: string;

  constructor(href = "about:blank") {
    this.#href = href;
  }

  get href(): string {
    return this.#href;
  }

  set href(value: string) {
    this.#href = this.#resolveHref(value);
  }

  get origin(): string {
    return this.#url().origin;
  }

  get protocol(): string {
    return this.#url().protocol;
  }

  set protocol(value: string) {
    const url = this.#url();
    url.protocol = String(value);
    this.#href = url.href;
  }

  get host(): string {
    return this.#url().host;
  }

  set host(value: string) {
    const url = this.#url();
    url.host = String(value);
    this.#href = url.href;
  }

  get hostname(): string {
    return this.#url().hostname;
  }

  set hostname(value: string) {
    const url = this.#url();
    url.hostname = String(value);
    this.#href = url.href;
  }

  get port(): string {
    return this.#url().port;
  }

  set port(value: string) {
    const url = this.#url();
    url.port = String(value);
    this.#href = url.href;
  }

  get pathname(): string {
    return this.#url().pathname;
  }

  set pathname(value: string) {
    const url = this.#url();
    url.pathname = String(value);
    this.#href = url.href;
  }

  get search(): string {
    return this.#url().search;
  }

  set search(value: string) {
    const url = this.#url();
    url.search = String(value);
    this.#href = url.href;
  }

  get hash(): string {
    return this.#url().hash;
  }

  set hash(value: string) {
    const url = this.#url();
    url.hash = String(value);
    this.#href = url.href;
  }

  assign(value: string): void {
    this.href = value;
  }

  replace(value: string): void {
    this.href = value;
  }

  reload(): void {}

  toString(): string {
    return this.href;
  }

  #url(): URL {
    try {
      return new URL(this.#href);
    } catch {
      return new URL(this.#href, locationFallbackBase(this.#href));
    }
  }

  #resolveHref(value: string): string {
    const next = String(value);
    try {
      return new URL(next, locationFallbackBase(this.#href)).href;
    } catch {
      return next;
    }
  }
}

const objectUrlRegistry = new Map<string, Blob>();
let objectUrlCounter = 0;

export class URL extends globalThis.URL {
  static createObjectURL(object: Blob): string {
    const createObjectURL = globalThis.URL.createObjectURL;
    if (typeof createObjectURL === "function") {
      return createObjectURL.call(globalThis.URL, object);
    }
    const random =
      typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : String(++objectUrlCounter);
    const objectUrl = `blob:native-dom:${random}`;
    objectUrlRegistry.set(objectUrl, object);
    return objectUrl;
  }

  static revokeObjectURL(url: string): void {
    const revokeObjectURL = globalThis.URL.revokeObjectURL;
    if (typeof revokeObjectURL === "function") {
      revokeObjectURL.call(globalThis.URL, String(url));
      return;
    }
    objectUrlRegistry.delete(String(url));
  }
}

function locationFallbackBase(href: string): string {
  try {
    const current = new URL(href);
    if (current.protocol !== "about:" && current.protocol !== "data:") {
      return current.href;
    }
  } catch {
    // Fall back below.
  }
  return "http://localhost/";
}

export class Navigator {
  readonly userAgent: string;
  readonly cookieEnabled = true;

  constructor(init: { userAgent?: string } = {}) {
    this.userAgent =
      init.userAgent ??
      "Mozilla/5.0 (X11; Darwin arm64) AppleWebKit/537.36 (KHTML, like Gecko) NativeDOM/0.0.0";
  }
}

export class ScreenOrientation {
  readonly angle = 0;
  readonly type = "landscape-primary";
}

export class Screen {
  readonly width: number;
  readonly height: number;
  readonly availWidth: number;
  readonly availHeight: number;
  readonly colorDepth = 24;
  readonly pixelDepth = 24;
  readonly orientation = new ScreenOrientation();

  constructor(width = 1024, height = 768) {
    this.width = width;
    this.height = height;
    this.availWidth = width;
    this.availHeight = height;
  }
}

export class Storage {
  readonly #entries = new Map<string, string>();

  get length(): number {
    return this.#entries.size;
  }

  key(index: number): string | null {
    return [...this.#entries.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.#entries.get(String(key)) ?? null;
  }

  setItem(key: string, value: string): void {
    this.#entries.set(String(key), String(value));
  }

  removeItem(key: string): void {
    this.#entries.delete(String(key));
  }

  clear(): void {
    this.#entries.clear();
  }
}

export class DataTransfer {
  dropEffect = "none";
  effectAllowed = "all";
  readonly items = new DataTransferItemList();
  readonly #data = new Map<string, string>();

  get files(): FileList {
    return new FileList(...this.items);
  }

  get types(): string[] {
    return [...this.#data.keys()];
  }

  clearData(format?: string): void {
    if (format === undefined) {
      this.#data.clear();
      return;
    }
    this.#data.delete(String(format));
  }

  getData(format: string): string {
    return this.#data.get(String(format)) ?? "";
  }

  setData(format: string, data: string): void {
    this.#data.set(String(format), String(data));
  }

  setDragImage(_image: Element, _x: number, _y: number): void {}
}

export class DataTransferItemList extends Array<unknown> {
  add(item: unknown): unknown {
    this.push(item);
    return item;
  }

  remove(index: number): void {
    this.splice(index, 1);
  }

  clear(): void {
    this.length = 0;
  }
}

export class FileList extends Array<unknown> {
  item(index: number): unknown | null {
    return this[index] ?? null;
  }
}
