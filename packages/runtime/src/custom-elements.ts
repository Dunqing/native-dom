import { DOMException } from "./errors.js";
import { asciiLowercase, isKnownHTMLElementName } from "./element-names.js";
import { setConstructorDefinition } from "./custom-element-definitions.js";
import {
  initializeCustomElements,
  queueCustomElementUpgradesForDefinition,
  upgradeCustomElementsInSubtree,
  withCustomElementReactions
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

export interface ElementCreationOptions {
  is?: string;
  customElementRegistry?: CustomElementRegistry | null;
}

/** Resolve an explicit registry before allocating an element or attaching a root. */
export function validateRegistry(
  document: Document,
  registry: CustomElementRegistry | null,
  is?: string
): void {
  if (registry !== null && !(registry instanceof CustomElementRegistry)) {
    throw new TypeError("Expected a CustomElementRegistry or null.");
  }
  if (is !== undefined || (registry?._document() && registry !== document.customElementRegistry)) {
    throw new DOMException("Incompatible custom element registry.", "NotSupportedError");
  }
}

export interface CustomElementDefinition {
  readonly scopedRegistry?: CustomElementRegistry;
  readonly attributeChangedCallback?: (
    this: HTMLElement,
    name: string,
    oldValue: string | null,
    newValue: string | null,
    namespace: string | null
  ) => void;
  readonly connectedCallback?: (this: HTMLElement) => unknown;
  readonly connectedMoveCallback?: (this: HTMLElement) => void;
  readonly adoptedCallback?: (
    this: HTMLElement,
    oldDocument: Document,
    newDocument: Document
  ) => void;
  readonly constructor: CustomElementConstructor;
  readonly disconnectedCallback?: (this: HTMLElement) => void;
  readonly extends?: string;
  readonly name: string;
  readonly observedAttributes: readonly string[];
  readonly disabledFeatures: readonly string[];
  readonly formAssociated: boolean;
  /** formAssociatedCallback and the other form callbacks, when formAssociated. */
  readonly formCallbacks: Readonly<Record<string, ((...args: unknown[]) => unknown) | undefined>>;
}

const lifecycleCallbackNames = [
  "connectedCallback",
  "disconnectedCallback",
  "connectedMoveCallback",
  "adoptedCallback",
  "attributeChangedCallback"
] as const;

const formCallbackNames = [
  "formAssociatedCallback",
  "formResetCallback",
  "formDisabledCallback",
  "formStateRestoreCallback"
] as const;

// Whether `value` has [[Construct]], without calling it or reading its
// prototype: a proxy only has [[Construct]] when its target does, and the
// trap answers instead of the target.
const constructTrap = { construct: () => ({}) };
function isConstructor(value: unknown): value is CustomElementConstructor {
  if (typeof value !== "function") {
    return false;
  }
  try {
    new new Proxy(value as new () => object, constructTrap)();
    return true;
  } catch {
    return false;
  }
}

// Web IDL's conversion to a Function callback: undefined stays undefined.
function toCallback(value: unknown, name: string): ((...args: unknown[]) => unknown) | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "function") {
    throw new TypeError(
      `Failed to execute 'define' on 'CustomElementRegistry': The "${name}" callback is not a function.`
    );
  }
  return value as (...args: unknown[]) => unknown;
}

// Web IDL's conversion to sequence<DOMString>, iterating as JavaScript does.
function toStringSequence(value: unknown, name: string): string[] {
  if (value === null || (typeof value !== "object" && typeof value !== "function")) {
    throw new TypeError(
      `Failed to execute 'define' on 'CustomElementRegistry': The "${name}" property is not iterable.`
    );
  }
  const iterator = (value as { [Symbol.iterator]?: unknown })[Symbol.iterator];
  if (typeof iterator !== "function") {
    throw new TypeError(
      `Failed to execute 'define' on 'CustomElementRegistry': The "${name}" property is not iterable.`
    );
  }
  return Array.from(value as Iterable<unknown>, (item) => {
    if (typeof item === "symbol") {
      throw new TypeError("Cannot convert a Symbol value to a string");
    }
    return String(item);
  });
}

// The registry and document each constructor was defined in, so that
// `new MyElement()` can create its element there.
export class CustomElementRegistry {
  readonly #definitions = new Map<string, CustomElementDefinition>();
  readonly #constructorNames = new Map<CustomElementConstructor, string>();
  readonly #whenDefined = new Map<
    string,
    {
      promise: Promise<CustomElementConstructor>;
      resolve: (constructor: CustomElementConstructor) => void;
    }
  >();
  // Only scoped registries can serve several documents. Do not keep their windows alive.
  #documents?: Set<WeakRef<Document>>;
  #associated?: WeakSet<Document>;
  #definitionRunning = false;
  #document: Document | null = null;
  #version = 0;
  #customizedBuiltIns = 0;

  /** The HTML Standard's define(), in Chromium's order of checks and reads. */
  define(
    name: string,
    constructor: CustomElementConstructor,
    options?: { extends?: string }
  ): void {
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to execute 'define' on 'CustomElementRegistry': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    if (!isConstructor(constructor)) {
      throw new TypeError(
        "Failed to execute 'define' on 'CustomElementRegistry': The provided value is not a constructor."
      );
    }
    const normalizedName = validateCustomElementName(name);
    if (this.#definitions.has(normalizedName) || this.#constructorNames.has(constructor)) {
      throw new DOMException(
        `The custom element "${normalizedName}" has already been defined.`,
        "NotSupportedError"
      );
    }
    const extendsName =
      options?.extends === undefined || options.extends === null
        ? undefined
        : String(options.extends);
    if (extendsName !== undefined) {
      // A customized built-in extends an HTML element whose interface isn't
      // HTMLUnknownElement; the name is a local name, so it is not lowercased.
      if (isValidCustomElementName(extendsName)) {
        throw new DOMException(
          `Failed to execute 'define' on 'CustomElementRegistry': "${extendsName}" is a valid custom element name`,
          "NotSupportedError"
        );
      }
      if (
        extendsName !== asciiLowercase(extendsName) ||
        !isKnownHTMLElementName(extendsName.toUpperCase())
      ) {
        throw new DOMException(
          `Failed to execute 'define' on 'CustomElementRegistry': "${extendsName}" is an HTMLUnknownElement`,
          "NotSupportedError"
        );
      }
    }
    if (this.#definitionRunning) {
      throw new DOMException(
        "Failed to execute 'define' on 'CustomElementRegistry': This registry is already defining an element.",
        "NotSupportedError"
      );
    }
    this.#definitionRunning = true;
    let definition: CustomElementDefinition;
    try {
      const prototype: unknown = constructor.prototype;
      if (
        prototype === null ||
        (typeof prototype !== "object" && typeof prototype !== "function")
      ) {
        throw new TypeError(
          "Failed to execute 'define' on 'CustomElementRegistry': The prototype of the constructor is not an object."
        );
      }
      const callbacks: Record<string, ((...args: unknown[]) => unknown) | undefined> = {};
      for (const callbackName of lifecycleCallbackNames) {
        callbacks[callbackName] = toCallback(
          (prototype as Record<string, unknown>)[callbackName],
          callbackName
        );
      }
      let observedAttributes: string[] = [];
      if (callbacks.attributeChangedCallback !== undefined) {
        const observed: unknown = constructor.observedAttributes;
        if (observed !== undefined) {
          observedAttributes = toStringSequence(observed, "observedAttributes");
        }
      }
      const disabled: unknown = (constructor as { disabledFeatures?: unknown }).disabledFeatures;
      const disabledFeatures =
        disabled === undefined ? [] : toStringSequence(disabled, "disabledFeatures");
      const formAssociated = Boolean(constructor.formAssociated);
      const formCallbacks: Record<string, ((...args: unknown[]) => unknown) | undefined> = {};
      if (formAssociated) {
        for (const callbackName of formCallbackNames) {
          formCallbacks[callbackName] = toCallback(
            (prototype as Record<string, unknown>)[callbackName],
            callbackName
          );
        }
      }
      definition = {
        scopedRegistry: this.#document ? undefined : this,
        attributeChangedCallback:
          callbacks.attributeChangedCallback as CustomElementDefinition["attributeChangedCallback"],
        connectedCallback:
          callbacks.connectedCallback as CustomElementDefinition["connectedCallback"],
        connectedMoveCallback:
          callbacks.connectedMoveCallback as CustomElementDefinition["connectedMoveCallback"],
        adoptedCallback: callbacks.adoptedCallback as CustomElementDefinition["adoptedCallback"],
        constructor,
        disconnectedCallback:
          callbacks.disconnectedCallback as CustomElementDefinition["disconnectedCallback"],
        extends: extendsName,
        name: normalizedName,
        observedAttributes,
        disabledFeatures,
        formAssociated,
        formCallbacks
      };
    } finally {
      this.#definitionRunning = false;
    }
    this.#definitions.set(normalizedName, definition);
    if (definition.extends !== undefined) {
      this.#customizedBuiltIns++;
    }
    this.#constructorNames.set(constructor, normalizedName);
    setConstructorDefinition(constructor, definition, this);
    // Elements created with this name from now on are defined; existing
    // ones become defined as they are upgraded.
    this.#document?._native.defineCustomElement(normalizedName, definition.formAssociated);
    this.#version++;
    this.#whenDefined.get(normalizedName)?.resolve(constructor);
    this.#whenDefined.delete(normalizedName);
    // The document's upgrade candidates for this name, from the store: nothing
    // keeps a list of undefined elements waiting for their definition.
    const document = this.#document;
    if (document || this.#documents) {
      withCustomElementReactions(() => {
        if (document) {
          queueCustomElementUpgradesForDefinition(document, normalizedName, this);
        } else if (this.#documents) {
          for (const ref of this.#documents) {
            const associated = ref.deref();
            if (associated) {
              queueCustomElementUpgradesForDefinition(associated, normalizedName, this);
            } else {
              this.#documents.delete(ref);
            }
          }
        }
      });
    }
  }

  get(name: string): CustomElementConstructor | undefined {
    if (arguments.length < 1) {
      throw new TypeError(
        "Failed to execute 'get' on 'CustomElementRegistry': 1 argument required, but only 0 present."
      );
    }
    return this.#definitions.get(String(name))?.constructor;
  }

  getName(constructor: CustomElementConstructor): string | null {
    // Web IDL's CustomElementConstructor is a callback function type.
    if (typeof constructor !== "function") {
      throw new TypeError(
        "Failed to execute 'getName' on 'CustomElementRegistry': parameter 1 is not of type 'Function'."
      );
    }
    return this.#constructorNames.get(constructor) ?? null;
  }

  whenDefined(name: string): Promise<CustomElementConstructor> {
    let normalizedName: string;
    try {
      normalizedName = validateCustomElementName(name);
    } catch (error) {
      return Promise.reject(error);
    }
    const defined = this.#definitions.get(normalizedName);
    if (defined) {
      return Promise.resolve(defined.constructor);
    }
    let pending = this.#whenDefined.get(normalizedName);
    if (!pending) {
      let resolve!: (constructor: CustomElementConstructor) => void;
      const promise = new Promise<CustomElementConstructor>((resolver) => {
        resolve = resolver;
      });
      pending = { promise, resolve };
      this.#whenDefined.set(normalizedName, pending);
    }
    return pending.promise;
  }

  _associate(document: Document): void {
    if (this.#document || this.#associated?.has(document)) return;
    (this.#associated ??= new WeakSet()).add(document);
    (this.#documents ??= new Set()).add(new WeakRef(document));
    document._hasScopedRegistries = true;
  }

  initialize(root: Node): void {
    withCustomElementReactions(() => initializeCustomElements(root, this));
  }

  upgrade(root: Node): void {
    withCustomElementReactions(() => upgradeCustomElementsInSubtree(root, this));
  }

  _setDocument(document: Document): void {
    this.#document = document;
    for (const [name, definition] of this.#definitions) {
      document._native.defineCustomElement(name, definition.formAssociated);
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

  /** Whether a definition extends a built-in element (an `is` value can name it). */
  _hasCustomizedBuiltIns(): boolean {
    return this.#customizedBuiltIns > 0;
  }

  _version(): number {
    return this.#version;
  }
}

const reservedCustomElementNames = new Set([
  "annotation-xml",
  "color-profile",
  "font-face",
  "font-face-src",
  "font-face-uri",
  "font-face-format",
  "font-face-name",
  "missing-glyph"
]);

/**
 * A valid custom element name: a valid element local name that starts with a
 * lowercase ASCII letter, contains a hyphen and no uppercase ASCII letter, and
 * is not reserved (whatwg/html#7991). After an ASCII letter, a local name may
 * contain anything but NUL, ASCII whitespace, "/" and ">".
 */
export function isValidCustomElementName(name: string): boolean {
  return (
    /^[a-z][^\0\t\n\f\r />A-Z]*$/.test(name) &&
    name.includes("-") &&
    !reservedCustomElementNames.has(name)
  );
}

function validateCustomElementName(name: string): string {
  const normalizedName = String(name);
  if (!isValidCustomElementName(normalizedName)) {
    throw new DOMException(
      `"${normalizedName}" is not a valid custom element name.`,
      "SyntaxError"
    );
  }
  return normalizedName;
}
