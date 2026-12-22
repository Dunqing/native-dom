import { createRequire } from "node:module"; const { chromium } = createRequire(import.meta.url)("playwright");
import fs from "node:fs";
const { css, cases } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const b = await chromium.launch(); const page = await b.newPage();
for (const c of cases) { await page.goto("about:blank"); await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body>${c.html}</body></html>`);
  console.log(c.name, await page.evaluate((c) => { const n = c.start[0].reduce((n, i) => n.childNodes[i], document.body); return n.nodeName + ":" + n.textContent.slice(0, 10); }, c)); }
await b.close();
