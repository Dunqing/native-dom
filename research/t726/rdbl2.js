const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage(); const c = await p.context().newCDPSession(p); const out = [];
for (const [id, clicks, focused, button] of [["i",2,true,"middle"],["i",3,true,"middle"],["i",2,true,"back"],["i",2,true,"forward"],["i",2,false,"middle"],["i",2,true,"left"]]) {
 await p.setContent(`<button id=b>B</button><input id=i value="hello world"><textarea id=t>hello world</textarea>`);
 await p.evaluate(([id, f]) => { f ? document.getElementById(id).focus() : document.getElementById("b").focus(); }, [id, focused]);
 const box = await p.locator('#' + id).boundingBox(); const x = box.x + box.width / 2, y = box.y + box.height / 2;
 await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
 const seq = [];
 for (let n = 1; n <= clicks; n++) { for (const type of ['mousePressed','mouseReleased']) await c.send('Input.dispatchMouseEvent', { type, x, y, button, clickCount: n });
   seq.push(await p.evaluate((id) => { const el = document.getElementById(id); return [document.activeElement.id, el.selectionStart, el.selectionEnd].join(","); }, id)); }
 out.push(`${id} ${button} x${clicks} ${focused?"focused":"unfocused"}: ${seq.join(" | ")}`); }
console.log(out.join("\n")); await b.close(); })();
