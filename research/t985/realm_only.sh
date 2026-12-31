#!/usr/bin/env bash
# realm_only.sh <suite> <tag> [env...]: one realmPool run with the t985 patch into data/<suite>/<tag>.
suite=$1; tag=$2; shift 2
D=/tmp/claude-0/s/373636333140/scratchpad/data/$suite/$tag
rm -rf $D; mkdir -p $D
cd /home/user/monitor-native-dom
s=$(date +%s)
env "$@" NATIVE_DOM_T985_OUT=$D/t985 pnpm -s bench:real --suite=$suite --dom=native-dom --runs=1 --warmup=0 --env=ND_COMPARE_POOL=realm --json=$D/realm.json > $D/realm.log 2>&1
echo "$tag exit=$? $(( $(date +%s)-s ))s workers=$(ls $D/t985 | wc -l) $(python3 -c "import json;r=json.load(open('$D/realm.json'))['results'][0];print('peakPss',r['peakPssMB'],'peakProc',r['peakProcessPssMB'],'tests',r['tests'])")" | tee -a $D/../experiments
