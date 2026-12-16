import { defineEventHandlerAttributes, EventTarget } from "./events/event.js";
import { DOMException } from "./errors.js";
import { assertIllegalConstructor, ILLEGAL_CONSTRUCTOR_SYMBOL } from "./internal-symbols.js";

export let createTimeRanges: (duration?: number) => TimeRanges;

export class TimeRanges {
  #duration = 0;

  static {
    createTimeRanges = (duration = 0) => {
      const ranges = new TimeRanges(ILLEGAL_CONSTRUCTOR_SYMBOL);
      ranges.#duration = duration;
      return ranges;
    };
  }

  constructor(symbol?: symbol) {
    assertIllegalConstructor(symbol);
  }

  get length(): number {
    return this.#duration > 0 ? 1 : 0;
  }

  get [Symbol.toStringTag](): string {
    return "TimeRanges";
  }

  start(index: number): number {
    this.#check(index);
    return 0;
  }

  end(index: number): number {
    this.#check(index);
    return this.#duration;
  }

  #check(index: number): void {
    if (this.#duration > 0 && index >>> 0 !== 0) {
      throw new DOMException("The index is outside the range.", "IndexSizeError");
    }
  }

  toString(): string {
    return "[object TimeRanges]";
  }

  toLocaleString(): string {
    return "[object TimeRanges]";
  }
}

export class RemotePlayback extends EventTarget {
  get state(): string {
    return "disconnected";
  }

  watchAvailability(): Promise<void> {
    return Promise.resolve();
  }

  cancelWatchAvailability(): void {}

  prompt(): Promise<void> {
    return Promise.resolve();
  }
}

// Chromium 158's handlers. Nothing here fires them.
defineEventHandlerAttributes(RemotePlayback.prototype, ["connect", "connecting", "disconnect"]);
