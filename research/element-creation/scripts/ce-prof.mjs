const { Window } = await import("@native-dom/runtime");
const window = new Window({ url: "http://localhost/" });
const document = window.document;
const op = process.argv[2] ?? "create";
const n = 200000;
let keep = [];
for (let r = 0; r < 8; r++) {
  const t = performance.now();
  for (let i = 0; i < n; i++) { const e = document.createElement("div"); if (op === "expando") { e.__reactFiber$x = keep; e.__reactProps$x = keep; } if ((i & 1023) === 0) keep = []; keep.push(e); }
  console.log(r, (((performance.now() - t) * 1000) / n).toFixed(3), "us");
}
process.exit(0);
