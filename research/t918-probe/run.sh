#!/bin/bash
# usage: run.sh cases.txt  -> before.txt after.txt chrome.txt, compare
P=/tmp/claude-0/s/538227581065/scratchpad/probe
c=$P/${1:-cases.txt}; b=${c%.txt}
(cd /home/user/native-dom && PROBE=$c PROBE_OUT=$b.before cargo test -q -p native_dom_native_core --lib zz_probe -- --ignored >/dev/null 2>&1 || echo before-fail) &
(cd /home/user/nd-after && PROBE=$c PROBE_OUT=$b.after cargo test -q -p native_dom_native_core --lib zz_probe -- --ignored >/dev/null 2>&1 || echo after-fail) &
node $P/chromium.js $c $b.chrome
wait
