// Chromium 158 ignores a z-index change under the mouse: its fake mouse move doesn't see paint
// order. src/browser/index.test.ts runs this file in the threads pool, where its move is the
// first in its worker and installs the resting mouse's hit testing, and after 0-rest.test.ts
// in one realm worker, where the file starts under the resting mouse.
import { expect, test } from "vitest";
import { cdp } from "vitest/browser";

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

test("a z-index change under the resting mouse keeps the hover", async () => {
  document.body.innerHTML = `<style>div{position:absolute;width:100px;height:100px}</style>
    <div id=c style="left:0;top:0;z-index:2"></div>
    <div id=d style="left:50px;top:50px;z-index:1"></div>`;
  const log: string[] = [];
  for (const type of ["pointerover", "pointerout", "mouseover", "mouseout"]) {
    document.addEventListener(type, (e) => log.push(`${type} ${(e.target as Element).id}`), true);
  }
  await (cdp() as any).send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 51, y: 51 });
  await new Promise((resolve) => setTimeout(resolve, 100));
  log.length = 0;
  document.getElementById("d")!.style.zIndex = "3";
  for (let i = 0; i < 5; i++) await frame();
  expect(log).toEqual([]);
  expect(document.getElementById("c")!.matches(":hover")).toBe(true);
});
