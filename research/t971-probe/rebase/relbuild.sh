#!/bin/bash
# release bindings + runtime for callgrind: head (native-dom), main 18024db (wt-main), rebased base 8e7dd4d (wt-base)
set -e
r() { cd $1; if [ -n "$2" ]; then git checkout -q -- packages/native-core/src/layout/tests.rs; git checkout -q --detach $2; fi
  pnpm --filter @native-dom/native-core build:native >/dev/null 2>&1
  pnpm --filter @native-dom/runtime build >/dev/null 2>&1
  echo "$1 $(git rev-parse --short HEAD) $(ls -l packages/native-core/*.node | awk '{print $5}')"; }
r /home/user/native-dom
r /home/user/wt-main 18024db
r /home/user/wt-base 8e7dd4d
