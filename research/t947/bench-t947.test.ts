import { it } from "vite-plus/test";
import fs from "node:fs";
import { Window } from "../index.js";
it("bench", () => {
  const out: Record<string, number> = {};
  const para = (i: number) => `<p>paragraph ${i} with some words in it to fill a line</p>`;
  const many = (n: number) => Array.from({ length: n }, (_, i) => para(i)).join("");
  const setups: Record<string, string> = {
    longHost: `<div contenteditable>${many(400)}</div>${many(400)}`,
    hostAfterPage: `${many(400)}<div contenteditable>${many(50)}</div>${many(400)}`,
    widgetEnd: `<div contenteditable>${many(50)}<p contenteditable="false">w</p></div>${many(800)}`,
    nonEditable: many(400),
  };
  for (const [name, html] of Object.entries(setups)) {
    const window = new Window({ width: 800, height: 600, layout: true });
    const { document } = window;
    document.head.innerHTML = `<style>body { margin: 8px; font: 16px/20px "Courier New"; } p { margin: 10px 0; }</style>`;
    document.body.innerHTML = html;
    const host = document.querySelector("[contenteditable]") ?? document.body;
    const s = window.getSelection()!;
    const first = host.querySelector("p")!.firstChild!;
    // warm layout
    s.collapse(first, 3); s.modify("move", "forward", "line");
    const time = (key: string, f: () => void) => { const t = performance.now(); f(); out[`${name}.${key}`] = +(performance.now() - t).toFixed(1); };
    s.collapse(first, 3);
    time("down200", () => { for (let i = 0; i < 200; i++) s.modify("move", "forward", "line"); });
    const ps = host.querySelectorAll("p");
    const last = ps[ps.length - 1]!.firstChild!;
    s.collapse(last, Math.min(3, (last as any).length));
    time("downAtEnd50", () => { for (let i = 0; i < 50; i++) s.modify("move", "forward", "line"); });
    s.collapse(first, 3);
    time("upAtStart50", () => { for (let i = 0; i < 50; i++) s.modify("move", "backward", "line"); });
    out[`${name}.endNode`] = s.focusNode === first ? 1 : 0;
  }
  fs.writeFileSync(process.env.PROBE_OUT!, JSON.stringify(out));
});
