#!/usr/bin/env python3
"""Assign each native-only failure (full-compare.json) a cause from its full failure message.
Usage: classify.py full-compare.json full/native-dom-*.json > classified.json"""
import json, re, sys, glob, collections
ansi = re.compile(r'\x1b\[[0-9;]*m')
cmp = json.load(open(sys.argv[1]))
full = {}
for p in sys.argv[2:]:
    for tr in json.load(open(p))['testResults']:
        f = tr['name'].split('/web/', 1)[-1]
        for a in tr['assertionResults']:
            if a['status'] == 'failed':
                full[(f, a['fullName'])] = ansi.sub('', '\n'.join(a['failureMessages']))

def cause(f, t, m):
    first = m.splitlines()[0] if m else ''
    if re.search(r'Cannot redefine property: (location|replace|reload|assign|href)', first): return 'location-unforgeable'
    if "MessageEvent" in first and 'source' in first: return 'messageevent-source'
    if 'setViewport' in first or 'setURL' in first or 'no window available' in first: return 'happydom-api'
    if 'Request object that has already been used' in first: return 'request-body-used'
    if re.search(r'Content-Type was not one of|unusable|multipart/form-data|\[object FormData\]|form-data body', first): return 'formdata-node-request'
    if '\\ufeff' in first: return 'csv-bom'
    if re.search(r'role|accessible|text:', first):
        want = re.search(r'name [`"/](.+?)[`"/](?: |:|$|\n)', first)
        names = re.findall(r'Name "(.*)":', m)
        if want:
            w = re.sub(r'\s+', '', want.group(1))
            if any(re.sub(r'\s+', '', n) == w for n in names): return 'accname-space'
        if 'Found multiple' in first: return 'query-multiple'
        return 'query-other'
    return 'other'

out = collections.defaultdict(list)
for f, t, _ in cmp['fail_only_native-dom']:
    m = full.get((f, t), '')
    out[cause(f, t, m)].append([f, t, (m.splitlines() or [''])[0][:240]])
for k, v in sorted(out.items(), key=lambda kv: -len(kv[1])):
    print(k, len(v), len({x[0] for x in v}), file=sys.stderr)
json.dump(out, sys.stdout, indent=1)
