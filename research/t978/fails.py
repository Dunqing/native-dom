#!/usr/bin/env python3
"""List failing tests in a Vitest JSON report: file :: full name :: first message line.
Usage: fails.py report.json [more.json ...]  (prints TSV) ; also suite-level errors."""
import json, sys, re
ansi = re.compile(r'\x1b\[[0-9;]*m')
for path in sys.argv[1:]:
    d = json.load(open(path))
    for tr in d['testResults']:
        f = tr['name'].split('/web/', 1)[-1]
        if tr.get('status') == 'failed' and not any(a['status'] == 'failed' for a in tr['assertionResults']):
            print(f"{f}\t<suite>\t{ansi.sub('', tr.get('message', '')).strip().splitlines()[:1]}")
        for a in tr['assertionResults']:
            if a['status'] == 'failed':
                msg = ansi.sub('', (a.get('failureMessages') or [''])[0]).strip().splitlines()
                print(f"{f}\t{a['fullName']}\t{msg[0][:220] if msg else ''}")
