// Medians (and min-max) per suite and side over a rounds.sh output folder:
// wall, CPU (user+sys of the harness invocation), peak PSS, pass counts, and
// Vitest's summed phases.
//   node summarize.mjs <dir> [--ref=<label>]   (ratios against --ref, default happy-off)
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
const ref = process.argv.find((a) => a.startsWith("--ref="))?.slice(6) ?? "happy-off";
const runs = new Map();
for (const f of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  const m = f.match(/^(.+)-([a-z0-9-]+)-(\d+)\.json$/);
  const [, suiteLabel] = m;
  const r = JSON.parse(readFileSync(join(dir, f), "utf8")).results[0];
  if (!r) continue;
  const [, user, sys] = readFileSync(join(dir, f.replace(/\.json$/, ".cpu")), "utf8").trim().split(/\s+/).map(Number);
  // suite names contain dashes: split on the known label set instead
  const key = f.replace(/-\d+\.json$/, "");
  if (!runs.has(key)) runs.set(key, []);
  runs.get(key).push({ wall: r.wallMs / 1000, cpu: user + sys, pss: r.peakPssMB, passed: r.tests.passed, total: r.tests.total,
    setup: r.setupMs / 1000, env: r.environmentMs / 1000, imp: r.importMs / 1000, tests: r.testsMs / 1000, exit: r.exitCode });
}
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[(s.length - 1) >> 1] === undefined ? NaN : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const fmt = (xs, d = 2) => `${med(xs).toFixed(d)} (${Math.min(...xs).toFixed(d)}-${Math.max(...xs).toFixed(d)})`;
const suites = [...new Set([...runs.keys()].map((k) => k.replace(/-(pin-m16|pin-m32|pin|realm|m16|m32|best|happy-off|native-off|project|realm-vitest|realm-gcoff|happy)$/, "")))];
for (const suite of suites) {
  console.log(`\n${suite}`);
  console.log("side           n  wall s              CPU s               peak PSS MB      passed      setup  env   import tests  wall/ref");
  const refRuns = runs.get(`${suite}-${ref}`);
  for (const [key, rs] of runs) {
    if (!key.startsWith(suite + "-")) continue;
    const label = key.slice(suite.length + 1);
    if (!/^(pin-m16|pin-m32|pin|realm|m16|m32|best|happy-off|native-off|project|realm-vitest|realm-gcoff|happy)$/.test(label)) continue;
    const ratio = refRuns ? (med(rs.map((r) => r.wall)) / med(refRuns.map((r) => r.wall))).toFixed(2) : "-";
    console.log(`${label.padEnd(13)} ${rs.length}  ${fmt(rs.map((r) => r.wall)).padEnd(18)} ${fmt(rs.map((r) => r.cpu), 1).padEnd(18)} ${fmt(rs.map((r) => r.pss), 0).padEnd(16)} ${[...new Set(rs.map((r) => `${r.passed}/${r.total}`))].join(",").padEnd(11)} ${med(rs.map((r) => r.setup)).toFixed(2)}  ${med(rs.map((r) => r.env)).toFixed(2)}  ${med(rs.map((r) => r.imp)).toFixed(2)}  ${med(rs.map((r) => r.tests)).toFixed(2)}  ${ratio}${rs.some((r) => r.exit) ? "  FAILED RUNS" : ""}`);
  }
}
