import { createRequire } from "node:module"; const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
const [casesPath, outPath] = process.argv.slice(2);
const { css, cases } = JSON.parse(fs.readFileSync(casesPath, "utf8"));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
const out = {};
for (const c of cases) {
  await page.goto("about:blank");
  await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body>${c.html}</body></html>`);
  try { out[c.name] = await page.evaluate(([c]) => {
    const at = (path) => path.reduce((n, i) => n.childNodes[i], document.body);
    const pathOf = (node) => { const p = []; for (let n = node; n !== document.body; n = n.parentNode) { if (!n?.parentNode) return null; p.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes, n)); } return p; };
    const s = getSelection();
    if (c.design) document.designMode = "on";
    const host = at(c.start[0]); (host.nodeType === 1 ? host : host.parentElement)?.closest?.("[contenteditable]")?.focus();
    s.collapse(at(c.start[0]), c.start[1]);
    return c.steps.map((step) => { const [a, d, g] = step.split(" "); s.modify(a, d, g); return [step, [pathOf(s.anchorNode), s.anchorOffset], [pathOf(s.focusNode), s.focusOffset]]; });
  }, [c]); } catch (e) { out[c.name] = String(e).slice(0, 80); console.error(c.name, String(e).slice(0, 80)); }
}
await browser.close();
fs.writeFileSync(outPath, JSON.stringify(out));
