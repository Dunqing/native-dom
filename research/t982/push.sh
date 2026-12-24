#!/usr/bin/env bash
# t982: copy scripts and data into the wip clone, commit as Dunqing, push.
set -u
msg=${1:-data}
dst=/home/user/wip982/research/t982
mkdir -p $dst
cd /home/user/t982
cp *.sh *.py *.cjs *.ts *.txt *.md $dst/ 2>/dev/null
cp /home/user/langgenius/dify/web/vite.config.ts $dst/dify-vite.config.ts 2>/dev/null
for d in */; do
  d=${d%/}; mkdir -p $dst/$d
  for f in $d/*; do
    case $f in
      *.json|*.log|*.jsonl) gzip -c $f > $dst/$f.gz ;;
      *) cp $f $dst/$f ;;
    esac
  done
  [ -f $d/times.jsonl ] && cp $d/times.jsonl $dst/$d/times.jsonl
done
cd /home/user/wip982
git add research/t982
export GIT_AUTHOR_NAME=Dunqing GIT_AUTHOR_EMAIL=dengqing0821@gmail.com GIT_COMMITTER_NAME=Dunqing GIT_COMMITTER_EMAIL=dengqing0821@gmail.com
git commit -q -m "research(t982): $msg" || exit 0
for i in 1 2 3 4; do git push -q -u origin wip/perf-2-t982 && exit 0; sleep $((i*5)); done
