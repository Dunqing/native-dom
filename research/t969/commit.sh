#!/bin/bash
# commit.sh <msgfile> : commits all tracked changes without the appended zz_fuzz probe
set -e; cd /home/user/native-dom
T=packages/native-core/src/layout/tests.rs
cp $T /home/user/data/tests.rs.full
python3 - <<'PY'
p='/home/user/native-dom/packages/native-core/src/layout/tests.rs'; s=open(p).read()
i=s.index('#[test]\n#[ignore]\nfn zz_fuzz()'); open(p,'w').write(s[:i])
PY
git add -u
export GIT_AUTHOR_NAME=Dunqing GIT_AUTHOR_EMAIL=dengqing0821@gmail.com GIT_COMMITTER_NAME=Dunqing GIT_COMMITTER_EMAIL=dengqing0821@gmail.com
git commit -q -F "$1"
cp /home/user/data/tests.rs.full $T
git log --format='%h %an/%cn %s' -1
