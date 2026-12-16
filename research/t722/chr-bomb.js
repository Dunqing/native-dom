const { chromium } = require('playwright'); const bomb = require('./bomb.js');
(async () => { const b = await chromium.launch(); const p = await b.newPage();
for (const [N,R] of [[1000000,70]]) {
  const r = await p.evaluate(s => { const t=performance.now(); const d=new DOMParser().parseFromString(s,"application/xml");
    return (performance.now()-t).toFixed(0)+"ms "+d.documentElement.nodeName+" len="+d.documentElement.textContent.length+" "+(d.querySelector("parsererror")?.textContent.slice(0,160)??""); }, bomb(N,R)).catch(e=>"err "+e.message.slice(0,100));
  console.log(N,R,r);
} await b.close(); })();
