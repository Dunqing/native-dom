// Playwright's dragTo (userEvent.dragAndDrop, locator.dropTo): move to the source's action
// point and press, once the source passes the hover checks; then move to the target's
// action point and release, once the target passes them, with HTML drag and drop where
// the press starts a drag (input/drag.ts).
import { dragMove, dragRelease, notePress } from "../input/drag.js";
import { moveToAsync, press, release } from "../input/pointer.js";
import { actionable, hasLayout } from "./actionability.js";
import type { SelectorArg } from "./locate.js";
import { NeedsBrowserError, providerLatency } from "./support.js";

export async function dragAndDrop(source: SelectorArg, target: SelectorArg, options?: any) {
  const doc = (globalThis as any).document;
  if (!hasLayout(doc)) {
    throw new NeedsBrowserError(
      "userEvent.dragAndDrop without layout (it hit-tests the source and target points)"
    );
  }
  const from = await actionable(
    "dragTo",
    source,
    ["visible"],
    { ...options, position: options?.sourcePosition },
    true
  );
  const start = { x: from.point!.coords.clientX, y: from.point!.coords.clientY };
  await moveToAsync(from.point!.target, start);
  notePress(from.point!.target, start, press(from.point!.target, start));
  await providerLatency();
  const to = await actionable(
    "dragTo",
    target,
    ["visible"],
    { ...options, position: options?.targetPosition },
    true
  );
  const end = { x: to.point!.coords.clientX, y: to.point!.coords.clientY };
  await moveToAsync(to.point!.target, end);
  const dragging = dragMove(to.point!.target, end);
  await providerLatency();
  if (dragging) dragRelease(end);
  else release(to.point!.target, end);
}
