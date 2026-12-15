const b = require(process.argv[2]);
const doc = new b.NativeDocument();
doc.parseHtmlDocumentInto?.("<div id=a class=x><span>t</span></div>");
const h = b.researchDocumentHandle(doc);
const body = doc.body();
const el = doc.createElement("div");
doc.setAttribute(el, "id", "abc");
doc.appendChild(body, el);
const N = 2e6;
const cases = {
  noopMethod: () => { let s = 0; for (let i = 0; i < N; i++) s += doc.researchNoopMethod(); return s; },
  noopFree: () => { let s = 0; for (let i = 0; i < N; i++) s += b.researchNoop(h); return s; },
  getAttrMethod: () => { let s = 0; for (let i = 0; i < N; i++) s += doc.getAttribute(el, "id").length; return s; },
  getAttrFree: () => { let s = 0; for (let i = 0; i < N; i++) s += b.researchGetAttribute(h, el, "id").length; return s; },
  containsMethod: () => { let s = 0; for (let i = 0; i < N; i++) s += doc.contains(body, el) ? 1 : 0; return s; },
  containsFree: () => { let s = 0; for (let i = 0; i < N; i++) s += b.researchContains(h, body, el) ? 1 : 0; return s; },
};
const res = {};
for (let round = 0; round < 7; round++) {
  for (const [k, f] of Object.entries(cases)) {
    const t = process.hrtime.bigint(); f(); const ns = Number(process.hrtime.bigint() - t) / N;
    (res[k] ??= []).push(ns);
  }
}
for (const [k, v] of Object.entries(res)) { v.sort((a, b) => a - b); console.log(k.padEnd(16), v[3].toFixed(1), "ns median", v[0].toFixed(1), "min"); }
