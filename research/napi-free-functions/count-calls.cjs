// Counts NativeDocument method calls per process. Preload with NODE_OPTIONS=--require.
const Module = require("module");
const fs = require("fs");
const path = require("path");
const dir = process.env.COUNT_DIR || "/tmp/claude-0/s/476299682297/scratchpad/counts";
fs.mkdirSync(dir, { recursive: true });
const counts = Object.create(null);
let patched = false;
const origDlopen = process.dlopen;
process.dlopen = function (module, filename, ...rest) {
  const r = origDlopen.call(this, module, filename, ...rest);
  const exp = module.exports;
  if (exp && exp.NativeDocument && !exp.NativeDocument.__counted) {
    exp.NativeDocument.__counted = true;
    patched = true;
    const proto = exp.NativeDocument.prototype;
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === "constructor") continue;
      const d = Object.getOwnPropertyDescriptor(proto, name);
      if (typeof d.value !== "function") continue;
      const fn = d.value;
      counts[name] = 0;
      proto[name] = function (...args) {
        counts[name]++;
        return fn.apply(this, args);
      };
    }
  }
  return r;
};
let written = false;
function write() {
  if (!patched || written) return;
  written = true;
  const out = {};
  for (const k in counts) if (counts[k]) out[k] = counts[k];
  fs.writeFileSync(path.join(dir, `c-${process.pid}.json`), JSON.stringify(out));
}
process.on("exit", write);
process.on("SIGTERM", () => { write(); process.exit(0); });
