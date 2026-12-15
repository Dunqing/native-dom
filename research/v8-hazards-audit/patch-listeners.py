# Measurement only: EventTarget's #listeners as a symbol-keyed field, so a brand check plus a load
# (`#listeners in t`, then `t.#listeners`) becomes one load. Lines 5476-5560 of the 19d4b60 bundle.
import sys; p=sys.argv[1]; s=open(p,encoding='latin1').read()
start=s.index('var EventTarget = class EventTarget {'); end=s.index('\tdispatchEvent(event) {', start)
seg=s[start:end]
seg=seg.replace('\t#listeners = null;','\t[LISTENERS_KEY] = null;',1)
seg=seg.replace('if (!(#listeners in target)) {\n\t\t\t\tconst window','let listeners = target[LISTENERS_KEY];\n\t\t\tif (listeners === void 0) {\n\t\t\t\tconst window',1)
seg=seg.replace('\t\t\tlet listeners = target.#listeners;\n','',1)
seg=seg.replace('target.#listeners = listeners;','target[LISTENERS_KEY] = listeners;',1)
seg=seg.replace('if (!(#listeners in target)) {\n\t\t\t\tconst window = windowEventTargets.get(target);\n\t\t\t\tif (window)','const table = target[LISTENERS_KEY];\n\t\t\tif (table === void 0) {\n\t\t\t\tconst window = windowEventTargets.get(target);\n\t\t\t\tif (window)',1)
seg=seg.replace('target.#listeners = typeTableWith(eventListenersFor(target), type, list);','target[LISTENERS_KEY] = typeTableWith(hasForeignEventListeners ? eventListenersFor(target) : table ?? void 0, type, list);',1)
seg=seg.replace('#listeners in this ?','this[LISTENERS_KEY] !== void 0 ?',1)
assert '#listeners' not in seg, seg[:3000]
s=s[:start]+'const LISTENERS_KEY = Symbol("nativeDom.listeners");\n'+seg+s[end:]
open(p,'w',encoding='latin1').write(s)
