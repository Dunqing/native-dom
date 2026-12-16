const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  console.log(await b.version());
  console.log(JSON.stringify(await p.evaluate(() => {
    const out = [];
    let d = document.createElement('div'); d.style.userSelect = 'text'; d.setAttribute('contenteditable','true'); d.setAttribute('data-lexical-editor','true'); out.push(d.outerHTML);
    let s = document.createElement('span'); s.style.cssText = 'white-space: pre-wrap;'; s.setAttribute('data-lexical-text','true'); out.push(s.outerHTML);
    let t = document.createElement('td'); t.style.width = '75px'; t.classList.add('c'); out.push(t.outerHTML);
    return out;
  })));
  await b.close();
})();
