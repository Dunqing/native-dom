#!/usr/bin/env bash
# build-side.sh <name> <git ref>: builds packages/vitest at <ref> into builds/<name>
set -euo pipefail
cd /home/user/vitest && git checkout -q "$2" && cd packages/vitest
nice -n 10 pnpm run build > /tmp/claude-0/s/276725188333/scratchpad/logs/build-$1.log 2>&1
rm -rf /home/user/t835/builds/$1/packages/vitest; mkdir -p /home/user/t835/builds/$1/packages/vitest
cp -r dist package.json /home/user/t835/builds/$1/packages/vitest/
git rev-parse --short HEAD > /home/user/t835/builds/$1/SHA
for p in mocker utils spy pretty-format; do [ -e /home/user/t835/builds/$1/packages/$p ] || ln -sfn /home/user/t835/builds/base/packages/$p /home/user/t835/builds/$1/packages/$p; done
echo "built $1 at $(cat /home/user/t835/builds/$1/SHA)"
