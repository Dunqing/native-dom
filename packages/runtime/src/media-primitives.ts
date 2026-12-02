import { EventTarget } from "./events/event.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "./internal-symbols.js";
import { assertIllegalConstructor } from "./media-helpers.js";

export class TimeRanges {
  constructor(symbol?: symbol) {
    assertIllegalConstructor(symbol);
  }

  get length(): number {
    return 0;
  }

  get [Symbol.toStringTag](): string {
    return "TimeRanges";
  }

  start(_index: number): number {
    return 0;
  }

  end(_index: number): number {
    return 0;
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

export function createTimeRanges(): TimeRanges {
  return new TimeRanges(ILLEGAL_CONSTRUCTOR_SYMBOL);
}
