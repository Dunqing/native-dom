// A layout change by the boundary event handlers of the file's first real move counts for the
// next frame's hit test, as in Chromium 158: the panel a pointerenter handler shows under the
// mouse gets the hover. src/browser/index.test.ts runs this file in the threads pool, where
// its move is the first in its worker.
import { expect, test } from "vitest";
import { cdp } from "vitest/browser";

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

test("a panel the first move's pointerenter handler shows under the mouse gets the hover", async () => {
  document.body.innerHTML = `<style>div{position:absolute;left:0;top:0;width:100px;height:100px}</style>
    <div id=c></div><div id=panel style="display:none;z-index:2"></div>`;
  const log: string[] = [];
  for (const type of ["pointerover", "pointerout"]) {
    document.addEventListener(type, (e) => log.push(`${type} ${(e.target as Element).id}`), true);
  }
  document.getElementById("c")!.addEventListener("pointerenter", () => {
    document.getElementById("panel")!.style.display = "block";
  });
  await (cdp() as any).send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 50, y: 50 });
  for (let i = 0; i < 5; i++) await frame();
  expect(log).toEqual(["pointerover c", "pointerout c", "pointerover panel"]);
});
