// Trusted Types (window.trustedTypes): policies make TrustedHTML, TrustedScript and
// TrustedScriptURL values, which DOM sinks take as their string. No Content Security Policy
// applies here, so sinks also take plain strings, as in a Chromium page without
// `require-trusted-types-for`.
import { assertIllegalConstructor, ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";
import { defineToStringTags } from "./window-members.js";

abstract class TrustedValue {
  readonly #data: string;

  constructor(illegalConstructorSymbol: symbol | undefined, data: string) {
    assertIllegalConstructor(illegalConstructorSymbol);
    this.#data = data;
  }

  toString(): string {
    return this.#data;
  }

  toJSON(): string {
    return this.#data;
  }
}

export class TrustedHTML extends TrustedValue {
  constructor(illegalConstructorSymbol?: symbol, data = "") {
    super(illegalConstructorSymbol, data);
  }

  static fromLiteral(): never {
    throw new TypeError("Failed to execute 'fromLiteral' on 'TrustedHTML': not supported.");
  }
}

export class TrustedScript extends TrustedValue {
  constructor(illegalConstructorSymbol?: symbol, data = "") {
    super(illegalConstructorSymbol, data);
  }
}

export class TrustedScriptURL extends TrustedValue {
  constructor(illegalConstructorSymbol?: symbol, data = "") {
    super(illegalConstructorSymbol, data);
  }
}

interface TrustedTypePolicyOptions {
  createHTML?: (input: string, ...args: unknown[]) => unknown;
  createScript?: (input: string, ...args: unknown[]) => unknown;
  createScriptURL?: (input: string, ...args: unknown[]) => unknown;
}

export class TrustedTypePolicy {
  readonly #name: string;
  readonly #options: TrustedTypePolicyOptions;

  constructor(
    illegalConstructorSymbol?: symbol,
    name = "",
    options: TrustedTypePolicyOptions = {}
  ) {
    assertIllegalConstructor(illegalConstructorSymbol);
    this.#name = name;
    this.#options = options;
  }

  get name(): string {
    return this.#name;
  }

  createHTML(input: string, ...args: unknown[]): TrustedHTML {
    return new TrustedHTML(ILLEGAL_CONSTRUCTOR_SYMBOL, this.#run("createHTML", input, args));
  }

  createScript(input: string, ...args: unknown[]): TrustedScript {
    return new TrustedScript(ILLEGAL_CONSTRUCTOR_SYMBOL, this.#run("createScript", input, args));
  }

  createScriptURL(input: string, ...args: unknown[]): TrustedScriptURL {
    return new TrustedScriptURL(
      ILLEGAL_CONSTRUCTOR_SYMBOL,
      this.#run("createScriptURL", input, args)
    );
  }

  // Trusted Types' "get trusted type policy value": the policy's function on the input, its
  // result as a string (null and undefined are the empty string).
  #run(method: keyof TrustedTypePolicyOptions, input: string, args: unknown[]): string {
    const create = this.#options[method];
    if (typeof create !== "function") {
      throw new TypeError(
        `Failed to execute '${method}' on 'TrustedTypePolicy': Policy ${this.#name}'s TrustedTypePolicyOptions did not specify a '${method}' member.`
      );
    }
    const value = create(String(input), ...args);
    return value === null || value === undefined ? "" : String(value);
  }
}

export class TrustedTypePolicyFactory {
  #defaultPolicy: TrustedTypePolicy | null = null;
  readonly #emptyHTML = new TrustedHTML(ILLEGAL_CONSTRUCTOR_SYMBOL, "");
  readonly #emptyScript = new TrustedScript(ILLEGAL_CONSTRUCTOR_SYMBOL, "");

  constructor(illegalConstructorSymbol?: symbol) {
    assertIllegalConstructor(illegalConstructorSymbol);
  }

  createPolicy(
    policyName: string,
    policyOptions: TrustedTypePolicyOptions = {}
  ): TrustedTypePolicy {
    const name = String(policyName);
    if (name === "default" && this.#defaultPolicy !== null) {
      throw new TypeError(
        "Failed to execute 'createPolicy' on 'TrustedTypePolicyFactory': Policy default already exists."
      );
    }
    // The options are read once, as the IDL dictionary conversion does.
    const options: TrustedTypePolicyOptions = {
      createHTML: policyOptions?.createHTML,
      createScript: policyOptions?.createScript,
      createScriptURL: policyOptions?.createScriptURL
    };
    const policy = new TrustedTypePolicy(ILLEGAL_CONSTRUCTOR_SYMBOL, name, options);
    if (name === "default") {
      this.#defaultPolicy = policy;
    }
    return policy;
  }

  isHTML(value: unknown): boolean {
    return value instanceof TrustedHTML;
  }

  isScript(value: unknown): boolean {
    return value instanceof TrustedScript;
  }

  isScriptURL(value: unknown): boolean {
    return value instanceof TrustedScriptURL;
  }

  get emptyHTML(): TrustedHTML {
    return this.#emptyHTML;
  }

  get emptyScript(): TrustedScript {
    return this.#emptyScript;
  }

  get defaultPolicy(): TrustedTypePolicy | null {
    return this.#defaultPolicy;
  }

  /** The Trusted Type an element's attribute takes, or null (Trusted Types' sink table). */
  getAttributeType(tagName: string, attribute: string, elementNs = "", attrNs = ""): string | null {
    const tag = String(tagName).toLowerCase();
    const name = String(attribute).toLowerCase();
    const htmlElement = elementNs === "" || elementNs === "http://www.w3.org/1999/xhtml";
    if (attrNs !== "" && attrNs !== null) {
      return attrNs === "http://www.w3.org/1999/xlink" && name === "href" && tag === "script"
        ? "TrustedScriptURL"
        : null;
    }
    if (name.startsWith("on")) {
      return "TrustedScript";
    }
    if (htmlElement && tag === "iframe" && name === "srcdoc") {
      return "TrustedHTML";
    }
    if (tag === "script" && (name === "src" || (!htmlElement && name === "href"))) {
      return "TrustedScriptURL";
    }
    return null;
  }

  /** The Trusted Type an element's property takes, or null. */
  getPropertyType(tagName: string, property: string, elementNs = ""): string | null {
    const tag = String(tagName).toLowerCase();
    const name = String(property);
    const htmlElement = elementNs === "" || elementNs === "http://www.w3.org/1999/xhtml";
    if (name === "innerHTML" || name === "outerHTML") {
      return "TrustedHTML";
    }
    if (htmlElement && tag === "iframe" && name === "srcdoc") {
      return "TrustedHTML";
    }
    if (htmlElement && tag === "script") {
      if (name === "innerText" || name === "textContent" || name === "text") {
        return "TrustedScript";
      }
      if (name === "src") {
        return "TrustedScriptURL";
      }
    }
    return null;
  }
}

defineToStringTags({
  TrustedHTML,
  TrustedScript,
  TrustedScriptURL,
  TrustedTypePolicy,
  TrustedTypePolicyFactory
});

const factories = new WeakMap<object, TrustedTypePolicyFactory>();

/** A window's trustedTypes, made on first read. */
export function trustedTypesOf(window: object): TrustedTypePolicyFactory {
  let factory = factories.get(window);
  if (factory === undefined) {
    factory = new TrustedTypePolicyFactory(ILLEGAL_CONSTRUCTOR_SYMBOL);
    factories.set(window, factory);
  }
  return factory;
}
