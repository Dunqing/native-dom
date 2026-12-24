#!/usr/bin/env bash
# t982: run.sh <outdir> <label> <dom> <pool> <files-list> [extra env assignments...]
set -u
outdir=$1 label=$2 dom=$3 pool=$4 list=$5; shift 5
export PATH=/home/user/node24/node-v24.24.0-linux-x64/bin:$PATH
mkdir -p $outdir
cd /home/user/langgenius/dify/web
rm -f $outdir/$label.procs.jsonl $outdir/$label.files.jsonl
env "$@" TEST_DOM=$dom TEST_POOL=$pool TEST_EXP_SETUP=./t982-file-probe.ts \
  T982_PROBE=$outdir/$label.procs.jsonl T982_FILES=$outdir/$label.files.jsonl \
  NODE_OPTIONS="--require /home/user/t982/probe.cjs" \
  python3 /home/user/t982/runm.py $label $outdir/times.jsonl -- \
  ../node_modules/.bin/vp test run --project unit --reporter=json --outputFile=$outdir/$label.json $(cat $list) > $outdir/$label.log 2>&1
tail -1 $outdir/times.jsonl
