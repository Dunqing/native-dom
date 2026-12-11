#!/usr/bin/env bash
# install.sh <name>: one bench:real:install of /home/user/native-dom with the 4 browser projects'
# suite copies, at $R/.<name>. Prints the binding md5. (From t549.)
set -euo pipefail
R=/tmp/native-dom-realworld; B=/home/user/native-dom/packages/bench; D=$(dirname $(readlink -f $0))
L=${T556_LOGS:-/tmp}
[ -d $R/.$1 ] && { echo "$R/.$1 exists"; exit 0; }
cd $B
export NATIVE_DOM_REALWORLD_INSTALL=$R/.$1
pnpm bench:real:install > $L/install-$1.log 2>&1
cp $D/link-suites.ts $B/link-suites.tmp.ts && npx tsx link-suites.tmp.ts && rm link-suites.tmp.ts
md5sum $R/.$1/node_modules/@native-dom/native-core/*.node
