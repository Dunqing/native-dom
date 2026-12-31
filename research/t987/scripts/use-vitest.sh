#!/usr/bin/env bash
# Moves a pnpm checkout to the Vitest tarballs in $TARBALLS (t987: 872d4b5 from pkg.pr.new or the local PR build) and Vite 8.4.6.
# Prototype only: relaxes the checkout's pnpm supply-chain settings, which refuse local tarballs.
#   use-vitest.sh <checkout>
set -euo pipefail
cd "$1"
T=${TARBALLS:?set TARBALLS to a directory of Vitest tarballs}
python3 - "$T" <<'PY'
import sys, os, re, glob
t = sys.argv[1]
names = {}
for f in glob.glob(t + '/*.tgz'):
    b = os.path.basename(f)[:-4]
    name = 'vitest' if b == 'vitest' else '@' + b.replace('vitest-', 'vitest/', 1)
    names[name] = 'file:' + f
names['vite'] = '8.4.6'
path = 'pnpm-workspace.yaml'
s = open(path).read() if os.path.exists(path) else 'packages: []\n'
s = re.sub(r'(?m)^(minimumReleaseAge|blockExoticSubdeps|trustPolicy|minimumReleaseAgeStrict|engineStrict|strictDepBuilds):.*\n', '', s)
s += '\n# t986/t987 prototype\nminimumReleaseAge: 0\nblockExoticSubdeps: false\ntrustPolicy: off\nstrictDepBuilds: false\n'
entries = ''.join(f"  '{k}': '{v}'\n" for k, v in sorted(names.items()))
if re.search(r'(?m)^overrides:', s):
    s = re.sub(r'(?m)^overrides:\n', 'overrides:\n' + entries, s, count=1)
else:
    s += 'overrides:\n' + entries
open(path, 'w').write(s)
PY
CI=true corepack pnpm install --no-frozen-lockfile
node -e "console.log('vitest', require('vitest/package.json').version, 'vite', require('vite/package.json').version)" 2>/dev/null || true
