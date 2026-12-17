#!/bin/bash
# mw-summary.sh <dir>: totals of the mw-hook files: modules per realm and creation time by kind, top packages.
node -e '
const fs=require("fs");const d=process.argv[1];const t={hit:[0,0],miss:[0,0],ndhelper:[0,0]};const p={};let ctx=0;
for(const f of fs.readdirSync(d).filter(f=>f.startsWith("mw-"))){const j=JSON.parse(fs.readFileSync(d+"/"+f));if(!j.contexts)continue;ctx+=j.contexts;for(const k in t){t[k][0]+=j[k][0];t[k][1]+=j[k][1];}for(const [k,[c,ms]] of Object.entries(j.pkgs??{})){const e=(p[k]??=[0,0]);e[0]+=c;e[1]+=ms;}}
console.log("contexts",ctx);for(const k in t)console.log(k.padEnd(9),"per realm",(t[k][0]/ctx).toFixed(0),"ms",t[k][1].toFixed(0));
for(const [k,[c,ms]] of Object.entries(p).sort((a,b)=>b[1][0]-a[1][0]).slice(0,6))console.log("  ",(c/ctx).toFixed(0).padStart(4),"/realm",ms.toFixed(0).padStart(6),"ms",k);' "$1"
