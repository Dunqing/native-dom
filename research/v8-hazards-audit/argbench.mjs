// getAttribute/setAttribute per-call cost on a runtime copy (argv[2]), K=1, monomorphic call site.
const rt = process.argv[2], OPS = Number(process.argv[3] ?? 1e6);
const { Window } = await import(`/home/user/research/rt-${rt}/dist/index.js`);
const w = new Window(); const d = w.document;
const els = []; for (let i = 0; i < 256; i++) { const e = d.createElement("div"); e.setAttribute("id", "e" + i); d.body.appendChild(e); els.push(e); }
const ga = w.Element.prototype.getAttribute, sa = w.Element.prototype.setAttribute;
function bench(name, fn) { fn(OPS / 10); fn(OPS / 10); const g0 = gcCount(); const t0 = process.hrtime.bigint(); fn(OPS); return [name, +(Number(process.hrtime.bigint() - t0) / OPS).toFixed(1)]; }
function gcCount() { return 0; }
const res = [
  bench("getAttribute", n => { let s = 0; for (let i = 0; i < n; i++) s += ga.call(els[i & 255], "id").length; return s; }),
  bench("setAttribute", n => { for (let i = 0; i < n; i++) sa.call(els[i & 255], "data-x", "v"); }),
];
console.log(JSON.stringify({ rt, flags: process.execArgv.join(" "), node: process.version, res }));
