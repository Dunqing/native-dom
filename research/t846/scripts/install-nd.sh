#!/bin/bash
# usage: install-nd.sh <native-dom checkout> <tag> <target workspace>
set -e
ND=$1; TAG=$2; TGT=$3; OUT=/home/user/nd-tgz/$TAG; rm -rf $OUT; mkdir -p $OUT
for p in runtime vitest; do (cd $ND/packages/$p && pnpm pack --pack-destination $OUT >/dev/null); done
cd $OUT && for f in *.tgz; do mv $f ${f%.tgz}-$TAG.tgz; done
RT=$(ls $OUT/native-dom-runtime-*.tgz); VT=$(ls $OUT/native-dom-vitest-*.tgz)
cd $TGT
python3 - "$RT" "$VT" "$ND" <<'PY'
import sys,re
rt,vt,nd=sys.argv[1:]
s=open('pnpm-workspace.yaml').read()
s=re.sub(r'  "@native-dom/[^\n]*\n','',s)
s=s.replace('overrides:\n',f'overrides:\n  "@native-dom/runtime": "file:{rt}"\n  "@native-dom/vitest": "file:{vt}"\n  "@native-dom/native-core": "link:{nd}/packages/native-core"\n')
open('pnpm-workspace.yaml','w').write(s)
PY
python3 - "$VT" <<'PY'
import json,sys
d=json.load(open('package.json')); d['devDependencies']['@native-dom/vitest']='file:'+sys.argv[1]; json.dump(d,open('package.json','w'),indent=2)
PY
pnpm install > $OUT/install.log 2>&1 || { tail -20 $OUT/install.log; exit 1; }
ln -sfn $ND/packages/native-core node_modules/@native-dom/native-core
ls -la node_modules/@native-dom/
