import json, sys, glob, os, re
def harness(path):
    try: r = json.load(open(path))
    except Exception: return {}
    out = {}
    def walk(o):
        if isinstance(o, dict):
            for k in ('wallMs','peakPssMB','peakProcessPssMB','passed','failed'):
                if k in o and k not in out and not isinstance(o[k], (dict, list)): out[k] = o[k]
            for v in o.values(): walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(r.get('runs', r)); return out
for prefix in sys.argv[1:]:
    t = json.load(open(prefix + '.threads.json')) if os.path.exists(prefix + '.threads.json') else {}
    m = json.load(open(prefix + '.meta.json')) if os.path.exists(prefix + '.meta.json') else {}
    rd = 0.0; main = None
    for p in t.get('perProcess', []):
        if p.get('maxPssMB') and (main is None or p['maxPssMB'] > main['maxPssMB']): main = p
    print(os.path.basename(prefix), m, 'treeCpuS=%s' % t.get('totalCpuS'), harness(prefix + '.json'),
          'main: threads=%s cpuS=%s pssMB=%s' % ((main or {}).get('maxThreads'), (main or {}).get('cpuS'), (main or {}).get('maxPssMB')))
