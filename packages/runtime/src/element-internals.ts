import { beginPrototypeSetup } from "./prototype-setup.js";
import { getAttributeOf } from "./attribute-access.js";
import { HTML_NAMESPACE } from "./dom/node-helpers.js";
import { isShadowIncludingInclusiveAncestor } from "./dom-utils.js";
import {
  ariaElementReferencePropertyNames,
  cachedFrozenElements,
  elementReferencesFromValue,
  explicitElementReferences,
  isSingleElementReference,
  sharesShadowIncludingRoot,
  type ExplicitElementReferences
} from "./aria-element-references.js";
import { File } from "./platform/file.js";
import { customElementDefinitionFor, usesScopedRegistry } from "./custom-element-lifecycle.js";
import { DOMException } from "./errors.js";
import { ValidityState, type ValidityStateFlags } from "./layout/geometry.js";
import type { NativeNodeList } from "./collections.js";
import { HTMLElement, ShadowRoot, type Element, type Node } from "./index.js";
import { getHTMLElementState, htmlElementState } from "./html-state.js";
import { sharedHTMLElementMember } from "./shared-html-element-members.js";

type FormDataLike = {
  entries(): IterableIterator<[string, FormDataEntryValue]>;
};

type FormDataEntryValue = File | string;

interface ElementInternalsState {
  aria: Record<string, string | null>;
  elementReferences: Record<string, ExplicitElementReferences | null>;
  formValue: FormDataEntryValue | FormDataLike | null;
  readonly states: CustomStateSet;
  validationAnchor: HTMLElement | null;
  validationMessage: string;
  // One live object per element: ElementInternals.validity is [SameObject].
  readonly validity: ValidityState;
  validityFlags: ValidityStateFlags;
}

const elementInternalsState = new WeakMap<HTMLElement, ElementInternalsState>();
export const ariaPropertyNames = [
  "ariaAtomic",
  "ariaAutoComplete",
  "ariaBrailleLabel",
  "ariaBrailleRoleDescription",
  "ariaBusy",
  "ariaChecked",
  "ariaColCount",
  "ariaColIndex",
  "ariaColIndexText",
  "ariaColSpan",
  "ariaCurrent",
  "ariaDescription",
  "ariaDisabled",
  "ariaExpanded",
  "ariaHasPopup",
  "ariaHidden",
  "ariaInvalid",
  "ariaKeyShortcuts",
  "ariaLabel",
  "ariaLevel",
  "ariaLive",
  "ariaModal",
  "ariaMultiLine",
  "ariaMultiSelectable",
  "ariaOrientation",
  "ariaPlaceholder",
  "ariaPosInSet",
  "ariaPressed",
  "ariaReadOnly",
  "ariaRelevant",
  "ariaRequired",
  "ariaRoleDescription",
  "ariaRowCount",
  "ariaRowIndex",
  "ariaRowIndexText",
  "ariaRowSpan",
  "ariaSelected",
  "ariaSetSize",
  "ariaSort",
  "ariaValueMax",
  "ariaValueMin",
  "ariaValueNow",
  "ariaValueText",
  "role"
] as const;

export class CustomStateSet extends Set<string> {
  readonly #element: HTMLElement | undefined;

  constructor(element?: HTMLElement) {
    super();
    this.#element = element;
  }

  // Chromium accepts any string as a custom state; :state() matches it.
  override add(value: string): this {
    const state = String(value);
    // Adding a state it has changes nothing native-core or style sees.
    if (!super.has(state)) {
      super.add(state);
      this.#mirror();
    }
    return this;
  }

  override delete(value: string): boolean {
    const deleted = super.delete(String(value));
    if (deleted) {
      this.#mirror();
    }
    return deleted;
  }

  override clear(): void {
    const had = this.size > 0;
    super.clear();
    if (had) {
      this.#mirror();
    }
  }

  override has(value: string): boolean {
    return super.has(String(value));
  }

  // The states :state() matches, mirrored into the native store.
  #mirror(): void {
    const element = this.#element;
    const document = element?.ownerDocument;
    if (!element || !document) {
      return;
    }
    document._native.setCustomStates(element._nativeId, [...this]);
    document._bumpMutationVersion(true, false);
  }
}

export class ElementInternals {
  readonly #target: HTMLElement;

  constructor(target: HTMLElement) {
    this.#target = target;
  }

  /** The element these internals belong to. */
  get _targetElement(): HTMLElement {
    return this.#target;
  }

  // A form-associated custom element has a form owner, labels and validity
  // but exposes none of them, so internals use the shared implementations.
  get form(): HTMLElement | null {
    this.#assertFormAssociated("read the 'form' property from");
    return sharedHTMLElementMember(this.#target, "form");
  }

  get labels(): NativeNodeList<HTMLElement> | undefined {
    this.#assertFormAssociated("read the 'labels' property from");
    return sharedHTMLElementMember(this.#target, "labels") ?? undefined;
  }

  get shadowRoot(): ShadowRoot | null {
    return this.#target._shadowRootForInternals();
  }

  get states(): CustomStateSet {
    return internalsStateFor(this.#target).states;
  }

  get validity(): ValidityState {
    this.#assertFormAssociated("read the 'validity' property from");
    return internalsStateFor(this.#target).validity;
  }

  get validationMessage(): string {
    this.#assertFormAssociated("read the 'validationMessage' property from");
    return internalsStateFor(this.#target).validationMessage;
  }

  get willValidate(): boolean {
    this.#assertFormAssociated("read the 'willValidate' property from");
    return sharedHTMLElementMember(this.#target, "willValidate") ?? true;
  }

  checkValidity(): boolean {
    this.#assertFormAssociated("execute 'checkValidity' on");
    return sharedHTMLElementMember(this.#target, "checkValidity")();
  }

  reportValidity(): boolean {
    this.#assertFormAssociated("execute 'reportValidity' on");
    return sharedHTMLElementMember(this.#target, "reportValidity")();
  }

  setFormValue(value: FormDataEntryValue | FormDataLike | null): void {
    this.#assertFormAssociated("execute 'setFormValue' on");
    internalsStateFor(this.#target).formValue = normalizeFormValue(value);
  }

  // Chromium throws NotSupportedError from every form-associated member when
  // the target's definition isn't formAssociated (after argument conversion).
  #assertFormAssociated(operation: string): void {
    if (!isFormAssociatedCustomElement(this.#target)) {
      throw new DOMException(
        `Failed to ${operation} 'ElementInternals': The target element is not a form-associated custom element.`,
        "NotSupportedError"
      );
    }
  }

  setValidity(
    flags?: ValidityStateFlags | null,
    message?: string,
    anchor?: HTMLElement | null
  ): void {
    // WebIDL converts the arguments first: ValidityStateFlags is a dictionary,
    // so only its members are read (in lexicographic order) and other members
    // are ignored; anchor must be an HTMLElement.
    const normalizedFlags = convertValidityStateFlags(flags);
    // Chromium normalizes CR and CRLF to LF (WPT
    // ElementInternals-setValidity-normalize-newlines.html).
    const normalizedMessage = message === undefined ? "" : String(message).replace(/\r\n?/g, "\n");
    // Elements in other namespaces are HTMLUnknownElement here (not plain
    // Element as in browsers), so check the namespace too.
    if (
      anchor != null &&
      (!(anchor instanceof HTMLElement) || anchor.namespaceURI !== HTML_NAMESPACE)
    ) {
      throw new TypeError(
        "Failed to execute 'setValidity' on 'ElementInternals': parameter 3 is not of type 'HTMLElement'."
      );
    }
    this.#assertFormAssociated("execute 'setValidity' on");
    const hasInvalidFlag = Object.values(normalizedFlags).some(Boolean);
    if (hasInvalidFlag && normalizedMessage === "") {
      throw new TypeError(
        "Failed to execute 'setValidity' on 'ElementInternals': The second argument should not be empty if one or more flags in the first argument are true."
      );
    }
    // Chromium checks the anchor before changing any state, and accepts the
    // target element itself.
    if (anchor != null && !isShadowIncludingInclusiveAncestor(this.#target, anchor)) {
      throw new DOMException(
        "Failed to execute 'setValidity' on 'ElementInternals': The Element argument should be a shadow-including descendant of the target element.",
        "NotFoundError"
      );
    }
    const state = internalsStateFor(this.#target);
    state.validityFlags = normalizedFlags;
    state.validationMessage = hasInvalidFlag ? normalizedMessage : "";
    state.validationAnchor = anchor ?? null;
    // Mirrored into native-core for :valid and :invalid, on the target and on its
    // form and fieldset ancestors.
    if ((htmlElementState.get(this.#target)?.customElementInvalid ?? false) !== hasInvalidFlag) {
      getHTMLElementState(this.#target).customElementInvalid = hasInvalidFlag;
    }
  }

  _state(): ElementInternalsState {
    return internalsStateFor(this.#target);
  }
}

const validityStateFlagNames = [
  "badInput",
  "customError",
  "patternMismatch",
  "rangeOverflow",
  "rangeUnderflow",
  "stepMismatch",
  "tooLong",
  "tooShort",
  "typeMismatch",
  "valueMissing"
] as const;

function convertValidityStateFlags(flags: unknown): NonNullable<ValidityStateFlags> {
  const result: NonNullable<ValidityStateFlags> = {};
  if (flags == null) {
    return result;
  }
  if (typeof flags !== "object" && typeof flags !== "function") {
    throw new TypeError(
      "Failed to execute 'setValidity' on 'ElementInternals': The provided value is not of type 'ValidityStateFlags'."
    );
  }
  const dictionary = flags as Record<string, unknown>;
  for (const name of validityStateFlagNames) {
    const value = dictionary[name];
    if (value !== undefined) {
      result[name] = Boolean(value);
    }
  }
  return result;
}

export function attachElementInternals(element: HTMLElement): ElementInternals {
  if (!element.localName.includes("-")) {
    throw new DOMException(
      "Failed to execute 'attachInternals' on 'HTMLElement': Unable to attach ElementInternals to a non-custom element.",
      "NotSupportedError"
    );
  }
  if (
    !usesScopedRegistry(element) &&
    customElementDefinitionFor(element)?.disabledFeatures.includes("internals")
  ) {
    throw new DOMException(
      "Failed to execute 'attachInternals' on 'HTMLElement': ElementInternals is disabled by disabledFeature static field.",
      "NotSupportedError"
    );
  }
  const existing = elementInternalsState.get(element);
  if (existing) {
    throw new DOMException(
      "Failed to execute 'attachInternals' on 'HTMLElement': ElementInternals has already been attached.",
      "NotSupportedError"
    );
  }
  const internals = new ElementInternals(element);
  const state: ElementInternalsState = {
    aria: Object.create(null) as Record<string, string | null>,
    elementReferences: Object.create(null) as Record<string, ExplicitElementReferences | null>,
    formValue: null,
    states: new CustomStateSet(element),
    validationAnchor: null,
    validationMessage: "",
    validity: new ValidityState(() => state.validityFlags),
    validityFlags: {}
  };
  elementInternalsState.set(element, state);
  return internals;
}

export function customElementFormDataEntries(
  element: HTMLElement
): Array<[string, FormDataEntryValue]> {
  const name = getAttributeOf(element, "name");
  if (!isFormAssociatedCustomElement(element) || !name) {
    return [];
  }
  const value = elementInternalsState.get(element)?.formValue;
  if (value == null) {
    return [];
  }
  if (typeof value === "string" || value instanceof File) {
    return [[name, value]];
  }
  return [...value.entries()];
}

export function customElementValidity(element: HTMLElement): ValidityState | null {
  return elementInternalsState.get(element)?.validity ?? null;
}

/** The element setValidity() named as its validation anchor, if any. */
export function customElementValidationAnchor(element: HTMLElement): HTMLElement | null {
  return elementInternalsState.get(element)?.validationAnchor ?? null;
}

export function customElementValidationMessage(element: HTMLElement): string | null {
  return elementInternalsState.get(element)?.validationMessage ?? null;
}

export function isFormAssociatedCustomElement(element: HTMLElement): boolean {
  return (
    element.localName.includes("-") &&
    (element.constructor as { formAssociated?: boolean }).formAssociated === true
  );
}

function internalsStateFor(element: HTMLElement): ElementInternalsState {
  const state = elementInternalsState.get(element);
  if (!state) {
    throw new DOMException(
      "Failed to use ElementInternals: attachInternals() must be called first.",
      "InvalidStateError"
    );
  }
  return state;
}

function normalizeFormValue(
  value: FormDataEntryValue | FormDataLike | null
): FormDataEntryValue | FormDataLike | null {
  if (value === null) {
    return null;
  }
  if (value instanceof File) {
    return value;
  }
  if (typeof value === "object" && typeof value.entries === "function") {
    return value;
  }
  return String(value);
}

function installElementInternalsReflectionProperties(): void {
  beginPrototypeSetup(ElementInternals.prototype);
  for (const property of ariaPropertyNames) {
    Object.defineProperty(ElementInternals.prototype, property, {
      configurable: true,
      enumerable: true,
      get(this: ElementInternals): string | null {
        return this._state().aria[property] ?? null;
      },
      set(this: ElementInternals, value: unknown) {
        this._state().aria[property] = value === null ? null : String(value);
      }
    });
  }
  for (const property of ariaElementReferencePropertyNames) {
    const single = isSingleElementReference(property);
    Object.defineProperty(ElementInternals.prototype, property, {
      configurable: true,
      enumerable: true,
      get(this: ElementInternals): Element | readonly Element[] | null {
        const references = this._state().elementReferences[property];
        const elements = references
          ? explicitElementReferences(this._targetElement, references, sharesShadowIncludingRoot)
          : null;
        if (single) {
          return elements?.[0] ?? null;
        }
        return cachedFrozenElements(this, property, elements);
      },
      set(this: ElementInternals, value: unknown) {
        const elements = elementReferencesFromValue(value, property);
        this._state().elementReferences[property] =
          elements?.map((element) => new WeakRef(element)) ?? null;
      }
    });
  }
}

installElementInternalsReflectionProperties();
