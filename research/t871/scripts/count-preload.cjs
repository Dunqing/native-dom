// RESEARCH t871: counts styloComputedValue calls/time and reads the native counters.
const fs = require("fs");
const path = require("path");
const { threadId } = require("worker_threads");
const out = process.env.T871_OUT;
const bindingPath = process.env.T871_BINDING;
let NativeDocument;
try {
  NativeDocument = require(bindingPath).NativeDocument;
} catch (e) {
  return;
}
const P = NativeDocument.prototype;
const counts = { calls: 0, ns: 0, multi: 0, multiNs: 0, props: {}, slow: 0, slowNs: 0 };
let last = null;
let n = 0;
function dump() {
  let stats = null;
  try {
    stats = last && last.styloStats();
  } catch {}
  if (stats && stats.length) counts.native = stats;
  fs.writeFileSync(path.join(out, `c-${process.pid}-${threadId}.json`), JSON.stringify(counts));
}
for (const [name, key, nsKey] of [
  ["styloComputedValue", "calls", "ns"],
  ["styloComputedValues", "multi", "multiNs"]
]) {
  const orig = P[name];
  P[name] = function (...args) {
    const t = process.hrtime.bigint();
    const r = orig.apply(this, args);
    const d = Number(process.hrtime.bigint() - t);
    counts[nsKey] += d;
    if (d > 100000) {
      counts.slow++;
      counts.slowNs += d;
    }
    counts[key]++;
    if (key === "calls") counts.props[args[1]] = (counts.props[args[1]] || 0) + 1;
    last = this;
    if (++n % 50 === 0) dump();
    return r;
  };
}
process.on("exit", dump);
setInterval(dump, 1000).unref();
