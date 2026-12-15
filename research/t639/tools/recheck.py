# t639 local instrumentation (not for commit): uncapped leak warnings, and a FinalizationRegistry
# that logs when each finished realm is collected (files and major GCs after its teardown).
import sys
p = sys.argv[1] + "/packages/vitest/src/node/realm-leak-warning.ts"
s = open(p).read()
s = s.replace("export const leakWarnings = 3;", "export const leakWarnings = 1e9;", 1)
helper = '''
// t639 recheck instrumentation.
const t639Dir = process.env.T639_RECHECK_DIR;
const t639Fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
let t639Seq = 0;
function t639Log(event: Record<string, unknown>) {
  if (!t639Dir) return;
  try {
    t639Fs.appendFileSync(`${t639Dir}/${process.pid}.jsonl`, JSON.stringify({ pid: process.pid, t: Date.now(), ...event }) + "\\n");
  } catch {}
}
let t639State: { files: () => number; gcs: () => number } | undefined;
const t639Registry = new FinalizationRegistry((held: { id: number; file?: string; files: number; gcs: number }) => {
  const files = t639State?.files() ?? -1;
  const gcs = t639State?.gcs() ?? -1;
  t639Log({ ev: "gone", id: held.id, file: held.file, filesAfter: files - held.files, gcsAfter: gcs - held.gcs });
});
'''
anchor = "interface Finished {"
assert anchor in s
s = s.replace(anchor, helper + "\n" + anchor, 1)
old = '''      this.#files++;
      this.check();'''
new = '''      this.#files++;
      if (!t639State) t639State = { files: () => this.#files, gcs: () => this.#host.majorGcs() };
      const t639Id = ++t639Seq;
      t639Registry.register(global, { id: t639Id, file, files: this.#files, gcs: this.#host.majorGcs() });
      t639Log({ ev: "released", id: t639Id, file, files: this.#files, gcs: this.#host.majorGcs() });
      this.check();'''
assert old in s
s = s.replace(old, new, 1)
old2 = "    this.#warned++;"
assert old2 in s
s = s.replace(old2, "    this.#warned++;\n    t639Log({ ev: \"warn\", file, files: this.#files, gcs: this.#host.majorGcs() });", 1)
open(p, "w").write(s)
print("patched", p)
