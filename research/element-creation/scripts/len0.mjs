const mode = process.argv[2]; const n = 2e6;
const pool = [];
function get() { return pool.pop() ?? { names: [], values: [], count: 0 }; }
function rel(o) {
  if (mode === "len0") { o.names.length = 0; o.values.length = 0; }
  else if (mode === "fresh") { o.names = []; o.values = []; }
  if (pool.length < 8) pool.push(o);
}
for (let r = 0; r < 5; r++) {
  const t = performance.now();
  for (let i = 0; i < n; i++) { const o = get(); o.names.push("class"); o.values.push("a"); o.names.push("role"); o.values.push("b"); rel(o); }
  if (r >= 3) console.log(mode, (((performance.now() - t) * 1e6) / n).toFixed(1), "ns");
}
