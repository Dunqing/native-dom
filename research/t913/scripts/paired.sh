#!/bin/bash
set -u
cd /home/user/monitor-native-dom
for side in base final; do
  NATIVE_DOM_REALWORLD_INSTALL=/home/user/inst-$side pnpm bench:real:install --tarballs=/home/user/pk-$side > /home/user/t913/data/install-$side.log 2>&1 || echo "install $side failed"
done
md5sum /home/user/inst-*/node_modules/@native-dom/native-core/*.node
pnpm bench:real:paired --suite=antd,mantine --base=/home/user/inst-base --head=/home/user/inst-final --rounds=3 --json=/home/user/t913/data/paired.json > /home/user/t913/data/paired.log 2>&1
echo "paired rc=$?"
