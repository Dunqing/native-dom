// Keyboard input as Vitest's Playwright provider gives it to Chromium: the key
// descriptions of Playwright's US layout (key, code, keyCode, location, text), held keys
// repeating, and Chromium 158's default actions for them, run through native-dom's
// user-input hook (text edits and undo with their beforeinput and input events, Tab's
// sequential navigation) or here (activation, implicit submission). Probed against
// Chromium 158; see docs/design/editing.md.

import { microtaskCheckpoint, nextTask } from "../commands/support.js";
import { controlKeyDefault, escapeDefault, keyboardScroll } from "./key-defaults.js";
import { controlOrMeta, dispatchInput, userClick, userInputHook } from "./pointer.js";

// nextTask uses Node's own setImmediate, taken when the eagerly loaded support.ts loads, before a
// test's fake timers can replace it: this module loads on a file's first keyboard action.
/**
 * A keyboard action reaches the page as input after the page's pending microtasks and
 * the tasks queued before it, as Playwright's does (a component that selects its first
 * item after mounting has done so by the first key). Once per action, not per key: a
 * task per key event kept Vuetify's browser suite about 130 MB higher at its peak.
 */
export const nextInputTask = nextTask;

type LayoutEntry = [
  keyCode: number,
  key: string,
  extra?: { s?: string; sc?: number; w?: number; l?: number; t?: string }
];

// playwright-core's USKeyboardLayout (server/usKeyboardLayout.ts), by code.
const US_LAYOUT: Record<string, LayoutEntry> = {
  Escape: [27, "Escape"],
  F1: [112, "F1"],
  F2: [113, "F2"],
  F3: [114, "F3"],
  F4: [115, "F4"],
  F5: [116, "F5"],
  F6: [117, "F6"],
  F7: [118, "F7"],
  F8: [119, "F8"],
  F9: [120, "F9"],
  F10: [121, "F10"],
  F11: [122, "F11"],
  F12: [123, "F12"],
  Backquote: [192, "`", { s: "~" }],
  Digit1: [49, "1", { s: "!" }],
  Digit2: [50, "2", { s: "@" }],
  Digit3: [51, "3", { s: "#" }],
  Digit4: [52, "4", { s: "$" }],
  Digit5: [53, "5", { s: "%" }],
  Digit6: [54, "6", { s: "^" }],
  Digit7: [55, "7", { s: "&" }],
  Digit8: [56, "8", { s: "*" }],
  Digit9: [57, "9", { s: "(" }],
  Digit0: [48, "0", { s: ")" }],
  Minus: [189, "-", { s: "_" }],
  Equal: [187, "=", { s: "+" }],
  Backslash: [220, "\\", { s: "|" }],
  Backspace: [8, "Backspace"],
  Tab: [9, "Tab"],
  KeyQ: [81, "q", { s: "Q" }],
  KeyW: [87, "w", { s: "W" }],
  KeyE: [69, "e", { s: "E" }],
  KeyR: [82, "r", { s: "R" }],
  KeyT: [84, "t", { s: "T" }],
  KeyY: [89, "y", { s: "Y" }],
  KeyU: [85, "u", { s: "U" }],
  KeyI: [73, "i", { s: "I" }],
  KeyO: [79, "o", { s: "O" }],
  KeyP: [80, "p", { s: "P" }],
  BracketLeft: [219, "[", { s: "{" }],
  BracketRight: [221, "]", { s: "}" }],
  CapsLock: [20, "CapsLock"],
  KeyA: [65, "a", { s: "A" }],
  KeyS: [83, "s", { s: "S" }],
  KeyD: [68, "d", { s: "D" }],
  KeyF: [70, "f", { s: "F" }],
  KeyG: [71, "g", { s: "G" }],
  KeyH: [72, "h", { s: "H" }],
  KeyJ: [74, "j", { s: "J" }],
  KeyK: [75, "k", { s: "K" }],
  KeyL: [76, "l", { s: "L" }],
  Semicolon: [186, ";", { s: ":" }],
  Quote: [222, "'", { s: '"' }],
  Enter: [13, "Enter", { t: "\r" }],
  ShiftLeft: [160, "Shift", { w: 16, l: 1 }],
  KeyZ: [90, "z", { s: "Z" }],
  KeyX: [88, "x", { s: "X" }],
  KeyC: [67, "c", { s: "C" }],
  KeyV: [86, "v", { s: "V" }],
  KeyB: [66, "b", { s: "B" }],
  KeyN: [78, "n", { s: "N" }],
  KeyM: [77, "m", { s: "M" }],
  Comma: [188, ",", { s: "<" }],
  Period: [190, ".", { s: ">" }],
  Slash: [191, "/", { s: "?" }],
  ShiftRight: [161, "Shift", { w: 16, l: 2 }],
  ControlLeft: [162, "Control", { w: 17, l: 1 }],
  MetaLeft: [91, "Meta", { l: 1 }],
  AltLeft: [164, "Alt", { w: 18, l: 1 }],
  Space: [32, " "],
  AltRight: [165, "Alt", { w: 18, l: 2 }],
  AltGraph: [225, "AltGraph"],
  MetaRight: [92, "Meta", { l: 2 }],
  ContextMenu: [93, "ContextMenu"],
  ControlRight: [163, "Control", { w: 17, l: 2 }],
  PrintScreen: [44, "PrintScreen"],
  ScrollLock: [145, "ScrollLock"],
  Pause: [19, "Pause"],
  PageUp: [33, "PageUp"],
  PageDown: [34, "PageDown"],
  Insert: [45, "Insert"],
  Delete: [46, "Delete"],
  Home: [36, "Home"],
  End: [35, "End"],
  ArrowLeft: [37, "ArrowLeft"],
  ArrowUp: [38, "ArrowUp"],
  ArrowRight: [39, "ArrowRight"],
  ArrowDown: [40, "ArrowDown"],
  AudioVolumeMute: [173, "AudioVolumeMute"],
  AudioVolumeDown: [174, "AudioVolumeDown"],
  AudioVolumeUp: [175, "AudioVolumeUp"],
  MediaTrackNext: [176, "MediaTrackNext"],
  MediaTrackPrevious: [177, "MediaTrackPrevious"],
  MediaPlayPause: [179, "MediaPlayPause"],
  NumLock: [144, "NumLock"],
  NumpadDivide: [111, "/", { l: 3 }],
  NumpadMultiply: [106, "*", { l: 3 }],
  NumpadSubtract: [109, "-", { l: 3 }],
  Numpad7: [36, "Home", { s: "7", sc: 103, l: 3 }],
  Numpad8: [38, "ArrowUp", { s: "8", sc: 104, l: 3 }],
  Numpad9: [33, "PageUp", { s: "9", sc: 105, l: 3 }],
  Numpad4: [37, "ArrowLeft", { s: "4", sc: 100, l: 3 }],
  Numpad5: [12, "Clear", { s: "5", sc: 101, l: 3 }],
  Numpad6: [39, "ArrowRight", { s: "6", sc: 102, l: 3 }],
  NumpadAdd: [107, "+", { l: 3 }],
  Numpad1: [35, "End", { s: "1", sc: 97, l: 3 }],
  Numpad2: [40, "ArrowDown", { s: "2", sc: 98, l: 3 }],
  Numpad3: [34, "PageDown", { s: "3", sc: 99, l: 3 }],
  Numpad0: [45, "Insert", { s: "0", sc: 96, l: 3 }],
  NumpadDecimal: [46, "Delete", { s: ".", sc: 110, l: 3 }],
  NumpadEnter: [13, "Enter", { l: 3, t: "\r" }]
};

interface KeyDescription {
  key: string;
  keyCode: number;
  keyCodeWithoutLocation: number;
  code: string;
  text: string;
  location: number;
  shifted?: KeyDescription;
}

// Playwright's aliases: a key name standing for a code.
const ALIASES: Record<string, string[]> = {
  ShiftLeft: ["Shift"],
  ControlLeft: ["Control"],
  AltLeft: ["Alt"],
  MetaLeft: ["Meta"],
  Enter: ["\n", "\r"]
};

/** Playwright's layout closure: codes, aliases, and the keys of unlocated codes. */
function buildLayout(): Map<string, KeyDescription> {
  const result = new Map<string, KeyDescription>();
  for (const [code, [keyCode, key, extra = {}]] of Object.entries(US_LAYOUT)) {
    const description: KeyDescription = {
      key,
      keyCode,
      keyCodeWithoutLocation: extra.w ?? keyCode,
      code,
      text: key.length === 1 ? key : (extra.t ?? ""),
      location: extra.l ?? 0
    };
    let shifted: KeyDescription | undefined;
    if (extra.s) {
      shifted = { ...description, key: extra.s, text: extra.s };
      if (extra.sc) {
        shifted.keyCode = extra.sc;
        shifted.keyCodeWithoutLocation = extra.sc;
      }
    }
    result.set(code, { ...description, shifted });
    for (const alias of ALIASES[code] ?? []) result.set(alias, description);
    if (extra.l) continue;
    if (key.length === 1) result.set(key, description);
    if (shifted) result.set(shifted.key, { ...shifted, shifted: undefined });
  }
  return result;
}

let layout: Map<string, KeyDescription> | undefined;
const MODIFIERS = ["Alt", "Control", "Meta", "Shift"];

/** Whether Playwright knows `key` (Vitest's VALID_KEYS); others are typed with insertText. */
export function isLayoutKey(key: string): boolean {
  return key === "ControlOrMeta" || (layout ??= buildLayout()).has(key);
}

export interface KeyboardHooks {
  /** Copy, cut and paste through the platform clipboard shortcuts. */
  clipboard(key: "c" | "x" | "v"): Promise<void>;
  /**
   * Arrow keys, Home, End, PageUp and PageDown (with Control: by word or to the ends) in
   * a text control or editing host; false when `target` isn't one.
   */
  moveCaret(target: Element, key: string, shift: boolean, control: boolean): boolean;
  /** Closes a caret move's vertical goal column on other keys. */
  otherKey(): void;
}

const w = globalThis as any;

function deepActiveElement(): Element {
  const doc = w.document;
  let active: Element | null = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active ?? doc.body ?? doc.documentElement;
}

const HTML = "http://www.w3.org/1999/xhtml";
const NAVIGATION_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown"
]);
const BUTTON_INPUT_TYPES = new Set(["button", "submit", "reset", "image", "checkbox", "radio"]);
// The fields that block implicit submission (HTML Standard), and those Enter submits from.
const SUBMITTING_INPUT_TYPES = new Set([
  "text",
  "search",
  "url",
  "tel",
  "email",
  "password",
  "date",
  "month",
  "week",
  "time",
  "datetime-local",
  "number"
]);
// Enter submits from those fields and, in Chromium 158, from a checkbox, radio or range.
const ENTER_SUBMITS_INPUT_TYPES = new Set([
  ...SUBMITTING_INPUT_TYPES,
  "checkbox",
  "radio",
  "range"
]);

function isHtml(element: Element, name: string): boolean {
  return element.localName === name && element.namespaceURI === HTML;
}

/** Elements Space activates on keyup, and Enter on keypress (but checkbox and radio). */
function isButtonLike(element: Element): boolean {
  if (isHtml(element, "button") || isHtml(element, "summary")) return true;
  return isHtml(element, "input") && BUTTON_INPUT_TYPES.has((element as any).type);
}

function isEditable(element: Element): boolean {
  return (
    isHtml(element, "textarea") ||
    (isHtml(element, "input") && !BUTTON_INPUT_TYPES.has((element as any).type)) ||
    Boolean((element as any).isContentEditable)
  );
}

// Inputs that aren't button-like but have no text either: navigation keys scroll past them.
const NON_TEXT_INPUT_TYPES = new Set(["file", "color", "range", "hidden"]);

/** A field that takes navigation keys for its caret: editable, but not file or color. */
function isTextField(element: Element): boolean {
  return (
    isEditable(element) &&
    !(isHtml(element, "input") && NON_TEXT_INPUT_TYPES.has((element as any).type))
  );
}

/**
 * Enter in a form field: the form's default button gets a click (which submits), or with
 * none, a form with at most one field that blocks implicit submission submits.
 */
function implicitSubmission(input: Element): void {
  const form = (input as any).form;
  if (!form || !ENTER_SUBMITS_INPUT_TYPES.has((input as any).type)) return;
  const controls: Element[] = [...form.elements];
  const submitter = controls.find(
    (control) =>
      (isHtml(control, "button") && (control as any).type === "submit") ||
      (isHtml(control, "input") && ["submit", "image"].includes((control as any).type))
  );
  if (submitter) {
    if (!(submitter as any).disabled) userClick(submitter as HTMLElement);
    return;
  }
  const blocking = controls.filter(
    (control) => isHtml(control, "input") && SUBMITTING_INPUT_TYPES.has((control as any).type)
  );
  if (blocking.length <= 1) form.requestSubmit();
}

export class Keyboard {
  readonly pressedModifiers = new Set<string>();
  readonly #pressedKeys = new Set<string>();
  readonly #hooks: KeyboardHooks;
  // The element a Space keydown armed (made active): its keyup activates it, as in
  // Chromium, where a cancelled keydown or a focus move in between leaves it inactive.
  #spaceActive: Element | null = null;

  constructor(hooks: KeyboardHooks) {
    this.#hooks = hooks;
  }

  reset(): void {
    this.#spaceActive = null;
    this.pressedModifiers.clear();
    this.#pressedKeys.clear();
  }

  #description(name: string): KeyDescription {
    const key = name === "ControlOrMeta" ? controlOrMeta() : name;
    let description = (layout ??= buildLayout()).get(key);
    if (!description) throw new Error(`Unknown key: "${key}"`);
    if (this.pressedModifiers.has("Shift") && description.shifted) {
      description = description.shifted;
    }
    const modifiers = this.pressedModifiers;
    if (modifiers.size > 1 || (!modifiers.has("Shift") && modifiers.size === 1)) {
      return { ...description, text: "" };
    }
    return description;
  }

  #init(description: KeyDescription, keyCode: number, repeat = false) {
    const held = this.pressedModifiers;
    return {
      key: description.key,
      code: description.code,
      keyCode,
      location: description.location,
      repeat,
      altKey: held.has("Alt"),
      ctrlKey: held.has("Control"),
      metaKey: held.has("Meta"),
      shiftKey: held.has("Shift"),
      bubbles: true,
      cancelable: true,
      composed: true,
      view: w.document?.defaultView ?? null
    };
  }

  /** Playwright's keyboard.down: keydown, keypress for a key with text, and their default actions. */
  async down(name: string): Promise<void> {
    const description = this.#description(name);
    const repeat = this.#pressedKeys.has(description.code);
    this.#pressedKeys.add(description.code);
    if (MODIFIERS.includes(description.key)) this.pressedModifiers.add(description.key);
    const text = description.text;
    const target = deepActiveElement();
    const hook = userInputHook();
    hook?.({
      type: "keydown",
      key: description.key,
      ctrlKey: this.pressedModifiers.has("Control"),
      metaKey: this.pressedModifiers.has("Meta"),
      altKey: this.pressedModifiers.has("Alt")
    });
    const KeyboardEventCtor = w.KeyboardEvent;
    const keydown = new KeyboardEventCtor(
      "keydown",
      this.#init(description, description.keyCodeWithoutLocation, repeat)
    );
    if (!dispatchInput(target, keydown)) return;
    // Chromium's microtask checkpoint before the default action (docs/design/editing.md).
    await microtaskCheckpoint();
    // Space activates with modifiers held too (Chromium 158: Shift, Control, Alt, Meta).
    if (description.key === " ") {
      // Its default action makes a button-like control :active until the keyup's.
      hook?.({ type: "keyActive", target, active: true });
      if (isButtonLike(target)) this.#spaceActive = target;
    }
    if (!MODIFIERS.includes(description.key) && !NAVIGATION_KEYS.has(description.key)) {
      this.#hooks.otherKey();
    }
    if (await this.#keydownDefault(description, deepActiveElement())) return;
    if (!text) return;
    // keypress goes to the element focused now, with the character's code.
    const pressTarget = deepActiveElement();
    const charCode = text.charCodeAt(0);
    const keypress = new KeyboardEventCtor("keypress", {
      ...this.#init(description, charCode, repeat),
      charCode
    });
    if (!dispatchInput(pressTarget, keypress)) return;
    this.#keypressDefault(text, deepActiveElement());
  }

  /** Playwright's keyboard.up: keyup, and Space's activation. */
  async up(name: string): Promise<void> {
    const description = this.#description(name);
    if (MODIFIERS.includes(description.key)) this.pressedModifiers.delete(description.key);
    this.#pressedKeys.delete(description.code);
    const target = deepActiveElement();
    const KeyboardEventCtor = w.KeyboardEvent;
    const keyup = new KeyboardEventCtor(
      "keyup",
      this.#init(description, description.keyCodeWithoutLocation)
    );
    // Space activates a button, checkbox or radio button on release.
    const armed = description.key === " " ? this.#spaceActive : null;
    if (description.key === " ") this.#spaceActive = null;
    if (!dispatchInput(target, keyup)) return;
    // The keyup's default action ends :active before the click (a cancelled keyup keeps it).
    if (description.key === " ") userInputHook()?.({ type: "keyActive", target, active: false });
    if (armed === target) userClick(target as HTMLElement);
  }

  /** Playwright's keyboard.insertText: an insertText edit with no key events. */
  async insertText(text: string): Promise<void> {
    userInputHook()?.({ type: "edit", inputType: "insertText", data: text });
  }

  async press(name: string): Promise<void> {
    await this.down(name);
    await this.up(name);
  }

  /** Chromium's keydown default actions; true when the key is used up (no keypress). */
  async #keydownDefault(description: KeyDescription, target: Element): Promise<boolean> {
    const hook = userInputHook();
    const held = this.pressedModifiers;
    const control = held.has("Control");
    const other = held.has("Alt") || held.has("Meta");
    const key = description.key;
    if (key === "Tab" && !control && !other) {
      hook?.({ type: "tab", shift: held.has("Shift") });
      return true;
    }
    if ((key === "Backspace" || key === "Delete") && !other) {
      const backward = key === "Backspace";
      const inputType = control
        ? backward
          ? "deleteWordBackward"
          : "deleteWordForward"
        : backward
          ? "deleteContentBackward"
          : "deleteContentForward";
      hook?.({ type: "edit", inputType });
      return true;
    }
    if (NAVIGATION_KEYS.has(key) && !other) {
      if (controlKeyDefault(target, key, held)) return true;
      // Text fields without the selection API (email, number, date) keep the keys too.
      const moved = this.#hooks.moveCaret(target, key, held.has("Shift"), control);
      if (!moved && !isTextField(target) && held.size === 0) keyboardScroll(target, key);
      return true;
    }
    if (key === "Escape" && held.size === 0) escapeDefault(target);
    if (description.code.startsWith("Key") && held.size !== 0) {
      const letter = description.code.slice(3).toLowerCase();
      if (letter === "a" && control && held.size === 1) {
        hook?.({ type: "selectAll" });
        return true;
      }
      const shortcut = control || held.has(controlOrMeta());
      const shift = held.has("Shift");
      if (letter === "z" && shortcut && held.size === (shift ? 2 : 1)) {
        hook?.({ type: "history", redo: shift });
        return true;
      }
      if ((letter === "c" || letter === "x" || letter === "v") && shortcut && held.size === 1) {
        await this.#hooks.clipboard(letter);
        return true;
      }
    }
    // Enter on a link follows it on keydown, with no keypress.
    if (
      key === "Enter" &&
      (isHtml(target, "a") || isHtml(target, "area")) &&
      target.hasAttribute("href")
    ) {
      userClick(target as HTMLElement);
      return true;
    }
    return false;
  }

  /** Chromium's keypress default actions: typing, Enter. */
  #keypressDefault(text: string, target: Element): void {
    const hook = userInputHook();
    if (text === "\r") {
      if (isHtml(target, "input")) {
        if (isButtonLike(target)) {
          // Enter on a checkbox or radio submits its form, as from a text field.
          if (["checkbox", "radio"].includes((target as any).type)) implicitSubmission(target);
          else userClick(target as HTMLElement);
          return;
        }
        // An input's Enter fires beforeinput (insertLineBreak), then submits the form.
        if (hook?.({ type: "edit", inputType: "insertLineBreak" }) !== "canceled") {
          implicitSubmission(target);
        }
        return;
      }
      if (isHtml(target, "button") || isHtml(target, "summary")) {
        userClick(target as HTMLElement);
        return;
      }
      if (isEditable(target)) {
        const inputType =
          isHtml(target, "textarea") || this.pressedModifiers.has("Shift")
            ? "insertLineBreak"
            : "insertParagraph";
        hook?.({ type: "edit", inputType });
      }
      return;
    }
    if (text === " " && isButtonLike(target)) return;
    hook?.({ type: "edit", inputType: "insertText", data: text });
  }
}

// --- Vitest's keyboard text (user-event's syntax) ---

// user-event's default key map, as Vitest's parseKeyDef reads it: keys named in braces
// match it ignoring case (so {enter} is Enter and {A} is a), codes in brackets too.
const KEY_MAP: Array<{ code: string; key: string }> = [
  ..."0123456789".split("").map((c) => ({ code: `Digit${c}`, key: c })),
  ...")!@#$%^&*(".split("").map((c, i) => ({ code: `Digit${i}`, key: c })),
  ..."abcdefghijklmnopqrstuvwxyz".split("").map((c) => ({ code: `Key${c.toUpperCase()}`, key: c })),
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((c) => ({ code: `Key${c}`, key: c })),
  { code: "BracketLeft", key: "[" },
  { code: "BracketLeft", key: "{" },
  { code: "BracketRight", key: "]" },
  { code: "BracketRight", key: "}" },
  { code: "Space", key: " " },
  { code: "AltLeft", key: "Alt" },
  { code: "AltRight", key: "Alt" },
  { code: "ShiftLeft", key: "Shift" },
  { code: "ShiftRight", key: "Shift" },
  { code: "ControlLeft", key: "Control" },
  { code: "ControlRight", key: "Control" },
  { code: "MetaLeft", key: "Meta" },
  { code: "MetaRight", key: "Meta" },
  { code: "OSLeft", key: "OS" },
  { code: "OSRight", key: "OS" },
  { code: "ContextMenu", key: "ContextMenu" },
  { code: "Tab", key: "Tab" },
  { code: "CapsLock", key: "CapsLock" },
  { code: "Backspace", key: "Backspace" },
  { code: "Enter", key: "Enter" },
  { code: "Escape", key: "Escape" },
  { code: "ArrowUp", key: "ArrowUp" },
  { code: "ArrowDown", key: "ArrowDown" },
  { code: "ArrowLeft", key: "ArrowLeft" },
  { code: "ArrowRight", key: "ArrowRight" },
  { code: "Home", key: "Home" },
  { code: "End", key: "End" },
  { code: "Delete", key: "Delete" },
  { code: "PageUp", key: "PageUp" },
  { code: "PageDown", key: "PageDown" },
  { code: "Fn", key: "Fn" },
  { code: "Symbol", key: "Symbol" },
  { code: "AltRight", key: "AltGraph" }
];

export interface KeyAction {
  key: string;
  releasePrevious: boolean;
  releaseSelf: boolean;
  repeat: number;
}

/** user-event's keyboard syntax, as Vitest's parseKeyDef reads it. */
export function parseKeyDef(text: string): KeyAction[] {
  const actions: KeyAction[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index]!;
    const bracket = char === "{" || char === "[" ? char : "";
    if (!bracket || text[index + 1] === bracket) {
      // A plain character, or a doubled bracket standing for itself.
      const key = bracket || char;
      actions.push({ key: mapKey("", key), releasePrevious: false, releaseSelf: true, repeat: 1 });
      index += bracket ? 2 : 1;
      continue;
    }
    const close = bracket === "{" ? "}" : "]";
    const match = /^(\/)?([^/>}\]]+|[}\]])(>\d*)?(\/)?/.exec(text.slice(index + 1));
    if (!match || text[index + 1 + match[0].length] !== close) {
      throw new Error(
        `Expected key descriptor but found "${text[index + 1] ?? ""}" in "${text}"\n    See https://testing-library.com/docs/user-event/keyboard\n    for more information about how userEvent parses your input.`
      );
    }
    const [, releasePrevious, descriptor, repeatModifier, releaseSelfModifier] = match;
    actions.push({
      key: mapKey(bracket, descriptor!),
      releasePrevious: Boolean(releasePrevious),
      repeat: repeatModifier ? Math.max(Number(repeatModifier.slice(1)) || 1, 1) : 1,
      releaseSelf: releaseSelfModifier ? true : !repeatModifier
    });
    index += 1 + match[0].length + 1;
  }
  return actions;
}

function mapKey(bracket: string, descriptor: string): string {
  const lower = descriptor.toLowerCase();
  const found = KEY_MAP.find((entry) =>
    bracket === "["
      ? entry.code.toLowerCase() === lower
      : bracket === "{"
        ? entry.key.toLowerCase() === lower
        : entry.key === descriptor
  );
  if (found) return found.key;
  return bracket === "[" ? "Unknown" : descriptor;
}

/**
 * Vitest's Playwright keyboardImplementation: each key goes down (`repeat` times) and,
 * unless held, up; keys Playwright doesn't know are typed with insertText. `pressed`
 * holds the keys still down between calls.
 */
export async function runKeyboard(
  keyboard: Keyboard,
  pressed: Set<string>,
  text: string,
  selectAll: () => void,
  skipRelease: boolean
): Promise<void> {
  await nextInputTask();
  for (const { releasePrevious, releaseSelf, repeat, key } of parseKeyDef(text)) {
    if (pressed.has(key)) {
      if (isLayoutKey(key)) await keyboard.up(key);
      pressed.delete(key);
    }
    if (releasePrevious) continue;
    if (key === "selectall") {
      selectAll();
      continue;
    }
    for (let i = 1; i <= repeat; i++) {
      if (isLayoutKey(key)) await keyboard.down(key);
      else await keyboard.insertText(key);
    }
    if (releaseSelf) {
      if (isLayoutKey(key)) await keyboard.up(key);
    } else {
      pressed.add(key);
    }
  }
  if (!skipRelease) await releaseKeys(keyboard, pressed);
}

/** Releases held keys, as Vitest's Playwright provider does (keyup for layout keys). */
export async function releaseKeys(keyboard: Keyboard, keys: Iterable<string>): Promise<void> {
  for (const key of keys) if (isLayoutKey(key)) await keyboard.up(key);
  if (keys instanceof Set) keys.clear();
}
