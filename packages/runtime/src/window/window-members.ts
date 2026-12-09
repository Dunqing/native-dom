// Small Window members and interfaces Chromium has: the bar props, `external`, AbstractRange
// and TouchList.
import { assertIllegalConstructor, ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";

/** window.locationbar, menubar, ...: a page in a browser tab has them all visible. */
export class BarProp {
  constructor(illegalConstructorSymbol?: symbol) {
    assertIllegalConstructor(illegalConstructorSymbol);
  }

  get visible(): boolean {
    return true;
  }
}

/** window.external: HTML keeps its two methods as no-ops. */
export class External {
  constructor(illegalConstructorSymbol?: symbol) {
    assertIllegalConstructor(illegalConstructorSymbol);
  }

  AddSearchProvider(): void {}

  IsSearchProviderInstalled(): void {}
}

/** The base interface of Range and StaticRange; neither it nor its prototype is used alone. */
export class AbstractRange {
  constructor() {
    throw new TypeError("Illegal constructor");
  }
}

/** Puts AbstractRange on the chain of Range and StaticRange, as in the DOM Standard. */
export function extendAbstractRange(
  ...ranges: (abstract new (...args: never[]) => object)[]
): void {
  for (const range of ranges) {
    Object.setPrototypeOf(range.prototype, AbstractRange.prototype);
    Object.setPrototypeOf(range, AbstractRange);
  }
}

/** The Window members of one window that hold an object of their own, made on first read. */
const windowObjects = new WeakMap<object, Map<string, object>>();

export function windowObject<T extends object>(window: object, name: string, create: () => T): T {
  let objects = windowObjects.get(window);
  if (objects === undefined) {
    objects = new Map();
    windowObjects.set(window, objects);
  }
  let object = objects.get(name) as T | undefined;
  if (object === undefined) {
    object = create();
    objects.set(name, object);
  }
  return object;
}

/**
 * Window.prototype accessors for the members that read no window state: on the prototype,
 * they cost a window nothing until read.
 */
export const windowBarPropDescriptors: PropertyDescriptorMap = Object.fromEntries(
  ["locationbar", "menubar", "personalbar", "scrollbars", "statusbar", "toolbar"].map((name) => [
    name,
    {
      configurable: true,
      enumerable: true,
      get(this: object): BarProp {
        return windowObject(this, name, () => new BarProp(ILLEGAL_CONSTRUCTOR_SYMBOL));
      }
    }
  ])
);

export function windowExternal(window: object): External {
  return windowObject(window, "external", () => new External(ILLEGAL_CONSTRUCTOR_SYMBOL));
}

/** TouchEvent's touches, targetTouches and changedTouches. */
export class TouchList<T = unknown> {
  [index: number]: T;
  readonly length: number;

  constructor(illegalConstructorSymbol: symbol, touches: Iterable<T> = []) {
    assertIllegalConstructor(illegalConstructorSymbol);
    let length = 0;
    for (const touch of touches) {
      this[length++] = touch;
    }
    this.length = length;
  }

  item(index: number): T | null {
    // WebIDL's unsigned long.
    const position = Number(index) >>> 0;
    return position < this.length ? this[position]! : null;
  }

  *[Symbol.iterator](): IterableIterator<T> {
    for (let index = 0; index < this.length; index++) {
      yield this[index]!;
    }
  }
}

/** Gives each class's prototype its interface name as Symbol.toStringTag, as WebIDL does. */
export function defineToStringTags(classes: Record<string, { prototype: object }>): void {
  for (const [name, value] of Object.entries(classes)) {
    Object.defineProperty(value.prototype, Symbol.toStringTag, { configurable: true, value: name });
  }
}

defineToStringTags({ AbstractRange, BarProp, External, TouchList });
