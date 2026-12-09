// Setup budget: the per-file environment cost of a commit against a fixed baseline commit
// (benchmarks/setup-budget.json), so that creep spread over many small commits, which the
// push-by-push screen can't see, still alerts. docs/design/regression-ci.md, "Setup budget".
//
//   pnpm --filter @native-dom/bench screen:budget -- --baseline=<dir>[@binding] --head=<dir>[@binding] [--json=<file>] [--markdown=<file>]
//
// Both sides come from `screen:side`. It runs the screen's import-runtime and env-setup
// probes on both, and the load bench (load.ts) with the baseline twice, as base and as an
// A/A control. It exits 1 when a budget is exceeded:
//
// - load: the head's median per-file load, in browser or Node mode, is more than
//   `loadPercent` over the baseline's, and further over it than the A/A control is from it;
// - allocation: a bytes counter of those probes is more than `allocationPercent` over the
//   baseline's.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { projectRoot as workspaceRoot } from "../realworld-native-dom.js";
import { splitOption } from "../cli.js";
import { parseSides, runLoadBench, type LoadMode, type LoadSide } from "./load.js";

interface Budget {
  baseline: { commit: string; since: string; reason: string };
  thresholds: { loadPercent: number; allocationPercent: number };
}

interface Check {
  name: string;
  kind: "load" | "allocation";
  baseline: number;
  head: number;
  deltaPercent: number;
  /** The A/A control's delta from the baseline, for load checks. */
  controlPercent?: number;
  limitPercent: number;
  over: boolean;
}

/** Bytes counters of the setup probes; time rows vary too much between processes. */
const allocationCounters = [
  "import-runtime/jsAllocatedBytes",
  "import-runtime/retainedBytes",
  "env-setup/firstJsBytes",
  "env-setup/jsBytesPerFile",
  "env-setup/retainedBytesPerFile"
];
const modes: LoadMode[] = ["browser", "node"];

const here = dirname(fileURLToPath(import.meta.url));
const options = parseArguments(process.argv.slice(2));
const budget = JSON.parse(
  readFileSync(join(workspaceRoot, "benchmarks/setup-budget.json"), "utf8")
) as Budget;
const { loadPercent, allocationPercent } = budget.thresholds;

const baselineCommit = git(options.baseline.root, "rev-parse", "HEAD");
if (baselineCommit !== budget.baseline.commit) {
  throw new Error(
    `screen:budget: the baseline side is ${baselineCommit}, but setup-budget.json names ${budget.baseline.commit}`
  );
}
const headCommit = git(options.head.root, "rev-parse", "HEAD");

const checks: Check[] = [];

// The screen's counters, in fresh processes with the sides rotated.
const screenJson = join(mkdtempSync(join(tmpdir(), "screen-budget-")), "screen.json");
const sidesArg = [options.baseline, options.head]
  .map(
    (side, i) => `${i ? "head" : "baseline"}=${side.root}${side.binding ? `@${side.binding}` : ""}`
  )
  .join(",");
const screen = spawnSync(
  process.execPath,
  [
    "--import",
    "tsx",
    join(here, "run.ts"),
    `--sides=${sidesArg}`,
    "--probes=import-runtime,env-setup",
    `--runs=${options.runs}`,
    `--json=${screenJson}`
  ],
  { cwd: join(here, "../.."), stdio: ["ignore", "inherit", "inherit"] }
);
if (screen.status !== 0) throw new Error(`screen:budget: the screen exited ${screen.status}`);
const screenReport = JSON.parse(readFileSync(screenJson, "utf8")) as {
  rows: { probe: string; counter: string; medians: Record<string, number> }[];
};
for (const name of allocationCounters) {
  const row = screenReport.rows.find((r) => `${r.probe}/${r.counter}` === name);
  if (!row) throw new Error(`screen:budget: the screen reported no ${name}`);
  const baseline = row.medians.baseline!;
  const head = row.medians.head!;
  const deltaPercent = (head / baseline - 1) * 100;
  checks.push({
    name,
    kind: "allocation",
    baseline,
    head,
    deltaPercent,
    limitPercent: allocationPercent,
    over: deltaPercent > allocationPercent
  });
}

// The load bench: baseline, head and the baseline again (A/A control), interleaved.
const control: LoadSide = { ...options.baseline, label: "control" };
const load = await runLoadBench(
  [{ ...options.baseline, label: "baseline" }, { ...options.head, label: "head" }, control],
  options.rounds,
  modes
);
for (const mode of modes) {
  const baseline = load[mode].baseline!.totalMs;
  const head = load[mode].head!.totalMs;
  const deltaPercent = (head / baseline - 1) * 100;
  const controlPercent = (load[mode].control!.totalMs / baseline - 1) * 100;
  checks.push({
    name: `load/${mode}`,
    kind: "load",
    baseline,
    head,
    deltaPercent,
    controlPercent,
    limitPercent: loadPercent,
    over: deltaPercent > loadPercent && deltaPercent > Math.abs(controlPercent)
  });
}

const over = checks.filter((check) => check.over);
const report = markdown();
console.log(report);
if (options.markdown) writeFileSync(options.markdown, report);
if (options.json) {
  writeFileSync(
    options.json,
    JSON.stringify(
      { budget, head: headCommit, node: process.version, checks, load, over: over.length },
      null,
      2
    ) + "\n"
  );
}
if (over.length > 0) process.exitCode = 1;

function markdown(): string {
  const format = (check: Check, value: number) =>
    check.kind === "load" ? `${value.toFixed(1)} ms` : `${(value / 1024).toFixed(1)} KiB`;
  const sign = (value: number) => `${value >= 0 ? "+" : ""}${value.toFixed(1)}%`;
  const lines = [
    `### Setup budget: ${headCommit.slice(0, 10)} against ${budget.baseline.commit.slice(0, 10)}`,
    "",
    over.length > 0
      ? `**Over budget: ${over.map((check) => check.name).join(", ")}.** Find the commits with \`screen\` between the baseline and the head, then fix them, or move the baseline in benchmarks/setup-budget.json with a reason (docs/design/regression-ci.md, "Setup budget").`
      : "Within budget.",
    "",
    `Baseline since ${budget.baseline.since}: ${budget.baseline.reason}`,
    "",
    "| check | baseline | head | delta | A/A | limit | over |",
    "| --- | ---: | ---: | ---: | ---: | ---: | --- |"
  ];
  for (const check of checks) {
    lines.push(
      `| ${check.name} | ${format(check, check.baseline)} | ${format(check, check.head)} | ${sign(check.deltaPercent)} | ${check.controlPercent === undefined ? "" : sign(check.controlPercent)} | +${check.limitPercent}% | ${check.over ? "yes" : ""} |`
    );
  }
  return lines.join("\n") + "\n";
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function parseArguments(args: string[]) {
  const cwd = process.env.INIT_CWD ?? process.cwd();
  let baseline: LoadSide | undefined;
  let head: LoadSide | undefined;
  let rounds = 100;
  let runs = 3;
  let json: string | undefined;
  let markdownFile: string | undefined;
  for (const arg of args) {
    if (arg === "--") continue;
    const [key, value] = splitOption(arg);
    if (key === "--baseline") baseline = parseSides(value, cwd)[0];
    else if (key === "--head") head = parseSides(value, cwd)[0];
    else if (key === "--rounds") rounds = Number(value);
    else if (key === "--runs") runs = Number(value);
    else if (key === "--json") json = resolve(cwd, value);
    else if (key === "--markdown") markdownFile = resolve(cwd, value);
    else throw new Error(`screen:budget: unknown option ${arg}`);
  }
  if (!baseline || !head) throw new Error("screen:budget needs --baseline=<dir> and --head=<dir>");
  return { baseline, head, rounds, runs, json, markdown: markdownFile };
}
