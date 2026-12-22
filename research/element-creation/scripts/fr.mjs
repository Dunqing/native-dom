const n = 200000;
const mode = process.argv[2];
const fr = new FinalizationRegistry(() => {});
class N { constructor(i) { this.id = i; this.a = null; this.b = null; } }
let keep = [], refs = [];
for (let r = 0; r < 6; r++) {
  const t = performance.now();
  for (let i = 0; i < n; i++) {
    const o = new N(i);
    if (mode !== "none") refs.push(new WeakRef(o));
    if (mode === "token") fr.register(o, i, o);
    if (mode === "notoken") fr.register(o, i);
    keep.push(o); if (keep.length > 1000) { keep = []; } if (refs.length > 4096) refs = [];
  }
  if (r >= 4) console.log(mode, (((performance.now() - t) * 1000) / n).toFixed(3), "us");
}
