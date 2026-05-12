import type { Element } from "./index.js";

export type DOMStringMap = Record<string, string>;

export class DOMTokenList {
  [index: number]: string | undefined;

  readonly #element: Element;
  readonly #attributeName: string;
  readonly #supportedTokens: Set<string> | null;
  #indexedLength = 0;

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
    this.#element = (usingHappyDomInternalSignature
      ? attributeNameOrElement
      : elementOrIllegalConstructorSymbol) as Element;
    this.#attributeName = (usingHappyDomInternalSignature
      ? supportedTokensOrAttributeName
      : attributeNameOrElement) as string;
    const supportedTokens = usingHappyDomInternalSignature
      ? maybeSupportedTokens
      : supportedTokensOrAttributeName;
    this.#supportedTokens = Array.isArray(supportedTokens) ? new Set(supportedTokens) : null;
    this.#syncIndexes();
  }

  get length(): number {
    const tokens = this.#tokens();
    this.#syncIndexes(tokens);
    return tokens.length;
  }

  get value(): string {
    return this.#element.getAttribute(this.#attributeName) ?? "";
  }

  set value(value: string) {
    this.#element.setAttribute(this.#attributeName, value);
    this.#syncIndexes();
  }

  item(index: number | string): string | null {
    const number = Number(index);
    const normalized = Number.isNaN(number) ? 0 : Math.trunc(number);
    return this.#tokens()[normalized] ?? null;
  }

  contains(token: string): boolean {
    validateToken(token);
    return this.#tokens().includes(token);
  }

  add(...tokens: string[]): void {
    tokens.forEach(validateToken);
    const next = this.#tokens();
    for (const token of tokens) {
      if (!next.includes(token)) {
        next.push(token);
      }
    }
    this.#setTokens(next);
  }

  remove(...tokens: string[]): void {
    tokens.forEach(validateToken);
    const removals = new Set(tokens);
    this.#setTokens(this.#tokens().filter((token) => !removals.has(token)));
  }

  toggle(token: string, force?: boolean): boolean {
    validateToken(token);
    const tokens = this.#tokens();
    const hasToken = tokens.includes(token);
    if (force === true || (!hasToken && force !== false)) {
      if (!hasToken) {
        tokens.push(token);
        this.#setTokens(tokens);
      }
      return true;
    }

    if (hasToken) {
      this.#setTokens(tokens.filter((current) => current !== token));
    }
    return false;
  }

  replace(oldToken: string, newToken: string): boolean {
    validateToken(oldToken);
    validateToken(newToken);
    const tokens = this.#tokens();
    const index = tokens.indexOf(oldToken);
    if (index === -1) {
      return false;
    }
    tokens[index] = newToken;
    this.#setTokens([...new Set(tokens)]);
    return true;
  }

  values(): IterableIterator<string> {
    return this.#tokens()[Symbol.iterator]();
  }

  entries(): IterableIterator<[number, string]> {
    return this.#tokens().entries();
  }

  keys(): IterableIterator<number> {
    return this.#tokens().keys();
  }

  supports(token: string): boolean {
    validateToken(token);
    return this.#supportedTokens?.has(token) ?? false;
  }

  forEach(
    callback: (this: unknown, token: string, index: number, list: DOMTokenList) => void,
    thisArg?: unknown
  ): void {
    const callbackThis = thisArg ?? this.#element.ownerDocument?.defaultView;
    this.#tokens().forEach((token, index) => callback.call(callbackThis, token, index, this));
  }

  toString(): string {
    return this.value;
  }

  [Symbol.iterator](): Iterator<string> {
    return this.#tokens()[Symbol.iterator]();
  }

  #tokens(): string[] {
    const value = this.value.trim();
    return value === "" ? [] : [...new Set(value.split(/[\t\n\f\r ]+/))];
  }

  #setTokens(tokens: string[]): void {
    this.#element.setAttribute(this.#attributeName, tokens.join(" "));
    this.#syncIndexes(tokens);
  }

  #syncIndexes(tokens = this.#tokens()): void {
    for (let index = 0; index < this.#indexedLength; index += 1) {
      delete this[index];
    }
    for (let index = 0; index < tokens.length; index += 1) {
      Object.defineProperty(this, index, {
        configurable: true,
        enumerable: true,
        value: tokens[index],
        writable: false
      });
    }
    this.#indexedLength = tokens.length;
  }
}

function validateToken(token: string): void {
  if (token === "" || /[\t\n\f\r ]/.test(token)) {
    throw new TypeError("The token provided must not be empty or contain whitespace");
  }
}

export function createDataset(element: Element): DOMStringMap {
  return new Proxy(Object.create(null) as DOMStringMap, {
    deleteProperty(_target, property): boolean {
      if (typeof property !== "string") {
        return false;
      }
      element.removeAttribute(datasetPropertyToAttribute(property));
      return true;
    },
    get(_target, property): string | undefined {
      if (typeof property !== "string") {
        return undefined;
      }
      const value = element.getAttribute(datasetPropertyToAttribute(property));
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
        typeof property === "string" && element.hasAttribute(datasetPropertyToAttribute(property))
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
      element.setAttribute(datasetPropertyToAttribute(property), String(value));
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
