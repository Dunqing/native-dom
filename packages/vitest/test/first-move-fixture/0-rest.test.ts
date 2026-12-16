// Leaves the mouse resting off the next file's markup, so that file starts under a resting
// mouse (src/browser/index.test.ts runs it first in one realm worker).
import { test } from "vitest";
import { cdp } from "vitest/browser";

test("the mouse rests at 300, 300", async () => {
  document.body.innerHTML = `<div style="width:500px;height:500px"></div>`;
  await (cdp() as any).send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 300, y: 300 });
});
