const fs=require("fs");const dir=process.argv[2];let t=new Array(34).fill(0);for(const f of fs.readdirSync(dir)){const a=JSON.parse(fs.readFileSync(dir+"/"+f));a.forEach((v,i)=>t[i]+=v)}
const n=["other-dirty","other-clean","focus-dirty","focus-clean"];for(let k=0;k<4;k++)console.log(n[k],"n=",t[k*3],"ms=",t[k*3+1].toFixed(1),"styled=",t[k*3+2]);
console.log("focus flags(anim|sheet<<1|inline<<2):",t.slice(12,20).join(" "),"focus still=",t[32],"may=",t[33]);
console.log("focus-dirty phases cum ms (pre-sync, sync, forms, links, pre-trav, trav):", t.slice(20,26).map(x=>x.toFixed(1)).join(" "));
console.log("other-dirty phases cum ms:", t.slice(26,32).map(x=>x.toFixed(1)).join(" "));
