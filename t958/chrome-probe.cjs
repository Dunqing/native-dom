const {chromium}=require('playwright');
const svg="<svg id=s viewBox='0 0 40 20'></svg>", item="<div style='width:100px;min-width:0'></div>";
const cases=[
 [`<div style='display:flex'><div style='width:50px;min-width:0'></div><div style='display:flex;flex:1;min-width:0'>${item}${svg}</div></div>`,[]],
 [`<div style='display:flex'><div style='display:flex;min-width:0'><div style='display:flex;flex:1;min-width:0'>${item}${svg}</div></div></div>`,[]],
 [`<div style='display:inline-flex'><div style='display:inline-flex'>${item}${svg}</div></div>`,[]],
 [`<div style='display:flex'>${item}<span id=c style='display:contents'>${svg}</span></div>`,[['c','style','display:block']]],
 [`<div style='display:flex'>${item}<span id=c style='display:block'>${svg}</span></div>`,[['c','style','display:contents']]],
 [`<div id=r style='display:flex;flex-direction:column'>${item}${svg}</div>`,[['r','style','display:flex'],['r','style','display:flex;flex-direction:column'],['r','style','display:flex']]],
 [`<div id=r style='display:block'>${item}${svg}</div>`,[['r','style','display:flex'],['r','style','display:grid;grid-auto-flow:column']]],
 [`<div style='display:flex'>${item}${svg}</div>`,[['s','viewBox',''],['s','viewBox','0 0 40 20'],['s','width','30'],['s','width','']]],
 [`<div style='display:flex'>${item}${svg}</div>`,[['s','style','width:50px'],['s','style','']]],
 [`<div style='display:inline-flex;min-width:50%'>${item}${svg}</div>`,[]],
 [`<div style='display:flex;flex-direction:column'><div style='display:flex'>${item}${svg}</div></div>`,[]],
 [`<div style='display:grid;grid-template-columns:1fr 2fr'><div></div><div style='display:flex'>${item}${svg}</div></div>`,[]],
 [`<div style='display:flex'>${item}<svg id=s viewBox='0 0 40 20' style='padding:0 5%;margin:0 2%'></svg>${item}</div>`,[]],
 [`<div style='display:flex;flex-wrap:wrap'>${item}${svg}${item}</div>`,[]],
];
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:800,height:600}});
for(const [i,[h,muts]] of cases.entries()){await p.setContent('<!DOCTYPE html><style>body{margin:0}</style><div id=wrap style="width:400px">'+h+'</div>');
 const steps=[260,500,260,400].map(w=>['wrap','style','width:'+w+'px']);
 for(const m of muts){steps.push(m,['wrap','style','width:300px'],['wrap','style','width:400px'])}
 const r=()=>p.evaluate(()=>{const s=document.getElementById('s').getBoundingClientRect();return `(${s.x}, ${s.y}, ${s.width}, ${s.height})`});
 const out=[await r()];
 for(const [id,a,v] of steps){await p.evaluate(([id,a,v])=>{const n=document.getElementById(id); v?n.setAttribute(a,v):n.removeAttribute(a)},[id,a,v]);out.push(await r())}
 console.log(`case ${i}: [${out.join(', ')}]`);}
await b.close()})();
