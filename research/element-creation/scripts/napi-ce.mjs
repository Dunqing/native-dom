const { Window } = await import("@native-dom/runtime");
const window = new Window({ url: "http://localhost/" });
const document = window.document;
const native = document._native;
const n = 200000;
for (let r = 0; r < 5; r++) {
  let t = performance.now();
  for (let i = 0; i < n; i++) native.createElement("div");
  const a = ((performance.now() - t) * 1000) / n;
  let keep = [];
  t = performance.now();
  for (let i = 0; i < n; i++) { keep.push(document.createElement("div")); if (keep.length > 1000) keep = []; }
  const b = ((performance.now() - t) * 1000) / n;
  if (r >= 3) console.log(`napi createElement ${a.toFixed(3)} us, document.createElement ${b.toFixed(3)} us`);
}
process.exit(0);
