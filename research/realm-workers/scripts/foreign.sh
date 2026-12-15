#!/bin/bash
# Sum %CPU of node/python/cargo/rustc processes that are not part of this lab.
ps -Ao %cpu=,command= | awk -v lab="nd-realm-workers" '
  index($0, lab) == 0 && ($2 ~ /(node|Python|python3?|cargo|rustc|clang|ld)$/ || $2 ~ /\/(node|Python|cargo|rustc)$/) { s += $1 }
  END { printf "%.0f\n", s }'
