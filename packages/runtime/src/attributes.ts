import {
  getAttributeOf,
  hasAttributeOf,
  removeAttributeOf,
  setAttributeOf
} from "./attribute-access.js";
import { DOMException } from "./errors.js";
import type { Element } from "./index.js";

export type DOMStringMap = Record<string, string>;

const tokenListTargets = new WeakMap<object, DOMTokenList>();

export class DOMTokenList {
  [index: number]: string | undefined;

  readonly #element: Element;
  readonly #attributeName: string;
  readonly #supportedTokens: Set<string> | null;
  // The ordered set parsed from the attribute value last read.
  #parsedValue: string | null = null;
  #parsedTokens: string[] = [];

  constructor(element: Element, attributeName: string, supportedTokens?: string[]);
  constructor(
    illegalConstructorSymbol: unknown,
    element: Element,
    attributeName: string,
    supportedTokens?: string[]
  );
  constructor(
    elementOrIllegalConstructorSymbol: Element | unknown,
    attributeNameOrElement: string | Element,
    supportedTokensOrAttributeName?: string[] | string,
    maybeSupportedTokens?: string[]
  ) {
    const usingHappyDomInternalSignature = typeof attributeNameOrElement !== "string";
    this.#element = (
      usingHappyDomInternalSignature ? attributeNameOrElement : elementOrIllegalConstructorSymbol
    ) as Element;
    this.#attributeName = (
      usingHappyDomInternalSignature ? supportedTokensOrAttributeName : attributeNameOrElement
    ) as string;
    const supportedTokens = usingHappyDomInternalSignature
      ? maybeSupportedTokens
      : supportedTokensOrAttributeName;
    this.#supportedTokens = Array.isArray(supportedTokens) ? new Set(supportedTokens) : null;
    // Indexed properties read the attribute's current tokens, so they stay right when the
    // attribute changes some other way. Methods come back unbound and find the list behind
    // the proxy themselves.
    const proxy = new Proxy(this, {
      get(target, property): unknown {
        if (typeof property === "string" && isIndexProperty(property)) {
          return target.#tokens()[Number(property)];
        }
        return Reflect.get(target, property, target);
      },
      has(target, property): boolean {
        if (typeof property === "string" && isIndexProperty(property)) {
          return Number(property) < target.#tokens().length;
        }
        return Reflect.has(target, property);
      },
      getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
        if (typeof property === "string" && isIndexProperty(property)) {
          const token = target.#tokens()[Number(property)];
          return token === undefined
            ? undefined
            : { configurable: true, enumerable: true, value: token, writable: false };
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      ownKeys(target): (string | symbol)[] {
        return [
          ...Array.from({ length: target.#tokens().length }, (_value, index) => String(index)),
          ...Reflect.ownKeys(target)
        ];
      },
      set(target, property, value): boolean {
        if (typeof property === "string" && isIndexProperty(property)) {
          return false;
        }
        return Reflect.set(target, property, value);
      },
      defineProperty(target, property, descriptor): boolean {
        if (typeof property === "string" && isIndexProperty(property)) {
          return false;
        }
        return Reflect.defineProperty(target, property, descriptor);
      }
    });
    tokenListTargets.set(proxy, this);
    return proxy;
  }

  static #target(value: DOMTokenList): DOMTokenList {
    if (#element in value) {
      return value;
    }
    const target = tokenListTargets.get(value);
    if (target === undefined) {
      throw new TypeError("Illegal invocation");
    }
    return target;
  }

  get length(): number {
    return this.#tokens().length;
  }

  get value(): string {
    return getAttributeOf(this.#element, this.#attributeName) ?? "";
  }

  set value(value: string) {
    setAttributeOf(this.#element, this.#attributeName, value);
  }

  item(index: number | string): string | null {
    const self = DOMTokenList.#target(this);
    // WebIDL's unsigned long conversion.
    return self.#tokens()[Number(index) >>> 0] ?? null;
  }

  contains(token: string): boolean {
    return DOMTokenList.#target(this).#tokens().includes(String(token));
  }

  add(...tokens: string[]): void {
    const self = DOMTokenList.#target(this);
    const added = tokens.map(validatedToken);
    const next = self.#tokens().slice();
    for (const token of added) {
      if (!next.includes(token)) {
        next.push(token);
      }
    }
    self.#update(next);
  }

  remove(...tokens: string[]): void {
    const self = DOMTokenList.#target(this);
    const removals = new Set(tokens.map(validatedToken));
    self.#update(self.#tokens().filter((token) => !removals.has(token)));
  }

  toggle(token: string, forced?: boolean): boolean {
    const self = DOMTokenList.#target(this);
    const validated = validatedToken(token);
    // IDL optional boolean: any value but undefined converts (toggle("a", 0) removes).
    const force = forced === undefined ? undefined : Boolean(forced);
    const tokens = self.#tokens();
    if (tokens.includes(validated)) {
      if (force === true) {
        return true;
      }
      self.#update(tokens.filter((current) => current !== validated));
      return false;
    }
    if (force === false) {
      return false;
    }
    self.#update([...tokens, validated]);
    return true;
  }

  replace(oldToken: string, newToken: string): boolean {
    const self = DOMTokenList.#target(this);
    // Both tokens are checked for emptiness before either for whitespace.
    const tokens = [String(oldToken), String(newToken)];
    if (tokens.some((token) => token === "")) {
      throw emptyTokenError();
    }
    const [validOld, validNew] = tokens.map(validatedToken) as [string, string];
    const current = self.#tokens();
    if (!current.includes(validOld)) {
      return false;
    }
    // The first of either token becomes the new token; the others go.
    const next: string[] = [];
    let placed = false;
    for (const token of current) {
      if (token !== validOld && token !== validNew) {
        next.push(token);
      } else if (!placed) {
        next.push(validNew);
        placed = true;
      }
    }
    self.#update(next);
    return true;
  }

  values(): IterableIterator<string> {
    return DOMTokenList.#target(this).#tokens().slice()[Symbol.iterator]();
  }

  entries(): IterableIterator<[number, string]> {
    return DOMTokenList.#target(this).#tokens().slice().entries();
  }

  keys(): IterableIterator<number> {
    return DOMTokenList.#target(this).#tokens().slice().keys();
  }

  supports(token: string): boolean {
    const self = DOMTokenList.#target(this);
    if (!self.#supportedTokens) {
      throw new TypeError(
        `Failed to execute 'supports' on 'DOMTokenList': DOMTokenList has no supported tokens.`
      );
    }
    return self.#supportedTokens.has(String(token).toLowerCase());
  }

  forEach(
    callback: (this: unknown, token: string, index: number, list: DOMTokenList) => void,
    thisArg?: unknown
  ): void {
    const self = DOMTokenList.#target(this);
    const callbackThis = thisArg ?? self.#element.ownerDocument?.defaultView;
    self
      .#tokens()
      .slice()
      .forEach((token, index) => callback.call(callbackThis, token, index, this));
  }

  toString(): string {
    return DOMTokenList.#target(this).value;
  }

  [Symbol.iterator](): Iterator<string> {
    return DOMTokenList.#target(this).#tokens().slice()[Symbol.iterator]();
  }

  // The tokens are shared until the attribute value changes: callers must not modify them.
  #tokens(): string[] {
    const value = getAttributeOf(this.#element, this.#attributeName) ?? "";
    if (value !== this.#parsedValue) {
      this.#parsedValue = value;
      const trimmed = value.trim();
      this.#parsedTokens = trimmed === "" ? [] : [...new Set(trimmed.split(/[\t\n\f\r ]+/))];
    }
    return this.#parsedTokens;
  }

  // The DOM Standard's update steps: an element without the attribute keeps
  // none while the set is empty.
  #update(tokens: string[]): void {
    if (tokens.length === 0 && !hasAttributeOf(this.#element, this.#attributeName)) {
      return;
    }
    setAttributeOf(this.#element, this.#attributeName, tokens.join(" "));
  }
}

/** A canonical array index, which DOMTokenList's indexed getter handles. */
function isIndexProperty(property: string): boolean {
  const first = property.charCodeAt(0);
  if (first < 48 || first > 57) {
    return false;
  }
  return /^(0|[1-9]\d*)$/.test(property) && Number(property) < 4294967295;
}

function emptyTokenError(): DOMException {
  return new DOMException("The token provided must not be empty.", "SyntaxError");
}

function validatedToken(token: unknown): string {
  const value = String(token);
  if (value === "") {
    throw emptyTokenError();
  }
  if (/[\t\n\f\r ]/.test(value)) {
    throw new DOMException(
      `The token provided ('${value}') contains HTML space characters, which are not valid in tokens.`,
      "InvalidCharacterError"
    );
  }
  return value;
}

export function createDataset(element: Element): DOMStringMap {
  return new Proxy(Object.create(null) as DOMStringMap, {
    deleteProperty(_target, property): boolean {
      if (typeof property !== "string") {
        return false;
      }
      removeAttributeOf(element, datasetPropertyToAttribute(property));
      return true;
    },
    get(_target, property): string | undefined {
      if (typeof property !== "string") {
        return undefined;
      }
      const value = getAttributeOf(element, datasetPropertyToAttribute(property));
      return value ?? undefined;
    },
    getOwnPropertyDescriptor(_target, property): PropertyDescriptor | undefined {
      if (typeof property !== "string" || !(property in element.dataset)) {
        return undefined;
      }
      return {
        configurable: true,
        enumerable: true,
        value: element.dataset[property],
        writable: true
      };
    },
    has(_target, property): boolean {
      return (
        typeof property === "string" &&
        hasAttributeOf(element, datasetPropertyToAttribute(property))
      );
    },
    ownKeys(): string[] {
      return element
        .getAttributeNames()
        .map(datasetAttributeToProperty)
        .filter((property): property is string => property != null);
    },
    set(_target, property, value): boolean {
      if (typeof property !== "string") {
        return false;
      }
      setAttributeOf(element, datasetPropertyToAttribute(property), String(value));
      return true;
    }
  });
}

function datasetPropertyToAttribute(property: string): string {
  return `data-${property.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}`;
}

function datasetAttributeToProperty(attributeName: string): string | null {
  if (!attributeName.startsWith("data-") || attributeName.length === 5) {
    return null;
  }
  return attributeName.slice(5).replace(/-([a-z])/g, (_match, char: string) => char.toUpperCase());
}
