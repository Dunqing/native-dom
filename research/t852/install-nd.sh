#!/bin/bash
# Pack native-dom's runtime and vitest (built dist) under a unique name and install them into tri.
set -e
S=/tmp/claude-0/s/697890594547/scratchpad; ND=${ND:-/home/user/native-dom}; tag=$1; export ND
mkdir -p $S/packs/$tag
(cd $ND/packages/runtime && pnpm pack --pack-destination $S/packs/$tag >/dev/null)
(cd $ND/packages/vitest && pnpm pack --pack-destination $S/packs/$tag >/dev/null)
cd $S/packs/$tag; for f in *.tgz; do case $f in *-$tag.tgz) ;; *) mv $f ${f%.tgz}-$tag.tgz;; esac; done
cd $S/tri
node -e '

const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json"));const tag=process.argv[1];const d=process.argv[2];
const files=fs.readdirSync(d);
p.devDependencies["@native-dom/runtime"]="file:"+d+"/"+files.find(f=>f.includes("runtime"));
p.devDependencies["@native-dom/vitest"]="file:"+d+"/"+files.find(f=>f.includes("vitest"));
p.devDependencies["@native-dom/native-core"]="link:"+process.env.ND+"/packages/native-core";
// The runtime depends on @native-dom/native-core itself; without the override pnpm nests the
// npm release for it and the linked binding is never loaded.
if(!process.env.NOOVR)p.pnpm={overrides:{"@native-dom/native-core":"link:"+process.env.ND+"/packages/native-core"}}; else delete p.pnpm;
fs.writeFileSync("package.json",JSON.stringify(p,null,2));' $tag $S/packs/$tag
pnpm install > $S/tri-install-$tag.log 2>&1
grep -c . $S/tri-install-$tag.log >/dev/null
ls -la node_modules/@native-dom/
