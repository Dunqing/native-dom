// usage: node compare.mjs chromium.json base.json head.json
// Per seed: first step where head differs from Chromium, and whether base differs there too.
import fs from "node:fs";
const [c, b, h] = process.argv.slice(2).map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
let seeds = 0, headOnly = 0, both = 0, baseOnly = 0, same = 0;
const firstDiff = (x, y) => {
  for (let i = 0; i < x.snaps.length; i++) {
    if (JSON.stringify(x.snaps[i]) !== JSON.stringify(y.snaps[i])) return i;
  }
  return -1;
};
for (const seed of Object.keys(c)) {
  if (seed === "version") continue;
  seeds++;
  if (h[seed].error || b[seed].error) { console.log(seed, "error", h[seed].error || b[seed].error); continue; }
  const dh = firstDiff(c[seed], h[seed]);
  const db = firstDiff(c[seed], b[seed]);
  const dbh = firstDiff(b[seed], h[seed]);
  if (dh < 0 && db < 0) { same++; continue; }
  if (dbh < 0) { both++; continue; }
  if (dh >= 0 && (db < 0 || dh < db)) {
    headOnly++;
    const i = dh;
    const diff = c[seed].snaps[i].map((l, k) => [l, h[seed].snaps[i][k]]).filter(([x, y]) => x !== y);
    console.log(`seed ${seed} step ${i} (${c[seed].log.slice(Math.max(0, i - 2), i + 1).join(" | ")}): head differs, base ${db < 0 ? "matches" : "differs at " + db}`);
    for (const [x, y] of diff.slice(0, 4)) console.log(`  chromium: ${x}\n  head:     ${y}`);
  } else baseOnly++;
}
console.log(`chromium ${c.version}: ${seeds} seeds; all match ${same}; base and head identical but differ from Chromium ${both}; head-only difference ${headOnly}; base-only ${baseOnly}`);
