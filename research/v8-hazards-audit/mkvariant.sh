#!/bin/bash
# Makes a measurement-only copy of the built runtime package with a patch applied to the bundle.
# Usage: mkvariant.sh <name> <python file that edits the script text in place: gets path as argv[1]>
set -e
name=$1; patch=$2; src=/home/user/native-dom/packages/runtime
rm -rf rt-$name && mkdir -p rt-$name && cp -r $src/dist $src/package.json rt-$name/ && ln -s $src/node_modules rt-$name/node_modules
[ -n "$patch" ] && python3 $patch rt-$name/dist/index.script.js
# A different build hash, so the code cache never serves the original's code.
h=$(md5sum rt-$name/dist/index.script.js | cut -c1-32); sed -i -E "s/\"hash\":\"[0-9a-f]{32}\"/\"hash\":\"$h\"/" rt-$name/dist/src-*.js
echo "rt-$name hash $h"
