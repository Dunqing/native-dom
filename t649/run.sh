#!/usr/bin/env bash
# Usage: run.sh <rounds>. Runs n8n part-10 files per side, interleaved, one log per run.
cd /home/user/monitor-native-dom
export NATIVE_DOM_REALWORLD_ROOT=/home/user/rw
CI=src/features/credentials/components/CredentialIcon.test.ts
AS=src/features/ai/assistant/assistant.store.test.ts
declare -A SIDE=(
  [nd-realm]="--dom=native-dom --env=ND_COMPARE_POOL=realm"
  [nd-vmThreads]="--dom=native-dom --runner-arg=--pool=vmThreads"
  [nd-vmForks]="--dom=native-dom --runner-arg=--pool=vmForks"
  [hd-vmThreads]="--dom=happy-dom --runner-arg=--pool=vmThreads"
  [jsdom-vmThreads]="--dom=jsdom --runner-arg=--pool=vmThreads"
  [nd-forks]="--dom=native-dom"
  [hd-forks]="--dom=happy-dom"
  [jsdom-forks]="--dom=jsdom"
)
ORDER="nd-realm hd-vmThreads jsdom-vmThreads nd-vmThreads nd-vmForks nd-forks hd-forks jsdom-forks"
declare -A MODE=([both]="--runner-arg=$CI --runner-arg=$AS" [ci]="--runner-arg=$CI" [as]="--runner-arg=$AS")
for r in $(seq 1 "$1"); do
  for m in both ci as; do
    for s in $ORDER; do
      [[ $m != both && $s == *forks && $s != nd-vmForks ]] && continue
      log=/home/user/t649/logs/$m-$s-$r.log
      [[ -s $log ]] && continue
      pnpm bench:real:raw --suite=n8n --runs=1 --warmup=0 ${SIDE[$s]} ${MODE[$m]} > "$log" 2>&1
      echo "$m $s $r exit=$?"
    done
  done
done
