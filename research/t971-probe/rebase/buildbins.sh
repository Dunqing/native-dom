#!/bin/bash
set -e
b() { wt=$1; rev=$2; out=$3
  cd /home/user/$wt; git checkout -q -- packages/native-core/src/layout/tests.rs; git checkout -q --detach $rev
  cat /home/user/p971/harness.rs >> packages/native-core/src/layout/tests.rs
  exe=$(cargo test -p native_dom_native_core --lib --no-run 2>&1 | grep -o 'target/debug/deps/native_dom_native_core-[0-9a-f]*' | tail -1)
  cp $exe /home/user/p971/$out; echo "$out from $rev: $exe"; }
b wt-ph 1e1a302a51b3a90861e5f77907d1080202a3f378 bin-rh
b wt-main 18024db bin-m2
