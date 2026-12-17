// Times vm.SourceTextModule construction in a Vitest worker when /home/user/t829/mw-dir.txt names a directory.
const fs = require("node:fs");
let dir = ""; try { dir = fs.readFileSync("/home/user/t829/mw-dir.txt", "utf8").trim(); } catch {}
if (dir) {
  const vm = require("node:vm"); const Base = vm.SourceTextModule;
  const s = { hit: [0, 0, 0], miss: [0, 0, 0], nocache: [0, 0, 0], ndhelper: [0, 0, 0], contexts: new WeakSet(), nctx: 0, urls: new Set(), pkgs: {} };
  class Timed extends Base {
    constructor(code, options) {
      const t = performance.now(); super(code, options); const d = performance.now() - t;
      const id = options?.identifier ?? "";
      const k = code === "import * as n from 'm';" ? "ndhelper" : options?.cachedData ? "hit" : options && "importModuleDynamically" in options ? "miss" : "nocache";
      const e = s[k]; e[0]++; e[1] += d; e[2] += code.length;
      if (options?.context && !s.contexts.has(options.context)) { s.contexts.add(options.context); s.nctx++; }
      if (id) { s.urls.add(id); const m = /node_modules\/((?:@[^/]+\/)?[^/]+)\/(?!.*node_modules\/)/.exec(id); const pk = m ? m[1] : id.includes('/node_modules/') ? '?' : '(project)'; const e2 = (s.pkgs[pk] ??= [0, 0]); e2[0]++; e2[1] += d; }
    }
  }
  vm.SourceTextModule = Timed; require("node:module").syncBuiltinESMExports();
  const write = () => { try { fs.writeFileSync(`${dir}/mw-${process.pid}.json`, JSON.stringify({ hit: s.hit, miss: s.miss, nocache: s.nocache, ndhelper: s.ndhelper, contexts: s.nctx, urls: s.urls.size, pkgs: s.pkgs })); } catch {} };
  setInterval(write, 5000).unref(); process.on("exit", write); process.on("SIGTERM", () => { write(); process.exit(0); });
}
