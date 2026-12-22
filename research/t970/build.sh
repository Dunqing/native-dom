#!/bin/bash
# build.sh <side>: release lib test binary with the probe; path to /home/user/t970/bin-<side>
s=$1; cd /home/user/fz-$s && CARGO_TARGET_DIR=/home/user/tgt-$s cargo test --release -q -p native_dom_native_core --lib --no-run --message-format=json 2>/home/user/t970/build-$s.err | python3 -c "
import sys,json
for l in sys.stdin:
    try: m=json.loads(l)
    except: continue
    if m.get('reason')=='compiler-artifact' and m.get('executable') and m['target']['name']=='native_dom_native_core': print(m['executable'])
" > /home/user/t970/bin-$s
cat /home/user/t970/bin-$s
