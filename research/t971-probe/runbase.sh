#!/bin/bash
cd /home/user/p971
for f in chunks/n10*.txt; do echo "$f"; done | xargs -P2 -L1 bash -c 'b=$(basename $0 .txt); [ -s out/$b.base.fresh ] || T968_CASES=$PWD/$0 T968_OUT=$PWD/out/$b.base.fresh T968_MODE=fresh ./bin-base --ignored --exact layout::tests::zz_t968 -q >/dev/null 2>&1'
echo BASEDONE
