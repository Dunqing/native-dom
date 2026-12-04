// Playwright's click and dblclick, and clicks at a point, through input/pointer.ts.
import { controlOrMeta, moveTo, press, release, setModifiers } from "../input/pointer.js";
import { actionable, deepElementFromPoint } from "./actionability.js";
import { keyboardSession, loadedKeyboard } from "./keys.js";
import { NeedsBrowserError, realSetImmediate } from "./support.js";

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
export async function clickAtPoint(x: number, y: number): Promise<void> {
  const doc = (globalThis as any).document;
  const target = deepElementFromPoint(doc, x, y);
  if (!target) throw new NeedsBrowserError("click at coordinates outside the viewport");
  await clickTarget(target, { x, y }, 0, 1);
}

// Playwright's click sends the move, the press and the release as separate
// input events, so the page runs a task's worth of work (Vue's watchers, for
// one) between them. The modifiers are the keys the keyboard holds (with the action's
// `modifiers` held around it, withModifiers()).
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

const modifierKey = (m: string) => (m === "ControlOrMeta" ? controlOrMeta() : m);

// Playwright's click, dblclick and click({ clickCount }): wait until the element
// is visible, enabled and receives events at the action point, then press and
// release there `clicks` times.
export async function clickAction(action: string, selector: any, options: any, clicks: number) {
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
  await withModifiers(options?.modifiers, () => clickTarget(target, at, button, clicks));
}
