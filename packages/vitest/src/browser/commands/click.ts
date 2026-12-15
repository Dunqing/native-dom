// Playwright's click and dblclick, and clicks at a point, through input/pointer.ts.
import { controlOrMeta, moveToAsync, press, release, setModifiers } from "../input/pointer.js";
import { actInTurn, deepElementFromPoint } from "./actionability.js";
import { keyboardSession, loadedKeyboard } from "./keys.js";
import {
  focusTester,
  inputAction,
  inputTurn,
  microtaskCheckpoint,
  NeedsBrowserError
} from "./support.js";

// Playwright's keyboard.ensureModifiers around an action with `modifiers`: holds exactly
// those modifier keys down (keydown for each not held, keyup for each held but not
// listed), then restores the keys held before.
const MODIFIER_KEYS = ["Alt", "Control", "Meta", "Shift"];
async function withModifiers(modifiers: string[] | undefined, action: () => Promise<void>) {
  if (!modifiers) return action();
  const wanted = modifiers.map(modifierKey);
  const { keyboard } = await keyboardSession();
  const ensure = async (keys: string[]) => {
    for (const key of MODIFIER_KEYS) {
      const down = keyboard.pressedModifiers.has(key);
      if (keys.includes(key) && !down) await keyboard.down(key);
      else if (!keys.includes(key) && down) await keyboard.up(key);
    }
  };
  const restore = [...keyboard.pressedModifiers];
  await ensure(wanted);
  try {
    await action();
  } finally {
    await ensure(restore);
  }
}

/** A mouse click at client coordinates on the element hit there, as Playwright's page.mouse.click does. */
export function clickAtPoint(x: number, y: number): Promise<void> {
  return inputAction((ticket) =>
    inputTurn(ticket, () => {
      const target = deepElementFromPoint((globalThis as any).document, x, y);
      if (!target) throw new NeedsBrowserError("click at coordinates outside the viewport");
      return clickTarget(target, { x, y }, 0, 1);
    })
  );
}

// Between a click's press and release, as many microtask levels as a task would let
// run in practice (nextTask() ran here before), without running one.
const PRESS_CHECKPOINT_LEVELS = 64;

// Playwright's click sends the move, the press and the release together, and Chromium
// dispatches each from an empty stack without running a task in between: a timer, a
// message or an animation frame that pointerdown queues runs after the click (checked
// in Chromium 158 with Playwright 1.66). The modifiers are the keys the keyboard holds
// (with the action's `modifiers` held around it, withModifiers()).
async function clickTarget(
  target: Element,
  point: { x: number; y: number },
  button: number,
  clicks: number
) {
  const held = loadedKeyboard()?.pressedModifiers;
  setModifiers({
    ctrlKey: held?.has("Control"),
    shiftKey: held?.has("Shift"),
    altKey: held?.has("Alt"),
    metaKey: held?.has("Meta")
  });
  try {
    // Playwright moves the mouse to the point once, then presses and releases there.
    await moveToAsync(target, point);
    for (let count = 1; count <= clicks; count++) {
      press(target, point, button, count);
      await microtaskCheckpoint(PRESS_CHECKPOINT_LEVELS);
      release(target, point, button, count);
      if (count < clicks) await microtaskCheckpoint(PRESS_CHECKPOINT_LEVELS);
    }
  } finally {
    setModifiers({});
  }
}

const modifierKey = (m: string) => (m === "ControlOrMeta" ? controlOrMeta() : m);

// Playwright's click, dblclick and click({ clickCount }): wait until the element
// is visible, enabled and receives events at the action point, then press and
// release there `clicks` times.
export function clickAction(action: string, selector: any, options: any, clicks: number) {
  const button = options?.button === "right" ? 2 : options?.button === "middle" ? 1 : 0;
  return inputAction((ticket) =>
    actInTurn(ticket, action, selector, ["visible", "enabled"], options, (element, point) => {
      const target = point ? point.target : element;
      const at = point ? { x: point.coords.clientX, y: point.coords.clientY } : { x: 0, y: 0 };
      focusTester();
      // Playwright holds the modifiers down (keydown, keyup) around the click.
      return withModifiers(options?.modifiers, () => clickTarget(target, at, button, clicks));
    })
  );
}
