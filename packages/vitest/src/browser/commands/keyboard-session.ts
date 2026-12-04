import { caretControl, moveCaret, resetCaret } from "../input/caret.js";
import { Keyboard } from "../input/keyboard.js";
import { userInputHook } from "../input/pointer.js";

export { nextInputTask, releaseKeys, runKeyboard } from "../input/keyboard.js";

// Keyboard input goes through input/keyboard.ts, as Playwright sends it to Chromium. Keys
// held by one keyboard() or type() call stay down for the next, as in Vitest's provider
// (the client sends them back as state.unreleased), until released or the test ends.
// Loaded on a file's first keyboard action (keys.ts).
export const keyboard = new Keyboard({
  clipboard: clipboardShortcut,
  moveCaret(target, key, shift) {
    if (!caretControl(target)) return false;
    moveCaret(target, key, shift);
    return true;
  },
  otherKey() {
    resetCaret();
  }
});
/** Forgets the held keys between tests. */
export function resetKeyboard(): void {
  keyboard.reset();
}

// Ctrl+C, Ctrl+X and Ctrl+V copy, cut and paste through native-dom's editing, with the
// window's own clipboard (Vitest's userEvent.copy(), cut() and paste() send these chords).
async function clipboardShortcut(key: "c" | "x" | "v") {
  const command = key === "c" ? "copy" : key === "x" ? "cut" : "paste";
  await userInputHook()?.({ type: "clipboard", command });
}

/** Vitest's selectAll for {selectall}: the focused element's text. */
export function selectActive() {
  const element = (globalThis as any).document.activeElement;
  if (element && typeof element.select === "function") element.select();
}
