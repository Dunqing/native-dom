const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.setContent(`<div id=t tabindex=-1 style="width:100px;height:30px">t</div><button id=b>b</button><input id=i><div id=n style="width:100px;height:30px">plain</div><div id=pv tabindex=0 style="width:100px;height:30px">pv</div>
  <script>window.log=[];for (const t of ['focusin','pointerdown','mousedown','contextmenu','auxclick']) document.addEventListener(t,e=>log.push(t+':'+(e.target.id||e.target.tagName)+':b'+e.button),true);
  document.getElementById('pv').addEventListener('mousedown',e=>e.preventDefault());</script>`);
  for (const [sel, button] of [['#t','right'],['#b','right'],['#i','right'],['#t','middle'],['#b','middle'],['#pv','right']]) {
    await p.evaluate(()=>{document.activeElement.blur(); log.length=0});
    await p.click(sel, { button });
    console.log(sel, button, 'active=', await p.evaluate(()=>document.activeElement.id||document.activeElement.tagName), await p.evaluate(()=>log.join(' ')));
  }
  await b.close();
})();
