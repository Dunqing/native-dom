#!/bin/bash
# Copy scripts and data into research/t973 on wip/perf-2-t973 and push.
set -e
W=/home/user/w-wip
if [ ! -d $W ]; then git -C /home/user/native-dom worktree add -q -b wip/perf-2-t973 $W 18024db; fi
mkdir -p $W/research/t973
(cd /home/user/t973 && tar cf - --exclude=./bin --exclude="cg.[0-9]*" --exclude=./cg.sh .) | (cd $W/research/t973 && tar xf -)
# callgrind summaries only (dumps are large)
cd $W && git add research/t973 && \
GIT_AUTHOR_NAME=Dunqing GIT_AUTHOR_EMAIL=dengqing0821@gmail.com GIT_COMMITTER_NAME=Dunqing GIT_COMMITTER_EMAIL=dengqing0821@gmail.com \
  git commit -q -m "${1:-research(t973): measurement data and scripts}" && git push -q -u origin wip/perf-2-t973 2>&1 | tail -n 2
git log -1 --format='%h %an/%cn'
