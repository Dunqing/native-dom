"""Categorize a V8 heap snapshot's live objects by kind (self sizes).
usage: snapcat.py <snapshot> [--json]"""
import json
import re
import sys
from collections import defaultdict

path = sys.argv[1]
snap = json.load(open(path))
meta = snap["snapshot"]["meta"]
nt = meta["node_types"][0]
N = len(meta["node_fields"])
nodes = snap["nodes"]; S = snap["strings"]
cnt = len(nodes) // N
typ = lambda i: nt[nodes[i * N]]
name = lambda i: S[nodes[i * N + 1]]
size = lambda i: nodes[i * N + 3]

DOM = re.compile(
    r"^(Window|Document|DocumentFragment|ShadowRoot|Node|Text|Comment|CDATASection|ProcessingInstruction|"
    r"Element|HTMLElement|SVGElement|MathMLElement|[A-Za-z0-9]*Element|HTML[A-Za-z0-9]*Element|SVG[A-Za-z0-9]*Element|"
    r"NodeList|HTMLCollection|NamedNodeMap|Attr|DOMTokenList|DOMStringMap|CSSStyleDeclaration|"
    r"CSSStyleSheet|CSSRule|StyleSheet|MediaQueryList|Range|Selection|Event|CustomEvent|MouseEvent|"
    r"KeyboardEvent|FocusEvent|InputEvent|UIEvent|PointerEvent|WheelEvent|TouchEvent|MessageEvent|"
    r"EventTarget|History|Location|CustomElementRegistry|DOMParser|XMLSerializer|MutationObserver|"
    r"ResizeObserver|IntersectionObserver|PerformanceObserver|Timing|Screen|Navigator|Console|"
    r"WindowProperties|Location|Storage|DOMException|NodeFilter|TreeWalker|NodeIterator|"
    r"Stylo[A-Za-z0-9]*|Canvas[A-Za-z0-9]*|TexImageSource|DOMRect[A-Za-z]*|DOMMatrix[A-Za-z]*|"
    r"CookieStore|URL|URLSearchParams|Blob|File|FileList|FormData|Headers|Request|Response|AbortController|"
    r"AbortSignal)[0-9]*$"
)
MODULE = re.compile(r"^(SourceTextModule|SyntheticModule|Module|Module\$1|ModuleWrap|ModuleJob|ModuleJobSync|ModuleRequest|SourceTextModuleInfoEntry|ModuleInfo|BuiltinModule|ContextifyScript|CallContext)$")

def bucket(i):
    t = typ(i); n = name(i)
    if t in ("string", "concatenated string", "sliced string"):
        return "strings"
    if t == "code":
        if n.startswith("system / BytecodeArray") or n == "system / TrustedByteArray" and False:
            return "code: bytecode"
        if n in ("system / ScopeInfo", "system / FeedbackCell", "system / FeedbackVector", "system / FeedbackMetadata",
                 "(shared function info)", "(constant pool)", "system / BytecodeWrapper", "system / ObjectBoilerplateDescription",
                 "system / ArrayBoilerplateDescription", "system / TrustedByteArray", "system / WeakFixedArray"):
            return "code: metadata"
        return "code: other (" + n[:36] + ")"
    if t == "native":
        if n == "system / JSArrayBufferData":
            return "native: ArrayBuffer data"
        if n == "Node / ModuleWrap":
            return "module: native ModuleWrap"
        if n == "Node / ContextifyScript":
            return "module: native ContextifyScript"
        return "native: other"
    if t in ("object", "native") and MODULE.match(n):
        return "module records"
    if t == "object" and DOM.match(n):
        return "DOM & JS runtime objects"
    if t == "object":
        return "objects: " + ("Object" if n == "Object" else "Array" if n == "Array" else "other")
    if t == "array":
        if n == "(object properties)":
            return "arrays: object properties"
        if n in ("(object elements)", ""):
            return "arrays: elements/backing"
        return "arrays: other"
    if t == "closure":
        return "closures"
    if t in ("object shape", "hidden"):
        return "shapes & hidden"
    if t in ("concatenated string", "sliced string"):
        return "strings"
    return t

tot = defaultdict(int); cntb = defaultdict(int)
for i in range(cnt):
    b = bucket(i); tot[b] += size(i); cntb[b] += 1
total = sum(tot.values())
print(f"{path}: nodes={cnt} self_total={total/2**20:.1f} MiB")
for b, v in sorted(tot.items(), key=lambda kv: -kv[1]):
    if v >= 0.05 * 2**20 or not b.endswith(")"):
        print(f"  {v/2**20:8.2f} MiB {cntb[b]:8}  {b}")
# objects detail: DOM names
c = defaultdict(int); cn = defaultdict(int)
for i in range(cnt):
    if typ(i) == "object" and DOM.match(name(i)):
        c[name(i)] += size(i); cn[name(i)] += 1
print("  DOM names (top 15):", [(k, cn[k], round(v / 2**20, 2)) for k, v in sorted(c.items(), key=lambda kv: -kv[1])[:15]])
c = defaultdict(int); cn = defaultdict(int)
for i in range(cnt):
    if typ(i) == "object" and MODULE.match(name(i)):
        c[name(i)] += size(i); cn[name(i)] += 1
print("  module record names:", [(k, cn[k], round(v / 2**20, 2)) for k, v in sorted(c.items(), key=lambda kv: -kv[1])[:15]])
