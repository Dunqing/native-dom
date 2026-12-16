const { chromium } = require('playwright'); const dt = require('./dt.js');
(async () => { const b = await chromium.launch(); const p = await b.newPage();
for (const [N,R] of JSON.parse(process.argv[2])) {
  const r = await p.evaluate(s => { const t=performance.now(); const d=new DOMParser().parseFromString(s,"application/xml");
    return (performance.now()-t).toFixed(0)+"ms "+d.documentElement.nodeName+" "+(d.querySelector("parsererror")?.textContent.slice(40,150)??""); }, dt(N,R));
  console.log(N,R,r); } await b.close(); })();
