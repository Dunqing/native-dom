#!/usr/bin/env bash
# t605: umbraco-ui. Sides: chromium (project's own browser project), ndA (default), ndB (default A/A... see below),
# ndR (realm: ndA install, --pool=vmThreads), ndR2 (realm A/A on the ndB install). Own fsModuleCachePath per side;
# mem-run.mjs for wall/PSS/CPU; finished runs skipped.   bm.sh <out dir> <first round> <last round>
set -uo pipefail
out=$1 r0=$2 r1=$3; mkdir -p $out; out=$(readlink -f $out)
S=$(dirname $(readlink -f $0))
R=/tmp/native-dom-realworld; dir=$R/umbraco-ui
export PLAYWRIGHT_BROWSERS_PATH=$R/.playwright-browsers
run() { local side=$1 label=$2 args=() envs=()
  local fsmc=$R/fsmc/umbraco-ui-$side f=$out/$label-umbraco-ui-$side
  [ -s $f.json ] && return
  case $side in
    chromium) ;;
    ndD) envs=(ND_FS_CACHE=$fsmc ND_BROWSER_PACKAGE=$R/.ndA/suites/browser-umbraco-ui/node_modules/@native-dom/vitest/dist/browser/index.js); args=(--config vitest.package.config.ts);;
    ndR) envs=(ND_FS_CACHE=$fsmc ND_BROWSER_PACKAGE=$R/.ndA/suites/browser-umbraco-ui/node_modules/@native-dom/vitest/dist/browser/index.js); args=(--config vitest.package.config.ts --pool=vmThreads);;
    ndR2) envs=(ND_FS_CACHE=$fsmc ND_BROWSER_PACKAGE=$R/.ndB/suites/browser-umbraco-ui/node_modules/@native-dom/vitest/dist/browser/index.js); args=(--config vitest.package.config.ts --pool=vmThreads);;
  esac
  (cd $dir && env "${envs[@]}" timeout 3600 node $S/mem-run.mjs $out/bm.jsonl "$label umbraco-ui $side" -- \
    node node_modules/vitest/vitest.mjs run "${args[@]}" --fsModuleCachePath=$fsmc \
    --reporter=default --reporter=json --outputFile.json=$f.json > $f.log 2>&1)
  local rc=$?; gzip -f $f.log
  echo "$label $side exit $rc $(date +%T) $(zcat $f.log.gz | grep -E '^\s+Tests ' | sed 's/\x1b\[[0-9;]*m//g' | tr -s ' ')"
}
sides=(chromium ndD ndR ndR2); n=${#sides[@]}
for ((i = r0; i <= r1; i++)); do for ((j = 0; j < n; j++)); do run ${sides[$(((i + j) % n))]} r$i; done; done
echo BM-DONE
