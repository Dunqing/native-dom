# t859: summarize a native-profiler .folded file. usage: folded.py <file> [top]
import sys, collections, re
top = int(sys.argv[2]) if len(sys.argv) > 2 else 25
total = 0; cat = collections.Counter(); entry = collections.Counter(); rust_self = collections.Counter(); under = collections.defaultdict(collections.Counter)
def is_rust(f): return 'native_dom_native_core' in f or '::' in f and not f.startswith('v8::') and not f.startswith('node::')
for line in open(sys.argv[1]):
    line = line.rstrip()
    if not line: continue
    stack, _, n = line.rpartition(' '); n = int(n); frames = stack.split(';'); total += n
    leaf = frames[-1]
    nd = [i for i, f in enumerate(frames) if 'native_dom_native_core' in f]
    if nd:
        cat['native-core (Rust) incl. callees'] += n
        # napi entry: the first native_dom frame
        e = re.sub(r'<.*', '', frames[nd[0]]).split('::')[-2:]; entry['::'.join(e)] += n
        # second-level under entry, to see what a style read does
        if len(nd) > 1: under['::'.join(e)][re.sub(r'\{\{closure\}\}|<.*?>', '', frames[nd[min(len(nd)-1, 3)]])[-90:]] += n
        rust_self[re.sub(r'<.*?>', '', leaf)[-90:]] += n
    elif re.search(r'Heap|Scavenge|MarkCompact|Sweeper|Marking|GC|Evacuat', leaf): cat['V8 GC'] += n
    elif re.search(r'Compile|Parse|Ignition|Turbofan|Maglev|Sparkplug|Bytecode|Deserializ', leaf): cat['V8 compiler/deserializer'] += n
    elif leaf.startswith('v8::') or 'Builtins' in leaf or 'v8::internal' in leaf: cat['V8 other'] += n
    elif len(frames) <= 3: cat['JS (no native frames)'] += n
    else: cat['other native'] += n
print(f'total samples {total}')
for k, v in cat.most_common(): print(f'  {v:>8} {100*v/total:5.1f}%  {k}')
print('\nnative-core entry points (inclusive)')
for k, v in entry.most_common(top): print(f'  {v:>8} {100*v/total:5.1f}%  {k}')
print('\nRust leaf frames')
for k, v in rust_self.most_common(top): print(f'  {v:>8} {100*v/total:5.1f}%  {k}')
for k, _ in entry.most_common(4):
    print(f'\nunder {k}')
    for kk, v in under[k].most_common(8): print(f'  {v:>8} {100*v/total:5.1f}%  {kk}')
