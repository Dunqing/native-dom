import { Event } from "./events/event.js";
import { ILLEGAL_CONSTRUCTOR_SYMBOL } from "./internal-symbols.js";
import { HTMLAudioElement, HTMLImageElement, HTMLOptionElement, type Document } from "./index.js";
import { createTimeRanges, type TimeRanges } from "./media-primitives.js";

export function createImageConstructor(
  document: Document
): new (width?: number, height?: number) => HTMLImageElement {
  // A legacy factory function: its `prototype` is the interface prototype object, so
  // `new Image()` is a plain HTMLImageElement. The rest parameter keeps `length` at 0.
  function Image(...size: [width?: number, height?: number]): HTMLImageElement {
    if (new.target === undefined) {
      throw new TypeError(
        "Failed to construct 'Image': Please use the 'new' operator, this DOM object constructor cannot be called as a function."
      );
    }
    const element = document.createElement("img") as HTMLImageElement;
    if (size[0] !== undefined) {
      element.width = size[0];
    }
    if (size[1] !== undefined) {
      element.height = size[1];
    }
    return element;
  }
  Object.defineProperty(Image, "prototype", { value: HTMLImageElement.prototype, writable: false });
  return Image as unknown as new (width?: number, height?: number) => HTMLImageElement;
}

export function createAudioConstructor(document: Document): new (src?: string) => HTMLAudioElement {
  // A legacy factory function, like Image above.
  function Audio(...source: [src?: string]): HTMLAudioElement {
    if (new.target === undefined) {
      throw new TypeError(
        "Failed to construct 'Audio': Please use the 'new' operator, this DOM object constructor cannot be called as a function."
      );
    }
    const element = document.createElement("audio") as HTMLAudioElement;
    element.setAttribute("preload", "auto");
    if (source[0] !== undefined) {
      element.setAttribute("src", String(source[0]));
    }
    return element;
  }
  Object.defineProperty(Audio, "prototype", { value: HTMLAudioElement.prototype, writable: false });
  return Audio as unknown as new (src?: string) => HTMLAudioElement;
}

export function createOptionConstructor(
  document: Document
): new (
  text?: string,
  value?: string,
  defaultSelected?: boolean,
  selected?: boolean
) => HTMLOptionElement {
  // A legacy factory function, like Image above.
  function Option(
    ...args: [text?: unknown, value?: unknown, defaultSelected?: unknown, selected?: unknown]
  ): HTMLOptionElement {
    if (new.target === undefined) {
      throw new TypeError(
        "Failed to construct 'Option': Please use the 'new' operator, this DOM object constructor cannot be called as a function."
      );
    }
    const [text, value, defaultSelected = false, selected = false] = args;
    const option = document.createElement("option") as HTMLOptionElement;
    if (text !== undefined && String(text) !== "") {
      option._appendChild(document.createTextNode(String(text)));
    }
    if (value !== undefined) {
      option.setAttribute("value", String(value));
    }
    if (defaultSelected) {
      option.setAttribute("selected", "");
    }
    // Selectedness starts from the selected attribute; set it only when the
    // two disagree, as setting it marks the option dirty here.
    if (Boolean(selected) !== Boolean(defaultSelected)) {
      option.selected = Boolean(selected);
    }
    return option;
  }
  Object.defineProperty(Option, "prototype", {
    value: HTMLOptionElement.prototype,
    writable: false
  });
  return Option as unknown as new (
    text?: string,
    value?: string,
    defaultSelected?: boolean,
    selected?: boolean
  ) => HTMLOptionElement;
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
