const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent(`<input id=i value="hello" style="width:200px"><div id=t tabindex=-1 style="width:100px;height:30px">t</div><p id=para>some paragraph text</p>`);
  const c = await p.context().newCDPSession(p);
  const center = async (sel) => p.evaluate((s)=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}}, sel);
  const press = async (sel, button, clickCount) => { const {x,y}=await center(sel); const o={x,y,button,...(clickCount===undefined?{}:{clickCount})};
    await c.send('Input.dispatchMouseEvent',{type:'mousePressed',...o}); await c.send('Input.dispatchMouseEvent',{type:'mouseReleased',...o}); };
  for (const [button, cc] of [['back',1],['forward',1],['back',undefined],['middle',undefined],['left',undefined],['left',0]]) {
    await p.evaluate(()=>{document.activeElement.blur(); const i=document.getElementById('i'); i.setSelectionRange(1,2); getSelection().removeAllRanges()});
    await press('#t', button, cc);
    const a1 = await p.evaluate(()=>document.activeElement.id||document.activeElement.tagName);
    await p.evaluate(()=>{const i=document.getElementById('i'); i.focus(); i.setSelectionRange(1,2)});
    await press('#i', button, cc);
    const s = await p.evaluate(()=>{const i=document.getElementById('i');return (document.activeElement.id||document.activeElement.tagName)+' '+i.selectionStart+','+i.selectionEnd});
    await p.evaluate(()=>{document.activeElement.blur(); const r=document.createRange(); r.setStart(document.getElementById('para').firstChild,0); r.setEnd(document.getElementById('para').firstChild,4); getSelection().removeAllRanges(); getSelection().addRange(r)});
    await press('#t', button, cc);
    const ps = await p.evaluate(()=>getSelection().type+':"'+getSelection().toString()+'"');
    console.log(button, 'cc=', cc, '| focus div:', a1, '| input after:', s, '| page sel after press elsewhere:', ps);
  }
  await b.close();
})();
