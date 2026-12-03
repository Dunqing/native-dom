// Measurement screen: counters and short microbenchmarks that take minutes, not hours.
// docs/design/performance.md, "Measurement screen", says when it is enough.
//
//   pnpm --filter @native-dom/bench screen -- --sides=base=/path/a,head=/path/b --runs=3
//
// Each side is a built workspace checkout (packages/*/dist and a binding). Every probe runs
// in a fresh `node --expose-gc` process, rotating sides, `--runs` times per side.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { probes } from "./probes.mjs";

interface Side {
  label: string;
  root: string;
  binding?: string;
}

type Sample = Record<string, number>;

const here = dirname(fileURLToPath(import.meta.url));
const workspaceRoot = resolve(here, "../../../..");

const options = parseArguments(process.argv.slice(2));
const sides = options.sides;
const probeNames = options.probes;
const started = performance.now();

const samples = new Map<string, Map<string, Sample[]>>();
const skipped: string[] = [];
for (const side of sides) {
  const bySide = new Map<string, Sample[]>();
  bySide.set("dist", [distCounters(side.root)]);
  samples.set(side.label, bySide);
}

for (const probe of probeNames) {
  for (let run = 0; run < options.runs; run++) {
    // Rotate the order so neither side always runs first.
    const order = sides.map((_, i) => sides[(i + run) % sides.length]!);
    for (const side of order) {
      const sample = runChild(probe, side);
      if (sample === undefined) continue;
      if ("skipped" in sample) {
        skipped.push(`${side.label} ${probe}: ${String(sample.skipped)}`);
        continue;
      }
      const bySide = samples.get(side.label)!;
      const list = bySide.get(probe) ?? [];
      list.push(sample as Sample);
      bySide.set(probe, list);
    }
  }
}

const rows = summarize();
printTable(rows);
for (const line of skipped) console.log(`skipped: ${line}`);
const seconds = (performance.now() - started) / 1000;
console.log(`screen took ${seconds.toFixed(0)} s`);
if (options.json) {
  writeFileSync(
    options.json,
    JSON.stringify(
      {
        sides: sides.map((side) => ({ ...side, commit: commitOf(side.root) })),
        runs: options.runs,
        node: process.version,
        seconds,
        rows,
        samples: Object.fromEntries(
          [...samples].map(([label, bySide]) => [label, Object.fromEntries(bySide)])
        ),
        skipped
      },
      null,
      2
    ) + "\n"
  );
}

function runChild(probe: string, side: Side): Record<string, unknown> | undefined {
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  if (side.binding) env.NAPI_RS_NATIVE_LIBRARY_PATH = side.binding;
  else delete env.NAPI_RS_NATIVE_LIBRARY_PATH;
  const child = spawnSync(
    process.execPath,
    ["--expose-gc", join(here, "child.mjs"), probe, side.root],
    { cwd: side.root, env, encoding: "utf8", maxBuffer: 1 << 24 }
  );
  const line = child.stdout
    .split("\n")
    .reverse()
    .find((text) => text.startsWith("{"));
  if (child.status !== 0 || !line) {
    skipped.push(
      `${side.label} ${probe}: exit ${child.status} ${(child.stderr || "").trim().split("\n").slice(-3).join(" | ")}`
    );
    return undefined;
  }
  const { probe: _name, ...counters } = JSON.parse(line) as Record<string, unknown>;
  return counters;
}

/**
 * Bytes a test file's worker loads through Vite in browser mode (the static import closure
 * of each `@native-dom/vitest/browser` entry), and the runtime's dist. Exact counts.
 */
function distCounters(root: string): Sample {
  const counters: Sample = {};
  const browserDist = join(root, "packages/vitest/dist/browser");
  if (existsSync(browserDist)) {
    const all = new Set<string>();
    for (const entry of ["commands.js", "setup.js", "context.js", "locators.js"]) {
      const file = join(browserDist, entry);
      if (!existsSync(file)) continue;
      const closure = staticClosure(file);
      for (const path of closure) all.add(path);
      counters[`browser:${entry}`] = sumBytes(closure);
    }
    counters["browser:entries-closure"] = sumBytes(all);
    // Vite reads the map a module names and keeps it, with its sourcesContent, in the
    // transform result and the fs module cache entry the worker reads.
    counters["browser:entries-closure-maps"] = sumBytes(sourceMaps(all));
  }
  const runtimeIndex = join(root, "packages/runtime/dist/index.js");
  if (existsSync(runtimeIndex)) {
    counters["runtime:index-closure"] = sumBytes(staticClosure(runtimeIndex));
    counters["runtime:dist-js"] = sumBytes(
      listFiles(join(root, "packages/runtime/dist")).filter((file) => file.endsWith(".js"))
    );
  }
  return counters;
}

function staticClosure(entry: string): Set<string> {
  const seen = new Set<string>();
  const stack = [entry];
  const pattern =
    /(?:^|[;\n}])\s*(?:import|export)\s*(?:[^'"();]*?\sfrom\s*)?["'](\.{1,2}\/[^"']+)["']/g;
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file) || !existsSync(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(pattern)) {
      stack.push(resolve(dirname(file), match[1]!));
    }
  }
  return seen;
}

/** The source map files the modules in `files` name in their sourceMappingURL comment. */
function sourceMaps(files: Iterable<string>): string[] {
  const maps: string[] = [];
  for (const file of files) {
    const url = /\/\/# sourceMappingURL=([^\s]+)\s*$/.exec(readFileSync(file, "utf8"))?.[1];
    if (url && !url.startsWith("data:")) {
      const map = resolve(dirname(file), url);
      if (existsSync(map)) maps.push(map);
    }
  }
  return maps;
}

function sumBytes(files: Iterable<string>): number {
  let total = 0;
  for (const file of files) total += statSync(file).size;
  return total;
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((name) => join(dir, name))
    .filter((file) => statSync(file).isFile());
}

interface Row {
  probe: string;
  counter: string;
  kind: "count" | "time";
  medians: Record<string, number>;
  /** (max - min) / median over one side's runs, the largest over the sides. */
  spread: number;
  deltaPercent?: number;
  verdict?: "changed" | "within spread";
}

function kindOf(counter: string): "count" | "time" {
  return /Ms|ns|cpu|wall|gc/i.test(counter) ? "time" : "count";
}

function summarize(): Row[] {
  const result: Row[] = [];
  const first = sides[0]!.label;
  const last = sides[sides.length - 1]!.label;
  for (const probe of ["dist", ...probeNames]) {
    const counters = new Set<string>();
    for (const bySide of samples.values()) {
      for (const sample of bySide.get(probe) ?? []) {
        for (const key of Object.keys(sample)) {
          if (typeof sample[key] === "number") counters.add(key);
        }
      }
    }
    for (const counter of counters) {
      const medians: Record<string, number> = {};
      const ranges: Record<string, [number, number]> = {};
      let spread = 0;
      for (const side of sides) {
        const values = (samples.get(side.label)!.get(probe) ?? [])
          .map((sample) => sample[counter])
          .filter((value): value is number => typeof value === "number")
          .sort((a, b) => a - b);
        if (values.length === 0) continue;
        const median = values[values.length >> 1]!;
        medians[side.label] = median;
        ranges[side.label] = [values[0]!, values[values.length - 1]!];
        if (median !== 0) {
          spread = Math.max(spread, (values[values.length - 1]! - values[0]!) / Math.abs(median));
        }
      }
      const row: Row = { probe, counter, kind: kindOf(counter), medians, spread };
      if (sides.length > 1 && first in medians && last in medians) {
        const base = medians[first]!;
        const head = medians[last]!;
        row.deltaPercent =
          base === 0 ? (head === 0 ? 0 : Infinity) : ((head - base) / Math.abs(base)) * 100;
        const [baseMin, baseMax] = ranges[first]!;
        const [headMin, headMax] = ranges[last]!;
        const disjoint = headMin > baseMax || headMax < baseMin;
        // A change counts when the ranges don't overlap and it is larger than twice the
        // larger side's spread (at least 1%, so exact counters don't flag rounding).
        const threshold = Math.max(2 * spread * 100, 1);
        row.verdict =
          disjoint && Math.abs(row.deltaPercent) > threshold ? "changed" : "within spread";
      }
      result.push(row);
    }
  }
  return result;
}

function format(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e6) return (value / 1e6).toFixed(2) + "M";
  if (abs >= 1e4) return (value / 1e3).toFixed(1) + "k";
  if (abs >= 100 || Number.isInteger(value)) return value.toFixed(0);
  return value.toFixed(2);
}

function printTable(rows: Row[]): void {
  const header = ["probe", "counter", "kind", ...sides.map((side) => side.label), "spread"];
  if (sides.length > 1) header.push("delta", "verdict");
  const lines = [header];
  for (const row of rows) {
    const line = [
      row.probe,
      row.counter,
      row.kind,
      ...sides.map((side) =>
        row.medians[side.label] === undefined ? "-" : format(row.medians[side.label]!)
      ),
      (row.spread * 100).toFixed(1) + "%"
    ];
    if (sides.length > 1) {
      line.push(
        row.deltaPercent === undefined
          ? "-"
          : `${row.deltaPercent >= 0 ? "+" : ""}${row.deltaPercent.toFixed(1)}%`,
        row.verdict === "changed" ? "CHANGED" : (row.verdict ?? "-")
      );
    }
    lines.push(line);
  }
  const widths = header.map((_, i) => Math.max(...lines.map((line) => line[i]!.length)));
  for (const line of lines) {
    console.log(line.map((cell, i) => cell.padEnd(widths[i]!)).join("  "));
  }
}

function commitOf(root: string): string | null {
  const result = spawnSync("git", ["rev-parse", "--short", "HEAD"], {
    cwd: root,
    encoding: "utf8"
  });
  return result.status === 0 ? result.stdout.trim() : null;
}

function parseArguments(args: string[]): {
  sides: Side[];
  probes: string[];
  runs: number;
  json?: string;
} {
  let sideList: Side[] = [{ label: basename(workspaceRoot), root: workspaceRoot }];
  let probeList = Object.keys(probes);
  let runs = 3;
  let json: string | undefined;
  for (const arg of args) {
    if (arg === "--") continue;
    const [key, value = ""] = arg.split(/=(.*)/s, 2) as [string, string?];
    if (key === "--sides") {
      // label=path or path; a binding override as label=path@binding.node
      sideList = value.split(",").map((item) => {
        const [label, rest] = item.includes("=")
          ? (item.split("=", 2) as [string, string])
          : [basename(item), item];
        const [root, binding] = rest.split("@") as [string, string?];
        return { label, root: resolve(root), ...(binding ? { binding: resolve(binding) } : {}) };
      });
    } else if (key === "--probes") {
      probeList = value.split(",").filter(Boolean);
      for (const name of probeList) {
        if (!(name in probes)) throw new Error(`screen: unknown probe ${name}`);
      }
    } else if (key === "--runs") {
      runs = Number(value);
    } else if (key === "--json") {
      json = resolve(value);
    } else if (key === "--list") {
      console.log(Object.keys(probes).join("\n"));
      process.exit(0);
    } else {
      throw new Error(`screen: unknown option ${arg}`);
    }
  }
  return { sides: sideList, probes: probeList, runs, json };
}
