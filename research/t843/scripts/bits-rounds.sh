#!/bin/bash
# The installed dist is "base" at rest; dist.head sits beside it. Swap by renaming.
D=/tmp/native-dom-realworld/.native-dom-install/suites/browser-bits-ui/node_modules/@native-dom/vitest
use() { if [ $1 = head ]; then mv $D/dist $D/dist.base && mv $D/dist.head $D/dist; fi; }
back() { if [ $1 = head ]; then mv $D/dist $D/dist.head && mv $D/dist.base $D/dist; fi; }
for r in 1 2 3 4; do
  case $((r % 3)) in 1) order="base head aa";; 2) order="head aa base";; 0) order="aa base head";; esac
  for s in $order; do t=$s; [ $s = aa ] && t=head; use $t; /home/user/runs/bits.sh nd b-r$r-$s; back $t; done
done
