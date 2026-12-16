import { DOMException } from "../errors.js";
import {
  defineEventHandlerAttributes,
  type Event,
  EventTarget,
  trustedEvent
} from "../events/event.js";
import { ProgressEvent } from "../events/ui-events.js";
import type { Window } from "../index.js";

// FileReader consumes the Blob's bytes. A File can override its public methods
// with implementations that themselves use FileReader.
const readBytes = Blob.prototype.arrayBuffer;

type WindowTimerHost = Pick<Window, "setTimeout">;

export class FileReader extends EventTarget {
  static readonly EMPTY = 0;
  static readonly LOADING = 1;
  static readonly DONE = 2;

  readonly EMPTY = FileReader.EMPTY;
  readonly LOADING = FileReader.LOADING;
  readonly DONE = FileReader.DONE;
  error: Error | null = null;
  declare onabort: ((event: Event) => void) | null;
  declare onerror: ((event: Event) => void) | null;
  declare onload: ((event: Event) => void) | null;
  declare onloadend: ((event: Event) => void) | null;
  declare onloadstart: ((event: Event) => void) | null;
  declare onprogress: ((event: Event) => void) | null;
  result: ArrayBuffer | string | null = null;
  readyState = FileReader.EMPTY;
  readonly #timerHost: WindowTimerHost | null;
  // Counts reads, so a read that abort() or a new read replaced stops at its next step.
  #read = 0;

  constructor(timerHost: WindowTimerHost | symbol | null = null) {
    super();
    if (typeof timerHost === "symbol") {
      timerHost = null;
    }
    this.#timerHost = timerHost;
  }

  abort(): void {
    // Chromium aborts only a read in progress, and keeps a finished read's result.
    if (this.readyState !== FileReader.LOADING) {
      return;
    }
    this.#read++;
    this.readyState = FileReader.DONE;
    this.result = null;
    // Chromium's abort events have no length.
    this.dispatchEvent(trustedEvent(new ProgressEvent("abort")));
    this.dispatchEvent(trustedEvent(new ProgressEvent("loadend")));
  }

  readAsText(blob: Blob): void {
    this.#start(blob, "readAsText", (source) =>
      readBytes.call(source).then((bytes) => new TextDecoder().decode(bytes))
    );
  }

  readAsArrayBuffer(blob: Blob): void {
    this.#start(blob, "readAsArrayBuffer", (source) => readBytes.call(source));
  }

  readAsDataURL(blob: Blob): void {
    this.#start(blob, "readAsDataURL", async (source) => {
      const bytes = Buffer.from(await readBytes.call(source));
      return `data:${source.type || "application/octet-stream"};base64,${bytes.toString("base64")}`;
    });
  }

  readAsBinaryString(blob: Blob): void {
    this.#start(blob, "readAsBinaryString", async (source) =>
      Buffer.from(await readBytes.call(source)).toString("binary")
    );
  }

  // Dispatch runs the on* handler properties (events/event.ts), so the steps below only
  // dispatch.
  #start(blob: Blob, method: string, read: (source: Blob) => Promise<ArrayBuffer | string>): void {
    assertBlob(blob, method);
    if (this.readyState === FileReader.LOADING) {
      throw new DOMException(
        `Failed to execute '${method}' on 'FileReader': The object is already busy reading Blobs.`,
        "InvalidStateError"
      );
    }
    const id = ++this.#read;
    this.readyState = FileReader.LOADING;
    this.result = null;
    this.error = null;
    const total = blob.size;
    // As in Chromium, loadstart fires in a later task, so an abort() right after the read
    // starts fires no loadstart. The window's timers when it has one, else the host's.
    (this.#timerHost || globalThis).setTimeout(async () => {
      if (id !== this.#read) {
        return;
      }
      this.dispatchEvent(progressEvent("loadstart", 0, total));
      if (id !== this.#read) {
        return;
      }
      let result: ArrayBuffer | string;
      try {
        result = await read(blob);
      } catch (error) {
        if (id !== this.#read) {
          return;
        }
        this.error = error instanceof Error ? error : new Error(String(error));
        this.readyState = FileReader.DONE;
        this.#finish("error", 0, total);
        return;
      }
      if (id !== this.#read) {
        return;
      }
      this.dispatchEvent(progressEvent("progress", total, total));
      if (id !== this.#read) {
        return;
      }
      this.result = result;
      this.readyState = FileReader.DONE;
      this.#finish("load", total, total);
    }, 0);
  }

  #finish(type: "error" | "load", loaded: number, total: number): void {
    this.dispatchEvent(progressEvent(type, loaded, total));
    // Unless a handler started another read, whose own events then follow.
    if (this.readyState !== FileReader.LOADING) {
      this.dispatchEvent(progressEvent("loadend", loaded, total));
    }
  }
}

// Accessors, as in Chromium 158: a handler runs where it was set among the listeners.
defineEventHandlerAttributes(FileReader.prototype, [
  "abort",
  "error",
  "load",
  "loadend",
  "loadstart",
  "progress"
]);

function progressEvent(type: string, loaded: number, total: number): ProgressEvent {
  return trustedEvent(new ProgressEvent(type, { lengthComputable: true, loaded, total }));
}

function assertBlob(value: unknown, method: string): asserts value is Blob {
  if (!(value instanceof Blob)) {
    throw new TypeError(
      `Failed to execute '${method}' on 'FileReader': parameter 1 is not of type 'Blob'.`
    );
  }
}

export function createFileReaderConstructor(window: Window): typeof FileReader {
  return class WindowFileReader extends FileReader {
    constructor() {
      super(window);
    }
  } as typeof FileReader;
}
