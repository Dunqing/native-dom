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
    const rows = await page.evaluate((muts) => { const dump=(p)=>[...document.querySelectorAll("[id]")].map(e=>{const r=e.getBoundingClientRect();return `${p}${e.id} ${r.x} ${r.y} ${r.width} ${r.height}`}); let acc=dump("~0:");
      for (let i = 0; i + 1 < muts.length; i += 2) { { const e=document.getElementById(muts[i]), v=muts[i+1]; if (v[0]=='>') e.appendChild(document.getElementById(v.slice(1))); else if (v[0]=='@') { const j=v.indexOf('='); if (j<0) e.removeAttribute(v.slice(1)); else e.setAttribute(v.slice(1,j), v.slice(j+1)); } else e.setAttribute('style', v); } document.body.offsetWidth; acc.push(...dump(`~${i/2+1}:`)); }
      return [...acc, ...[...document.querySelectorAll('[id]')].map(e => {
      const r = e.getBoundingClientRect();
      return `${e.id} ${r.x} ${r.y} ${r.width} ${r.height}`;
    })]}, muts);
    for (const r of rows) out += `${n} ${r}\n`;
  }
  fs.writeFileSync(output, out);
  await browser.close();
})();
