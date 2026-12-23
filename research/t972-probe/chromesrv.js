// persistent Chromium: reads JSON lines {css, line} on stdin, writes the gen968 geometry string per line
const { chromium } = require('playwright');
const readline = require('readline');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  const rl = readline.createInterface({ input: process.stdin });
  for await (const l of rl) {
    const { css, line } = JSON.parse(l);
    const [html, ...steps] = line.split('\t');
    let g = '';
    try {
      await page.setContent(`<!DOCTYPE html><style>${css}</style>${html}`);
      g = await page.evaluate((steps) => {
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
        const f = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
        return [...document.querySelectorAll('[id]')].map((e) => {
          const r = e.getBoundingClientRect();
          return `${e.id}=Some((${f(r.x)}, ${f(r.y)}, ${f(r.width)}, ${f(r.height)}));`;
        }).join('');
      }, steps);
    } catch (e) { g = 'ERR'; }
    process.stdout.write(g + '\n');
  }
  await browser.close();
})();
