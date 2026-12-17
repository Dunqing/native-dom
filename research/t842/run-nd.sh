#!/bin/bash
# Run the ckeditor5 suite on native-dom; $1 = label. Writes $S/runs/<label>.json and .log.
S=/tmp/claude-0/s/879604320993/scratchpad; mkdir -p $S/runs
cd $S/tri/packages/ckeditor5
start=$(date +%s)
ND_JSON=$S/runs/$1.json npx vitest run --config vitest.native.config.ts --exclude "src/dbg/**" > $S/runs/$1.log 2>&1
echo "exit $? wall $(( $(date +%s) - start ))s" >> $S/runs/$1.log
tail -8 $S/runs/$1.log | grep -E "Test Files|Tests |Duration|exit"
