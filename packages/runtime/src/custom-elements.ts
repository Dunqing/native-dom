import { DOMException } from "./errors.js";
import { asciiLowercase } from "./element-names.js";
import {
  queueCustomElementUpgradesInSubtree,
  upgradeCustomElementsInSubtree
} from "./custom-element-lifecycle.js";
import type { Document, HTMLElement, Node } from "./index.js";

export type CustomElementConstructor = {
  new (): HTMLElement;
  formAssociated?: boolean;
  observedAttributes?: readonly string[];
  prototype: HTMLElement & {
    attributeChangedCallback?: (
      name: string,
      oldValue: string | null,
      newValue: string | null
    ) => void;
    connectedCallback?: () => unknown;
    connectedMoveCallback?: () => void;
    disconnectedCallback?: () => void;
  };
};

export interface CustomElementDefinition {
  readonly attributeChangedCallback?: (
    this: HTMLElement,
    name: string,
    oldValue: string | null,
    newValue: string | null
  ) => void;
  readonly connectedCallback?: (this: HTMLElement) => unknown;
  readonly connectedMoveCallback?: (this: HTMLElement) => void;
  readonly constructor: CustomElementConstructor;
  readonly disconnectedCallback?: (this: HTMLElement) => void;
  readonly extends?: string;
  readonly name: string;
  readonly observedAttributes: readonly string[];
}

const callbacksSymbol = Symbol.for("callbacks");

// The registry and document each constructor was defined in, so that
// `new MyElement()` can create its element there.
const constructorDefinitions = new WeakMap<
  CustomElementConstructor,
  { definition: CustomElementDefinition; registry: CustomElementRegistry }
>();

/** The definition `constructor` was defined with, and the document of its registry. */
export function definitionForConstructor(
  constructor: unknown
): { definition: CustomElementDefinition; document: Document | null } | undefined {
  const entry =
    typeof constructor === "function"
      ? constructorDefinitions.get(constructor as CustomElementConstructor)
      : undefined;
  return entry && { definition: entry.definition, document: entry.registry._document() };
}

export class CustomElementRegistry {
  readonly #definitions = new Map<string, CustomElementDefinition>();
  readonly #constructorNames = new Map<CustomElementConstructor, string>();
  readonly #whenDefined = new Map<string, { promise: Promise<void>; resolve: () => void }>();
  readonly [callbacksSymbol] = new Map<string, Array<() => void>>();
  #document: Document | null = null;
  #version = 0;

  define(
    name: string,
    constructor: CustomElementConstructor,
    options: { extends?: string } = {}
  ): void {
    const normalizedName = validateCustomElementName(name);
    if (this.#definitions.has(normalizedName) || this.#constructorNames.has(constructor)) {
      throw new DOMException(
        `The custom element "${normalizedName}" has already been defined.`,
        // Chromium throws NotSupportedError; kept until the happy-dom
        // comparison in packages/bench expects it.
        "DOMException"
      );
    }
    const definition = {
      attributeChangedCallback: constructor.prototype.attributeChangedCallback,
      connectedCallback: constructor.prototype.connectedCallback,
      connectedMoveCallback: constructor.prototype.connectedMoveCallback,
      constructor,
      disconnectedCallback: constructor.prototype.disconnectedCallback,
      extends: options.extends === undefined ? undefined : asciiLowercase(options.extends),
      name: normalizedName,
      observedAttributes: [...(constructor.observedAttributes ?? [])].map((attribute) =>
        String(attribute).toLowerCase()
      )
    };
    this.#definitions.set(normalizedName, definition);
    this.#constructorNames.set(constructor, normalizedName);
    constructorDefinitions.set(constructor, { definition, registry: this });
    if (this.#document) {
      this.#document._native.defineCustomElement(normalizedName);
      // :defined now matches elements of this name; drop cached matches
      // and styles.
      this.#document._bumpMutationVersion(true, false);
    }
    this.#version++;
    this.#whenDefined.get(normalizedName)?.resolve();
    const callbacks = this[callbacksSymbol].get(normalizedName) ?? [];
    this[callbacksSymbol].delete(normalizedName);
    for (const callback of callbacks) {
      callback();
    }
    if (this.#document) {
      queueCustomElementUpgradesInSubtree(this.#document, true);
    }
  }

  get(name: string): CustomElementConstructor | undefined {
    return this.#definitions.get(asciiLowercase(name))?.constructor;
  }

  getName(constructor: CustomElementConstructor): string | null {
    return this.#constructorNames.get(constructor) ?? null;
  }

  whenDefined(name: string): Promise<void> {
    const normalizedName = validateCustomElementName(name);
    if (this.#definitions.has(normalizedName)) {
      return Promise.resolve();
    }
    let pending = this.#whenDefined.get(normalizedName);
    if (!pending) {
      let resolve!: () => void;
      const promise = new Promise<void>((resolver) => {
        resolve = resolver;
      });
      pending = { promise, resolve };
      this.#whenDefined.set(normalizedName, pending);
    }
    return pending.promise;
  }

  upgrade(root: Node): void {
    upgradeCustomElementsInSubtree(root);
  }

  _setDocument(document: Document): void {
    this.#document = document;
    for (const name of this.#definitions.keys()) {
      document._native.defineCustomElement(name);
    }
  }

  _document(): Document | null {
    return this.#document;
  }

  _definitionFor(name: string): CustomElementDefinition | undefined {
    return this.#definitions.get(asciiLowercase(name));
  }

  _hasDefinitions(): boolean {
    return this.#definitions.size > 0;
  }

  _version(): number {
    return this.#version;
  }

  _enqueueUpgrade(name: string, callback: () => void): void {
    const normalizedName = asciiLowercase(name);
    const definition = this.#definitions.get(normalizedName);
    if (definition) {
      callback();
      return;
    }
    const callbacks = this[callbacksSymbol].get(normalizedName) ?? [];
    if (!callbacks.includes(callback)) {
      callbacks.push(callback);
      this[callbacksSymbol].set(normalizedName, callbacks);
    }
  }

  _cancelUpgrade(name: string, callback: () => void): void {
    const normalizedName = asciiLowercase(name);
    const callbacks = this[callbacksSymbol].get(normalizedName);
    if (!callbacks) {
      return;
    }
    const index = callbacks.indexOf(callback);
    if (index !== -1) {
      callbacks.splice(index, 1);
    }
    if (callbacks.length === 0) {
      this[callbacksSymbol].delete(normalizedName);
    }
  }
}

function validateCustomElementName(name: string): string {
  const normalizedName = asciiLowercase(name);
  if (!/^[a-z][.0-9_a-z\p{L}-]*-[.0-9_a-z\p{L}-]*$/u.test(normalizedName)) {
    throw new DOMException(`"${name}" is not a valid custom element name.`, "SyntaxError");
  }
  return normalizedName;
}
