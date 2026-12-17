#!/bin/bash
# usage: startup.sh <n>: CPU (user+sys ms) of `node -e 0` and of importing vitest + @native-dom/runtime, interleaved, per Node
cd /tmp/native-dom-realworld/bits-ui/tests
RT=/tmp/native-dom-realworld/.native-dom-install/node_modules/@native-dom/runtime
for i in $(seq 1 $1); do for N in /opt/node22/bin/node /opt/devtools/node-26.15.0/bin/node; do
  v=$($N -p 'process.versions.node.split(".")[0]')
  for what in bare import; do
    if [ $what = bare ]; then C='0'; else C="Promise.all([import('vitest'), import('$RT/dist/index.js')]).then(()=>{})"; fi
    TIMEFORMAT="%U %S"; t=$( { time $N -e "$C" >/dev/null 2>&1; } 2>&1 ); echo "n$v $what $(python3 -c "print(round(sum(map(float,'$t'.split()))*1000))")"
  done; done; done
