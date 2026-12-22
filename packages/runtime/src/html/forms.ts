// Form elements: form, fieldset, legend, label, input, button, select and its options,
// datalist, textarea, output, meter and progress.
import { getAttributeOf, hasAttributeOf, setAttributeOf } from "../attribute-access.js";
import { Node, nodeTextContent, removeNode } from "../dom/node.js";
import { DOMTokenList } from "../attributes.js";
import { cachedCollection, HTMLCollection } from "../collections.js";
import {
  appendNewOptions,
  canonicalInputType,
  formActionUrl,
  optionText,
  outputDefaultValueOverrides,
  setOptionAtIndex
} from "./form-controls.js";
import { Document } from "../dom/document.js";
import { defineHTMLElementForwarders, HTMLElement } from "./html-element.js";
import { DocumentFragment } from "../dom/document-fragment.js";
import {
  parseHTMLInteger,
  positiveWithFallbackAttributeValue,
  reflectedKeyword,
  reflectedPositiveWithFallback,
  unsignedLongAttributeValue
} from "../idl-reflection.js";
import { formEnctypeKeyword, formMethodKeyword } from "../forms.js";
import { resolveElementUrl } from "../dom-utils.js";
import { DOMException } from "../errors.js";
import { defineEventHandlerAttributes } from "../events/event.js";
import { VALID_INPUT_TYPES } from "../html-constants.js";
import { installIndexedCollectionAccessors, toggleBooleanAttribute } from "../html-helpers.js";
import { textareaChildrenChanges, textareasChildrenChanged } from "../html-interaction.js";
import { getHTMLElementState } from "../html-state.js";
import { hasMutationObservers } from "../mutation.js";
import { installNumericElementAccessors } from "../numeric-elements.js";
import { flushPendingElementInit } from "../pending-element-init.js";
import { FileList } from "../platform/platform.js";
import { layoutBoxOf } from "../layout/layout.js";
import {
  ensureImageRequest,
  inputImageSourceChanged,
  naturalImageHeight,
  naturalImageWidth,
  type ImageRequest
} from "./image-loading.js";
import { optionElementsFor, ownerSelectOf, selectSize } from "../select-options.js";
import { NODE_DOCUMENT, NODE_ID } from "../internal-symbols.js";

const BUTTON_TYPES = ["submit", "reset", "button"] as const;

export class HTMLButtonElement extends HTMLElement {
  #typeCacheVersion = -1;
  #typeCacheDocumentSerial = -1;
  #typeCache = "submit";

  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get type(): string {
    // Versions count per document: an adopted button checks which document it read.
    const document = this[NODE_DOCUMENT];
    const mutationVersion = document._mutationVersion();
    if (
      this.#typeCacheVersion === mutationVersion &&
      this.#typeCacheDocumentSerial === document._serial
    ) {
      return this.#typeCache;
    }
    // An enumerated attribute, ASCII case-insensitive; Chromium 158 has no menu state.
    this.#typeCache = reflectedKeyword(getAttributeOf(this, "type"), BUTTON_TYPES, "submit");
    this.#typeCacheVersion = mutationVersion;
    this.#typeCacheDocumentSerial = document._serial;
    return this.#typeCache;
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get value(): string {
    return getAttributeOf(this, "value") ?? "";
  }

  set value(value: string) {
    setAttributeOf(this, "value", String(value));
  }
}

defineHTMLElementForwarders(HTMLButtonElement.prototype, [
  "checkValidity",
  "command",
  "commandForElement",
  "form",
  "formAction",
  "formEnctype",
  "formMethod",
  "formNoValidate",
  "formTarget",
  "labels",
  "name",
  "popoverTargetAction",
  "popoverTargetElement",
  "reportValidity",
  "setCustomValidity",
  "tabIndex",
  "validationMessage",
  "validity",
  "willValidate"
]);

export class HTMLDataListElement extends HTMLElement {
  get options(): HTMLCollection<HTMLOptionElement> {
    flushPendingElementInit(this);
    // Live and the same object on every read.
    return cachedCollection(
      this,
      "options",
      () =>
        new HTMLCollection<HTMLOptionElement>(
          this[NODE_DOCUMENT],
          () => this[NODE_DOCUMENT]._native.optionElementIds(this[NODE_ID]),
          undefined,
          { treeOnly: true, owner: this }
        )
    );
  }
}

export class HTMLFieldSetElement extends HTMLElement {
  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get elements(): HTMLCollection<HTMLElement> {
    flushPendingElementInit(this);
    // Live and the same object on every read.
    return cachedCollection(
      this,
      "elements",
      () =>
        new HTMLCollection<HTMLElement>(
          this[NODE_DOCUMENT],
          () =>
            this[NODE_DOCUMENT]._querySelectorAll(
              this[NODE_ID],
              "button,fieldset,input,object,output,select,textarea"
            ),
          undefined,
          { treeOnly: true, owner: this }
        )
    );
  }

  get type(): string {
    return "fieldset";
  }
}

defineHTMLElementForwarders(HTMLFieldSetElement.prototype, [
  "checkValidity",
  "form",
  "name",
  "reportValidity",
  "setCustomValidity",
  "validationMessage",
  "validity",
  "willValidate"
]);

export class HTMLFormElement extends HTMLElement {
  /** Installed with the indexed accessors below. */
  declare [Symbol.iterator]: () => ArrayIterator<HTMLElement>;

  get acceptCharset(): string {
    return getAttributeOf(this, "accept-charset") ?? "";
  }

  set acceptCharset(value: string) {
    setAttributeOf(this, "accept-charset", String(value));
  }

  get action(): string {
    return formActionUrl(this, getAttributeOf(this, "action"));
  }

  set action(value: string) {
    setAttributeOf(this, "action", String(value));
  }

  get autocomplete(): string {
    return reflectedKeyword(getAttributeOf(this, "autocomplete"), ["on", "off"], "on");
  }

  set autocomplete(value: string) {
    setAttributeOf(this, "autocomplete", String(value));
  }

  /** The HTML Standard's alias of enctype. */
  get encoding(): string {
    return this.enctype;
  }

  set encoding(value: string) {
    setAttributeOf(this, "enctype", String(value));
  }

  get enctype(): string {
    return formEnctypeKeyword(getAttributeOf(this, "enctype"), "application/x-www-form-urlencoded");
  }

  set enctype(value: string) {
    setAttributeOf(this, "enctype", String(value));
  }

  get length(): number {
    return this.elements?.length ?? 0;
  }

  get method(): string {
    return formMethodKeyword(getAttributeOf(this, "method"), "get");
  }

  set method(value: string) {
    setAttributeOf(this, "method", String(value));
  }

  get noValidate(): boolean {
    return hasAttributeOf(this, "novalidate");
  }

  set noValidate(value: boolean) {
    toggleBooleanAttribute(this, "novalidate", value);
  }

  get target(): string {
    return getAttributeOf(this, "target") ?? "";
  }

  set target(value: string) {
    setAttributeOf(this, "target", String(value));
  }
}

defineHTMLElementForwarders(HTMLFormElement.prototype, [
  "checkValidity",
  "elements",
  "name",
  "reportValidity",
  "requestSubmit",
  "reset",
  "submit"
]);

defineEventHandlerAttributes(HTMLFormElement.prototype, ["formdata", "reset", "submit"]);

export class HTMLLabelElement extends HTMLElement {}

defineHTMLElementForwarders(HTMLLabelElement.prototype, ["control", "form", "htmlFor"]);

export class HTMLLegendElement extends HTMLElement {
  get form(): HTMLElement | null {
    const fieldset = this.parentElement;
    if (!(fieldset instanceof HTMLElement) || fieldset.localName !== "fieldset") {
      return null;
    }
    return fieldset.form;
  }
}

export class HTMLMeterElement extends HTMLElement {}

defineHTMLElementForwarders(HTMLMeterElement.prototype, ["labels"]);

export class HTMLProgressElement extends HTMLElement {}

defineHTMLElementForwarders(HTMLProgressElement.prototype, ["labels"]);

installNumericElementAccessors(HTMLMeterElement, HTMLProgressElement);

export class HTMLInputElement extends HTMLElement {
  // The type attribute's state, read again when the document's mutation version moves:
  // value, checked and the selection APIs read it several times per call. Versions count per
  // document, so the cache names the document too (an adopted input keeps its wrapper), by
  // its `_serial`: holding the document kept it alive after the input was adopted out of it.
  #typeCacheVersion = -1;
  #typeCacheDocumentSerial = -1;
  #typeCache = "text";

  get accept(): string {
    return getAttributeOf(this, "accept") ?? "";
  }

  set accept(value: string) {
    setAttributeOf(this, "accept", String(value));
  }

  get alt(): string {
    return getAttributeOf(this, "alt") ?? "";
  }

  set alt(value: string) {
    setAttributeOf(this, "alt", String(value));
  }

  /** The selected files of a file input; null for other types, as in Chromium. */
  get files(): FileList | null {
    if (this.type.toLowerCase() !== "file") {
      return null;
    }
    const state = getHTMLElementState(this);
    state.files ??= new FileList();
    return state.files;
  }

  /** Replaces a file input's selection with `files` itself; null and other types are ignored. */
  set files(files: FileList | null) {
    // A nullable attribute: undefined converts to null.
    if (files === null || files === undefined) {
      return;
    }
    if (!(files instanceof FileList)) {
      throw new TypeError(
        "Failed to set the 'files' property on 'HTMLInputElement': The provided value is not of type 'FileList'."
      );
    }
    if (this.type.toLowerCase() === "file") {
      getHTMLElementState(this).files = files;
    }
  }

  get list(): HTMLElement | null {
    const id = getAttributeOf(this, "list");
    if (!id) {
      return null;
    }
    const root = this.getRootNode();
    const candidate =
      root instanceof Document || root instanceof DocumentFragment
        ? root.getElementById(id)
        : this.ownerDocument?.getElementById(id);
    return candidate instanceof HTMLElement && candidate.localName === "datalist"
      ? candidate
      : null;
  }

  get type(): string {
    const document = this[NODE_DOCUMENT];
    const mutationVersion = document._mutationVersion();
    if (
      this.#typeCacheVersion === mutationVersion &&
      this.#typeCacheDocumentSerial === document._serial
    ) {
      return this.#typeCache;
    }
    const type = (getAttributeOf(this, "type") ?? "text").toLowerCase();
    this.#typeCache = VALID_INPUT_TYPES.has(type) ? type : "text";
    this.#typeCacheVersion = mutationVersion;
    this.#typeCacheDocumentSerial = document._serial;
    return this.#typeCache;
  }

  set type(value: string) {
    setAttributeOf(this, "type", String(value));
  }

  get allowdirs(): string {
    return getAttributeOf(this, "allowdirs") ?? "";
  }

  set allowdirs(value: string) {
    setAttributeOf(this, "allowdirs", String(value));
  }

  get height(): number {
    return imageInputSize(this, "height");
  }

  set height(value: number) {
    setAttributeOf(this, "height", unsignedLongAttributeValue(value, 0));
  }

  get pattern(): string {
    return getAttributeOf(this, "pattern") ?? "";
  }

  set pattern(value: string) {
    setAttributeOf(this, "pattern", String(value));
  }

  get size(): number {
    return reflectedPositiveWithFallback(getAttributeOf(this, "size"), 20);
  }

  // Chromium throws for a value that converts to 0, as for an attribute limited to only
  // positive numbers; textarea cols and rows, also "with fallback", set the default instead.
  set size(value: number) {
    if (Number(value) >>> 0 === 0) {
      throw new DOMException(
        "Failed to set the 'size' property on 'HTMLInputElement': The value provided is 0, which is an invalid size.",
        "IndexSizeError"
      );
    }
    setAttributeOf(this, "size", positiveWithFallbackAttributeValue(value, 20));
  }

  get src(): string {
    return resolveElementUrl(this, getAttributeOf(this, "src"));
  }

  set src(value: string) {
    setAttributeOf(this, "src", String(value));
  }

  get step(): string {
    return getAttributeOf(this, "step") ?? "";
  }

  set step(value: string) {
    setAttributeOf(this, "step", String(value));
  }

  get width(): number {
    return imageInputSize(this, "width");
  }

  set width(value: number) {
    setAttributeOf(this, "width", unsignedLongAttributeValue(value, 0));
  }

  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get required(): boolean {
    return hasAttributeOf(this, "required");
  }

  set required(value: boolean) {
    toggleBooleanAttribute(this, "required", value);
  }

  // Runs when src or type changes (dom/node-helpers.ts): an image input loads its src.
  _imageSourceChanged(name: string): void {
    if (name === "src" || name === "type") {
      inputImageSourceChanged(this, name, canonicalInputType(this) === "image");
    }
  }
}

// An image input's request, made when it first loads (html/image-loading.ts).
(HTMLInputElement.prototype as unknown as { _imageRequest: ImageRequest | null })._imageRequest =
  null;

/**
 * An input's width or height, as Chromium returns them: 0 unless its type is image. An image
 * input with a box returns its content size in whole CSS px; without one (layout off, not
 * rendered or disconnected) its valid non-negative attribute, else its image's natural size.
 */
function imageInputSize(input: HTMLInputElement, dimension: "width" | "height"): number {
  if (canonicalInputType(input) !== "image") {
    return 0;
  }
  // A cloned or imported image input has no request yet: reading its size starts it, as
  // reading an img's does, also when its box answers the read.
  ensureImageRequest(input);
  const box = layoutBoxOf(input);
  if (box) {
    const content =
      dimension === "width"
        ? box.width - box.borderLeft - box.borderRight - box.paddingLeft - box.paddingRight
        : box.height - box.borderTop - box.borderBottom - box.paddingTop - box.paddingBottom;
    // ContentWidth().ToInt() in zoomed px, then AdjustForAbsoluteZoom::AdjustInt.
    const size = Math.trunc(content + 1e-3);
    return box.zoom === 1 ? size : Math.trunc((box.zoom > 1 ? size + 1 : size) / box.zoom);
  }
  const value = getAttributeOf(input, dimension);
  const attribute = value === null ? null : parseHTMLInteger(value);
  if (attribute !== null && attribute >= 0) {
    return attribute;
  }
  return dimension === "width" ? naturalImageWidth(input) : naturalImageHeight(input);
}

defineHTMLElementForwarders(HTMLInputElement.prototype, [
  "autocomplete",
  "autofocus",
  "checkValidity",
  "checked",
  "defaultChecked",
  "defaultValue",
  "form",
  "formAction",
  "formEnctype",
  "formMethod",
  "formNoValidate",
  "formTarget",
  "indeterminate",
  "inputMode",
  "labels",
  "max",
  "maxLength",
  "min",
  "minLength",
  "multiple",
  "name",
  "placeholder",
  "popoverTargetAction",
  "popoverTargetElement",
  "readOnly",
  "reportValidity",
  "select",
  "selectionDirection",
  "selectionEnd",
  "selectionStart",
  "setCustomValidity",
  "setRangeText",
  "setSelectionRange",
  "stepDown",
  "stepUp",
  "tabIndex",
  "validationMessage",
  "validity",
  "value",
  "valueAsDate",
  "valueAsNumber",
  "willValidate"
]);

defineEventHandlerAttributes(HTMLInputElement.prototype, ["input", "invalid", "selectionchange"]);

export class HTMLOptGroupElement extends HTMLElement {
  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get label(): string {
    return getAttributeOf(this, "label") ?? "";
  }

  set label(value: string) {
    setAttributeOf(this, "label", String(value));
  }
}

export class HTMLOptionElement extends HTMLElement {
  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get label(): string {
    return getAttributeOf(this, "label") ?? optionText(this);
  }

  set label(value: string) {
    setAttributeOf(this, "label", String(value));
  }

  get index(): number {
    const select = ownerSelectOf(this);
    if (!select) {
      return 0;
    }
    return optionElementsFor(select).indexOf(this);
  }
}

defineHTMLElementForwarders(HTMLOptionElement.prototype, ["form", "selected", "text", "value"]);

export class HTMLOutputElement extends HTMLElement {
  get type(): string {
    return "output";
  }

  // The HTML Standard's default value override: null until script sets the
  // value, when the text the output had becomes its default value.
  get defaultValue(): string {
    return outputDefaultValueOverrides.get(this) ?? this.textContent;
  }

  set defaultValue(value: string) {
    if (outputDefaultValueOverrides.has(this)) {
      outputDefaultValueOverrides.set(this, String(value));
    } else {
      this.textContent = String(value);
    }
  }

  get value(): string {
    return this.textContent;
  }

  set value(value: string) {
    if (!outputDefaultValueOverrides.has(this)) {
      outputDefaultValueOverrides.set(this, this.textContent);
    }
    this.textContent = String(value);
  }
}

// output.htmlFor is a DOMTokenList over `for`; label's and script's are strings.
const outputHtmlForLists = new WeakMap<HTMLOutputElement, DOMTokenList>();
Object.defineProperty(HTMLOutputElement.prototype, "htmlFor", {
  configurable: true,
  enumerable: true,
  get(this: HTMLOutputElement): DOMTokenList {
    let list = outputHtmlForLists.get(this);
    if (!list) {
      list = new DOMTokenList(this, "for");
      outputHtmlForLists.set(this, list);
    }
    return list;
  },
  set(this: HTMLOutputElement, value: unknown) {
    setAttributeOf(this, "for", String(value));
  }
});

defineHTMLElementForwarders(HTMLOutputElement.prototype, [
  "checkValidity",
  "form",
  "labels",
  "name",
  "reportValidity",
  "setCustomValidity",
  "validationMessage",
  "validity",
  "willValidate"
]);

export class HTMLSelectElement extends HTMLElement {
  /** Installed with the indexed accessors below. */
  declare [Symbol.iterator]: () => ArrayIterator<HTMLOptionElement>;

  get type(): string {
    return hasAttributeOf(this, "multiple") ? "select-multiple" : "select-one";
  }

  /** The HTML Standard's HTMLOptionsCollection add(), which select.add() shares. */
  add(element: HTMLElement, before?: HTMLElement | number | null): void {
    if (!(element instanceof Node)) {
      throw new TypeError(
        "Failed to execute 'add' on 'HTMLSelectElement': The provided value is not of type '(HTMLOptGroupElement or HTMLOptionElement)'."
      );
    }
    if (element.contains(this)) {
      throw new DOMException(
        "Failed to execute 'add' on 'HTMLSelectElement': The new child element contains the parent.",
        "HierarchyRequestError"
      );
    }
    if (before instanceof Node && !this.contains(before)) {
      throw new DOMException(
        "Failed to execute 'add' on 'HTMLSelectElement': The node before which the new node is to be inserted is not a child of this node.",
        "NotFoundError"
      );
    }
    if (element === before) {
      return;
    }
    const reference =
      before instanceof Node
        ? before
        : before === undefined || before === null
          ? null
          : (this.options?.item(Number(before)) ?? null);
    const parent = reference?.parentNode ?? this;
    parent._insertBefore(element, reference);
  }

  namedItem(name: string): HTMLElement | null {
    return (this.options?.namedItem(String(name)) as HTMLElement | null | undefined) ?? null;
  }

  item(index: number): HTMLElement | null {
    return this.options?.item(index) ?? null;
  }

  get length(): number {
    return this.options?.length ?? 0;
  }

  set length(value: number) {
    // An unsigned long; like Chromium, growing past 100,000 options is ignored.
    const nextLength = Number(value) >>> 0;
    const options = optionElementsFor(this);
    if (nextLength > 100_000 && nextLength > options.length) {
      return;
    }
    for (let index = options.length - 1; index >= nextLength; index--) {
      removeNode(options[index]);
    }
    if (options.length < nextLength) {
      appendNewOptions(this, nextLength - options.length);
    }
  }

  remove(index?: number): void {
    if (index === undefined) {
      removeNode(this);
      return;
    }
    removeNode(this.options?.item(index));
  }

  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get required(): boolean {
    return hasAttributeOf(this, "required");
  }

  set required(value: boolean) {
    toggleBooleanAttribute(this, "required", value);
  }

  get size(): number {
    return selectSize(this);
  }

  // An unsigned long's setter: values past a long's range set the default, 0.
  set size(value: number) {
    setAttributeOf(this, "size", unsignedLongAttributeValue(value, 0));
  }
}

defineHTMLElementForwarders(HTMLSelectElement.prototype, [
  "autocomplete",
  "autofocus",
  "checkValidity",
  "form",
  "labels",
  "multiple",
  "name",
  "options",
  "reportValidity",
  "selectedIndex",
  "selectedOptions",
  "setCustomValidity",
  "tabIndex",
  "validationMessage",
  "validity",
  "value",
  "willValidate"
]);

defineEventHandlerAttributes(HTMLSelectElement.prototype, ["change", "input"]);

export class HTMLTextAreaElement extends HTMLElement {
  get type(): string {
    return "textarea";
  }

  get cols(): number {
    return reflectedPositiveWithFallback(getAttributeOf(this, "cols"), 20);
  }

  set cols(value: number) {
    setAttributeOf(this, "cols", positiveWithFallbackAttributeValue(value, 20));
  }

  get disabled(): boolean {
    return hasAttributeOf(this, "disabled");
  }

  set disabled(value: boolean) {
    toggleBooleanAttribute(this, "disabled", value);
  }

  get required(): boolean {
    return hasAttributeOf(this, "required");
  }

  set required(value: boolean) {
    toggleBooleanAttribute(this, "required", value);
  }

  get rows(): number {
    return reflectedPositiveWithFallback(getAttributeOf(this, "rows"), 2);
  }

  set rows(value: number) {
    setAttributeOf(this, "rows", positiveWithFallbackAttributeValue(value, 2));
  }

  get textContent(): string {
    return nodeTextContent.get!.call(this) as string;
  }

  set textContent(value: string) {
    // A nullable DOMString: null and undefined both mean the empty string.
    const text = value == null ? "" : String(value);
    // A dirty value or a selection never set doesn't move, so skip reading the children
    // (React sets defaultValue on every update of a controlled textarea).
    const changes = this[NODE_DOCUMENT]._textareaSelectionSet
      ? textareaChildrenChanges(this, null, null, true)
      : null;
    if (changes === null) {
      nodeTextContent.set!.call(this, text);
      return;
    }
    // Chromium leaves a lone Text child that already holds the text in place when the
    // document has no mutation observers; otherwise every child is removed first.
    const first = this.firstChild;
    const unchanged =
      first !== null &&
      first === this.lastChild &&
      first.nodeType === Node.TEXT_NODE &&
      first.nodeValue === text &&
      !hasMutationObservers(this[NODE_DOCUMENT]);
    nodeTextContent.set!.call(this, text);
    if (!unchanged) {
      textareasChildrenChanged(changes);
    }
  }
}

defineHTMLElementForwarders(HTMLTextAreaElement.prototype, [
  "autocomplete",
  "autofocus",
  "checkValidity",
  "defaultValue",
  "form",
  "inputMode",
  "labels",
  "maxLength",
  "minLength",
  "name",
  "placeholder",
  "readOnly",
  "reportValidity",
  "select",
  "selectionDirection",
  "selectionEnd",
  "selectionStart",
  "setCustomValidity",
  "setRangeText",
  "setSelectionRange",
  "tabIndex",
  "validationMessage",
  "validity",
  "value",
  "willValidate"
]);

Object.defineProperty(HTMLTextAreaElement.prototype, "textLength", {
  configurable: true,
  enumerable: true,
  get(this: HTMLTextAreaElement): number {
    return this.value.length;
  }
});

defineEventHandlerAttributes(HTMLTextAreaElement.prototype, ["input", "selectionchange"]);

installIndexedCollectionAccessors(
  HTMLSelectElement.prototype,
  function selectOptions() {
    return this.options;
  },
  function setSelectOption(index, value) {
    setOptionAtIndex(this, index, value);
  }
);

installIndexedCollectionAccessors(HTMLFormElement.prototype, function formElements() {
  return this.elements;
});
