const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage(); const c = await p.context().newCDPSession(p); const out = [];
for (const id of ['i','t']) for (const sel of [[0,5],[0,11],[6,11]]) {
 await p.setContent(`<button id=b>B</button><input id=i value="hello world"><textarea id=t>hello world</textarea>`);
 await p.evaluate(([id,s,e]) => { const el=document.getElementById(id); el.setSelectionRange(s,e); document.getElementById('b').focus(); }, [id, ...sel]);
 const box = await p.locator('#'+id).boundingBox(); const x = box.x+box.width/2, y = box.y+box.height/2;
 for (const type of ['mouseMoved','mousePressed','mouseReleased']) await c.send('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'?'none':'right',clickCount:1});
 out.push([id, sel, await p.evaluate(id => { const el=document.getElementById(id); return [document.activeElement.id, el.selectionStart, el.selectionEnd]; }, id)]); }
console.log(JSON.stringify(out)); await b.close(); })();
