const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('about:blank');
  console.log(b.version());
  const r = await p.evaluate(() => {
    const out = [];
    const cases = {
      closedSource: { closed: true, parent: null },
      popout: { postMessage() {}, closed: false },
      window: window, nullSrc: null,
      iframeWin: (() => { const f = document.createElement('iframe'); document.body.append(f); return f.contentWindow; })(),
    };
    for (const [k, v] of Object.entries(cases)) {
      try { const e = new MessageEvent('message', { data: 1, origin: 'null', source: v }); out.push(k + ': ok ' + (e.source === v)); }
      catch (e) { out.push(k + ': ' + e.name + ': ' + e.message); }
    }
    return out;
  });
  console.log(r.join('\n')); await b.close();
})();
