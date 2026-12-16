#!/usr/bin/env python3
"""t829 P3(a) prototype: share node_modules module instances across a worker's realms.

Env-gated: does nothing unless T829_SHARE_DEPS=1, so one patched install serves A and B.
The first realm that evaluates a dependency keeps it; later realms get the same instance:
  - externals imported by inlined modules (ExternalModulesExecutor.import): the namespace
  - CommonJS externals (CommonjsExecutor.loadCommonJSModule): module.exports
  - inlined node_modules modules (VitestModuleEvaluator._runInlinedModule): the exports'
    property descriptors are copied onto the new realm's exports object (live getters)
Vitest, @vitest/*, vite and @native-dom/* stay per realm. Hits are counted per worker and
written to $T829_SHARE_LOG (if set) at exit.

  patch-share-deps.py <vitest package dir> [--revert]
Files are written next to the original and renamed over it (pnpm hard links).
"""
import glob, os, shutil, sys
root = sys.argv[1]
revert = "--revert" in sys.argv
chunks = os.path.join(root, "dist", "chunks")
vm_chunk = [p for p in glob.glob(os.path.join(chunks, "*.js")) if "class CommonjsExecutor" in open(p).read()]
assert len(vm_chunk) == 1, vm_chunk
vm_chunk = vm_chunk[0]
evaluator = os.path.join(root, "dist", "module-evaluator.js")

def replace_file(path, text):
    tmp = path + ".t829-tmp"
    open(tmp, "w").write(text)
    os.replace(tmp, path)

for path in (vm_chunk, evaluator):
    orig = path + ".t829share-orig"
    if revert:
        if os.path.exists(orig):
            replace_file(path, open(orig).read()); os.remove(orig)
        continue
    if not os.path.exists(orig):
        shutil.copyfile(path, orig)
if revert:
    print("reverted"); sys.exit(0)

SHARED = r'''
// [t829 prototype] worker-wide shared dependency instances (T829_SHARE_DEPS=1)
const t829Share = process.env.T829_SHARE_DEPS === "1" ? (globalThis.__t829Share ??= (() => {
	const s = { ns: new Map(), cjs: new Map(), inl: new Map(), hits: { ns: 0, cjs: 0, inl: 0 }, stores: { ns: 0, cjs: 0, inl: 0 } };
	s.shareable = (p) => {
		if (typeof p !== "string") return false;
		const i = p.lastIndexOf("/node_modules/");
		if (i === -1) return false;
		const rest = p.slice(i + 14);
		return !/^(vitest|vite|@vitest\/|@native-dom\/|\.vitest)/.test(rest) && !/\/node_modules\/(vitest|vite|@vitest|@native-dom)\//.test(p.slice(0, i + 14) + rest.split("/").slice(0, 2).join("/") + "/");
	};
	if (process.env.T829_SHARE_LOG) process.on("exit", () => {
		try { require("node:fs").appendFileSync(process.env.T829_SHARE_LOG, JSON.stringify({ pid: process.pid, hits: s.hits, stores: s.stores }) + "\n"); } catch {}
	});
	return s;
})()) : void 0;
'''
SHARED_ESM = SHARED.replace('require("node:fs")', 'process.getBuiltinModule("node:fs")')

src = open(vm_chunk + ".t829share-orig").read()
anchor = "const cjsScriptCache = /* @__PURE__ */ new Map();"
assert anchor in src
src = src.replace(anchor, anchor + SHARED_ESM, 1)
old = """	loadCommonJSModule(module, filename) {
		const cached = this.requireCache.get(filename);
		if (cached) return cached.exports;"""
assert old in src
src = src.replace(old, old + """
		if (t829Share?.shareable(filename)) {
			const shared = t829Share.cjs.get(filename);
			if (shared) {
				t829Share.hits.cjs++;
				module.exports = shared.exports;
				module.loaded = true;
				return shared.exports;
			}
			t829Share.cjs.set(filename, module);
			t829Share.stores.cjs++;
		}""", 1)
old = """	async import(identifier) {
		const module = await this.createModule(identifier);
		await this.esm.evaluateModule(module);
		return module.namespace;"""
assert old in src
src = src.replace(old, """	async import(identifier) {
		const t829Key = t829Share && (identifier.startsWith("file://") ? fileURLToPath(identifier.split("?")[0]) : identifier);
		if (t829Share?.shareable(t829Key)) {
			const shared = t829Share.ns.get(t829Key);
			if (shared) { t829Share.hits.ns++; return shared; }
		}
		const module = await this.createModule(identifier);
		await this.esm.evaluateModule(module);
		if (t829Share?.shareable(t829Key)) { t829Share.ns.set(t829Key, module.namespace); t829Share.stores.ns++; }
		return module.namespace;""", 1)
assert "fileURLToPath" in src.split("class CommonjsExecutor")[0], "fileURLToPath not imported in vm chunk"
replace_file(vm_chunk, src)

src = open(evaluator + ".t829share-orig").read()
anchor = "const vmInlineScriptCache = /* @__PURE__ */ new Map();"
assert anchor in src
src = src.replace(anchor, anchor + SHARED_ESM, 1)
old = """	async _runInlinedModule(context, code, module, span) {"""
assert old in src
src = src.replace(old, old + """
		if (this.vm && t829Share?.shareable(module.file ?? module.id)) {
			const key = module.id;
			const shared = t829Share.inl.get(key);
			const exportsObject = context[ssrModuleExportsKey];
			if (shared) {
				t829Share.hits.inl++;
				Object.defineProperties(exportsObject, Object.getOwnPropertyDescriptors(shared));
				return;
			}
			t829Share.inl.set(key, exportsObject);
			t829Share.stores.inl++;
		}""", 1)
replace_file(evaluator, src)
print("patched", vm_chunk, evaluator)
