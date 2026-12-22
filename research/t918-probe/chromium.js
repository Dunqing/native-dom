const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [input, output] = process.argv.slice(2);
  const lines = fs.readFileSync(input, 'utf8').split('\n');
  const css = lines.shift();
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  let out = '';
  for (let n = 0; n < lines.length; n++) {
    if (!lines[n].trim()) continue;
    const [html, ...muts] = lines[n].split('\t');
    await page.setContent(`<!DOCTYPE html><style>${css}</style>${html}`);
    const rows = await page.evaluate((muts) => {
      for (let i = 0; i + 1 < muts.length; i += 2) { document.getElementById(muts[i]).setAttribute('style', muts[i+1]); document.body.offsetWidth; }
      return [...document.querySelectorAll('[id]')].map(e => {
      const r = e.getBoundingClientRect();
      return `${e.id} ${r.x} ${r.y} ${r.width} ${r.height}`;
    })}, muts);
    for (const r of rows) out += `${n} ${r}\n`;
  }
  fs.writeFileSync(output, out);
  await browser.close();
})();
