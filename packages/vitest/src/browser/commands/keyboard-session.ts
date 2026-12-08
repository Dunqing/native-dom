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
  moveCaret(target, key, shift, control) {
    if (caretControl(target)) {
      moveCaret(target, key, shift, control);
      return true;
    }
    if (!(target as any).isContentEditable) return false;
    moveEditableCaret(key, shift, control);
    return true;
  },
  otherKey() {
    resetCaret();
  }
});
// Caret moves in an editing host, through Selection.modify (line moves need layout).
const EDITABLE_MOVES: Record<string, [direction: string, granularity: string, word?: string]> = {
  ArrowLeft: ["backward", "character", "word"],
  ArrowRight: ["forward", "character", "word"],
  ArrowUp: ["backward", "line", "paragraph"],
  ArrowDown: ["forward", "line", "paragraph"],
  Home: ["backward", "lineboundary", "documentboundary"],
  End: ["forward", "lineboundary", "documentboundary"]
};

function moveEditableCaret(key: string, shift: boolean, control: boolean): void {
  const move = EDITABLE_MOVES[key];
  const selection = (globalThis as any).getSelection?.();
  if (!move || !selection?.rangeCount) return;
  const [direction, granularity, wordGranularity] = move;
  // Left and Right without Shift collapse a selection to its start or end, as Chromium.
  if (!shift && !control && !selection.isCollapsed && granularity === "character") {
    if (direction === "backward") selection.collapseToStart();
    else selection.collapseToEnd();
    return;
  }
  selection.modify(shift ? "extend" : "move", direction, control ? wordGranularity : granularity);
}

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
