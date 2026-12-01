// In-process replacement for the browser provider. Vitest's client code sends
// `__vitest_*` commands (and project-defined commands) over RPC to Playwright;
// here they run against native-dom's DOM, acting where Chromium would: once
// the target passes Playwright's actionability checks, at the element hit at
// the action point, with Chromium's event order (pointer.ts), and with
// @testing-library/user-event for keyboard and form input.
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import type { UserEvent, userEvent as UserEventApi } from "@testing-library/user-event";
import type { Locator, selectorEngine as SelectorEngine } from "@vitest/browser/locators";
import { inject } from "vitest";
import { connectMainCommands, MAIN_COMMANDS_KEY, type MainCommandsInfo } from "./main-commands.js";
import { moveTo, press, release, resetPointer, setModifiers, userInputHook } from "./pointer.js";
import { currentTestPath, runnerConfig } from "./vitest-internals.js";

// Captured before tests can install fake timers.
export const realSetTimeout = globalThis.setTimeout.bind(globalThis);
const realSetImmediate = globalThis.setImmediate.bind(globalThis);
const realNow = performance.now.bind(performance);
const sleep = (ms: number) => new Promise<void>((done) => realSetTimeout(done, ms));

// A browser-mode action is an RPC round trip to the provider, so the page's
// pending microtasks and a few macrotasks settle before the action resolves.
// In process the action resolves at once; yield one real macrotask to match.
function providerLatency() {
  return new Promise<void>((done) => realSetTimeout(done, 0));
}

/** Thrown by an action or command that needs a real browser (screenshots, touch input). */
export class NeedsBrowserError extends Error {
  constructor(what: string) {
    super(`[native-dom] ${what} needs a real browser (not available in native-dom)`);
    this.name = "NeedsBrowserError";
  }
}

type Handler = (...args: any[]) => unknown;

interface NativeWindowApi {
  setWindowSize(size: { width: number; height: number }): void;
  settings: { device?: Record<string, unknown> };
}

/**
 * native-dom's window API (viewport size, device settings) on the current
 * window. The Vitest global reaches native-dom's own window only through
 * document._associatedWindow.
 */
export function nativeWindowApi(): NativeWindowApi | undefined {
  const key = Symbol.for("nativeDom.happyDOM");
  const win = (globalThis as any).window;
  return win?.[key] ?? win?.document?._associatedWindow?.[key];
}

// Loaded on the first keyboard or pointer action, not with the setup file:
// user-event brings its own @testing-library/dom and aria-query, a second
// copy next to the one a framework's Testing Library loads, and a test file
// that never types or clicks through a provider command doesn't need it
// (about 0.1 s of each Vuetify file's setup).
let userEventModule: Promise<{ userEvent: typeof UserEventApi }> | undefined;
let ue: UserEvent | undefined;
async function user(): Promise<UserEvent> {
  const { userEvent } = await (userEventModule ??= import("@testing-library/user-event"));
  // delay: null keeps user-event from awaiting setTimeout between actions, so
  // fake timers do not stall it (a real provider runs outside the page clock).
  // Actions go to the hit-tested element, which already skips
  // pointer-events:none boxes, so user-event's own check is off.
  ue ??= userEvent.setup({
    delay: null,
    document: (globalThis as any).document,
    pointerEventsCheck: 0
  });
  return ue;
}
/** Forgets the keyboard and pointer state between tests (setup.ts). */
export function resetUser(): void {
  ue = undefined;
  heldModifiers.clear();
  lastVertical = null;
  resetPointer();
}

// userEvent.type(element) etc. send a page-rooted CSS path ("html > body > ...")
// built by Vitest's convertElementToCssSelector. Playwright evaluates it from the
// page root; locators here are scoped to body, so resolve it on the document.
function pageRooted(value: string): Element | null | undefined {
  if (!value.startsWith("html")) return undefined;
  const doc = (globalThis as any).document;
  return value === "html > body" ? doc.body : doc.querySelector(value);
}

// Element actions given an element (userEvent.click(element), ...) name it with
// a selector this module resolves itself (namedElement) instead of one
// Playwright generates; see context.ts.
export const ELEMENT_ENGINE = "internal:nd-element";
// Each token's element, and the selector Playwright generates for it, once
// generated (context.ts generates it when the action is called).
const elementsByToken = new Map<string, { element: Element; generated?: string }>();
let nextElementToken = 0;
let selectorEngine: typeof SelectorEngine | null = null;
let NativeLocator: (new (selector: string, container?: Element) => Locator) | null = null;

/**
 * Takes @vitest/browser/locators' public Locator and selectorEngine (setup.ts,
 * once the locators load). Locators built here are Playwright's: the same
 * selectors, lookups and messages as @vitest/browser-playwright's.
 */
export function installLocators(locators: {
  Locator: abstract new () => Locator;
  selectorEngine: typeof SelectorEngine;
}): void {
  const engine = locators.selectorEngine;
  // The members the abstract class leaves to a provider, as @vitest/browser-playwright implements them.
  class PlaywrightLocator extends locators.Locator {
    selector: string;
    constructor(selector: string, container?: Element) {
      super();
      this.selector = selector;
      this._container = container;
    }
    protected locator(selector: string): Locator {
      return new PlaywrightLocator(`${this.selector} >> ${selector}`, this._container);
    }
    protected elementLocator(element: Element): Locator {
      return new PlaywrightLocator(engine.generateSelectorSimple(element), element);
    }
  }
  selectorEngine = engine;
  NativeLocator = PlaywrightLocator;
}

/** A Playwright locator for `selector`, scoped to `container` in messages. */
export function createLocator(selector: string, container?: Element): Locator {
  if (!NativeLocator)
    throw new Error("[native-dom] locators are used before setup.ts installed them");
  return new NativeLocator(selector, container);
}

export function locatorsInstalled(): boolean {
  return NativeLocator !== null;
}

/**
 * The selector for `element` until `release()`, and `generated()`, the selector
 * Playwright would generate for it now (generated once, then kept).
 */
export function elementSelector(element: Element): {
  selector: string;
  generated: () => string;
  release: () => void;
} {
  const token = String(++nextElementToken);
  const entry: { element: Element; generated?: string } = { element };
  elementsByToken.set(token, entry);
  return {
    selector: `${ELEMENT_ENGINE}=${token}`,
    generated: () => (entry.generated ??= generatedSelector(element)),
    release: () => elementsByToken.delete(token)
  };
}

/** The selector Playwright would generate for `element`, for messages. */
export function generatedSelector(element: Element): string {
  return selectorEngine!.generateSelectorSimple(element);
}

// The element an element-engine selector names, or undefined for other selectors.
function namedElement(value: string): { element: Element; generated?: string } | undefined {
  if (!value.startsWith(ELEMENT_ENGINE + "=")) return undefined;
  return elementsByToken.get(value.slice(ELEMENT_ENGINE.length + 1));
}

// The selector a Playwright action on a named element waits for once the
// element is detached: the one generated when the action was called, while
// the element was still attached, as @vitest/browser-playwright sends it.
const detachedSelector = (named: { element: Element; generated?: string }) =>
  named.generated ?? generatedSelector(named.element);

type SelectorArg = string | { selector: string };
const selectorOf = (selector: SelectorArg) =>
  typeof selector === "string" ? selector : selector.selector;

/** The element a command's selector argument (`{ selector, locator }`, or a selector string) names now. */
export function resolveSelector(selector: SelectorArg): Element {
  const value = selectorOf(selector);
  const named = namedElement(value);
  // Detached: look it up by the selector Playwright would have used, which fails with its message.
  if (named) {
    return named.element.isConnected
      ? named.element
      : createLocator(detachedSelector(named)).element();
  }
  const rooted = pageRooted(value);
  if (rooted) return rooted;
  return createLocator(value).element();
}

interface ActionOptions {
  force?: boolean;
  timeout?: number;
  position?: { x: number; y: number };
}

// The action timeout: the one the client passes (a locator option, or derived
// from the test's deadline when no actionTimeout is configured), else the
// provider's actionTimeout. 0 waits without limit, as in Playwright.
function actionTimeout(options?: ActionOptions): number {
  const configured = runnerConfig()?.browser?.providerOptions?.actionTimeout;
  const timeout = options?.timeout ?? configured ?? 30_000;
  return timeout > 0 ? timeout : Infinity;
}

class ActionTimeoutError extends Error {
  constructor(action: string, timeout: number, reason: string) {
    super(`[native-dom] locator.${action}: Timeout ${timeout}ms exceeded: ${reason}`);
    this.name = "TimeoutError";
  }
}

// What Playwright throws when an action's target is still missing at its
// timeout: "locator.click: Timeout 300ms exceeded." and a call log with the
// locator. In Chromium mode the locator starts with the test iframe's
// (locator('[data-vitest="true"]').contentFrame()); there is no iframe here.
class LocatorTimeoutError extends Error {
  constructor(action: string, timeout: number, selector: string) {
    const locator = createLocator(selector).asLocator();
    super(
      `locator.${action}: Timeout ${timeout}ms exceeded.\nCall log:\n` +
        `\u001b[2m  - waiting for ${locator}\u001b[22m\n`
    );
    this.name = "TimeoutError";
  }
}

/** The action a wait is for, and the timeout to report when it runs out. */
interface WaitFor {
  action: string;
  timeout: number;
}

// Playwright actions wait (up to the action timeout) for the target to be
// attached; findElement() is the locator's own polling lookup. With `waitFor`,
// a target still missing at the timeout fails as in Playwright (a TimeoutError
// naming the action), not with the locator's element error.
export async function waitForSelector(
  selector: SelectorArg,
  timeout = actionTimeout(),
  waitFor?: WaitFor
): Promise<Element> {
  let value = selectorOf(selector);
  const named = namedElement(value);
  if (named) {
    if (named.element.isConnected) return named.element;
    value = detachedSelector(named);
  } else if (pageRooted(value) !== undefined) {
    const deadline = realNow() + timeout;
    for (;;) {
      const el = pageRooted(value);
      if (el) return el;
      if (realNow() > deadline) {
        if (waitFor) throw new LocatorTimeoutError(waitFor.action, waitFor.timeout, value);
        throw new Error(`[native-dom] no element matches ${value}`);
      }
      await sleep(20);
    }
  }
  const wait = Number.isFinite(timeout) ? timeout : 0;
  try {
    return await createLocator(value).findElement({ timeout: wait, strict: true });
  } catch (error) {
    if (waitFor && (error as Error)?.name === "VitestBrowserElementError") {
      throw new LocatorTimeoutError(waitFor.action, waitFor.timeout, value);
    }
    throw error;
  }
}

// Playwright's actionability checks (packages/injected/src/injectedScript.ts
// and roleUtils.ts in Playwright): "visible" on the element itself, "enabled"
// and "editable" on the element retargeted to the enclosing button or the
// control of the enclosing label.
type ActionState = "visible" | "enabled" | "editable";

function retarget(el: Element): Element {
  if (el.matches("input, textarea, select") || (el as any).isContentEditable) return el;
  const target = el.closest("button, [role=button], [role=checkbox], [role=radio]") ?? el;
  if (
    !target.matches(
      "a, input, textarea, button, select, [role=link], [role=button], [role=checkbox], [role=radio]"
    ) &&
    !(target as any).isContentEditable
  ) {
    const control = (target.closest("label") as HTMLLabelElement | null)?.control;
    if (control) return control;
  }
  return target;
}

const parentOrHost = (el: Element): Element | null =>
  el.parentElement ?? ((el.parentNode as ShadowRoot | null)?.host as Element | undefined) ?? null;

function isVisible(el: Element): boolean {
  const style = getComputedStyle(el);
  if (style.display === "contents") {
    for (const child of el.children) if (isVisible(child)) return true;
    return false;
  }
  if ((el as any).checkVisibility?.() === false || style.visibility !== "visible") return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

// The roles whose aria-disabled Playwright reads (kAriaDisabledRoles), and an
// element's role: its explicit role, else the implicit role of the elements
// actions target.
const ariaDisabledRoles = new Set(
  "application button composite gridcell group input link menuitem scrollbar separator tab checkbox columnheader combobox grid listbox menu menubar menuitemcheckbox menuitemradio option radio radiogroup row rowheader searchbox select slider spinbutton switch tablist textbox toolbar tree treegrid treeitem".split(
    " "
  )
);
const inputRoles: Record<string, string> = {
  button: "button",
  image: "button",
  reset: "button",
  submit: "button",
  checkbox: "checkbox",
  radio: "radio",
  range: "slider",
  number: "spinbutton",
  search: "searchbox"
};
function roleOf(el: Element): string {
  const explicit = el.getAttribute("role")?.trim().split(/\s+/)[0];
  if (explicit) return explicit;
  switch (el.localName) {
    case "button":
      return "button";
    case "a":
    case "area":
      return el.hasAttribute("href") ? "link" : "";
    case "input":
      return inputRoles[(el as HTMLInputElement).type] ?? "textbox";
    case "textarea":
      return "textbox";
    case "select":
      return (el as HTMLSelectElement).multiple || (el as HTMLSelectElement).size > 1
        ? "listbox"
        : "combobox";
    case "option":
      return "option";
    case "fieldset":
    case "optgroup":
    case "details":
      return "group";
    default:
      return "";
  }
}

function isDisabled(el: Element): boolean {
  if (/^(BUTTON|INPUT|SELECT|TEXTAREA|OPTION|OPTGROUP)$/.test(el.tagName)) {
    if (el.hasAttribute("disabled")) return true;
    if (el.tagName === "OPTION" && el.closest("optgroup[disabled]")) return true;
    const fieldset = el.closest("fieldset[disabled]");
    const legend = fieldset?.querySelector(":scope > legend");
    if (fieldset && (!legend || !legend.contains(el))) return true;
  }
  if (!ariaDisabledRoles.has(roleOf(el))) return false;
  for (let n: Element | null = el; n; n = parentOrHost(n)) {
    const value = (n.getAttribute("aria-disabled") ?? "").toLowerCase();
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return false;
}

/** Why `el` fails `state`, or null when it passes. */
function missingState(el: Element, state: ActionState): string | null {
  if (state === "visible") return isVisible(el) ? null : "element is not visible";
  const target = retarget(el);
  if (isDisabled(target)) return "element is not enabled";
  if (state === "editable") {
    const readonly = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
      ? target.hasAttribute("readonly")
      : target.getAttribute("aria-readonly") === "true";
    if (readonly) return "element is not editable";
  }
  return null;
}

// Without the layout feature (this repository's gate binding) nothing has a
// box, so the visible and hit-target checks are skipped and actions go to the
// located element.
const hasLayout = (doc: Document) => doc.documentElement.getBoundingClientRect().width > 0;

// Playwright scrolls the target into view before acting (DOM.scrollIntoViewIfNeeded):
// Chromium leaves a fully visible element alone and centers any other.
function scrollIntoViewIfNeeded(el: Element) {
  const r = el.getBoundingClientRect();
  const root = el.ownerDocument.documentElement;
  if (r.top >= 0 && r.left >= 0 && r.bottom <= root.clientHeight && r.right <= root.clientWidth) {
    return;
  }
  el.scrollIntoView({ block: "center", inline: "center" });
}

/**
 * Waits, as a Playwright action does, until the located element passes
 * `states` and, with `hit`, receives pointer events at the action point (it or
 * a descendant is hit there, as when an overlay drops pointer-events:none at
 * the end of its enter animation). Throws once the action timeout passes.
 * `force` skips the checks, as in Playwright.
 */
async function actionable(
  action: string,
  selector: SelectorArg,
  states: ActionState[],
  options: ActionOptions | undefined,
  hit = false
): Promise<{ element: Element; point: ReturnType<typeof pointAt> }> {
  const timeout = actionTimeout(options);
  const deadline = realNow() + timeout;
  const delays = [0, 20, 100, 100, 500];
  for (let attempt = 0; ; attempt++) {
    const element = await waitForSelector(selector, Math.max(0, deadline - realNow()), {
      action,
      timeout
    });
    const layout = hasLayout(element.ownerDocument);
    let reason: string | null = null;
    if (!options?.force) {
      for (const state of states) {
        if (state === "visible" && !layout) continue;
        reason = missingState(element, state);
        if (reason) break;
      }
    }
    let point: ReturnType<typeof pointAt> = null;
    if (!reason && hit && layout) {
      scrollIntoViewIfNeeded(element);
      point = pointAt(element, options?.position);
      if (!point) reason = "element is not visible";
      else if (!options?.force && !hitsElement(element, point.target))
        reason = `${point.target.localName} intercepts pointer events`;
    }
    if (!reason) return { element, point };
    if (realNow() >= deadline) throw new ActionTimeoutError(action, timeout, reason);
    await sleep(Math.min(delays[attempt] ?? 500, Math.max(0, deadline - realNow())));
  }
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(el);
  const desc = Object.getOwnPropertyDescriptor(proto, "value");
  if (desc?.set) desc.set.call(el, value);
  else el.value = value;
}

// Input types Playwright's fill() assigns the value to and those it types into;
// any other type can't be filled.
const fillSetsValue = new Set([
  "color",
  "date",
  "time",
  "datetime-local",
  "month",
  "range",
  "week"
]);
const fillTypesInto = new Set(["", "email", "number", "password", "search", "tel", "text", "url"]);

// Text controls fill() changed, with their value when the edit began. Chromium
// fires change when a text control whose value the user edited loses focus;
// an assigned value doesn't, so the blur handler below does it.
const pendingChange = new WeakMap<object, string>();

function trackChange(el: any, before: string) {
  if (pendingChange.has(el)) return;
  pendingChange.set(el, before);
  // user-event fires change on blur for what it typed (a capturing listener on
  // the document, so before this one); then this one has nothing to do.
  const changed = () => {
    pendingChange.delete(el);
    el.removeEventListener("change", changed);
    el.removeEventListener("blur", blurred, true);
  };
  const blurred = () => {
    const initial = pendingChange.get(el);
    changed();
    if (initial !== undefined && el.value !== initial) {
      el.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true }));
    }
  };
  el.addEventListener("change", changed);
  // Captured, so change comes before the page's blur listeners see blur, as in Chromium.
  el.addEventListener("blur", blurred, true);
}

function inputEvent(el: any, type: string, init: Record<string, unknown>) {
  const InputEventCtor = (globalThis as any).InputEvent ?? Event;
  return el.dispatchEvent(new InputEventCtor(type, { bubbles: true, composed: true, ...init }));
}

// Playwright's fill (injected script fill(), then keyboard.insertText): types
// that take a value directly get it with input and change; text controls and
// contenteditable get their whole content replaced as one insertText edit
// (beforeinput, input; change when focus leaves), limited by maxlength.
async function fill(el: any, text: string) {
  if ((el.localName === "input" || el.localName === "textarea") && (el.disabled || el.readOnly)) {
    throw new Error("fill: element is not editable");
  }
  if (el.localName === "input") {
    const type = String(el.type).toLowerCase();
    if (!fillTypesInto.has(type) && !fillSetsValue.has(type)) {
      throw new Error(`fill: Input of type "${type}" cannot be filled`);
    }
    // These have no selection API, so the caret after fill is user-event's
    // own (below): load it now, so it watches the element from its focus.
    if (type === "email" || type === "number") await user();
    if (type === "number") {
      text = text.trim();
      if (Number.isNaN(Number(text)))
        throw new Error("fill: Cannot type text into input[type=number]");
    }
    if (fillSetsValue.has(type)) {
      text = text.trim();
      el.focus?.();
      el.value = text;
      if (el.value !== text) throw new Error("fill: Malformed value");
      const EventCtor = (globalThis as any).Event;
      el.dispatchEvent(new EventCtor("input", { bubbles: true, composed: true }));
      el.dispatchEvent(new EventCtor("change", { bubbles: true }));
      return;
    }
  } else if (el.localName !== "textarea" && !el.isContentEditable) {
    throw new Error("fill: Element is not an <input>, <textarea> or [contenteditable] element");
  }
  el.focus?.();
  if (el.localName !== "input" && el.localName !== "textarea") {
    if (!inputEvent(el, "beforeinput", { cancelable: true, inputType: "insertText", data: text })) {
      return;
    }
    if (!text.includes("\n")) {
      el.textContent = text;
      inputEvent(el, "input", { inputType: "insertText", data: text });
      return;
    }
    editableLines(el, text);
    if (text === "\n") inputEvent(el, "input", { inputType: "insertParagraph", data: null });
    else lineInputs(el, text);
    return;
  }
  const before = el.value;
  // user-event keeps its own copy of the value and selection it last
  // displayed. Assigning the value through the element (user-event's
  // interceptor) resets that copy; the prototype setter below then changes it
  // behind React's value tracker, so React sees the input.
  el.value = before;
  // Playwright selects the whole value first, so beforeinput listeners see the
  // edit replace it (Vuetify's date mask reads the selection there). As in
  // Chromium, this queues a select event when the selection changes.
  el.select();
  // An empty value is Playwright's Delete key on the selected content.
  const inputType = text ? "insertText" : "deleteContentForward";
  if (!inputEvent(el, "beforeinput", { cancelable: true, inputType, data: text || null })) return;
  // Delete on an empty control has nothing to delete: beforeinput only.
  if (!text && !before) return;
  // The inserted text replaces the whole value, so maxlength bounds it alone.
  const maxLength = el.maxLength;
  const value = maxLength >= 0 && text.length > maxLength ? text.slice(0, maxLength) : text;
  setNativeValue(el, value);
  // Chromium leaves the caret after the inserted text, where the value setter
  // puts it. Set again through the element, so user-event drops the caret it
  // recorded for the old value; the selection doesn't change, so no select
  // event. Types without a selection (email, number) have a null selectionStart.
  if (el.selectionStart != null) el.setSelectionRange(el.value.length, el.value.length);
  if (el.localName === "textarea" && el.value.includes("\n")) {
    if (el.value === "\n") inputEvent(el, "input", { inputType: "insertLineBreak", data: null });
    else lineInputs(el, el.value);
  } else inputEvent(el, "input", { inputType, data: text ? value : null });
  // Types without a selection API: an assignment through the element puts
  // user-event's caret at the end, so a later type() appends. After the input
  // event, so React's value tracker has already seen the change.
  if (el.selectionStart == null) el.value = el.value;
  trackChange(el, before);
}

// Chromium inserts multi-line text a line at a time: one input per non-empty
// line (insertText, its text) and one per line break (insertText, data null),
// all after the content is complete. A lone line break is one input of its own
// (the caller's). Measured with Playwright's fill() in Chromium 158, for a
// textarea and a contenteditable.
function lineInputs(el: any, text: string) {
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (line) inputEvent(el, "input", { inputType: "insertText", data: line });
    if (i < lines.length - 1) inputEvent(el, "input", { inputType: "insertText", data: null });
  });
}

// The content Chromium's editing gives a contenteditable for multi-line text:
// the first line in place (a <br> when it is empty), each later line in a
// <div> (holding a <br> when empty), whatever the host's white-space or
// plaintext-only. A lone line break is one paragraph split: two empty <div>s.
// The caret ends after the last line. Measured in Chromium 158.
function editableLines(el: any, text: string) {
  const doc = el.ownerDocument;
  const line = (content: string) =>
    content ? doc.createTextNode(content) : doc.createElement("br");
  const div = (content: string) => {
    const d = doc.createElement("div");
    d.append(line(content));
    return d;
  };
  const lines = text.split("\n");
  const nodes = text === "\n" ? [div(""), div("")] : [line(lines[0]), ...lines.slice(1).map(div)];
  el.replaceChildren(...nodes);
  const last = nodes[nodes.length - 1];
  const caret = last.localName === "div" ? last.firstChild : last;
  const selection = doc.defaultView?.getSelection?.();
  if (caret.nodeType === 3) selection?.collapse(caret, caret.data.length);
  else selection?.collapse(caret.parentNode, 0);
}

/**
 * Runs a keyboard action, reporting each keydown it dispatches to native-dom as the
 * user's (see userInputHook), before the page's listeners see it.
 */
async function asUserKeys<T>(action: () => Promise<T>): Promise<T> {
  const hook = userInputHook();
  const win = (globalThis as any).document?.defaultView;
  if (!hook || !win) return action();
  const onKeyDown = (event: KeyboardEvent) =>
    hook({
      type: "keydown",
      key: event.key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey
    });
  win.addEventListener("keydown", onKeyDown, true);
  try {
    return await action();
  } finally {
    win.removeEventListener("keydown", onKeyDown, true);
  }
}

async function withModifiers(modifiers: string[] | undefined, action: () => Promise<void>) {
  if (!modifiers?.length) return action();
  const keys = modifiers.map(modifierKey);
  await asUserKeys(async () => (await user()).keyboard(keys.map((k) => `{${k}>}`).join("")));
  try {
    await action();
  } finally {
    await asUserKeys(async () => (await user()).keyboard(keys.map((k) => `{/${k}}`).join("")));
  }
}

// Act at the element's center (or `position` from its top-left), as Playwright
// does, on the element hit there, with clientX/clientY set.
/** The topmost element at a point through open shadow roots, as Playwright hits it. */
function deepElementFromPoint(doc: any, x: number, y: number): Element | null {
  let hit: Element | null = doc.elementFromPoint?.(x, y) ?? null;
  while (hit?.shadowRoot) {
    const inner: Element | null = hit.shadowRoot.elementFromPoint?.(x, y) ?? null;
    if (!inner || inner === hit) break;
    hit = inner;
  }
  return hit;
}

/**
 * Where Playwright would act on `el`: its center, or `position` from its
 * top-left, and the element hit there. null for an element without a box.
 */
export function pointAt(el: Element, position?: { x: number; y: number }) {
  const doc = el.ownerDocument as any;
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  // Playwright measures `position` from the padding box's top-left corner.
  const clientX = position ? r.left + el.clientLeft + position.x : r.left + r.width / 2;
  const clientY = position ? r.top + el.clientTop + position.y : r.top + r.height / 2;
  const hit = deepElementFromPoint(doc, clientX, clientY);
  if (!hit) return null;
  return { target: hit, coords: { clientX, clientY, x: clientX, y: clientY } };
}

/** Whether `hit` is `el` or inside it, in the flat tree (slots, open shadow roots). */
export function hitsElement(el: Element, hit: Element): boolean {
  for (let n: any = hit; n; n = n.assignedSlot ?? n.parentNode ?? n.host) {
    if (n === el) return true;
  }
  return false;
}

/** A mouse click at client coordinates on the element hit there, as Playwright's page.mouse.click does. */
export async function clickAtPoint(x: number, y: number): Promise<void> {
  const doc = (globalThis as any).document;
  const target = deepElementFromPoint(doc, x, y);
  if (!target) throw new NeedsBrowserError("click at coordinates outside the viewport");
  await clickTarget(target, { x, y }, 0, 1);
}

// Playwright's click sends the move, the press and the release as separate
// input events, so the page runs a task's worth of work (Vue's watchers, for
// one) between them. The modifiers are the ones held by the action's
// `modifiers` and by earlier keyboard() calls.
async function clickTarget(
  target: Element,
  point: { x: number; y: number },
  button: number,
  clicks: number,
  modifiers: string[] = []
) {
  const held = new Set([...heldModifiers, ...modifiers.map(modifierKey)]);
  setModifiers({
    ctrlKey: held.has("Control"),
    shiftKey: held.has("Shift"),
    altKey: held.has("Alt"),
    metaKey: held.has("Meta")
  });
  try {
    // Playwright moves the mouse to the point once, then presses and releases there.
    moveTo(target, point);
    for (let count = 1; count <= clicks; count++) {
      press(target, point, button, count);
      await new Promise<void>((done) => realSetImmediate(done));
      release(target, point, button, count);
      if (count < clicks) await new Promise<void>((done) => realSetImmediate(done));
    }
  } finally {
    setModifiers({});
  }
}

const modifierKey = (m: string) => (m === "ControlOrMeta" ? "Control" : m);

// Keyboard input with the editing shortcuts Chromium handles and
// user-event does not: Ctrl/Meta+V, +X and +C paste, cut and copy through
// the clipboard (user-event types a "v"), and Ctrl+Backspace and Ctrl+Delete
// delete a word. Vitest's userEvent.paste(), cut() and copy() send these
// chords with Playwright's "ControlOrMeta", which user-event does not know.
type KeyToken = { raw: string; key: string; release: boolean; hold: boolean; plain: boolean };

const keyForCode: Record<string, string> = {
  ControlLeft: "Control",
  ControlRight: "Control",
  MetaLeft: "Meta",
  MetaRight: "Meta",
  ShiftLeft: "Shift",
  ShiftRight: "Shift",
  AltLeft: "Alt",
  AltRight: "Alt",
  KeyV: "v",
  KeyX: "x",
  KeyC: "c",
  Backspace: "Backspace",
  Delete: "Delete"
};

function keyTokens(text: string): KeyToken[] {
  const tokens: KeyToken[] = [];
  for (let index = 0; index < text.length;) {
    const char = text[index]!;
    if ((char === "{" || char === "[") && text[index + 1] === char) {
      tokens.push({ raw: char + char, key: char, release: false, hold: false, plain: true });
      index += 2;
      continue;
    }
    if (char === "{" || char === "[") {
      const end = text.indexOf(char === "{" ? "}" : "]", index + 1);
      if (end === -1) {
        tokens.push({
          raw: text.slice(index),
          key: "",
          release: false,
          hold: false,
          plain: false
        });
        break;
      }
      const match = /^(\/)?([^>]*)(>\d*(\/)?)?$/.exec(text.slice(index + 1, end))!;
      const name = match[2] === "ControlOrMeta" ? "Control" : match[2]!;
      // Playwright's key name "Space" is the space bar (key " "); user-event knows it only by
      // its code, [Space].
      if (char === "{" && name === "Space") {
        const raw = `[${match[1] ?? ""}Space${match[3] ?? ""}]`;
        tokens.push({
          raw,
          key: " ",
          release: Boolean(match[1]),
          hold: Boolean(match[3]) && !match[4],
          plain: !match[1] && !match[3]
        });
        index = end + 1;
        continue;
      }
      const key = char === "[" ? (keyForCode[name] ?? name) : name;
      const raw = `${char}${match[1] ?? ""}${name}${match[3] ?? ""}${char === "{" ? "}" : "]"}`;
      tokens.push({
        raw,
        key,
        release: Boolean(match[1]),
        hold: Boolean(match[3]) && !match[4],
        plain: !match[1] && !match[3]
      });
      index = end + 1;
      continue;
    }
    tokens.push({ raw: char, key: char, release: false, hold: false, plain: true });
    index++;
  }
  return tokens;
}

// Modifiers held down by an earlier keyboard() call stay held, as they do in
// user-event's own keyboard state, until released or the test ends.
const heldModifiers = new Set<string>();
const modifierKeys = new Set(["Control", "Meta", "Shift", "Alt"]);

async function keyboardWithEditingShortcuts(text: string) {
  const held = heldModifiers;
  let pending = "";
  const flush = async () => {
    if (pending) await (await user()).keyboard(pending);
    pending = "";
  };
  for (const token of keyTokens(text)) {
    const modifier = modifierKeys.has(token.key);
    if (token.release) {
      held.delete(token.key);
    } else if (modifier && token.hold) {
      held.add(token.key);
    }
    const shortcut = token.key.length === 1 ? token.key.toLowerCase() : token.key;
    const control = held.has("Control") || held.has("Meta");
    if (
      !token.release &&
      !modifier &&
      control &&
      ["v", "x", "c", "Backspace", "Delete"].includes(shortcut)
    ) {
      await flush();
      await editingShortcut(shortcut, held);
      continue;
    }
    if (token.plain && !control && !held.has("Alt") && token.key in caretMoves) {
      let target = (globalThis as any).document.activeElement;
      while (target?.shadowRoot?.activeElement) target = target.shadowRoot.activeElement;
      if (caretControl(target)) {
        await flush();
        moveCaretByKey(target, token.key, held.has("Shift"));
        continue;
      }
    }
    pending += token.raw;
  }
  await flush();
}

const shortcutCodes: Record<string, string> = { v: "KeyV", x: "KeyX", c: "KeyC" };

async function editingShortcut(key: string, held: Set<string>) {
  const doc = (globalThis as any).document;
  const target: any = doc.activeElement ?? doc.body;
  const init = {
    key,
    code: shortcutCodes[key] ?? key,
    ctrlKey: held.has("Control"),
    metaKey: held.has("Meta"),
    bubbles: true,
    cancelable: true,
    composed: true
  };
  const KeyboardEventCtor = (globalThis as any).KeyboardEvent;
  if (target.dispatchEvent(new KeyboardEventCtor("keydown", init))) {
    if (key === "v") {
      // Read before user() replaces navigator.clipboard with its stub.
      const clipboard = (globalThis as any).navigator?.clipboard;
      const pasted = clipboard ? await clipboard.readText() : "";
      await (await user()).paste(pasted);
    } else if (key === "x") {
      await (await user()).cut();
    } else if (key === "c") {
      await (await user()).copy();
    } else {
      deleteWord(target, key === "Backspace" ? "backward" : "forward");
    }
  }
  target.dispatchEvent(new KeyboardEventCtor("keyup", init));
}

const wordChar = /[\p{L}\p{N}\p{M}_]/u;

// Chromium on Linux: skip whitespace, then one run of word characters or of
// punctuation; a selection is deleted as it is.
export function wordDeletionRange(
  value: string,
  start: number,
  end: number,
  direction: "backward" | "forward"
) {
  if (start !== end) return [start, end] as const;
  const step = direction === "backward" ? -1 : 1;
  const charAt = (position: number) =>
    value[direction === "backward" ? position - 1 : position] ?? "";
  const inBounds = (position: number) =>
    direction === "backward" ? position > 0 : position < value.length;
  let position = start;
  while (inBounds(position) && /\s/.test(charAt(position))) position += step;
  const word = wordChar.test(charAt(position));
  while (
    inBounds(position) &&
    !/\s/.test(charAt(position)) &&
    wordChar.test(charAt(position)) === word
  ) {
    position += step;
  }
  return direction === "backward" ? ([position, start] as const) : ([start, position] as const);
}

function deleteWord(target: any, direction: "backward" | "forward") {
  const isTextControl =
    (target.localName === "textarea" || target.localName === "input") &&
    typeof target.selectionStart === "number" &&
    !target.readOnly &&
    !target.disabled;
  if (!isTextControl) return;
  const inputType = direction === "backward" ? "deleteWordBackward" : "deleteWordForward";
  const InputEventCtor = (globalThis as any).InputEvent ?? Event;
  const eventInit = { bubbles: true, composed: true, inputType, data: null };
  if (!target.dispatchEvent(new InputEventCtor("beforeinput", { ...eventInit, cancelable: true })))
    return;
  const value: string = target.value;
  const [from, to] = wordDeletionRange(
    value,
    target.selectionStart,
    target.selectionEnd,
    direction
  );
  if (from === to) return;
  target.value = value.slice(0, from) + value.slice(to);
  target.setSelectionRange(from, from);
  target.dispatchEvent(new InputEventCtor("input", eventInit));
}

// Caret movement in text controls, as Chromium's default actions do it.
// user-event moves the caret for ArrowLeft/Right and Home/End only, ignores
// Shift, and takes Home/End to the ends of a whole <textarea>; it leaves
// ArrowUp/Down to the page. Lines here are the value's hard lines: there is no
// soft wrapping to follow.
const caretMoves: Record<string, true> = {
  ArrowLeft: true,
  ArrowRight: true,
  ArrowUp: true,
  ArrowDown: true,
  Home: true,
  End: true
};
const caretKeyCodes: Record<string, number> = {
  ArrowLeft: 37,
  ArrowUp: 38,
  ArrowRight: 39,
  ArrowDown: 40,
  Home: 36,
  End: 35
};
const selectableInputTypes = new Set(["text", "search", "url", "tel", "password"]);

function caretControl(target: any): target is HTMLInputElement | HTMLTextAreaElement {
  if (!target) return false;
  if (target.localName === "textarea") return true;
  return target.localName === "input" && selectableInputTypes.has(target.type);
}

/** Where the caret goes for `key` from `focus`, in `value`; `start`/`end` bound a selection. */
export function caretDestination(
  value: string,
  key: string,
  focus: number,
  start: number,
  end: number,
  multiline: boolean,
  extend: boolean,
  goalColumn?: number
): number {
  const lineStart = (position: number) => value.lastIndexOf("\n", position - 1) + 1;
  const lineEnd = (position: number) => {
    const next = value.indexOf("\n", position);
    return next === -1 ? value.length : next;
  };
  switch (key) {
    case "ArrowLeft":
      // A selection collapses to its start; Shift moves its focus.
      return !extend && start !== end ? start : Math.max(0, focus - 1);
    case "ArrowRight":
      return !extend && start !== end ? end : Math.min(value.length, focus + 1);
    case "Home":
      return multiline ? lineStart(focus) : 0;
    case "End":
      return multiline ? lineEnd(focus) : value.length;
    case "ArrowUp": {
      // On the first line (or in an <input>) the caret goes to the start.
      const from = !extend && start !== end ? start : focus;
      const current = lineStart(from);
      if (!multiline || current === 0) return 0;
      const previous = lineStart(current - 1);
      return Math.min(previous + (goalColumn ?? from - current), current - 1);
    }
    default: {
      // ArrowDown: on the last line (or in an <input>) the caret goes to the end.
      const from = !extend && start !== end ? end : focus;
      const currentEnd = lineEnd(from);
      if (!multiline || currentEnd === value.length) return value.length;
      const next = currentEnd + 1;
      return Math.min(next + (goalColumn ?? from - lineStart(from)), lineEnd(next));
    }
  }
}

let lastVertical: { target: Element; position: number; column: number } | null = null;

function moveCaretByKey(
  target: HTMLInputElement | HTMLTextAreaElement,
  key: string,
  shift: boolean
) {
  const KeyboardEventCtor = (globalThis as any).KeyboardEvent;
  const init = {
    key,
    code: key,
    keyCode: caretKeyCodes[key],
    which: caretKeyCodes[key],
    shiftKey: shift,
    bubbles: true,
    cancelable: true,
    composed: true
  };
  if (target.dispatchEvent(new KeyboardEventCtor("keydown", init))) {
    const start = target.selectionStart ?? 0;
    const end = target.selectionEnd ?? 0;
    const backward = target.selectionDirection === "backward";
    const anchor = backward ? end : start;
    const focus = backward ? start : end;
    const multiline = target.localName === "textarea";
    const vertical = multiline && (key === "ArrowUp" || key === "ArrowDown");
    // Up and Down keep the column the first of them started from, as long as
    // nothing else moved the caret in between.
    const goal =
      vertical && lastVertical?.target === target && lastVertical.position === focus
        ? lastVertical.column
        : undefined;
    const destination = caretDestination(
      target.value,
      key,
      focus,
      start,
      end,
      multiline,
      shift,
      goal
    );
    lastVertical = vertical
      ? {
          target,
          position: destination,
          column: goal ?? focus - (target.value.lastIndexOf("\n", focus - 1) + 1)
        }
      : null;
    // Through the element, so user-event's record of the selection follows.
    if (!shift) {
      target.setSelectionRange(destination, destination);
    } else if (destination < anchor) {
      target.setSelectionRange(destination, anchor, "backward");
    } else {
      target.setSelectionRange(anchor, destination, destination === anchor ? "none" : "forward");
    }
  }
  target.dispatchEvent(new KeyboardEventCtor("keyup", init));
}

// Playwright's click, dblclick and click({ clickCount }): wait until the element
// is visible, enabled and receives events at the action point, then press and
// release there `clicks` times.
async function clickAction(action: string, selector: any, options: any, clicks: number) {
  const { element, point } = await actionable(
    action,
    selector,
    ["visible", "enabled"],
    options,
    true
  );
  const button = options?.button === "right" ? 2 : options?.button === "middle" ? 1 : 0;
  const target = point ? point.target : element;
  const at = point ? { x: point.coords.clientX, y: point.coords.clientY } : { x: 0, y: 0 };
  // Playwright holds the modifiers down (keydown, keyup) around the click.
  await withModifiers(options?.modifiers, () =>
    clickTarget(target, at, button, clicks, options?.modifiers)
  );
}

const builtins: Record<string, Handler> = {
  async __vitest_click(selector: any, options?: any) {
    await clickAction("click", selector, options, options?.clickCount ?? 1);
  },
  async __vitest_dblClick(selector: any, options?: any) {
    await clickAction("dblclick", selector, options, 2);
  },
  async __vitest_tripleClick(selector: any, options?: any) {
    await clickAction("click", selector, options, 3);
  },
  async __vitest_fill(selector: any, text: string, options?: any) {
    const { element } = await actionable(
      "fill",
      selector,
      ["visible", "enabled", "editable"],
      options
    );
    await fill(retarget(element), text);
  },
  async __vitest_clear(selector: any, options?: any) {
    const { element } = await actionable(
      "clear",
      selector,
      ["visible", "enabled", "editable"],
      options
    );
    await fill(retarget(element), "");
  },
  async __vitest_hover(selector: any, options?: any) {
    const timeout = actionTimeout(options);
    const found = await waitForSelector(selector, timeout, { action: "hover", timeout });
    // unhover is hover("html > body"); its center can lie over the element being
    // left, so leave by moving to the body itself.
    if (/^(BODY|HTML)$/.test(found.tagName)) {
      const r = found.getBoundingClientRect();
      moveTo(found, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      await providerLatency();
      return;
    }
    const { element, point } = await actionable("hover", selector, ["visible"], options, true);
    if (point) moveTo(point.target, { x: point.coords.clientX, y: point.coords.clientY });
    else moveTo(element, { x: 0, y: 0 });
    await providerLatency();
  },
  async __vitest_selectOptions(selector: any, values: any[], options?: any) {
    const { element } = await actionable("selectOption", selector, ["visible", "enabled"], options);
    const resolved = values.map((v) => (typeof v === "string" ? v : resolveSelector(v.element)));
    await (await user()).selectOptions(retarget(element), resolved as any);
  },
  async __vitest_upload(selector: any, files: any[], options?: any) {
    // Playwright's setInputFiles has no actionability checks beyond attachment.
    const timeout = actionTimeout(options);
    const el = retarget(
      await waitForSelector(selector, timeout, { action: "setInputFiles", timeout })
    );
    const list = files.map((f) => {
      if (typeof f === "string") {
        const path = resolve(f);
        return new File([readFileSync(path)], basename(path));
      }
      const bytes = Buffer.from(f.base64, "base64");
      return new File([bytes], f.name, { type: f.mimeType });
    });
    await (await user()).upload(el as HTMLElement, list);
  },
  __vitest_dragAndDrop() {
    throw new NeedsBrowserError("userEvent.dragAndDrop (pointer coordinates and hit testing)");
  },
  async __vitest_wheel(selector: any, options: any) {
    const times = options?.times ?? 1;
    // As Playwright: hover the element's center, then wheel there through
    // native-dom's user-input hook, which scrolls unless the page cancels the event.
    const { element: el, point } = (await actionable(
      "hover",
      selector,
      ["visible"],
      undefined,
      true
    )) as { element: any; point: ReturnType<typeof pointAt> };
    const ndWindow = (globalThis as any).document?._associatedWindow;
    const userWheel = ndWindow?.[Symbol.for("nativeDom.userWheel")];
    if (point && typeof userWheel === "function") {
      const at = { x: point.coords.clientX, y: point.coords.clientY };
      moveTo(point.target, at);
      for (let i = 0; i < times; i++) {
        userWheel.call(ndWindow, point.target, {
          ...point.coords,
          deltaX: options?.delta?.x ?? 0,
          deltaY: options?.delta?.y ?? 0
        });
        await providerLatency();
      }
      return;
    }
    for (let i = 0; i < times; i++) {
      el.dispatchEvent(
        new (globalThis as any).WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          deltaX: options?.delta?.x ?? 0,
          deltaY: options?.delta?.y ?? 0
        })
      );
    }
  },
  async __vitest_type(selector: any, text: string, options?: any) {
    // Vitest's Playwright type: focus (no click, so the caret stays where the
    // test put it), then play the keystrokes.
    const el = await waitForSelector(selector);
    if (!options?.skipClick && (globalThis as any).document.activeElement !== el)
      (el as HTMLElement).focus();
    await asUserKeys(async () => (await user()).keyboard(text));
    return { unreleased: [] };
  },
  async __vitest_tab(options?: any) {
    // Chromium's Tab selects all of an <input>'s text but keeps a <textarea>'s selection;
    // user-event selects all in both, so put the textarea's selection back.
    const doc = (globalThis as any).document;
    let restore: (() => void) | undefined;
    const hook = userInputHook();
    const onFocusIn = (event: Event) => {
      // Tab moves focus by keyboard.
      hook?.({ type: "tabFocus" });
      const el = event.target as HTMLTextAreaElement;
      if (el?.localName === "textarea") {
        const [start, end, direction] = [el.selectionStart, el.selectionEnd, el.selectionDirection];
        restore = () => el.setSelectionRange(start, end, direction ?? undefined);
      }
    };
    doc.addEventListener("focusin", onFocusIn, true);
    try {
      await asUserKeys(async () => (await user()).tab({ shift: options?.shift }));
    } finally {
      doc.removeEventListener("focusin", onFocusIn, true);
    }
    restore?.();
  },
  async __vitest_keyboard(text: string) {
    await asUserKeys(() => keyboardWithEditingShortcuts(text));
    return { unreleased: [] };
  },
  __vitest_cleanup() {},
  __vitest_screenshot() {
    throw new NeedsBrowserError("page.screenshot()");
  },
  __vitest_screenshotMatcher() {
    throw new NeedsBrowserError("toMatchScreenshot()");
  },
  __vitest_fileInfo(path: string, encoding: BufferEncoding) {
    const full = resolve(path);
    return {
      content: readFileSync(full, encoding),
      basename: basename(full),
      mime: "application/octet-stream"
    };
  },
  __vitest_markTrace() {},
  __vitest_groupTraceStart() {},
  __vitest_groupTraceEnd() {},
  __vitest_recordBrowserTrace() {}
};

const custom: Record<string, Handler> = {};

/**
 * In-process versions of a project's custom browser commands, for commands
 * that act on the page (through Playwright in Chromium mode) and so can't run
 * in Vitest's main process, where the project's `test.browser.commands` run
 * (main-commands.ts). Call it from a setup file; `commands.name(...)` from
 * `vitest/browser` then calls `commands[name](...args)`, in place of the
 * project's command of the same name.
 */
export function registerCommands(commands: Record<string, Handler>): void {
  Object.assign(custom, commands);
}

let main: ReturnType<typeof connectMainCommands> | null | undefined;
function mainCommands() {
  if (main === undefined) {
    const info = inject(MAIN_COMMANDS_KEY as never) as MainCommandsInfo | undefined;
    main = info ? connectMainCommands(info) : null;
  }
  return main;
}

export async function dispatchCommand(name: string, args: unknown[]): Promise<unknown> {
  const handler = builtins[name] ?? custom[name];
  try {
    if (handler) return await handler(...args);
    const project = mainCommands();
    if (project?.has(name)) return await project.call(name, args, currentTestPath());
    throw new NeedsBrowserError(`browser command "${name}"`);
  } finally {
    await providerLatency();
  }
}
