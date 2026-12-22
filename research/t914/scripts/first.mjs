import fs from "node:fs";
const [c, h] = process.argv.slice(2, 4).map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
const n = Number(process.argv[4] || 5);
const agg = new Map();
let shown = 0;
for (const seed of Object.keys(c)) {
  if (seed === "version") continue;
  const x = c[seed], y = h[seed];
  const i = x.snaps.findIndex((s, k) => JSON.stringify(s) !== JSON.stringify(y.snaps[k]));
  if (i < 0) continue;
  const diffs = x.snaps[i].map((l, k) => [l, y.snaps[i][k]]).filter(([a, b]) => a !== b);
  for (const [a, b] of diffs) {
    const A = new Set(a.split(" ")[1]?.split(",")), B = new Set((b || "").split(" ")[1]?.split(","));
    const key = [...A].filter((r) => !B.has(r)).map((r) => "-" + r).concat([...B].filter((r) => !A.has(r)).map((r) => "+" + r)).join(" ");
    agg.set(key, (agg.get(key) || 0) + 1);
  }
  if (shown++ < n) {
    console.log(`seed ${seed} step ${i}: ${x.log.slice(Math.max(0, i - 1), i + 1).join(" | ")}`);
    for (const [a, b] of diffs.slice(0, 3)) console.log(`  C: ${a}\n  N: ${b}`);
  }
}
console.log([...agg].sort((a, b) => b[1] - a[1]).slice(0, 15));
