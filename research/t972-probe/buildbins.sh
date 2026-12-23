#!/bin/bash
# build the probe test binaries for main and head worktrees, print their paths
for w in main head; do
  (cd /home/user/w-$w && CARGO_TARGET_DIR=/home/user/target-$w cargo test -q -p native_dom_native_core --lib --no-run --message-format=json 2>/dev/null | python3 -c "
import sys,json
for l in sys.stdin:
    try: j=json.loads(l)
    except: continue
    if j.get('executable') and j.get('profile',{}).get('test'): print(j['executable'])
" > /home/user/p972/bin.$w)
  echo "$w: $(cat /home/user/p972/bin.$w)"
done
