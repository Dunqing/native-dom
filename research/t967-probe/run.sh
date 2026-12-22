#!/bin/bash
# usage: run.sh <bin> <side> <cases.txt...> : writes out/<case>.<side>.{verify,fresh}
bin=$1; side=$2; shift 2
mkdir -p /home/user/t967probe/out
cd /home/user/native-dom/packages/native-core
for f in "$@"; do
  b=$(basename $f .txt)
  PROBE=$f PROBE_OUT=/home/user/t967probe/out/$b.$side.verify $bin --ignored --exact layout::tests::zz_probe -q >/dev/null 2>&1 &
  PROBE_FRESH=1 PROBE=$f PROBE_OUT=/home/user/t967probe/out/$b.$side.fresh $bin --ignored --exact layout::tests::zz_probe -q >/dev/null 2>&1 &
done
wait
