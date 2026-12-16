const { chromium } = require('playwright'); const bomb = require(process.argv[2]);
(async () => { const b = await chromium.launch(); const p = await b.newPage();
const r = await p.evaluate(s => { const d=new DOMParser().parseFromString(s,"application/xml"); const a=d.documentElement;
 return {nodes:a.childNodes.length, types:[...a.childNodes].slice(0,3).map(n=>n.nodeType+":"+String(n.data.length)), tc:a.textContent.length, err:!!d.querySelector("parsererror")}; }, bomb(1000000,70));
console.log(JSON.stringify(r)); await b.close(); })();
