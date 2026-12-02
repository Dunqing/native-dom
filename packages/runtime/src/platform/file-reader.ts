import { Event, EventTarget } from "../events/event.js";
import type { Window } from "../index.js";

type WindowTimerHost = Pick<Window, "setTimeout">;

export class FileReader extends EventTarget {
  static readonly EMPTY = 0;
  static readonly LOADING = 1;
  static readonly DONE = 2;

  readonly EMPTY = FileReader.EMPTY;
  readonly LOADING = FileReader.LOADING;
  readonly DONE = FileReader.DONE;
  error: Error | null = null;
  onabort: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onload: ((event: Event) => void) | null = null;
  onloadend: ((event: Event) => void) | null = null;
  onloadstart: ((event: Event) => void) | null = null;
  result: ArrayBuffer | string | null = null;
  readyState = FileReader.EMPTY;
  readonly #timerHost: WindowTimerHost | null;

  constructor(timerHost: WindowTimerHost | symbol | null = null) {
    super();
    if (typeof timerHost === "symbol") {
      timerHost = null;
    }
    this.#timerHost = timerHost;
  }

  abort(): void {
    this.readyState = FileReader.DONE;
    this.result = null;
    this.dispatchEvent(new Event("abort"));
    this.onabort?.(new Event("abort"));
    this.dispatchEvent(new Event("loadend"));
    this.onloadend?.(new Event("loadend"));
  }

  readAsText(blob: Blob): void {
    assertBlob(blob, "readAsText");
    this.#read(blob, (source) => source.text());
  }

  readAsArrayBuffer(blob: Blob): void {
    assertBlob(blob, "readAsArrayBuffer");
    this.#read(blob, (source) => source.arrayBuffer());
  }

  readAsDataURL(blob: Blob): void {
    assertBlob(blob, "readAsDataURL");
    this.#read(blob, async (source) => {
      const bytes = Buffer.from(await source.arrayBuffer());
      return `data:${source.type || ""};base64,${bytes.toString("base64")}`;
    });
  }

  readAsBinaryString(blob: Blob): void {
    assertBlob(blob, "readAsBinaryString");
    this.#read(blob, async (source) => Buffer.from(await source.arrayBuffer()).toString("binary"));
  }

  #read(blob: Blob, read: (source: Blob) => Promise<ArrayBuffer | string>): void {
    this.readyState = FileReader.LOADING;
    this.error = null;
    const loadStartEvent = new Event("loadstart");
    this.dispatchEvent(loadStartEvent);
    this.onloadstart?.(loadStartEvent);
    this.#setTimeout(async () => {
      try {
        this.result = await read(blob);
        this.readyState = FileReader.DONE;
        const loadEvent = new Event("load");
        this.dispatchEvent(loadEvent);
        this.onload?.(loadEvent);
      } catch (error) {
        this.error = error instanceof Error ? error : new Error(String(error));
        this.readyState = FileReader.DONE;
        const errorEvent = new Event("error");
        this.dispatchEvent(errorEvent);
        this.onerror?.(errorEvent);
      } finally {
        const loadEndEvent = new Event("loadend");
        this.dispatchEvent(loadEndEvent);
        this.onloadend?.(loadEndEvent);
      }
    }, 0);
  }

  #setTimeout(callback: () => void, timeout: number): void {
    if (this.#timerHost) {
      this.#timerHost.setTimeout(callback, timeout);
      return;
    }
    globalThis.setTimeout(callback, timeout);
  }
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
