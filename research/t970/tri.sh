#!/bin/bash
# tri.sh: trilium-ckeditor5 browser mode, native-dom checkout's JS with main's then head's release binding
cd /home/user/monitor-native-dom; out=/home/user/t970/tri.txt; : > $out
for n in main head; do
  cp /home/user/t970/bind/$n-release.node /home/user/native-dom/packages/native-core/native_dom_native_core.linux-x64-gnu.node
  export NATIVE_DOM_REALWORLD_INSTALL=/tmp/native-dom-realworld/.install-$n
  pnpm bench:real:install --native-dom=/home/user/native-dom > /home/user/t970/tri-install-$n.log 2>&1 || echo "$n install fail" >> $out
  pnpm bench:browser -- --project=trilium-ckeditor5 --mode=native-dom --json=/home/user/t970/tri-$n.json > /home/user/t970/tri-$n.log 2>&1
  echo "$n $(md5sum < /home/user/t970/bind/$n-release.node | cut -c1-8) $(grep -m1 'run 1:' /home/user/t970/tri-$n.log)" >> $out
  cp tmp/browser-mode/trilium-ckeditor5-native-dom-1.log /home/user/t970/tri-$n.run.log
done
cp /home/user/t970/bind/head-release.node /home/user/native-dom/packages/native-core/native_dom_native_core.linux-x64-gnu.node
echo done >> $out
