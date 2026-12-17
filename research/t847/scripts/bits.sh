#!/bin/bash
# usage: bits.sh <native-dom root> <label>
cd /home/user/monitor-native-dom
pnpm bench:real:install --native-dom=$1 > /home/user/runs/bits-install-$2.log 2>&1 || { echo install failed; tail -5 /home/user/runs/bits-install-$2.log; exit 1; }
pnpm bench:browser -- --project=bits-ui --mode=native-dom --json=/home/user/runs/bits-$2.json > /home/user/runs/bits-$2.log 2>&1; echo "$2 rc=$?"; tail -4 /home/user/runs/bits-$2.log
