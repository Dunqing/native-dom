const n = 200000;
const mode = process.argv[2], batch = Number(process.argv[3] ?? 4096);
const fr = new FinalizationRegistry(() => {});
class N { constructor(i) { this.id = i; this.a = null; this.b = null; } }
let keep = [], refs = [];
for (let r = 0; r < 6; r++) {
  let total = 0;
  for (let b = 0; b < n; b += batch) {
    const t = performance.now();
    for (let i = b; i < b + batch; i++) {
      const o = new N(i);
      if (mode !== "none") refs.push(new WeakRef(o));
      if (mode === "token") fr.register(o, i, o);
      if (mode === "notoken") fr.register(o, i);
      keep.push(o); if (keep.length > 1000) { keep = []; } if (refs.length > 4096) refs = [];
    }
    total += performance.now() - t;
    await new Promise((res) => setTimeout(res, 0));
  }
  if (r >= 4) console.log(mode, batch, ((total * 1000) / n).toFixed(3), "us");
}
