#!/bin/bash
set -e
NAPI=/home/user/native-dom/packages/native-core/node_modules/.bin/napi
(cd /home/user/native-dom/packages/native-core && CARGO_TARGET_DIR=/home/user/tgt-head $NAPI build --platform --release) > /home/user/t973/build-head.log 2>&1
(cd /home/user/w-base/packages/native-core && CARGO_TARGET_DIR=/home/user/tgt-base $NAPI build --platform --release) > /home/user/t973/build-base.log 2>&1
ls -la /home/user/native-dom/packages/native-core/*.node /home/user/w-base/packages/native-core/*.node
md5sum /home/user/native-dom/packages/native-core/*.node /home/user/w-base/packages/native-core/*.node
