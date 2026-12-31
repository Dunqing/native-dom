#!/usr/bin/env bash
# npm checkouts: moves them to the Vitest tarballs in $TARBALLS and Vite 8.4.6 with
# package.json overrides. Prototype only.
#   use-vitest-npm.sh <checkout>
set -euo pipefail
cd "$1"
T=${TARBALLS:?set TARBALLS to a directory of Vitest tarballs}
python3 - "$T" <<'PY'
import sys, os, glob, json
t = sys.argv[1]
ov = {}
for f in glob.glob(t + '/*.tgz'):
    b = os.path.basename(f)[:-4]
    name = 'vitest' if b == 'vitest' else '@' + b.replace('vitest-', 'vitest/', 1)
    ov[name] = 'file:' + f
ov['vite'] = '8.4.6'
p = json.load(open('package.json'))
for section in ('dependencies', 'devDependencies'):
    for k in list(p.get(section, {})):
        if k in ov:
            p[section][k] = ov[k]
p['overrides'] = {**p.get('overrides', {}), **{k: v for k, v in ov.items() if k not in p.get('devDependencies', {}) and k not in p.get('dependencies', {})}}
json.dump(p, open('package.json', 'w'), indent=2)
PY
npm install --no-audit --no-fund ${NPM_FLAGS:-}  # bootstrap: NPM_FLAGS=--legacy-peer-deps (resolution never ends without it)
node -e "console.log('vitest', require('vitest/package.json').version, 'vite', require('vite/package.json').version)"
