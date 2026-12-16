import sys, glob, os, shutil
d = sys.argv[1] + "/dist/chunks"
I = [f for f in glob.glob(d+"/init.*.js") if "async function loadEnvironment" in open(f).read()][0]
V = [f for f in glob.glob(d+"/vm.*.js") if "async function runVmTests" in open(f).read()][0]
for f in (I, V):
    if not os.path.exists(f+".orig"): shutil.copy(f, f+".orig")
    shutil.copy(f+".orig", f)
s = open(I).read()
old = '''	const packageId = name[0] === "." || name[0] === "/" ? resolve(root, name) : (await traces.$("vitest.runtime.environment.resolve", () => rpc.resolve(`vitest-environment-${name}`, void 0, "__vitest__")))?.id ?? resolve(root, name);
	return {
		environment: resolveEnvironmentFromModule(name, packageId, await traces.$("vitest.runtime.environment.import", () => loader.import(packageId))),'''
new = '''	const __t0 = performance.now();
	const packageId = name[0] === "." || name[0] === "/" ? resolve(root, name) : (await traces.$("vitest.runtime.environment.resolve", () => rpc.resolve(`vitest-environment-${name}`, void 0, "__vitest__")))?.id ?? resolve(root, name);
	const __t1 = performance.now();
	const __mod = await traces.$("vitest.runtime.environment.import", () => loader.import(packageId));
	globalThis.__t779 = { resolveMs: __t1 - __t0, importMs: performance.now() - __t1, name };
	return {
		environment: resolveEnvironmentFromModule(name, packageId, __mod),'''
assert old in s, I; open(I, "w").write(s.replace(old, new))
s = open(V).read()
old = '''	state.durations.environment = performance.now() - beforeEnvironmentTime;
	process.env.VITEST_VM_POOL = "1";'''
new = '''	state.durations.environment = performance.now() - beforeEnvironmentTime;
	if (process.env.T779_FILE) (await import("node:fs")).appendFileSync(process.env.T779_FILE, JSON.stringify({ label: process.env.T779_LABEL, pid: process.pid, file: ctx.files[0]?.filepath, envMs: state.durations.environment, ...globalThis.__t779 }) + "\\n");
	process.env.VITEST_VM_POOL = "1";'''
assert old in s, V; open(V, "w").write(s.replace(old, new))
print("patched", I, V)
