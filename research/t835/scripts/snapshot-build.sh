#!/usr/bin/env bash
# snapshot-build.sh <name>: copies the current checkout's vitest/mocker/utils/spy/pretty-format builds to builds/<name>
set -euo pipefail
B=/home/user/t835/builds/$1; rm -rf $B; mkdir -p $B/packages
for p in vitest mocker utils spy pretty-format; do mkdir -p $B/packages/$p; cp -r /home/user/vitest/packages/$p/dist /home/user/vitest/packages/$p/package.json $B/packages/$p/; done
git -C /home/user/vitest rev-parse --short HEAD > $B/SHA; echo "snapshot $1 at $(cat $B/SHA)"
