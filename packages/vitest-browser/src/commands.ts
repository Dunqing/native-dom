// In-process replacement for the browser provider. Vitest's client code sends
// `__vitest_*` commands (and project-defined commands) over RPC to Playwright;
// here they run against native-dom's DOM, acting where Chromium would: at the
// element hit at the action point, with Chromium's event order (pointer.ts),
// and with @testing-library/user-event for keyboard and form input.
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import type { UserEvent, userEvent as UserEventApi } from "@testing-library/user-event";
import * as internalBrowser from "vitest/internal/browser";
import { moveTo, resetPointer } from "./pointer.js";

// Vitest's locator internals (_createLocator, _asLocator), untyped.
const __INTERNAL = (internalBrowser as any).__INTERNAL;

// Captured before tests can install fake timers.
export const realSetTimeout = globalThis.setTimeout.bind(globalThis);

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
// a selector of this engine instead of one Playwright generates; see
// context.ts.
export const ELEMENT_ENGINE = "internal:nd-element";
const elementsByToken = new Map<string, Element>();
let nextElementToken = 0;
let selectorEngine: any = null;

/** Registers the element engine with Vitest's selector engine (setup.ts, once the locators load). */
export function installElementEngine(engine: any): void {
  selectorEngine = engine;
  engine._engines.set(ELEMENT_ENGINE, {
    queryAll(root: Node, body: string) {
      const element = elementsByToken.get(body);
      return element && element.isConnected && composedContains(root, element) ? [element] : [];
    }
  });
}

export function elementEngineInstalled(): boolean {
  return selectorEngine !== null;
}

// Whether `node` is `root` or inside it, through shadow roots, as Playwright's engines pierce them.
function composedContains(root: Node, node: Node): boolean {
  for (let n: any = node; n; n = n.parentNode ?? n.host) {
    if (n === root) return true;
  }
  return false;
}

/** The selector for `element` until `release()`. */
export function elementSelector(element: Element): { selector: string; release: () => void } {
  const token = String(++nextElementToken);
  elementsByToken.set(token, element);
  return { selector: `${ELEMENT_ENGINE}=${token}`, release: () => elementsByToken.delete(token) };
}

/** The selector Playwright would generate for `element`, for messages. */
export function generatedSelector(element: Element): string {
  return selectorEngine.generateSelectorSimple(element);
}

// The element an element-engine selector names, or undefined for other selectors.
function namedElement(value: string): Element | undefined {
  if (!value.startsWith(ELEMENT_ENGINE + "=")) return undefined;
  return elementsByToken.get(value.slice(ELEMENT_ENGINE.length + 1));
}

type SelectorArg = string | { selector: string };
const selectorOf = (selector: SelectorArg) =>
  typeof selector === "string" ? selector : selector.selector;

/** The element a command's selector argument (`{ selector, locator }`, or a selector string) names now. */
export function resolveSelector(selector: SelectorArg): Element {
  const value = selectorOf(selector);
  const named = namedElement(value);
  // Detached: look it up by the selector Playwright would have used, which fails with its message.
  if (named)
    return named.isConnected
      ? named
      : __INTERNAL._createLocator(generatedSelector(named)).element();
  const rooted = pageRooted(value);
  if (rooted) return rooted;
  const locator = __INTERNAL._createLocator(value);
  return locator.element();
}

// Playwright actions wait (up to the action timeout) for the target to be
// attached; findElement() is the locator's own polling lookup.
export async function waitForSelector(selector: SelectorArg): Promise<Element> {
  const value = selectorOf(selector);
  const named = namedElement(value);
  if (named) {
    if (named.isConnected) return named;
    return __INTERNAL
      ._createLocator(generatedSelector(named))
      .findElement({ timeout: 2000, strict: true });
  }
  if (pageRooted(value) !== undefined) {
    const deadline = Date.now() + 2000;
    for (;;) {
      const el = pageRooted(value);
      if (el) return el;
      if (Date.now() > deadline) throw new Error(`[native-dom] no element matches ${value}`);
      await new Promise((r) => realSetTimeout(r, 20));
    }
  }
  const locator = __INTERNAL._createLocator(value);
  return locator.findElement({ timeout: 2000, strict: true });
}

// Playwright's "enabled" actionability check (skipped with force: true).
// The visible/stable/receives-events checks need layout and are not emulated.
function assertEnabled(el: Element, options?: { force?: boolean }) {
  if (options?.force) return;
  const isControl = /^(BUTTON|INPUT|SELECT|TEXTAREA|OPTION|OPTGROUP)$/.test(el.tagName);
  const disabled =
    (isControl && (el as any).disabled) ||
    (isControl && el.closest("fieldset[disabled]") && !el.closest("legend")) ||
    el.closest("[aria-disabled=true]") !== null;
  if (disabled) {
    throw new Error("[native-dom] element is not enabled (Playwright actionability)");
  }
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(el);
  const desc = Object.getOwnPropertyDescriptor(proto, "value");
  if (desc?.set) desc.set.call(el, value);
  else el.value = value;
}

// Playwright's fill: focus, replace the whole value, fire input (no change).
async function fill(el: any, text: string) {
  el.focus?.();
  if (el.isContentEditable) {
    el.textContent = text;
  } else if ("value" in el) {
    if (el.disabled || el.readOnly) {
      throw new Error("fill: element is not editable");
    }
    // user-event keeps its own copy of the value and selection it last
    // displayed. Assigning the value through the element (user-event's
    // interceptor) resets that copy; the prototype setter below then changes it
    // behind React's value tracker, so React sees the input.
    el.value = el.value;
    el.select?.();
    setNativeValue(el, text);
    // Chromium leaves the caret after the inserted text. Through the element, so
    // user-event drops the select-all it recorded for the old value.
    el.setSelectionRange?.(text.length, text.length);
  } else {
    throw new Error("fill: element is not an <input>, <textarea> or [contenteditable]");
  }
  const InputEventCtor = (globalThis as any).InputEvent ?? Event;
  el.dispatchEvent(
    new InputEventCtor("input", {
      bubbles: true,
      composed: true,
      inputType: "insertText",
      data: text
    })
  );
}

async function withModifiers(modifiers: string[] | undefined, action: () => Promise<void>) {
  if (!modifiers?.length) return action();
  const keys = modifiers.map((m) => (m === "ControlOrMeta" ? "Control" : m));
  await (await user()).keyboard(keys.map((k) => `{${k}>}`).join(""));
  try {
    await action();
  } finally {
    await (await user()).keyboard(keys.map((k) => `{/${k}}`).join(""));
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
  const clientX = position ? r.left + position.x : r.left + r.width / 2;
  const clientY = position ? r.top + position.y : r.top + r.height / 2;
  const hit = deepElementFromPoint(doc, clientX, clientY);
  if (!hit) return null;
  return { target: hit, coords: { clientX, clientY, x: clientX, y: clientY } };
}

/** Whether `hit` is `el` or inside it, across open shadow roots. */
export function hitsElement(el: Element, hit: Element): boolean {
  for (let n: any = hit; n; n = n.parentNode ?? n.host) {
    if (n === el) return true;
  }
  return false;
}

// Playwright's "receives events" actionability check (clicks and hovers): retry until the element
// (or a descendant) is the one hit at the action point, as when an overlay drops
// pointer-events:none at the end of its enter animation. Playwright retries until
// the action times out; after about a second this gives up and acts on whatever
// is hit, as before.
async function pointAtReceiving(el: Element, position?: { x: number; y: number }) {
  let point = pointAt(el, position);
  for (const delay of [0, 20, 100, 100, 500, 500]) {
    if (!point || hitsElement(el, point.target)) return point;
    await new Promise((r) => realSetTimeout(r, delay));
    point = pointAt(el, position);
  }
  return point;
}

/** A mouse click at client coordinates on the element hit there, as Playwright's page.mouse.click does. */
export async function clickAtPoint(x: number, y: number): Promise<void> {
  const doc = (globalThis as any).document;
  const target = deepElementFromPoint(doc, x, y);
  if (!target) throw new NeedsBrowserError("click at coordinates outside the viewport");
  const coords = { clientX: x, clientY: y, x, y };
  await pressAndRelease(target, coords, "[MouseLeft]");
}

// Playwright's click sends the move, the press and the release as separate input events,
// so the page runs microtasks (Vue's watchers, for one) between the press and the release.
async function pressAndRelease(target: Element, coords: object, keys: string) {
  await (
    await user()
  ).pointer([
    { target, coords },
    { keys: keys.replace("]", ">]"), target, coords }
  ]);
  await (await user()).pointer({ keys: keys.replace("[", "[/"), target, coords });
}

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

const builtins: Record<string, Handler> = {
  async __vitest_click(selector: any, options?: any) {
    const found = await waitForSelector(selector);
    const point = await pointAtReceiving(found, options?.position);
    const el = point ? point.target : found;
    assertEnabled(el, options);
    const button = options?.button;
    const keys =
      button === "right" ? "[MouseRight]" : button === "middle" ? "[MouseMiddle]" : "[MouseLeft]";
    await withModifiers(options?.modifiers, async () =>
      point
        ? pressAndRelease(el, point.coords, keys)
        : button === "right" || button === "middle"
          ? (await user()).pointer({ keys, target: el })
          : (await user()).click(el)
    );
  },
  async __vitest_dblClick(selector: any, options?: any) {
    const found = await waitForSelector(selector);
    const point = await pointAtReceiving(found, options?.position);
    const el = point ? point.target : found;
    assertEnabled(el, options);
    await (await user()).dblClick(el);
  },
  async __vitest_tripleClick(selector: any) {
    await (await user()).tripleClick(await waitForSelector(selector));
  },
  async __vitest_fill(selector: any, text: string) {
    await fill(await waitForSelector(selector), text);
  },
  async __vitest_clear(selector: any) {
    await fill(await waitForSelector(selector), "");
  },
  async __vitest_hover(selector: any) {
    const found = await waitForSelector(selector);
    // unhover is hover("html > body"); its center can lie over the element being
    // left, so leave by moving to the body itself.
    const isRoot = /^(BODY|HTML)$/.test(found.tagName);
    const point = isRoot ? null : await pointAtReceiving(found);
    if (point) {
      moveTo(point.target, { x: point.coords.clientX, y: point.coords.clientY });
      await providerLatency();
    } else if (isRoot) {
      const r = found.getBoundingClientRect();
      moveTo(found, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
      await providerLatency();
    } else {
      await (await user()).hover(found);
    }
  },
  async __vitest_selectOptions(selector: any, values: any[]) {
    const el = await waitForSelector(selector);
    const resolved = values.map((v) => (typeof v === "string" ? v : resolveSelector(v.element)));
    await (await user()).selectOptions(el, resolved as any);
  },
  async __vitest_upload(selector: any, files: any[]) {
    const el = resolveSelector(selector);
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
    const el = resolveSelector(selector) as any;
    const times = options?.times ?? 1;
    // As Playwright: hover the element's center, then wheel there through
    // native-dom's user-input hook, which scrolls unless the page cancels the event.
    const ndWindow = (globalThis as any).document?._associatedWindow;
    const userWheel = ndWindow?.[Symbol.for("nativeDom.userWheel")];
    const point = typeof userWheel === "function" ? pointAt(el) : null;
    if (point) {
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
    await (await user()).keyboard(text);
    return { unreleased: [] };
  },
  async __vitest_tab(options?: any) {
    // Chromium's Tab selects all of an <input>'s text but keeps a <textarea>'s selection;
    // user-event selects all in both, so put the textarea's selection back.
    const doc = (globalThis as any).document;
    let restore: (() => void) | undefined;
    const onFocusIn = (event: Event) => {
      const el = event.target as HTMLTextAreaElement;
      if (el?.localName === "textarea") {
        const [start, end, direction] = [el.selectionStart, el.selectionEnd, el.selectionDirection];
        restore = () => el.setSelectionRange(start, end, direction ?? undefined);
      }
    };
    doc.addEventListener("focusin", onFocusIn, true);
    try {
      await (await user()).tab({ shift: options?.shift });
    } finally {
      doc.removeEventListener("focusin", onFocusIn, true);
    }
    restore?.();
  },
  async __vitest_keyboard(text: string) {
    await keyboardWithEditingShortcuts(text);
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
 * In-process versions of a project's custom browser commands
 * (`test.browser.commands`), which run in the browser provider's process and
 * so are not available here. Call it from a setup file; `commands.name(...)`
 * from `vitest/browser` then calls `commands[name](...args)`.
 */
export function registerCommands(commands: Record<string, Handler>): void {
  Object.assign(custom, commands);
}

export async function dispatchCommand(name: string, args: unknown[]): Promise<unknown> {
  const handler = builtins[name] ?? custom[name];
  if (!handler) {
    throw new NeedsBrowserError(`browser command "${name}"`);
  }
  try {
    return await handler(...args);
  } finally {
    await providerLatency();
  }
}
