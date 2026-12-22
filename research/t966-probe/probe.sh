#!/bin/bash
# usage: probe.sh v14|main|bis cases out   (env PROBE_NOVERIFY / PROBE_FRESH pass through)
# set PROBE_BUILD=1 to rebuild through cargo; otherwise runs the last built test binary
side=$1; cases=$(realpath $2); out=$(realpath -m $3)
dir=/home/user/wt-$side; tgt=/home/user/tgt-$side
if [ -n "$PROBE_BUILD" ]; then
  cd $dir && PROBE=$cases PROBE_OUT=$out CARGO_TARGET_DIR=$tgt cargo test -q -p native_dom_native_core --lib zz_probe -- --ignored >/dev/null 2>$out.err; echo "$side exit $?"
else
  bin=$(ls -t $tgt/debug/deps/native_dom_native_core-* | grep -v '\.d$' | head -1)
  cd $dir/packages/native-core && PROBE=$cases PROBE_OUT=$out $bin --ignored --exact layout::tests::zz_probe -q >/dev/null 2>$out.err; echo "$side exit $?"
fi
