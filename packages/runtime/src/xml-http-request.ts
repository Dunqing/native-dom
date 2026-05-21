import { Event, EventTarget, ProgressEvent } from "./events.js";
import { Blob } from "./file.js";
import type { Document, Window } from "./index.js";

type XMLHttpRequestBody = BodyInit | Document | null;
type XMLHttpRequestResponseType =
  | ""
  | "arraybuffer"
  | "blob"
  | "document"
  | "json"
  | "text"
  | (string & {});
type TimerHandle = ReturnType<typeof globalThis.setTimeout>;

type XMLHttpRequestWindow = Pick<
  Window,
  "AbortController" | "Blob" | "DOMParser" | "Request" | "clearTimeout" | "fetch" | "setTimeout"
> & {
  location: { href: string };
};

export class XMLHttpRequest extends EventTarget {
  static readonly UNSENT = 0;
  static readonly OPENED = 1;
  static readonly HEADERS_RECEIVED = 2;
  static readonly LOADING = 3;
  static readonly DONE = 4;

  readonly UNSENT = XMLHttpRequest.UNSENT;
  readonly OPENED = XMLHttpRequest.OPENED;
  readonly HEADERS_RECEIVED = XMLHttpRequest.HEADERS_RECEIVED;
  readonly LOADING = XMLHttpRequest.LOADING;
  readonly DONE = XMLHttpRequest.DONE;

  onabort: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onload: ((event: Event) => void) | null = null;
  onloadend: ((event: Event) => void) | null = null;
  onloadstart: ((event: Event) => void) | null = null;
  onprogress: ((event: Event) => void) | null = null;
  onreadystatechange: ((event: Event) => void) | null = null;
  ontimeout: ((event: Event) => void) | null = null;

  readyState = XMLHttpRequest.UNSENT;
  responseURL = "";
  status = 0;
  statusText = "";
  timeout = 0;
  upload = new XMLHttpRequestUpload();
  withCredentials = false;

  readonly #window: XMLHttpRequestWindow;
  #method = "GET";
  #url = "";
  #requestHeaders = new Headers();
  #responseHeaders: Headers | null = null;
  #response: ArrayBuffer | Blob | Document | Record<string, unknown> | string | null = null;
  #responseText = "";
  #responseXML: Document | null = null;
  #responseType: XMLHttpRequestResponseType = "";
  #overrideMimeType: string | null = null;
  #controller: AbortController | null = null;
  #sendFlag = false;
  #aborted = false;
  #timedOut = false;
  #timeoutHandle: TimerHandle | null = null;

  constructor(window: XMLHttpRequestWindow | symbol | null = null) {
    super();
    if (!window || typeof window === "symbol") {
      window = fallbackWindow();
    }
    this.#window = window;
  }

  open(method: string, url: string | URL, async = true, _user?: string, _password?: string): void {
    this.#controller?.abort();
    this.#clearTimeout();
    this.#method = String(method || "GET").toUpperCase();
    this.#url = new URL(String(url), this.#window.location.href).href;
    this.#requestHeaders = new Headers();
    this.#responseHeaders = null;
    this.#sendFlag = false;
    this.#aborted = false;
    this.#timedOut = false;
    this.#resetResponse();
    this.#setReadyState(XMLHttpRequest.OPENED);
  }

  get response(): ArrayBuffer | Blob | Document | Record<string, unknown> | string | null {
    return this.#response;
  }

  get responseText(): string {
    if (this.#responseType !== "" && this.#responseType !== "text") {
      throw new DOMException(
        "The responseText property is only available when responseType is '' or 'text'.",
        "InvalidStateError"
      );
    }
    return this.#responseText;
  }

  get responseType(): XMLHttpRequestResponseType {
    return this.#responseType;
  }

  set responseType(value: XMLHttpRequestResponseType) {
    if (this.#sendFlag && this.readyState !== XMLHttpRequest.DONE) {
      throw new DOMException(
        "The responseType property cannot be set while the request is loading.",
        "InvalidStateError"
      );
    }
    this.#responseType = String(value) as XMLHttpRequestResponseType;
  }

  get responseXML(): Document | null {
    if (this.#responseType !== "" && this.#responseType !== "document") {
      throw new DOMException(
        "The responseXML property is only available when responseType is '' or 'document'.",
        "InvalidStateError"
      );
    }
    return this.#responseXML;
  }

  setRequestHeader(name: string, value: string): void {
    if (this.readyState !== XMLHttpRequest.OPENED || this.#sendFlag) {
      throw new DOMException("XMLHttpRequest must be opened before setting request headers.");
    }
    this.#requestHeaders.append(String(name), String(value));
  }

  getResponseHeader(name: string): string | null {
    if (this.readyState < XMLHttpRequest.HEADERS_RECEIVED || !this.#responseHeaders) {
      return null;
    }
    return this.#responseHeaders.get(String(name));
  }

  getAllResponseHeaders(): string {
    if (this.readyState < XMLHttpRequest.HEADERS_RECEIVED || !this.#responseHeaders) {
      return "";
    }
    return [...this.#responseHeaders].map(([name, value]) => `${name}: ${value}\r\n`).join("");
  }

  overrideMimeType(mimeType: string): void {
    if (this.readyState === XMLHttpRequest.LOADING || this.readyState === XMLHttpRequest.DONE) {
      throw new DOMException(
        "overrideMimeType() cannot be called after loading has started.",
        "InvalidStateError"
      );
    }
    this.#overrideMimeType = String(mimeType);
  }

  send(body: XMLHttpRequestBody = null): void {
    if (this.readyState !== XMLHttpRequest.OPENED || this.#sendFlag) {
      throw new DOMException("XMLHttpRequest must be opened before sending.");
    }
    this.#sendFlag = true;
    this.#aborted = false;
    this.#timedOut = false;
    this.#controller = new this.#window.AbortController();
    this.#dispatchLoadProgress("loadstart");
    this.#dispatchUpload(body);
    this.#startTimeout();
    void this.#send(body);
  }

  abort(): void {
    const active =
      this.#sendFlag &&
      this.readyState !== XMLHttpRequest.UNSENT &&
      this.readyState !== XMLHttpRequest.DONE;
    this.#aborted = true;
    this.#sendFlag = false;
    this.#controller?.abort();
    this.#clearTimeout();
    if (!active) {
      this.readyState = XMLHttpRequest.UNSENT;
      this.#resetResponse();
      return;
    }
    this.#setReadyState(XMLHttpRequest.DONE);
    this.#dispatchLoadProgress("abort");
    this.#dispatchLoadProgress("loadend");
  }

  async #send(body: XMLHttpRequestBody): Promise<void> {
    try {
      const response = await this.#window.fetch(this.#url, {
        body: bodyAllowedForMethod(this.#method) ? (body as BodyInit | null) : null,
        headers: this.#requestHeaders,
        method: this.#method,
        signal: this.#controller?.signal
      });
      if (this.#aborted || this.#timedOut) {
        return;
      }
      this.status = response.status;
      this.statusText = response.statusText;
      this.responseURL = response.url || this.#url;
      this.#responseHeaders = response.headers;
      this.#setReadyState(XMLHttpRequest.HEADERS_RECEIVED);
      this.#setReadyState(XMLHttpRequest.LOADING);
      await this.#readResponse(response);
      if (this.#aborted || this.#timedOut) {
        return;
      }
      this.#sendFlag = false;
      this.#clearTimeout();
      this.#setReadyState(XMLHttpRequest.DONE);
      this.#dispatchLoadProgress("load", response);
      this.#dispatchLoadProgress("loadend", response);
    } catch (error) {
      if (this.#aborted || this.#timedOut) {
        return;
      }
      this.#sendFlag = false;
      this.#clearTimeout();
      this.#setReadyState(XMLHttpRequest.DONE);
      this.#dispatchLoadProgress("error");
      this.#dispatchLoadProgress("loadend");
    }
  }

  async #readResponse(response: Response): Promise<void> {
    switch (this.responseType) {
      case "arraybuffer":
        this.#response = await response.arrayBuffer();
        this.#responseText = "";
        break;
      case "blob":
        this.#response = new this.#window.Blob([await response.arrayBuffer()], {
          type: response.headers.get("content-type") ?? ""
        });
        this.#responseText = "";
        break;
      case "document": {
        const text = await response.text();
        this.#responseText = text;
        this.#responseXML = new this.#window.DOMParser().parseFromString(
          text,
          this.#responseMimeType(response)
        );
        this.#response = this.#responseXML;
        break;
      }
      case "json": {
        const text = await response.text();
        this.#responseText = text;
        try {
          this.#response = text ? JSON.parse(text) : null;
        } catch {
          this.#response = null;
        }
        break;
      }
      case "":
      case "text":
      default:
        this.#responseText = await response.text();
        this.#response = this.#responseText;
        break;
    }
    this.#dispatchProgress("progress", response, this.#loadedBytes());
  }

  #startTimeout(): void {
    this.#clearTimeout();
    if (!(this.timeout > 0)) {
      return;
    }
    this.#timeoutHandle = this.#window.setTimeout(() => {
      if (!this.#sendFlag || this.readyState === XMLHttpRequest.DONE) {
        return;
      }
      this.#timedOut = true;
      this.#sendFlag = false;
      this.#controller?.abort();
      this.#setReadyState(XMLHttpRequest.DONE);
      this.#dispatchLoadProgress("timeout");
      this.#dispatchLoadProgress("loadend");
    }, this.timeout);
  }

  #clearTimeout(): void {
    if (this.#timeoutHandle !== null) {
      this.#window.clearTimeout(this.#timeoutHandle);
      this.#timeoutHandle = null;
    }
  }

  #resetResponse(): void {
    this.#response = null;
    this.#responseText = "";
    this.#responseXML = null;
    this.responseURL = "";
    this.status = 0;
    this.statusText = "";
  }

  #setReadyState(readyState: number): void {
    this.readyState = readyState;
    this.#dispatch("readystatechange");
  }

  #dispatch(type: string): void {
    this.dispatchEvent(new Event(type));
  }

  #dispatchLoadProgress(type: string, response?: Response): void {
    const total = response ? Number(response.headers.get("content-length") ?? 0) : 0;
    const loaded = response ? this.#loadedBytes() : 0;
    this.dispatchEvent(
      new ProgressEvent(type, {
        lengthComputable: total > 0,
        loaded,
        total: total > 0 ? total : 0
      })
    );
  }

  #dispatchProgress(type: string, response: Response, loaded: number): void {
    const total = Number(response.headers.get("content-length") ?? 0);
    this.dispatchEvent(
      new ProgressEvent(type, {
        lengthComputable: total > 0,
        loaded,
        total: total > 0 ? total : 0
      })
    );
  }

  #dispatchUpload(body: XMLHttpRequestBody): void {
    if (!bodyAllowedForMethod(this.#method) || body == null) {
      return;
    }
    const total = bodyLength(body);
    this.upload.dispatchEvent(uploadProgressEvent("loadstart", 0, total));
    this.upload.dispatchEvent(uploadProgressEvent("progress", total, total));
    this.upload.dispatchEvent(uploadProgressEvent("load", total, total));
    this.upload.dispatchEvent(uploadProgressEvent("loadend", total, total));
  }

  #responseMimeType(response: Response): string {
    const mimeType = (this.#overrideMimeType ?? response.headers.get("content-type") ?? "")
      .split(";")[0]
      .trim()
      .toLowerCase();
    return mimeType.includes("xml") ? "application/xml" : "text/html";
  }

  #loadedBytes(): number {
    if (typeof this.#responseText === "string" && this.#responseText !== "") {
      return this.#responseText.length;
    }
    if (this.#response instanceof ArrayBuffer) {
      return this.#response.byteLength;
    }
    if (this.#response instanceof this.#window.Blob) {
      return this.#response.size;
    }
    return 0;
  }
}

export class XMLHttpRequestUpload extends EventTarget {
  onabort: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onload: ((event: Event) => void) | null = null;
  onloadend: ((event: Event) => void) | null = null;
  onloadstart: ((event: Event) => void) | null = null;
  onprogress: ((event: Event) => void) | null = null;
  ontimeout: ((event: Event) => void) | null = null;
}

export function createXMLHttpRequestConstructor(window: Window): typeof XMLHttpRequest {
  return class WindowXMLHttpRequest extends XMLHttpRequest {
    constructor() {
      super(window);
    }
  } as typeof XMLHttpRequest;
}

function bodyAllowedForMethod(method: string): boolean {
  return method !== "GET" && method !== "HEAD";
}

function bodyLength(body: XMLHttpRequestBody): number {
  if (typeof body === "string") {
    return body.length;
  }
  if (body instanceof URLSearchParams) {
    return body.toString().length;
  }
  if (body instanceof ArrayBuffer) {
    return body.byteLength;
  }
  if (ArrayBuffer.isView(body)) {
    return body.byteLength;
  }
  if (body instanceof Blob) {
    return body.size;
  }
  return 0;
}

function uploadProgressEvent(type: string, loaded: number, total: number): ProgressEvent {
  return new ProgressEvent(type, {
    lengthComputable: total > 0,
    loaded,
    total: total > 0 ? total : 0
  });
}

function fallbackWindow(): XMLHttpRequestWindow {
  return {
    AbortController: globalThis.AbortController,
    Blob,
    DOMParser: undefined as never,
    Request: globalThis.Request,
    clearTimeout: globalThis.clearTimeout,
    fetch: globalThis.fetch.bind(globalThis),
    location: { href: globalThis.location?.href ?? "about:blank" },
    setTimeout: globalThis.setTimeout
  };
}
