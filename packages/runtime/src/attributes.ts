import {
  getAttributeOf,
  hasAttributeOf,
  removeAttributeOf,
  setAttributeOf
} from "./attribute-access.js";
import { elementAttributeNodes } from "./attribute-nodes.js";
import { DOMException } from "./errors.js";
import type { Element } from "./index.js";
import { NODE_DOCUMENT } from "./internal-symbols.js";

// oxlint-disable-next-line prefer-const
let domStringMapHandler: ProxyHandler<DOMStringMap>;

const tokenListTargets = new WeakMap<object, DOMTokenList>();

// The tokens of every empty list (token arrays are never modified in place).
const noTokens: string[] = [];

// One handler for every token list: indexed properties read the attribute's current
// tokens, so they stay right when the attribute changes some other way. Methods come back
// unbound and find the list behind the proxy themselves.
// oxlint-disable-next-line prefer-const
let tokensOf: (list: DOMTokenList) => string[];
const tokenListHandler: ProxyHandler<DOMTokenList> = {
  get(target, property): unknown {
    if (typeof property === "string" && isIndexProperty(property)) {
      return tokensOf(target)[Number(property)];
    }
    return Reflect.get(target, property, target);
  },
  has(target, property): boolean {
    if (typeof property === "string" && isIndexProperty(property)) {
      return Number(property) < tokensOf(target).length;
    }
    return Reflect.has(target, property);
  },
  getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
    if (typeof property === "string" && isIndexProperty(property)) {
      const token = tokensOf(target)[Number(property)];
      return token === undefined
        ? undefined
        : { configurable: true, enumerable: true, value: token, writable: false };
    }
    return Reflect.getOwnPropertyDescriptor(target, property);
  },
  ownKeys(target): (string | symbol)[] {
    return [
      ...Array.from({ length: tokensOf(target).length }, (_value, index) => String(index)),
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
};

export class DOMTokenList {
  [index: number]: string | undefined;

  readonly #element: Element;
  readonly #attributeName: string;
  readonly #supportedTokens: Set<string> | null;
  // The ordered set parsed from the attribute value last read or written, and the owner's
  // document version then: while the version stands, the attribute can't have changed, so
  // a read needs no native call.
  #parsedValue: string | null = null;
  #parsedTokens: string[] = noTokens;
  #parsedVersion = -1;
  /** The `_serial` of the document last parsed in, not the document (adoption must not keep it). */
  #parsedDocumentSerial = -1;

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
    const element = usingHappyDomInternalSignature
      ? attributeNameOrElement
      : elementOrIllegalConstructorSymbol;
    // Only an element's token list attributes make one, as in Chromium.
    if (typeof (element as { _nativeId?: unknown } | null)?._nativeId !== "number") {
      throw new TypeError("Illegal constructor");
    }
    this.#element = element as Element;
    this.#attributeName = (
      usingHappyDomInternalSignature ? supportedTokensOrAttributeName : attributeNameOrElement
    ) as string;
    const supportedTokens = usingHappyDomInternalSignature
      ? maybeSupportedTokens
      : supportedTokensOrAttributeName;
    this.#supportedTokens = Array.isArray(supportedTokens) ? new Set(supportedTokens) : null;
    // Indexed properties read the attribute's current tokens (see tokenListHandler).
    const proxy = new Proxy(this, tokenListHandler);
    tokenListTargets.set(proxy, this);
    return proxy;
  }

  static {
    tokensOf = (list) => list.#tokens();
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
    // Chromium: add() sets the attribute even when the set stays empty, so classList.add()
    // on an element without a class attribute creates class="". The DOM Standard's update
    // steps (and WPT) leave the attribute absent; decision D9 follows Chromium here.
    self.#update(next, true);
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
    const document = ownerDocument(this.#element);
    const version = document._mutationVersion();
    if (version === this.#parsedVersion && document._serial === this.#parsedDocumentSerial) {
      return this.#parsedTokens;
    }
    const value = getAttributeOf(this.#element, this.#attributeName) ?? "";
    if (value !== this.#parsedValue) {
      this.#parsedValue = value;
      this.#parsedTokens = parseOrderedSet(value);
    }
    // Reading can flush deferred attributes, which advances the version.
    this.#parsedVersion = document._mutationVersion();
    this.#parsedDocumentSerial = document._serial;
    return this.#parsedTokens;
  }

  // The DOM Standard's update steps: an element without the attribute keeps none while the
  // set is empty (unless `always`, Chromium's add()). The list keeps the tokens it wrote, so
  // the next call neither reads nor parses the attribute.
  #update(tokens: string[], always = false): void {
    if (!always && tokens.length === 0 && !hasAttributeOf(this.#element, this.#attributeName)) {
      return;
    }
    const value = tokens.join(" ");
    const document = ownerDocument(this.#element);
    const before = document._mutationVersion();
    setAttributeOf(this.#element, this.#attributeName, value);
    const after = document._mutationVersion();
    // One version step is this write alone; more means a reaction (a custom element's
    // attributeChangedCallback) may have changed the attribute again, so read it next time.
    this.#parsedValue = value;
    this.#parsedTokens = tokens;
    this.#parsedVersion = after === before + 1 ? after : -1;
    this.#parsedDocumentSerial = document._serial;
  }
}

/** An element's document, which `Node` keeps protected; adoption changes it. */
interface OwnerDocument {
  readonly _serial: number;
  _mutationVersion(): number;
}

function ownerDocument(element: Element): OwnerDocument {
  return (element as unknown as { readonly [NODE_DOCUMENT]: OwnerDocument })[NODE_DOCUMENT];
}

/**
 * The DOM Standard's ordered set parser: tokens split on ASCII whitespace only, so a
 * no-break space stays inside a token, as in Chromium; duplicates after the first go.
 */
function parseOrderedSet(value: string): string[] {
  if (value === "") {
    return noTokens;
  }
  const tokens: string[] = [];
  const length = value.length;
  let start = -1;
  for (let index = 0; index <= length; index++) {
    const code = index < length ? value.charCodeAt(index) : 32;
    const space = code === 32 || code === 9 || code === 10 || code === 12 || code === 13;
    if (space) {
      if (start !== -1) {
        const token = value.slice(start, index);
        if (!tokens.includes(token)) {
          tokens.push(token);
        }
        start = -1;
      }
    } else if (start === -1) {
      start = index;
    }
  }
  return tokens;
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

/**
 * HTML's DOMStringMap, which `dataset` returns: a [LegacyOverrideBuiltIns] named-property
 * object over the element's data-* attributes. A property name maps to an attribute by
 * putting "-" before each ASCII uppercase letter and lowercasing it after "data-"; an
 * attribute maps back to a property name only when it has no ASCII uppercase, by removing
 * each "-" before an ASCII lowercase letter and uppercasing the letter.
 */
export class DOMStringMap {
  [name: string]: string | undefined;

  readonly #element: Element;

  constructor(token: unknown, element: Element) {
    if (token !== domStringMapToken) {
      throw new TypeError("Failed to construct 'DOMStringMap': Illegal constructor");
    }
    this.#element = element;
    const proxy = new Proxy(this, domStringMapHandler);
    return proxy;
  }

  static {
    const element = (map: DOMStringMap): Element => map.#element;
    domStringMapHandler = {
      get(target, property, receiver): unknown {
        if (typeof property === "string") {
          const value = datasetValue(element(target), property);
          if (value !== null) {
            return value;
          }
        }
        return Reflect.get(target, property, receiver);
      },
      has(target, property): boolean {
        return (
          (typeof property === "string" && datasetValue(element(target), property) !== null) ||
          Reflect.has(target, property)
        );
      },
      set(target, property, value, receiver): boolean {
        if (typeof property !== "string") {
          return Reflect.set(target, property, value, receiver);
        }
        setDatasetValue(element(target), property, value);
        return true;
      },
      defineProperty(target, property, descriptor): boolean {
        if (typeof property !== "string") {
          return Reflect.defineProperty(target, property, descriptor);
        }
        // A named setter takes a data property's value; an accessor can't be defined.
        if (!("value" in descriptor) || "get" in descriptor || "set" in descriptor) {
          return false;
        }
        setDatasetValue(element(target), property, descriptor.value);
        return true;
      },
      deleteProperty(target, property): boolean {
        if (typeof property === "string" && datasetValue(element(target), property) !== null) {
          removeAttributeOf(element(target), datasetPropertyToAttribute(property));
          return true;
        }
        return Reflect.deleteProperty(target, property);
      },
      getOwnPropertyDescriptor(target, property): PropertyDescriptor | undefined {
        if (typeof property === "string") {
          const value = datasetValue(element(target), property);
          if (value !== null) {
            return { configurable: true, enumerable: true, value, writable: true };
          }
        }
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      ownKeys(target): (string | symbol)[] {
        const keys: (string | symbol)[] = [];
        for (const name of element(target).getAttributeNames()) {
          const property = datasetAttributeToProperty(name);
          if (property !== null && !keys.includes(property)) {
            keys.push(property);
          }
        }
        for (const key of Reflect.ownKeys(target)) {
          if (!keys.includes(key)) {
            keys.push(key);
          }
        }
        return keys;
      },
      preventExtensions(): boolean {
        return false;
      }
    };
  }
}

Object.defineProperty(DOMStringMap.prototype, Symbol.toStringTag, {
  configurable: true,
  value: "DOMStringMap"
});

const domStringMapToken = Symbol("DOMStringMap");

export function createDataset(element: Element): DOMStringMap {
  return new DOMStringMap(domStringMapToken, element);
}

/** The value of the data-* attribute `property` names, or null when it names none. */
function datasetValue(element: Element, property: string): string | null {
  if (isPlainDatasetName(property)) {
    // No uppercase letter or "-": data-<property>, which maps back to the same name.
    return getAttributeOf(element, `data-${property}`);
  }
  const attributeName = datasetPropertyToAttribute(property);
  const value = getAttributeOf(element, attributeName);
  // "a-b" maps to data-a-b, which maps back to "aB": not a supported name.
  if (value !== null && datasetAttributeToProperty(attributeName) === property) {
    return value;
  }
  // Chromium's getter also matches an attribute with uppercase letters (data-UP for "UP"),
  // which only setAttributeNS (it keeps a record) or a non-HTML element can make.
  if (
    /[A-Z]/.test(property) &&
    (element.namespaceURI !== HTML_NAMESPACE || elementAttributeNodes.has(element))
  ) {
    for (const name of element.getAttributeNames()) {
      if (chromiumDatasetNameMatches(property, name)) {
        return element.getAttributeNS(null, name);
      }
    }
  }
  return null;
}

/** Chromium's PropertyNameMatchesAttributeName, which keeps uppercase letters as they are. */
function chromiumDatasetNameMatches(property: string, attributeName: string): boolean {
  if (!attributeName.startsWith("data-")) {
    return false;
  }
  let a = 5;
  let p = 0;
  let wordBoundary = false;
  while (a < attributeName.length && p < property.length) {
    const code = attributeName.charCodeAt(a);
    const next = attributeName.charCodeAt(a + 1);
    if (code === 45 && next >= 97 && next <= 122) {
      wordBoundary = true;
    } else {
      const char = wordBoundary ? attributeName[a]!.toUpperCase() : attributeName[a];
      if (char !== property[p]) {
        return false;
      }
      p++;
      wordBoundary = false;
    }
    a++;
  }
  return a === attributeName.length && p === property.length;
}

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

/** Whether `property` has no ASCII uppercase letter or "-", the usual dataset name. */
function isPlainDatasetName(property: string): boolean {
  for (let index = 0; index < property.length; index++) {
    const code = property.charCodeAt(index);
    if (code === 45 || (code >= 65 && code <= 90)) {
      return false;
    }
  }
  return true;
}

/** HTML's DOMStringMap setter steps. */
function setDatasetValue(element: Element, property: string, value: unknown): void {
  if (/-[a-z]/.test(property)) {
    throw new DOMException(
      `Failed to set the '${property}' property on 'DOMStringMap': '${property}' is not a valid property name.`,
      "SyntaxError"
    );
  }
  setAttributeOf(element, datasetPropertyToAttribute(property), String(value));
}

function datasetPropertyToAttribute(property: string): string {
  return `data-${property.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}`;
}

function datasetAttributeToProperty(attributeName: string): string | null {
  if (!attributeName.startsWith("data-") || /[A-Z]/.test(attributeName)) {
    return null;
  }
  return attributeName.slice(5).replace(/-([a-z])/g, (_match, char: string) => char.toUpperCase());
}
