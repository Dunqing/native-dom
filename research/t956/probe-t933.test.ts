import { it } from "vite-plus/test";
import fs from "node:fs";
import { type Node, Window } from "../index.js";
it("probe", () => {
  const { css, cases } = JSON.parse(fs.readFileSync(process.env.PROBE_CASES!, "utf8"));
  const out: Record<string, unknown> = {};
  for (const c of cases) {
    const window = new Window({ width: 800, height: 600, layout: true });
    const { document } = window;
    document.head.innerHTML = `<style>${css}</style>`;
    document.body.innerHTML = c.html;
    if (c.design) (document as any).designMode = "on";
    const at = (path: number[]): Node => path.reduce<Node>((n, i) => n.childNodes[i]!, document.body);
    const pathOf = (node: Node | null) => { const p: number[] = []; for (let n = node; n !== document.body; n = n!.parentNode) { if (!n?.parentNode) return null; p.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes, n)); } return p; };
    const s = window.getSelection()!;
    s.collapse(at(c.start[0]), c.start[1]);
    try {
      out[c.name] = c.steps.map((step: string) => { const [a, d, g] = step.split(" "); s.modify(a as any, d as any, g as any); return [step, [pathOf(s.anchorNode), s.anchorOffset], [pathOf(s.focusNode), s.focusOffset]]; });
    } catch (e) { out[c.name] = String(e); }
  }
  fs.writeFileSync(process.env.PROBE_OUT!, JSON.stringify(out));
});
