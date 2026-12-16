const fs=require("fs"),path=require("path");const dir=process.argv[2];const target=process.argv[3]||"computedStyleFor";
const files=[];(function walk(d){for(const f of fs.readdirSync(d)){const p=path.join(d,f);if(fs.statSync(p).isDirectory())walk(p);else if(f.endsWith(".cpuprofile"))files.push(p)}})(dir);
let incl=0,callers={},kids={};let total=0;
for(const f of files){const p=JSON.parse(fs.readFileSync(f));const byId=new Map();p.nodes.forEach(n=>byId.set(n.id,n));const parent=new Map();p.nodes.forEach(n=>(n.children||[]).forEach(c=>parent.set(c,n.id)));
 const dt=new Map();for(let i=0;i<p.samples.length;i++){const d=(p.timeDeltas[i+1]??0)/1000;dt.set(p.samples[i],(dt.get(p.samples[i])||0)+d);total+=d}
 for(const [id,ms] of dt){let chain=[];let c=id;while(c!==undefined){chain.push(byId.get(c));c=parent.get(c)}
  // topmost occurrence of target
  let idx=-1;for(let i=chain.length-1;i>=0;i--){if(chain[i].callFrame.functionName===target){idx=i;break}}
  if(idx<0)continue;incl+=ms;const caller=chain[idx+1]?chain[idx+1].callFrame.functionName+"@"+path.basename(chain[idx+1].callFrame.url)+":"+chain[idx+1].callFrame.lineNumber:"?";callers[caller]=(callers[caller]||0)+ms;
  const kid=idx>0?chain[idx-1].callFrame.functionName||"(anon)":"(self)";kids[kid]=(kids[kid]||0)+ms;}
}
const top=o=>Object.entries(o).sort((a,b)=>b[1]-a[1]).slice(0,12).map(([k,v])=>`  ${v.toFixed(0)} ms  ${k}`).join("\n");
console.log(`files=${files.length} total sampled=${(total/1000).toFixed(1)}s ${target} inclusive=${incl.toFixed(0)} ms`);console.log("callers:\n"+top(callers));console.log("children:\n"+top(kids));
