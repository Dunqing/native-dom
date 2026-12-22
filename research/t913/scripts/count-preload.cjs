// RESEARCH t905: dumps the native research counters (process-global) once per process.
const fs = require("fs");
const path = require("path");
const { threadId } = require("worker_threads");
const out = process.env.T913_OUT;
let NativeDocument;
try {
  NativeDocument = require(process.env.T913_BINDING).NativeDocument;
} catch (e) {
  return;
}
const P = NativeDocument.prototype;
const counts = { calls: 0, ns: 0 };
let last = null;
function dump() {
  let stats = null;
  try {
    stats = last && last.styloStats();
  } catch {}
  if (stats && stats.length) counts.native = stats;
  fs.writeFileSync(path.join(out, `c-${process.pid}-${threadId}.json`), JSON.stringify(counts));
}
for (const name of ["styloComputedValue", "styloComputedValues", "styloCheckVisibility"]) {
  const orig = P[name];
  P[name] = function (...args) {
    const t = process.hrtime.bigint();
    const r = orig.apply(this, args);
    counts.ns += Number(process.hrtime.bigint() - t);
    counts.calls++;
    last = this;
    return r;
  };
}
process.on("exit", dump);
setInterval(dump, 1000).unref();
