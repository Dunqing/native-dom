#!/bin/bash
# build.sh <side> : builds the debug lib test binary, prints its path to /home/user/data/bin-<side>
s=$1; case $s in head) d=/home/user/native-dom;; main) d=/home/user/nd-main;; base) d=/home/user/nd-base;; esac
cd $d && CARGO_TARGET_DIR=/home/user/tgt-$s cargo test -q -p native_dom_native_core --lib --no-run --message-format=json 2>/home/user/data/build-$s.err | python3 -c "
import sys,json
for l in sys.stdin:
    try: m=json.loads(l)
    except: continue
    if m.get('reason')=='compiler-artifact' and m.get('executable') and m['target']['name']=='native_dom_native_core': print(m['executable'])
" > /home/user/data/bin-$s
cat /home/user/data/bin-$s
