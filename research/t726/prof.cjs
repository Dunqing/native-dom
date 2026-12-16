const fs=require("fs");const d=process.argv[2];const f=fs.readdirSync(d)[0];const p=JSON.parse(fs.readFileSync(d+"/"+f));
const self=new Map();const dt=p.timeDeltas;const byId=new Map(p.nodes.map(n=>[n.id,n]));
p.samples.forEach((s,i)=>{const n=byId.get(s);const k=n.callFrame.functionName+" "+n.callFrame.url.split("/").pop()+":"+n.callFrame.lineNumber;self.set(k,(self.get(k)||0)+(dt[i]||0));});
[...self].sort((a,b)=>b[1]-a[1]).slice(0,8).forEach(([k,v])=>console.log((v/1000|0)+"ms",k));
