// Runs near-parity.ts with one DOM implementation per process (as a real test worker has),
// interleaving processes so no side runs on a warmer machine. Two native process series give
// an A/A control.
// Usage: node research/microbench/drive.mjs [--reps=6] [--rounds=12] [--warmup=6] [--out=dir] [--nogc]
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v = "true"] = a.replace(/^--/, "").split("=");
    return [k, v];
  })
);
const reps = Number(args.reps ?? 6);
const rounds = Number(args.rounds ?? 12);
const warmup = Number(args.warmup ?? 6);
const out = args.out ?? "research/microbench/data";
const extra = args.workloads ? [`--workloads=${args.workloads}`] : [];
// --nogc: no forced full GC before each sample (steady state). Default forces one.
if (args.nogc) extra.push("--nogc");
mkdirSync(out, { recursive: true });

// --ab=<dir>: "native" loads the runtime dist in <dir> (the baseline), "native-aa" loads it
// too (A/A), and "happy-dom" is replaced by "proto", the working tree's packages/runtime/dist.
const ab = args.ab;
const series = ab
  ? [
      { label: "native", impl: "native", env: { RUNTIME_DIR: ab } },
      { label: "native-aa", impl: "native", env: { RUNTIME_DIR: ab } },
      { label: "proto", impl: "native", env: args.proto ? { RUNTIME_DIR: args.proto } : {} }
    ]
  : [
      { label: "native", impl: "native" },
      { label: "native-aa", impl: "native" },
      { label: "happy-dom", impl: "happy-dom" },
      { label: "jsdom", impl: "jsdom" }
    ];
const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"]).toString().trim();
const runs = [];
for (let rep = 0; rep < reps; rep++) {
  const order = series.map((_, k) => series[(k + rep) % series.length]);
  for (const s of order) {
    const file = join(out, `raw-${s.label}-${rep}.json`);
    execFileSync(
      process.execPath,
      [
        "--expose-gc",
        "--import",
        "tsx",
        "research/microbench/near-parity.ts",
        `--impls=${s.impl}`,
        `--rounds=${rounds}`,
        `--warmup=${warmup}`,
        "--raw",
        `--json=${file}`,
        ...extra
      ],
      {
        stdio: ["ignore", "ignore", "inherit"],
        env: { ...process.env, ...s.env, BENCH_COMMIT: commit }
      }
    );
    runs.push({ label: s.label, rep, data: JSON.parse(readFileSync(file, "utf8")) });
    process.stderr.write(`rep ${rep} ${s.label} done\n`);
  }
}

const q = (sorted, p) => {
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};
const med = (v) =>
  q(
    [...v].sort((a, b) => a - b),
    0.5
  );

const first = runs[0].data;
const summary = {
  commit,
  node: first.node,
  platform: first.platform,
  cpu: first.cpu,
  cpus: first.cpus,
  forcedGcBeforeSample: !args.nogc,
  reps,
  roundsPerProcess: rounds,
  warmupPerProcess: warmup,
  workloads: {},
  setup: {}
};
for (const name of Object.keys(first.raw)) {
  const entry = { opsPerSample: first.workloads[name].opsPerSample };
  for (const s of series) {
    const mine = runs.filter((r) => r.label === s.label);
    const all = mine.flatMap((r) => r.data.raw[name][s.impl]);
    const perProcess = mine.map((r) => med(r.data.raw[name][s.impl])).sort((a, b) => a - b);
    entry[s.label] = {
      median: med(all),
      processMedianMin: perProcess[0],
      processMedianMax: perProcess[perProcess.length - 1],
      nsPerOp: (med(all) * 1e6) / entry.opsPerSample,
      n: all.length
    };
  }
  for (const s of series.slice(1).map((x) => x.label)) {
    // Ratio of medians, and its spread across reps (per-rep process medians).
    const ratios = [];
    for (let rep = 0; rep < reps; rep++) {
      const a = runs.find((r) => r.label === s && r.rep === rep);
      const b = runs.find((r) => r.label === "native" && r.rep === rep);
      const impl = series.find((x) => x.label === s).impl;
      ratios.push(med(a.data.raw[name][impl]) / med(b.data.raw[name].native));
    }
    ratios.sort((a, b) => a - b);
    entry[`${s}/native`] = {
      ratioOfMedians: entry[s].median / entry.native.median,
      perRepMin: ratios[0],
      perRepMax: ratios[ratios.length - 1]
    };
  }
  summary.workloads[name] = entry;
}
for (const name of Object.keys(first.setup)) {
  summary.setup[name] = {};
  for (const s of series) {
    const mine = runs.filter((r) => r.label === s.label);
    summary.setup[name][s.label] = med(mine.map((r) => r.data.setup[name][s.impl].median));
  }
}
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2));

const f = (v) => v.toFixed(3);
console.log(
  `commit=${commit} node=${summary.node} ${summary.platform} cpu="${summary.cpu}" x${summary.cpus} reps=${reps} rounds/process=${rounds} warmup=${warmup}`
);
const others = series.slice(1).map((x) => x.label);
console.log(
  `workload | ${series.map((x) => x.label).join(" | ")} | ${others.map((o) => `${o}/native`).join(" | ")}`
);
for (const [name, e] of Object.entries(summary.workloads)) {
  const cell = (l) => `${f(e[l].median)} (${e[l].nsPerOp.toFixed(0)} ns/op)`;
  const r = (l) =>
    `${e[l].ratioOfMedians.toFixed(2)}x [${e[l].perRepMin.toFixed(2)}-${e[l].perRepMax.toFixed(2)}]`;
  console.log(
    `${name} | ${series.map((x) => cell(x.label)).join(" | ")} | ${others.map((o) => r(`${o}/native`)).join(" | ")}`
  );
}
for (const [name, e] of Object.entries(summary.setup)) {
  console.log(`setup ${name}: ${series.map((s) => `${s.label}=${f(e[s.label])}ms`).join(" ")}`);
}
