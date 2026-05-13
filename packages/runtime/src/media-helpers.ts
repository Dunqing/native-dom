import { Event } from "./events.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "./internal-symbols.js";
import { HTMLAudioElement, HTMLImageElement, type Document } from "./index.js";
import { createTimeRanges, type TimeRanges } from "./media-primitives.js";

export function createImageConstructor(
  document: Document
): new (width?: number, height?: number) => HTMLImageElement {
  const ImageConstructor = function Image(width?: number, height?: number): HTMLImageElement {
    const element = document.createElement("img") as HTMLImageElement;
    Object.setPrototypeOf(element, ImageConstructor.prototype);
    if (width !== undefined) {
      element.width = width;
    }
    if (height !== undefined) {
      element.height = height;
    }
    return element;
  } as unknown as new (width?: number, height?: number) => HTMLImageElement;

  Object.setPrototypeOf(ImageConstructor.prototype, HTMLImageElement.prototype);
  Object.defineProperty(ImageConstructor.prototype, "constructor", {
    configurable: true,
    value: ImageConstructor,
    writable: true
  });
  return ImageConstructor;
}

export function createAudioConstructor(document: Document): new (src?: string) => HTMLAudioElement {
  const AudioConstructor = function Audio(src?: string): HTMLAudioElement {
    const element = document.createElement("audio") as HTMLAudioElement;
    Object.setPrototypeOf(element, AudioConstructor.prototype);
    if (src !== undefined) {
      element.src = src;
    }
    return element;
  } as unknown as new (src?: string) => HTMLAudioElement;

  Object.setPrototypeOf(AudioConstructor.prototype, HTMLAudioElement.prototype);
  Object.defineProperty(AudioConstructor.prototype, "constructor", {
    configurable: true,
    value: AudioConstructor,
    writable: true
  });
  return AudioConstructor;
}

export function assertIllegalConstructor(symbol: symbol | undefined): void {
  if (symbol !== ILLEGAL_CONSTRUCTOR_SYMBOL) {
    throw new TypeError("Illegal constructor");
  }
}

export function defineSymbolValue(target: object, symbol: symbol, value: unknown): void {
  Object.defineProperty(target, symbol, {
    configurable: true,
    value,
    writable: true
  });
}

export function mediaTimeRange(): TimeRanges {
  return createTimeRanges();
}

export function mediaNumber(value: unknown, property: string): number {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new TypeError(
      `Failed to set the '${property}' property on 'HTMLMediaElement': The provided double value is non-finite.`
    );
  }
  return number;
}

export function mediaEvent(type: string): Event {
  return new Event(type, { bubbles: false, cancelable: false });
}

const VALID_TRACK_KINDS = new Set([
  "subtitles",
  "captions",
  "descriptions",
  "chapters",
  "metadata"
]);

export function normalizeTrackKind(value: string | null): string {
  if (value === null) {
    return "subtitles";
  }
  return VALID_TRACK_KINDS.has(value) ? value : "metadata";
}

export function isValidTrackKind(value: string): boolean {
  return VALID_TRACK_KINDS.has(value);
}

export function symbolString(target: object, symbol: symbol): string | null {
  const value = (target as Record<symbol, unknown>)[symbol];
  return value === undefined ? null : String(value);
}

export function numericProxyIndex(property: string | symbol): number | null {
  if (typeof property !== "string" || property === "") {
    return null;
  }
  const index = Number(property);
  return Number.isInteger(index) && index >= 0 && String(index) === property ? index : null;
}

export function defaultMediaCapabilities(): Record<string, unknown> {
  return {
    aspectRatio: {
      max: 300,
      min: 0.006666666666666667
    },
    deviceId: "",
    facingMode: [],
    frameRate: {
      max: 60,
      min: 0
    },
    height: {
      max: 150,
      min: 1
    },
    resizeMode: ["none", "crop-and-scale"],
    width: {
      max: 300,
      min: 1
    }
  };
}

export function defaultMediaSettings(): Record<string, unknown> {
  return {
    deviceId: "",
    frameRate: 60,
    resizeMode: "none"
  };
}

export function clonePlainValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => clonePlainValue(item)) as T;
  }
  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      output[key] = clonePlainValue(nested);
    }
    return output as T;
  }
  return value;
}

export function mergePlainObject(
  target: Record<string, unknown>,
  source: Record<string, unknown>
): void {
  for (const [key, value] of Object.entries(source)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      target[key] &&
      typeof target[key] === "object" &&
      !Array.isArray(target[key])
    ) {
      mergePlainObject(target[key] as Record<string, unknown>, value as Record<string, unknown>);
    } else {
      target[key] = clonePlainValue(value);
    }
  }
}
