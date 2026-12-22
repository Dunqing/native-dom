// usage: node jslines.mjs <distFile> <top> <dir>...
// Per runtime function: self ticks split by whether the ticked line calls native
// (_native., binding., stylo., #stylo, NativeDocument), using positionTicks.
// Excludes env setup samples are NOT separated here (positionTicks are aggregate);
// setup-only functions are filtered by name below.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const [dist, top, ...dirs] = process.argv.slice(2);
const src = readFileSync(dist, "utf8").split("\n");
const nat = /_native\b|binding\.|stylo\.|#stylo\b|unwrapNativeDocument|nativeCore|\bnative\.[a-z]/;
const files = (d) =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? files(p) : n.endsWith(".cpuprofile") ? [p] : [];
  });
const res = new Map();
const lineTot = new Map();
let tot = 0;
for (const dir of dirs)
  for (const f of files(dir)) {
    const prof = JSON.parse(readFileSync(f, "utf8"));
    const avg = prof.timeDeltas.reduce((a, b) => a + b, 0) / prof.timeDeltas.length / 1000;
    for (const n of prof.nodes) {
      const c = n.callFrame;
      if (!/runtime[\\/]dist[\\/]index\.script/.test(c.url)) continue;
      const k = `${c.functionName || "(anon)"}:${c.lineNumber + 1}`;
      const r = res.get(k) ?? { js: 0, nat: 0 };
      res.set(k, r);
      for (const t of n.positionTicks ?? []) {
        const ms = t.ticks * avg;
        tot += ms;
        if (nat.test(src[t.line - 1] ?? "")) r.nat += ms;
        else {
          r.js += ms;
          const lk = `${t.line}`;
          lineTot.set(lk, (lineTot.get(lk) ?? 0) + ms);
        }
      }
    }
  }
{
  let j = 0,
    nn = 0;
  for (const r of res.values()) {
    j += r.js;
    nn += r.nat;
  }
  console.log(
    `total self ${tot.toFixed(0)} ms: js lines ${j.toFixed(0)}, native-call lines ${nn.toFixed(0)} (${((100 * nn) / tot).toFixed(1)}%)`
  );
}
console.log("## functions by JS-line time");
for (const [k, r] of [...res].sort((a, b) => b[1].js - a[1].js).slice(0, +top))
  console.log(`${r.js.toFixed(0).padStart(6)} js ${r.nat.toFixed(0).padStart(6)} nat  ${k}`);
console.log("## hottest JS lines");
for (const [l, v] of [...lineTot].sort((a, b) => b[1] - a[1]).slice(0, +top))
  console.log(`${v.toFixed(0).padStart(6)} ms  ${l}: ${(src[l - 1] ?? "").trim().slice(0, 120)}`);
