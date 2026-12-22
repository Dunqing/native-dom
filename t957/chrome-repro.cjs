const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:800,height:600}});
const cases=[
 ['base','<div id=wrap style="width:400px"><div style="display:flex"><div id=a style="width:100px;min-width:0"></div><svg id=s viewBox="0 0 40 20"></svg></div></div>'],
 ['pad','<div id=wrap style="width:400px"><div style="display:flex;padding:0 10%"><div id=a style="width:100px;min-width:0"></div><svg id=s viewBox="0 0 40 20"></svg></div></div>'],
];
for(const [n,h] of cases){await p.setContent('<!DOCTYPE html><style>body{margin:0}</style>'+h);
 const r=()=>p.evaluate(()=>{const s=document.getElementById('s').getBoundingClientRect();const a=document.getElementById('a').getBoundingClientRect();return [a.width,s.width,s.height]});
 const out=[await r()];for(const w of [260,500,260]){await p.evaluate(w=>document.getElementById('wrap').style.width=w+'px',w);out.push(await r())}
 console.log(n,JSON.stringify(out));}
await b.close()})();
