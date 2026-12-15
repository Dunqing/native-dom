#!/usr/bin/env bash
# usage: sampled.sh <threads-out.json> -- command...
out=$1; shift; shift
"$@" &
pid=$!
node /tmp/claude-0/s/407142670295/scratchpad/threads-sampler.mjs $pid $out 250 &
spid=$!
wait $pid; rc=$?
sleep 0.6; kill $spid 2>/dev/null; wait $spid 2>/dev/null
exit $rc
