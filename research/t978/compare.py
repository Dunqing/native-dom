#!/usr/bin/env python3
"""Compare per-test results of two sets of Vitest JSON reports.
Usage: compare.py <dirA> <prefixA> <prefixB> [out.json]
Reads <dir>/<prefix>-*.json for each side; prints totals and the tests whose status differs.
Tests are keyed by (file, fullName); a file-level failure with no tests is keyed (file, '<suite>')."""
import glob, json, re, sys
ansi = re.compile(r'\x1b\[[0-9;]*m')

def load(d, prefix):
    res, totals = {}, dict(files=0, tests=0, passed=0, failed=0, skipped=0, failed_files=0)
    for path in sorted(glob.glob(f'{d}/{prefix}-*.json')):
        rep = json.load(open(path))
        for tr in rep['testResults']:
            f = tr['name'].split('/web/', 1)[-1]
            totals['files'] += 1
            if tr.get('status') == 'failed':
                totals['failed_files'] += 1
            if not tr['assertionResults'] and tr.get('status') == 'failed':
                res[(f, '<suite>')] = ('failed', ansi.sub('', tr.get('message', '')).strip().splitlines()[:1])
            for a in tr['assertionResults']:
                st = a['status']
                totals['tests'] += 1
                totals['passed' if st == 'passed' else 'failed' if st == 'failed' else 'skipped'] += 1
                msg = ansi.sub('', (a.get('failureMessages') or [''])[0]).strip().splitlines()
                res[(f, a['fullName'])] = (st, msg[0][:300] if msg else '')
    return res, totals

d, pa, pb = sys.argv[1:4]
A, ta = load(d, pa)
B, tb = load(d, pb)
print(pa, ta); print(pb, tb)
only_b_fail = [(k, B[k][1]) for k in B if B[k][0] == 'failed' and A.get(k, ('missing',))[0] == 'passed']
only_a_fail = [(k, A[k][1]) for k in A if A[k][0] == 'failed' and B.get(k, ('missing',))[0] == 'passed']
both_fail = [k for k in A if A[k][0] == 'failed' and B.get(k, ('',))[0] == 'failed']
other = [(k, A.get(k, ('missing',))[0], B.get(k, ('missing',))[0]) for k in set(A) | set(B)
         if (A.get(k, ('missing',))[0], B.get(k, ('missing',))[0]) not in {('passed', 'passed'), ('failed', 'failed'), ('passed', 'failed'), ('failed', 'passed'), ('skipped', 'skipped'), ('todo', 'todo'), ('pending', 'pending')}]
print(f'fail only in {pb}: {len(only_b_fail)}; fail only in {pa}: {len(only_a_fail)}; both fail: {len(both_fail)}; other diffs: {len(other)}')
if len(sys.argv) > 4:
    json.dump({'totals': {pa: ta, pb: tb},
               f'fail_only_{pb}': [[k[0], k[1], m] for k, m in sorted(only_b_fail)],
               f'fail_only_{pa}': [[k[0], k[1], m] for k, m in sorted(only_a_fail)],
               'both_fail': [list(k) for k in sorted(both_fail)],
               'other': [[k[0], k[1], x, y] for k, x, y in sorted(other)]}, open(sys.argv[4], 'w'), indent=1)
