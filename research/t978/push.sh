#!/usr/bin/env bash
# Copy results into the wip worktree and push.
set -u
w=/home/user/t978-wip; d=$w/research/t978
mkdir -p $d/full
cp /home/user/t978/*.py /home/user/t978/*.sh /home/user/t978/*.txt /home/user/t978/*.jsonl $d/ 2>/dev/null
cp /home/user/t978/sample-*.json $d/ 2>/dev/null
for f in /home/user/t978/full/*.json /home/user/t978/full/*.jsonl; do [ -e "$f" ] && gzip -c "$f" > $d/full/$(basename $f).gz; done
mkdir -p $d/timing $d/timing2; for f in /home/user/t978/timing2/*.json; do [ -e "$f" ] && gzip -c "$f" > $d/timing2/$(basename $f).gz; done; cp /home/user/t978/timing2/times.jsonl $d/timing2/ 2>/dev/null; for f in /home/user/t978/timing/*.json; do [ -e "$f" ] && gzip -c "$f" > $d/timing/$(basename $f).gz; done; cp /home/user/t978/timing/times.jsonl $d/timing/ 2>/dev/null
cp /home/user/t978/*.md $d/ 2>/dev/null
cd $w && git add research/t978 && \
GIT_AUTHOR_NAME=Dunqing GIT_AUTHOR_EMAIL=dengqing0821@gmail.com GIT_COMMITTER_NAME=Dunqing GIT_COMMITTER_EMAIL=dengqing0821@gmail.com \
  git commit -q -m "research(t978): $1" && \
for k in 1 2 3 4; do git push -q -u origin wip/perf-2-t978 2>/dev/null && break; sleep $((k*5)); done
