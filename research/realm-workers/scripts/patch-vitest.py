"""Lab prototype: let one Vitest worker share the module text it reads from the fs
module cache across its vm contexts. Off unless RW_TEXT_CACHE=1, so the same
install serves both arms. usage: patch-vitest.py <suite>... (idempotent)"""
import glob
import os
import shutil
import sys

lab = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HELPER = '''
// [lab prototype] Module text read from the fs module cache, shared by the vm
// contexts of one worker instead of being read again for every test file.
const __rwTextCache = process.env.RW_TEXT_CACHE === "1" ? /* @__PURE__ */ new Map() : void 0;
function __rwReadCachedModule(tmp, shared) {
	if (!__rwTextCache || !shared) return splitSourceMap(readFileSync(tmp, "utf-8"));
	let entry = __rwTextCache.get(tmp);
	if (!entry) __rwTextCache.set(tmp, entry = splitSourceMap(readFileSync(tmp, "utf-8")));
	return entry;
}
'''
for suite in sys.argv[1:]:
    for path in glob.glob(f"{lab}/suites/{suite}/node_modules/.pnpm/vitest@5*/node_modules/vitest/dist/chunks/index.*.js"):
        text = open(path).read()
        if "class VitestTransport" not in text:
            continue
        if "__rwReadCachedModule" in text:
            print("already patched", path)
            continue
        calls = [
            'splitSourceMap(readFileSync(warmResult.tmp, "utf-8"))',
            'splitSourceMap(readFileSync(result.tmp, "utf-8"))',
        ]
        if any(text.count(call) != 1 for call in calls):
            print("no match", path)
            continue
        shutil.copyfile(path, path + ".orig")
        text = text.replace(calls[0], "__rwReadCachedModule(warmResult.tmp, vm)")
        text = text.replace(calls[1], "__rwReadCachedModule(result.tmp, vm)")
        text = text.replace("\nclass VitestTransport {", HELPER + "\nclass VitestTransport {", 1)
        open(path, "w").write(text)
        print("patched", path)
