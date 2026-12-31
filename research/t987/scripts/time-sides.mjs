// t986, extended in t987: times sides of one browser-mode suite, one run at a time, rotating the order each round.
//
//   node time-sides.mjs --suite=preact --rounds=5 --warmup=1 --out=<dir> [--sides=nd-off,nd-on,...]
//                       [--files=<file,...>] [--trace]
//
// Sides: nd-off, nd-on (native-dom, bundling off/on), cr-off, cr-on (Chromium), and an A/A copy of
// any side with an "-aa" suffix (same command, its own result). Each run records wall time, CPU
// (user + sys of every waited-for descendant, from bash's `times`), peak PSS of the process tree
// (sampled every 100 ms from /proc/<pid>/smaps_rollup), the pass/fail set from Vitest's JSON
// reporter and, with NATIVE_DOM_VITEST_PROFILE-free stderr, the T986 phase lines if present.
// t987: a "-872" side runs the suite's second checkout (suite.alt: Vitest 872d4b5 from
// pkg.pr.new); suite.env is set on every side (prototypes B and E, inert unbundled); with --trace,
// each result counts the fetches that reached the server (probe lines from the PR build).
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, ...v] = a.replace(/^--/, "").split("=");
    return [k, v.length ? v.join("=") : "1"];
  })
);
const root = process.env.NATIVE_DOM_REALWORLD_ROOT ?? "/tmp/native-dom-realworld";
const install = join(root, ".native-dom-install");
const suites = {
  preact: {
    cwd: join(root, "preact"),
    native: ["--config", "vitest.t986.native.mjs"],
    chromium: ["--config", "vitest.t986.chromium.mjs", "--project", "1 (chromium)"],
    browserPackage: join(install, "suites/browser-preact/node_modules/@native-dom/vitest/dist/browser/index.js"),
    cache: "preact",
    alt: {
      cwd: join(root, "preact-872"),
      browserPackage: join(install, "suites/browser-preact-872/node_modules/@native-dom/vitest/dist/browser/index.js")
    }
  },
  bootstrap: {
    cwd: join(root, "bootstrap"),
    native: ["--config", "js/tests/vitest.t986.native.mts", "--exclude", "js/tests/unit/collapse.spec.js"],
    chromium: ["--config", "js/tests/vitest.t986.chromium.mts", "--exclude", "js/tests/unit/collapse.spec.js"],
    browserPackage: join(install, "suites/browser-bootstrap/node_modules/@native-dom/vitest/dist/browser/index.js"),
    cache: "bootstrap",
    env: JSON.parse(process.env.T987_SUITE_ENV ?? "{}")
  },
  umbraco: {
    cwd: join(root, "umbraco-ui"),
    native: ["--config", "vitest.t986.native.ts"],
    chromium: ["--config", "vitest.t986.chromium.ts", "--browser=chromium"],
    browserPackage: join(install, "suites/browser-umbraco-ui/node_modules/@native-dom/vitest/dist/browser/index.js"),
    cache: "umbraco-ui",
    // prototypes B and E: menu-item.test.ts imports a .css file
    env: JSON.parse(process.env.T987_SUITE_ENV ?? '{"T987_CLIENT_STUB":"1","T987_HOT_STUB":"1"}')
  },
  vuetify: {
    cwd: join(root, "vuetify/packages/vuetify"),
    vitest: join(root, "vuetify/node_modules/vitest/vitest.mjs"),
    native: ["--config", "vitest.t986.native.ts"],
    chromium: ["--config", "vitest.t986.chromium.ts", "--project", "browser"],
    browserPackage: join(install, "suites/browser-vuetify/node_modules/@native-dom/vitest/dist/browser/index.js"),
    cache: "vuetify"
  }
};
const suite = suites[args.suite];
if (!suite) throw new Error(`--suite=${Object.keys(suites).join("|")}`);
const sides = (args.sides ?? "nd-off,nd-on,cr-off,cr-on,nd-off-aa").split(",");
const rounds = Number(args.rounds ?? 5);
const warmup = Number(args.warmup ?? 1);
const out = args.out ?? `/home/user/scratch/t987/${args.suite}`;
mkdirSync(out, { recursive: true });
const extra = (args.files ? args.files.split(",") : []).concat(
  args.skip ? ["--testNamePattern", `^(?!${args.skip}).*$`] : []
);
function command(side) {
  const base = side.replace(/-aa$/, "").replace(/-stock$/, "").replace(/-dd$/, "").replace(/-na$/, "").replace(/-872$/, "");
  const native = base.startsWith("nd");
  const bundle = base.endsWith("-on");
  const checkout = side.includes("-872") ? { ...suite, ...suite.alt } : suite;
  const vitest = checkout.vitest ?? join(checkout.cwd, "node_modules/vitest/vitest.mjs");
  const env = { ...process.env, ...(suite.env ?? {}), T986_BUNDLE: bundle ? "1" : "0", T986_BUILD_TIME: "1" };
  if (args.trace) env.T986_TRACE = "1";
  if (native) {
    env.ND_BROWSER_PACKAGE = checkout.browserPackage;
    // the harness's per-install module cache; bundled runs don't use it
    env.ND_FS_CACHE = join(install, "fs-cache", `t986-${suite.cache}`);
  } else {
    env.PLAYWRIGHT_BROWSERS_PATH = process.env.T986_PW ?? "/home/user/pw";
  }
  return {
    env,
    cwd: checkout.cwd,
    argv: [vitest, "run", ...(native ? suite.native : suite.chromium), ...extra]
  };
}

function descendants(pid) {
  const children = new Map();
  for (const entry of readdirSync("/proc")) {
    if (!/^\d+$/.test(entry)) continue;
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, "utf8");
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
      if (!children.has(ppid)) children.set(ppid, []);
      children.get(ppid).push(Number(entry));
    } catch {}
  }
  const all = [];
  const stack = [pid];
  while (stack.length) {
    const p = stack.pop();
    all.push(p);
    stack.push(...(children.get(p) ?? []));
  }
  return all;
}

function treePss(pid) {
  let kb = 0;
  for (const p of descendants(pid)) {
    try {
      const m = /Pss:\s+(\d+)/.exec(readFileSync(`/proc/${p}/smaps_rollup`, "utf8"));
      if (m) kb += Number(m[1]);
    } catch {}
  }
  return kb;
}

function run(side, label) {
  const { env, argv, cwd } = command(side);
  if (side.includes("-stock")) env.T986_NO_CHUNK_CACHE = "1";
  // native-dom prototype: dedupe a bundle's relative chunk fetches in the worker
  if (side.includes("-dd")) env.T986_DEDUPE = "1";
  // t987: prototype G (fetch-ahead keys relative chunk ids by file) and a diagnostic without fetch-ahead
  if (side.includes("-dd")) env.T987_DEDUPE = "1";
  if (side.includes("-na")) env.T987_NO_AHEAD = "1";
  const json = join(out, `${label}.json`);
  const log = join(out, `${label}.log`);
  env.T986_PHASES_OUT = join(out, `${label}.phases.json`);
  const script = `"$@" --reporter=default --reporter=${join(import.meta.dirname, "phase-reporter.mjs")} --reporter=json --outputFile.json=${json} > ${log} 2>&1; rc=$?; times > ${log}.times; exit $rc`;
  return new Promise((resolve) => {
    const start = performance.now();
    const child = spawn("bash", ["-c", script, "bash", process.execPath, ...argv], {
      cwd,
      env,
      stdio: "ignore"
    });
    let peak = 0;
    const timer = setInterval(() => {
      peak = Math.max(peak, treePss(child.pid));
    }, 100);
    child.on("exit", (code) => {
      clearInterval(timer);
      const wallMs = performance.now() - start;
      const times = readFileSync(`${log}.times`, "utf8").trim().split("\n")[1] ?? "";
      const secs = [...times.matchAll(/(\d+)m([\d.]+)s/g)].map((m) => Number(m[1]) * 60 + Number(m[2]));
      const cpuS = secs.reduce((a, b) => a + b, 0);
      let passed = [];
      let failed = [];
      let duration;
      if (existsSync(json)) {
        const report = JSON.parse(readFileSync(json, "utf8"));
        for (const file of report.testResults) {
          for (const t of file.assertionResults) {
            const name = `${file.name.replace(cwd + "/", "")} > ${t.fullName}`;
            if (t.status === "passed") passed.push(name);
            else if (t.status === "failed") failed.push(name);
          }
        }
      }
      const phasesFile = join(out, `${label}.phases.json`);
      let phases;
      if (existsSync(phasesFile)) {
        const files = JSON.parse(readFileSync(phasesFile, "utf8"));
        const sum = (k) => files.reduce((a, f) => a + f[k], 0) / files.length;
        phases = {
          files: files.length,
          envMs: +sum("environmentLoad").toFixed(1),
          fetchWaitMs: +(sum("setupFetch") + sum("collectFetch")).toFixed(1),
          evalMs: +(sum("setup") - sum("setupFetch") + sum("collect") - sum("collectFetch")).toFixed(1),
          testsMs: +sum("tests").toFixed(1)
        };
      }
      const logText = readFileSync(log, "utf8");
      const d = /Duration\s+([\d.]+)(m?s)/.exec(logText);
      if (d) duration = Number(d[1]) * (d[2] === "s" ? 1000 : 1);
      const builds = [...logText.matchAll(/T986 initial bundle env=(\S+) ms=(\d+) files=(\S+)/g)].map((m) => ({
        env: m[1],
        ms: Number(m[2]),
        files: m[3]
      }));
      // t987: fetches that reached the server (--trace): bundled ones, the rolldown runtime's,
      // those the PR's chunk cache can't key ("uncached") and chunks Vite transformed (misses)
      const fetchLines = [...logText.matchAll(/^T986 fetch env=\S+ bundled=(\S+) url=(\S+)/gm)];
      const fetches = args.trace
        ? {
            total: fetchLines.length,
            bundled: fetchLines.filter((m) => m[1] === "true").length,
            runtime: fetchLines.filter((m) => m[1] === "true" && /rolldown-runtime/.test(m[2])).length,
            uncached: (logText.match(/^T986 uncached /gm) ?? []).length,
            transformed: (logText.match(/^T986 bundled /gm) ?? []).length
          }
        : undefined;
      const result = {
        side,
        label,
        code,
        wallMs: Math.round(wallMs),
        cpuS: Number(cpuS.toFixed(2)),
        peakPssMB: Math.round(peak / 1024),
        passed: passed.length,
        failed: failed.length,
        vitestDurationMs: duration,
        perFile: phases,
        bundleBuild: builds,
        fetches
      };
      writeFileSync(join(out, `${label}.sets.json`), JSON.stringify({ passed, failed }));
      console.log(JSON.stringify(result));
      resolve(result);
    });
  });
}

const results = [];
for (let r = 0; r < warmup + rounds; r++) {
  const order = sides.map((_, i) => sides[(i + r) % sides.length]);
  for (const side of order) {
    const label = `${r < warmup ? "warmup" : "round"}${r < warmup ? r + 1 : r - warmup + 1}-${side}`;
    const result = await run(side, label);
    result.warmup = r < warmup;
    results.push(result);
    writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 1));
  }
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const summary = {};
for (const side of sides) {
  const rs = results.filter((r) => r.side === side && !r.warmup);
  summary[side] = {
    n: rs.length,
    wallMedianMs: median(rs.map((r) => r.wallMs)),
    wallRangeMs: [Math.min(...rs.map((r) => r.wallMs)), Math.max(...rs.map((r) => r.wallMs))],
    cpuMedianS: median(rs.map((r) => r.cpuS)),
    peakPssMedianMB: median(rs.map((r) => r.peakPssMB)),
    passed: [...new Set(rs.map((r) => r.passed))],
    failed: [...new Set(rs.map((r) => r.failed))]
  };
}
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
