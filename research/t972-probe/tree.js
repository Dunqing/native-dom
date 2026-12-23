// usage: node final.js <cases.txt> <list: "n idx" lines> <out>: final DOM (body innerHTML) after the steps, as a static case file
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [input, list, output] = process.argv.slice(2);
  const lines = fs.readFileSync(input, 'utf8').split('\n');
  const css = lines.shift();
  const cs = lines.filter((l) => l.trim());
  const want = fs.readFileSync(list, 'utf8').split('\n').filter(Boolean).map(Number);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  let out = css + '\n';
  for (const n of want) {
    const [html, ...steps] = cs[n].split('\t');
    await page.setContent(`<!DOCTYPE html><style>${css}</style>${html}`);
    const h = await page.evaluate((steps) => {
      const det = {};
      const el = (id) => document.getElementById(id) || det[id];
      for (const step of steps) {
        for (const op of step.split(' ;; ').filter(Boolean)) {
          const f = op.split('|');
          if (f[0] === 's') el(f[1]).setAttribute('style', f[2]);
          else if (f[0] === 'a') el(f[1]).setAttribute(f[2], f[3]);
          else if (f[0] === 'r') el(f[1]).removeAttribute(f[2]);
          else if (f[0] === 'ap') el(f[1]).appendChild(el(f[2]));
          else if (f[0] === 'ib') el(f[1]).insertBefore(el(f[2]), el(f[3]));
          else if (f[0] === 'rm') { const e = el(f[1]); det[f[1]] = e; e.remove(); }
          else if (f[0] === 'tx') el(f[1]).textContent = f[2];
        }
        document.body.offsetWidth;
      }
      const m = {}; for (const e of document.querySelectorAll('[id]')) { let p = e.parentElement; while (p && !p.id) p = p.parentElement; m[e.id] = [p ? p.id : '', getComputedStyle(e).display, getComputedStyle(e).position, getComputedStyle(e).cssFloat]; } return JSON.stringify(m);

    }, steps);
    out += h + '\n';
  }
  fs.writeFileSync(output, out);
  await browser.close();
})();
