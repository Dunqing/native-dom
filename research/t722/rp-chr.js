const { chromium } = require('playwright'); const m = require('./rp.js');
(async () => { const b = await chromium.launch(); const p = await b.newPage(); const c = await p.context().newCDPSession(p); const out = [];
for (const k of m.cases) { await p.setContent(m.markup); await p.evaluate(`(${m.prep})(${JSON.stringify(k)})`);
 const box = await p.locator('#' + k[0]).boundingBox(); const x = box.x + box.width / 2, y = box.y + box.height / 2;
 for (const type of ['mouseMoved','mousePressed','mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button: type==='mouseMoved'?'none':'right', clickCount: 1 });
 out.push([k, await p.evaluate(`(${m.snap})(${JSON.stringify(k[0])})`)]); }
console.log(JSON.stringify(out)); await b.close(); })();
