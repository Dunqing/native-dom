const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage(); const c = await p.context().newCDPSession(p); const out = [];
for (const id of ['i','t']) {
 await p.setContent(`<button id=b>B</button><input id=i value="hello world" onfocus="this.select()"><textarea id=t onfocus="this.select()">hello world</textarea>`);
 await p.evaluate(() => document.getElementById('b').focus());
 const box = await p.locator('#'+id).boundingBox(); const x = box.x+box.width/2, y = box.y+box.height/2;
 for (const type of ['mouseMoved','mousePressed','mouseReleased']) await c.send('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'?'none':'right',clickCount:1});
 out.push([id, await p.evaluate(id => { const el=document.getElementById(id); return [document.activeElement.id, el.selectionStart, el.selectionEnd]; }, id)]); }
console.log(JSON.stringify(out)); await b.close(); })();
