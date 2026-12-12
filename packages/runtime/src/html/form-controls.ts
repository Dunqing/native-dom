// Form control helpers: input types and value modes, validity and validation messages,
// select options.
import type { HTMLCollection, NativeNodeList } from "../collections.js";
import { DOMException } from "../errors.js";
import { getAttributeOf, hasAttributeOf, setAttributeOf } from "../attribute-access.js";
import { asciiLowercase } from "../element-names.js";
import { VALID_INPUT_TYPES } from "../html-constants.js";
import type { ValidityStateFlags } from "../layout/geometry.js";
import { getHTMLElementState } from "../html-state.js";
import { isTextSelectionInputType } from "../html-interaction.js";
import { optionElementsFor } from "../select-options.js";
import type { HTMLInputElement } from "../index.js";
import { NODE_DOCUMENT } from "../internal-symbols.js";
import { HTML_NAMESPACE, nativeCore, require, SVG_NAMESPACE } from "../dom/node-helpers.js";
import { removeNode } from "../dom/node.js";
import type { Element } from "../dom/element.js";
import type { CharacterData } from "../dom/character-data.js";
import { HTMLElement, Node } from "../index.js";

// The native core keeps one evaluator per thread. A file realm's runtime (realm mode in
// @native-dom/vitest) keeps the worker runtime's: holding the realm's function would keep that
// realm alive until the next one replaced it. The answer doesn't depend on the realm.
if (!(globalThis as Record<symbol, unknown>)[Symbol.for("native-dom.realm")]) {
  nativeCore.setPatternEvaluator?.(evaluatePattern);
}

const inputValueModeTypes = new Set([
  "text",
  "search",
  "tel",
  "url",
  "email",
  "password",
  "date",
  "month",
  "week",
  "time",
  "datetime-local",
  "number",
  "range",
  "color"
]);

/** The input's type state: its type attribute, ASCII-lowercased, or text. */
export function canonicalInputType(input: HTMLElement): string {
  const type = asciiLowercase(getAttributeOf(input, "type") ?? "");
  return VALID_INPUT_TYPES.has(type) ? type : "text";
}

function inputValueMode(type: string): "value" | "default" | "default/on" | "filename" {
  if (inputValueModeTypes.has(type)) {
    return "value";
  }
  if (type === "checkbox" || type === "radio") {
    return "default/on";
  }
  return type === "file" ? "filename" : "default";
}

/**
 * A clean (not dirty) input value that a type change sanitized, with the value attribute it
 * came from: it stands for the value until the attribute changes or the form resets.
 */
const cleanInputValues = new WeakMap<
  HTMLElement,
  { readonly value: string; readonly attribute: string | null }
>();

/** What a clean input value sanitizes: the type change's result, or the value attribute. */
export function cleanInputValueBase(input: HTMLElement): string {
  const attribute = getAttributeOf(input, "value");
  const stored = cleanInputValues.get(input);
  return stored !== undefined && stored.attribute === attribute ? stored.value : (attribute ?? "");
}

/** Forgets a clean value a type change kept, as a form reset does. */
export function forgetCleanInputValue(input: HTMLElement): void {
  cleanInputValues.delete(input);
}

/**
 * The HTML Standard's type attribute change steps: the value moves between
 * the value attribute and the element's value as the value mode changes,
 * the new type's value sanitization runs, and a type that newly supports
 * the selection APIs starts with the caret at the beginning.
 */
export function applyInputTypeChange(input: HTMLElement, previousType: string): void {
  const type = canonicalInputType(input);
  if (type === previousType) {
    return;
  }
  const state = getHTMLElementState(input);
  state.rawEdit = undefined;
  const previousMode = inputValueMode(previousType);
  const mode = inputValueMode(type);
  const wasSelectable = isTextSelectionInputType(previousType);
  if (previousMode === "value" && mode !== "value") {
    const value = state.value ?? getAttributeOf(input, "value") ?? "";
    state.value = undefined;
    if (mode !== "filename" && value !== "") {
      setAttributeOf(input, "value", value);
    }
  } else if (mode === "value") {
    // The value follows the value attribute unless it is dirty; either way the new type
    // sanitizes it. A clean value stays clean, so a later value attribute still sets it
    // (input.type = "range" then setAttribute("value", "15")), but keeps what sanitizing
    // made of it while the attribute is unchanged (text, number, text loses "abc"), as
    // Chromium's non-dirty value does.
    const dirty = previousMode === "value" && state.value !== undefined && state.value !== null;
    const raw = dirty
      ? (state.value as string)
      : previousMode === "value"
        ? cleanInputValueBase(input)
        : (getAttributeOf(input, "value") ?? "");
    cleanInputValues.delete(input);
    // Re-set the value in place, so an unchanged value keeps its selection.
    if (!dirty) {
      state.value = undefined;
    }
    input.value = raw;
    if (!dirty) {
      const sanitized = state.value ?? raw;
      state.value = undefined;
      const attribute = getAttributeOf(input, "value");
      if (sanitized !== (attribute ?? "")) {
        cleanInputValues.set(input, { value: sanitized, attribute });
      }
    }
  }
  if (mode === "filename") {
    state.value = undefined;
  }
  if (!wasSelectable && isTextSelectionInputType(type)) {
    state.selectionStart = 0;
    state.selectionEnd = 0;
    state.selectionDirection = "none";
    state.selectionValueLength = input.value.length;
  }
}

export const optionsCollections = new WeakMap<HTMLElement, HTMLCollection<HTMLElement>>();

/** HTMLOptionsCollection's indexed setter. */
export function setOptionAtIndex(select: HTMLElement, index: number, value: unknown): void {
  const options = optionElementsFor(select);
  if (value === null) {
    removeNode(options[index]);
    return;
  }
  if (!(value instanceof HTMLElement) || value.localName !== "option") {
    throw new TypeError(
      "Failed to set an indexed property on 'HTMLOptionsCollection': parameter 2 is not of type 'HTMLOptionElement'."
    );
  }
  if (index > options.length) {
    appendNewOptions(select, index - options.length);
  }
  if (index >= options.length) {
    select._appendChild(value);
    return;
  }
  const current = options[index]!;
  current.parentNode?._replaceChild(value, current);
}

/** Appends `count` new option elements to `select`, through one fragment. */
export function appendNewOptions(select: HTMLElement, count: number): void {
  const document = select[NODE_DOCUMENT];
  const fragment = document.createDocumentFragment();
  for (let created = 0; created < count; created++) {
    fragment._appendChild(document.createElement("option"));
  }
  select._appendChild(fragment);
}

export const selectedOptionsLists = new WeakMap<HTMLElement, HTMLCollection<HTMLElement>>();
export const labelsLists = new WeakMap<HTMLElement, NativeNodeList<HTMLElement>>();

/** The concatenated data of `node`'s Text children (child text content). */
export function childTextContent(node: Node): string {
  let text = "";
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
      text += (child as CharacterData).data;
    }
  }
  return text;
}

/**
 * An option's text: its descendant text, skipping HTML and SVG script
 * elements, with ASCII whitespace stripped and collapsed.
 */
export function optionText(option: Node): string {
  let text = "";
  const collect = (node: Node): void => {
    for (let child = node.firstChild; child !== null; child = child.nextSibling) {
      if (child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE) {
        text += (child as CharacterData).data;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const element = child as Element;
        if (
          element.localName === "script" &&
          (element.namespaceURI === HTML_NAMESPACE || element.namespaceURI === SVG_NAMESPACE)
        ) {
          continue;
        }
        collect(element);
      }
    }
  };
  collect(option);
  return text.replace(/[\t\n\f\r ]+/g, " ").replace(/^ | $/g, "");
}

/** Selection APIs throw on an input whose type has no text selection. */
export function throwSelectionNotSupported(element: HTMLElement, action: string): void {
  if (element.localName === "input") {
    throw new DOMException(
      `Failed to ${action} 'HTMLInputElement': The input element's type ('${element.type}') does not support selection.`,
      "InvalidStateError"
    );
  }
}

/**
 * The message Chromium (in English) shows for a control's first failing
 * constraint, in Chromium's order; empty when the control is valid.
 */
export function chromiumValidationMessage(
  element: HTMLElement,
  validity: ValidityStateFlags
): string {
  const type = element.localName === "input" ? canonicalInputType(element) : element.localName;
  const value = (element as HTMLInputElement).value ?? "";
  if (validity.badInput) {
    return type === "number" ? "Please enter a number." : "Please enter a valid value.";
  }
  if (validity.valueMissing) {
    switch (type) {
      case "checkbox":
        return "Please check this box if you want to proceed.";
      case "radio":
        return "Please select one of these options.";
      case "file":
        return "Please select a file.";
      case "select":
        return "Please select an item in the list.";
      default:
        return "Please fill out this field.";
    }
  }
  if (validity.typeMismatch) {
    return type === "url" ? "Please enter a URL." : emailTypeMismatchMessage(element, value);
  }
  if (validity.patternMismatch) {
    // Chromium shows the title in the bubble, not in validationMessage.
    return "Please match the requested format.";
  }
  const characters = (count: number): string => `${count} character${count === 1 ? "" : "s"}`;
  if (validity.tooLong) {
    const maxLength = (element as HTMLInputElement).maxLength;
    return `Please shorten this text to ${characters(maxLength)} or less (you are currently using ${characters(value.length)}).`;
  }
  if (validity.tooShort) {
    const minLength = (element as HTMLInputElement).minLength;
    return `Please lengthen this text to ${characters(minLength)} or more (you are currently using ${characters(value.length)}).`;
  }
  const isDateType = DATE_INPUT_TYPES.has(type);
  if (validity.rangeUnderflow) {
    const min = getAttributeOf(element, "min") ?? "";
    return isDateType
      ? `Value must be ${min} or later.`
      : `Value must be greater than or equal to ${min}.`;
  }
  if (validity.rangeOverflow) {
    const max = getAttributeOf(element, "max") ?? "";
    return isDateType
      ? `Value must be ${max} or earlier.`
      : `Value must be less than or equal to ${max}.`;
  }
  if (validity.stepMismatch) {
    return "Please enter a valid value.";
  }
  return "";
}

const DATE_INPUT_TYPES = new Set(["date", "datetime-local", "month", "time", "week"]);

/** Chromium's message for an email input whose value isn't a valid email address. */
function emailTypeMismatchMessage(element: HTMLElement, value: string): string {
  const addresses = hasAttributeOf(element, "multiple") ? value.split(",") : [value];
  const address = addresses.find((candidate) => !VALID_EMAIL.test(candidate)) ?? value;
  const at = address.indexOf("@");
  if (at === -1) {
    return `Please include an '@' in the email address. '${address}' is missing an '@'.`;
  }
  const local = address.slice(0, at);
  const domain = address.slice(at + 1);
  if (local === "") {
    return `Please enter a part followed by '@'. '${address}' is incomplete.`;
  }
  if (domain === "") {
    return `Please enter a part following '@'. '${address}' is incomplete.`;
  }
  const badLocal = /[^\w.!#$%&'*+/=?^`{|}~-]/.exec(local);
  if (badLocal) {
    return `A part followed by '@' should not contain the symbol '${badLocal[0]}'.`;
  }
  const badDomain = /[^a-z\d.-]/i.exec(domain);
  if (badDomain) {
    return `A part following '@' should not contain the symbol '${badDomain[0]}'.`;
  }
  if (/^\.|\.$|\.\./.test(domain)) {
    return `'.' is used at a wrong position in '${domain}'.`;
  }
  return "Please enter an email address.";
}

/** Compiled `pattern` attributes by source, `null` for one that doesn't compile. */
const compiledPatterns = new Map<string, RegExp | null>();

// The evaluator runs inside a native call (a style flush, a selector match), where page
// script must not run: it could re-enter the document while native-core holds it, which
// aborted the process. So it uses the builtins as they were when this module loaded, not
// the page's patched RegExp.prototype.exec or Map.prototype.get. Chromium matches
// patterns in C++, where page patches don't reach either.
const uncurryThis = Function.prototype.bind.bind(Function.prototype.call) as <
  T,
  A extends unknown[],
  R
>(
  method: (this: T, ...args: A) => R
) => (self: T, ...args: A) => R;
const OriginalRegExp = RegExp;
const originalExec = RegExp.prototype.exec;
const regExpExec = uncurryThis(originalExec);
const mapGet = uncurryThis(Map.prototype.get) as (
  map: Map<string, RegExp | null>,
  key: string
) => RegExp | null | undefined;
const mapSet = uncurryThis(Map.prototype.set) as (
  map: Map<string, RegExp | null>,
  key: string,
  value: RegExp | null
) => unknown;
const mapClear = uncurryThis(Map.prototype.clear) as (map: Map<string, RegExp | null>) => void;
const mapSize = uncurryThis(
  Object.getOwnPropertyDescriptor(Map.prototype, "size")!.get as (
    this: Map<unknown, unknown>
  ) => number
);

/**
 * native-core's evaluator for the `pattern` attribute (`setPatternEvaluator`): 0 when
 * `value` matches `pattern`, 1 when it doesn't, 2 when the pattern doesn't compile and
 * is ignored. As in Chromium, the pattern takes the `v` flag and must match the whole
 * value. native-core caches each answer, so this runs once per pattern and value.
 */
function evaluatePattern(pattern: string, value: string): number {
  let regExp = mapGet(compiledPatterns, pattern);
  if (regExp === undefined) {
    try {
      // The pattern must compile by itself, so it can't close the wrapping group.
      new OriginalRegExp(pattern, "v");
      regExp = new OriginalRegExp(`^(?:${pattern})$`, "v");
    } catch {
      regExp = null;
    }
    if (mapSize(compiledPatterns) >= 256) {
      mapClear(compiledPatterns);
    }
    mapSet(compiledPatterns, pattern, regExp);
  }
  if (regExp === null) {
    return 2;
  }
  if (regExpExec(QUANTIFIED_GROUP, pattern) === null) {
    return regExpExec(regExp, value) !== null ? 0 : 1;
  }
  // A quantified group can backtrack exponentially ((\d+)*$). Chromium runs patterns
  // with a backtrack limit and treats reaching it as a mismatch; V8's RegExp has no limit
  // in JavaScript, so the test runs under a time limit instead.
  const test = (patternTest ??= createPatternTest());
  test.context.regExp = regExp;
  test.context.value = value;
  try {
    return test.run(test.context, { timeout: PATTERN_TIME_LIMIT_MS }) ? 0 : 1;
  } catch {
    return 1;
  } finally {
    test.context.regExp = null;
  }
}

/** A group followed by a quantifier, in a pattern's source. */
const QUANTIFIED_GROUP = /\)[*+?{]/;
const PATTERN_TIME_LIMIT_MS = 50;
let patternTest: ReturnType<typeof createPatternTest> | undefined;

function createPatternTest() {
  const vm = require("node:vm") as typeof import("node:vm");
  // The script calls the exec captured above through the context's own Reflect, which
  // page script can't reach.
  const context = { regExp: null as RegExp | null, value: "", exec: originalExec };
  vm.createContext(context);
  const script = new vm.Script("Reflect.apply(exec, regExp, [value]) !== null");
  return { context, run: script.runInContext.bind(script) };
}

/** The HTML Standard's valid email address. */
const VALID_EMAIL =
  /^[\w.!#$%&'*+/=?^`{|}~-]+@[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?)*$/i;

const ONLY_ASCII_WHITESPACE = /^[\t\n\f\r ]*$/;

/**
 * A form's action or a submit button's formAction: `value`, its content attribute, parsed
 * against the document's base URL, or the document's URL when the attribute is missing or
 * empty (HTML; Chromium 158 strips ASCII whitespace first).
 */
export function formActionUrl(element: HTMLElement, value: string | null): string {
  const document = element.ownerDocument;
  if (value === null || ONLY_ASCII_WHITESPACE.test(value)) {
    return document?.URL ?? "";
  }
  const base = document?.baseURI ?? "about:blank";
  try {
    return new globalThis.URL(value, base).href;
  } catch {
    return base.startsWith("about:") ? "" : value;
  }
}

export const outputDefaultValueOverrides = new WeakMap<HTMLElement, string>();
