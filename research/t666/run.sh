#!/usr/bin/env bash
# usage: run.sh <label> <dom> <pool: realm|default|vmThreads|vmForks> <cache: cold|warm> [extra realworld args...]
set -u
cd /home/user/monitor-native-dom
label=$1 dom=$2 pool=$3 cache=$4; shift 4
inst=/tmp/native-dom-realworld/.native-dom-install
cdir=$inst/fs-cache/t666-$dom-$pool
[ "$cache" = cold ] && rm -rf "$cdir"
args=(--suite=n8n --dom=$dom --known-failures-for=native-dom,happy-dom,jsdom
  --skip-tests=$PWD/benchmarks/benchmark-skip-tests.json
  --runner-arg=--fsModuleCachePath=$cdir --runner-arg=--no-cache
  --runner-arg=--reporter=$PWD/src/benchmark-reporter.mjs --warmup=0 --runs=1)
case $pool in
  realm) args+=(--env=ND_COMPARE_POOL=realm);;
  vmThreads|vmForks) args+=(--pool=$pool);;
esac
out=tmp/t666/$label
pnpm -s bench:real:raw -- "${args[@]}" "$@" --json=$out.json > $out.txt 2>&1
rm -rf tmp/t666/$label.logs; mkdir -p tmp/t666/$label.logs; cp tmp/realworld/n8n-* tmp/t666/$label.logs/ 2>/dev/null; rm -f tmp/realworld/n8n-*
python3 - "$out.json" "$label" <<'PY'
import json,sys,glob,re
d=json.load(open(sys.argv[1])); r=d['results'][0]
logs=glob.glob(f'tmp/t666/{sys.argv[2]}.logs/*.log'); text=''.join(open(f).read() for f in logs) or r.get('outputTail','')
m=re.search(r'(\d+) unhandled errors?|Unhandled Errors? \((\d+)\)', text)
wp=text.count('WorkflowPreviewsAboveAssistant')
print(sys.argv[2], 'exit',r['exitCode'],'tests',r.get('tests'),'unhandled',r['unhandledErrors'],'count',m.group(0) if m else '-','WP-mentions',wp,'failed',len(r['failedTests']))
PY
