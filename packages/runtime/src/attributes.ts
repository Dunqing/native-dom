import type { Element } from "./index.js";

export type DOMStringMap = Record<string, string>;

export class DOMTokenList {
  readonly #element: Element;
  readonly #attributeName: string;

  constructor(element: Element, attributeName: string) {
    this.#element = element;
    this.#attributeName = attributeName;
  }

  get length(): number {
    return this.#tokens().length;
  }

  get value(): string {
    return this.#element.getAttribute(this.#attributeName) ?? "";
  }

  set value(value: string) {
    this.#element.setAttribute(this.#attributeName, value);
  }

  item(index: number): string | null {
    return this.#tokens()[index] ?? null;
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

  forEach(callback: (token: string, index: number, list: DOMTokenList) => void): void {
    this.#tokens().forEach((token, index) => callback(token, index, this));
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
