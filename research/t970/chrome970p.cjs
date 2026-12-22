// chrome970.cjs <in> <out>: replays gen970 cases in Chromium, prints final rects of [id] elements.
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [input, output] = process.argv.slice(2);
  const lines = fs.readFileSync(input, 'utf8').split('\n');
  const css = lines.shift();
  const browser = await chromium.launch();
  console.log(browser.version());
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  let out = '';
  for (let n = 0; n < lines.length; n++) {
    if (!lines[n].trim()) continue;
    const [html, ...muts] = lines[n].split('\t');
    await page.setContent(`<!DOCTYPE html><style>${css}</style>${html}`);
    const rows = await page.evaluate((muts) => {
      const $ = (i) => document.getElementById(i);
      for (let i = 0; i + 1 < muts.length; i += 2) {
        const e = $(muts[i]), v = muts[i + 1];
        if (v[0] == '>') e.appendChild($(v.slice(1)));
        else if (v[0] == '<') { const [c, r] = v.slice(1).split(','); e.insertBefore($(c), $(r)); }
        else if (v[0] == '@') { const j = v.indexOf('='); if (j < 0) e.removeAttribute(v.slice(1)); else e.setAttribute(v.slice(1, j), v.slice(j + 1)); }
        else e.setAttribute('style', v);
        document.body.offsetWidth;
      }
      return [...document.querySelectorAll('[id]')].map((e) => {
        if (!e.getClientRects().length) return `${e.id} none - none none`;
        const r = e.getBoundingClientRect();
        return `${e.id} ${r.x} ${r.y} ${r.width} ${r.height} ${e.parentElement.closest("[id]")?.id || "-"} ${getComputedStyle(e).display} ${getComputedStyle(e).float}`;
      });
    }, muts);
    for (const r of rows) out += `${n} ${r}\n`;
  }
  fs.writeFileSync(output, out);
  await browser.close();
})();
