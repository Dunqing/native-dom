#!/usr/bin/env python3
"""Patch an installed Vitest 5.0.5 / 5.1.x dist for the t694 loader prototypes.

Each change is off unless its environment variable is "1", so one install
serves both sides of an A/B. Files are written next to the original and
renamed over it, since pnpm hard-links them into other installs.

  patch-vitest.py <vitest package dir>          # apply (keeps *.t694-orig)
  patch-vitest.py <vitest package dir> --revert
"""
import os, re, sys, glob, shutil

root = sys.argv[1]
revert = "--revert" in sys.argv
chunks = os.path.join(root, "dist", "chunks")

def replace_file(path, text):
    tmp = path + ".t694-tmp"
    with open(tmp, "w") as f:
        f.write(text)
    os.replace(tmp, path)

def find(pattern):
    hits = [p for p in glob.glob(os.path.join(chunks, "*.js")) if pattern in open(p).read()]
    assert len(hits) == 1, (pattern, hits)
    return hits[0]

vm_chunk = find("class CodeCache {")
runner_chunk = find("function startVitestModuleRunner")
for path in (vm_chunk, runner_chunk):
    orig = path + ".t694-orig"
    if revert:
        if os.path.exists(orig):
            replace_file(path, open(orig).read()); os.remove(orig)
        continue
    if not os.path.exists(orig):
        shutil.copyfile(path, orig)
if revert:
    print("reverted"); sys.exit(0)

src = open(vm_chunk + ".t694-orig").read()
# T694_RESOLVE: worker-wide require.resolve cache keyed like Node's own
# relativeResolveCache (parent directory + request). Every realm's
# CommonjsExecutor resolves the same requests again, and Node's trySelf walks
# up the directories for a package.json on each call (775 ms of
# internalModuleStat in 12.6 s of realm worker CPU on TanStack React Query).
src = src.replace(
    "const cjsScriptCache = /* @__PURE__ */ new Map();",
    "const cjsScriptCache = /* @__PURE__ */ new Map();\n"
    "const t694ResolveCache = process.env.T694_RESOLVE === \"1\" ? /* @__PURE__ */ new Map() : void 0;", 1)
old_resolve = """		const resolve = (id, options) => {
			return _require.resolve(id, {"""
assert old_resolve in src
src = src.replace(old_resolve, """		const t694Dir = t694ResolveCache && dirname(filename);
		const resolve = (id, options) => {
			if (t694ResolveCache && options === void 0) {
				const key = t694Dir + "\\0" + id;
				let resolved = t694ResolveCache.get(key);
				if (resolved === void 0) {
					resolved = _require.resolve(id, { conditions: CommonjsExecutor.getCjsConditions() });
					t694ResolveCache.set(key, resolved);
				}
				return resolved;
			}
			return _require.resolve(id, {""", 1)
# T694_STORE: a script taken from cjsScriptCache was already stored in the
# code cache by the realm that compiled it. Storing again wraps the source
# into a new string and compares it with the stored one, which flattens and
# copies the whole module text in every realm (store: 278 ms inclusive).
old_compile = """				const cjsModule = Module$1.wrap(code);
				const codeCache = executor.codeCache;
				let script = cjsScriptCache.get(filename);
				if (!script) {"""
assert old_compile in src
src = src.replace(old_compile, """				const codeCache = executor.codeCache;
				let script = cjsScriptCache.get(filename);
				const t694Skip = script !== void 0 && process.env.T694_STORE === "1";
				const cjsModule = t694Skip ? void 0 : Module$1.wrap(code);
				if (!script) {""", 1)
old_store = "codeCache?.store(filename, cjsModule, () => script.createCachedData());"
assert old_store in src
src = src.replace(old_store, "if (!t694Skip) " + old_store, 1)
replace_file(vm_chunk, src)

src = open(runner_chunk + ".t694-orig").read()
# T694_TEXT: module text read from the fs module cache, shared by a worker's
# vm contexts instead of read again for every test file (the realm-workers
# study's shared-text prototype, wip/perf-2-realm-workers 72f35ae).
helper = """
const t694TextCache = process.env.T694_TEXT === "1" ? /* @__PURE__ */ new Map() : void 0;
function t694ReadModule(tmp) {
	if (!t694TextCache) return readFileSync(tmp, "utf-8");
	let code = t694TextCache.get(tmp);
	if (code === void 0) t694TextCache.set(tmp, code = readFileSync(tmp, "utf-8"));
	return code;
}
"""
n = src.count('readFileSync(warmResult.tmp, "utf-8")') + src.count('readFileSync(result.tmp, "utf-8")')
assert n == 2, n
src = src.replace('readFileSync(warmResult.tmp, "utf-8")', "t694ReadModule(warmResult.tmp)")
src = src.replace('readFileSync(result.tmp, "utf-8")', "t694ReadModule(result.tmp)")
# after the import block
idx = [m.end() for m in re.finditer(r"^import [^\n]*;\n", src, re.M)][-1]
src = src[:idx] + helper + src[idx:]
replace_file(runner_chunk, src)
print("patched", os.path.basename(vm_chunk), os.path.basename(runner_chunk))
