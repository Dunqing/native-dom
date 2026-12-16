const { chromium } = require('playwright');
const { markup, setup, snap, steps } = require('./t715-markup.js');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage(); const c = await p.context().newCDPSession(p);
  console.log("chromium", b.version());
  const out = [];
  for (const s of steps) {
    await p.setContent(markup); await p.evaluate(setup);
    await p.evaluate(() => { const i=document.getElementById("i"); i.focus(); i.select(); });
    await p.evaluate("__log.splice(0)");
    const box = await p.locator('#'+s.id).boundingBox();
    const x = box.x + 10, y = box.y + box.height/2;
    await c.send('Input.dispatchMouseEvent', {type:'mouseMoved', x, y});
    await c.send('Input.dispatchMouseEvent', {type:'mousePressed', x, y, button:s.button, clickCount:1});
    await c.send('Input.dispatchMouseEvent', {type:'mouseReleased', x, y, button:s.button, clickCount:1});
    out.push({...s, ...(await p.evaluate(snap))});
  }
  console.log(JSON.stringify(out));
  await b.close();
})();
