// Per-file load bench: what a Vitest worker pays to load the native-dom environment
// (import @native-dom/vitest, then environment.setup()) with the runtime's code cache warm.
// Perf-board tasks t516 and t533 measured per-file environment cost this way; the nightly
// setup budget (CONTRIBUTING.md, "Setup budget") runs it.
//
//   pnpm --filter @native-dom/bench bench:load -- --sides=base=/path/a,head=/path/b [--rounds=40] [--modes=browser,node] [--json=<file>]
//
// Sides are built checkouts (packages/vitest/dist and a binding), as `screen:side` makes
// them; `label=<dir>@<binding.node>` overrides the binding. Each sample is a fresh worker
// thread with the execArgv Vitest 5's threads pool gives its workers: the runtime's code
// cache key includes process.execArgv, so a bare worker would miss the cache Vitest runs
// write and time a cold compile. One warm-up per side writes the cache; after it, sides are
// interleaved in a rotating order every round, and medians are reported.
//
// Before t0 the worker imports Vitest's worker-side modules (`vitest/worker`), as a threads
// worker has them loaded when it imports the environment. Each worker takes one major GC
// early on, and the heap size decides which window it lands in. In a bare worker it moved
// into setup() once the runtime grew about 100 KB (12afe3e), and setup read 3-4 ms slower
// with no new work (t810). With Vitest loaded, every side takes it during the import, as
// in a real worker: on Node 24, 50c5d3e vs 629917d, browser setup 6.3 vs 9.4 ms without
// this import and 6.5 vs 6.5 ms with it (3 runs of 30 rounds each).
import { createRequire } from "node:module";
import { existsSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { shortCommit, splitOption } from "../cli.js";

export interface LoadSide {
  label: string;
  root: string;
  binding?: string;
}

export type LoadMode = "browser" | "node";

export interface LoadSummary {
  /** Medians over rounds, in ms. */
  importMs: number;
  setupMs: number;
  totalMs: number;
  totalP25Ms: number;
  totalP75Ms: number;
  samples: number;
}

/** The options each mode passes to environment.setup(): a browser-mode project's, or none. */
const setupOptions: Record<LoadMode, unknown> = {
  browser: {
    nativeDom: { browser: "chromium", layout: true },
    "@native-dom/vitest/browser": { integerTimerIds: true, images: true }
  },
  node: {}
};

const workerBody = `
const { workerData, parentPort } = require("node:worker_threads");
(async () => {
  await import(workerData.vitestWorker);
  const t0 = performance.now();
  const { environment } = await import(workerData.entry);
  const t1 = performance.now();
  await environment.setup(globalThis, workerData.options);
  const t2 = performance.now();
  // Set only when the cache was missing or stale (the warm-up): write it as a test file's
  // teardown would, so it also holds what setup compiled.
  globalThis[Symbol.for("native-dom.codeCache.windowClosed")]?.();
  parentPort.postMessage([t1 - t0, t2 - t1]);
})().catch((error) => { throw error; });
`;

if (import.meta.url === `file://${process.argv[1]}`) {
  const options = parseArguments(process.argv.slice(2));
  const result = await runLoadBench(options.sides, options.rounds, options.modes);
  for (const mode of options.modes) {
    console.log(`== ${mode} (${options.rounds} rounds)`);
    for (const side of options.sides) {
      const s = result[mode][side.label]!;
      console.log(
        `${side.label}\timport ${s.importMs.toFixed(1)}\tsetup ${s.setupMs.toFixed(1)}\ttotal ${s.totalMs.toFixed(1)} ms (p25 ${s.totalP25Ms.toFixed(1)}, p75 ${s.totalP75Ms.toFixed(1)})`
      );
    }
  }
  if (options.json) {
    writeFileSync(
      options.json,
      JSON.stringify(
        {
          sides: options.sides.map((side) => ({ ...side, commit: shortCommit(side.root) })),
          rounds: options.rounds,
          node: process.version,
          modes: result
        },
        null,
        2
      ) + "\n"
    );
  }
}

export async function runLoadBench(
  sides: LoadSide[],
  rounds: number,
  modes: LoadMode[]
): Promise<Record<LoadMode, Record<string, LoadSummary>>> {
  const execArgv = vitestWorkerExecArgv();
  const vitestWorker = pathToFileURL(createRequire(import.meta.url).resolve("vitest/worker")).href;
  const one = (side: LoadSide, mode: LoadMode) =>
    new Promise<[number, number]>((ok, fail) => {
      const env = { ...process.env };
      if (side.binding) env.NAPI_RS_NATIVE_LIBRARY_PATH = side.binding;
      const worker = new Worker(workerBody, {
        eval: true,
        execArgv,
        env,
        workerData: { entry: vitestEntry(side.root), options: setupOptions[mode], vitestWorker }
      });
      worker.once("message", (message: [number, number]) => {
        ok(message);
        void worker.terminate();
      });
      worker.once("error", fail);
    });

  const result = {} as Record<LoadMode, Record<string, LoadSummary>>;
  for (const mode of modes) {
    // Two warm-ups per side: the first writes the code cache, the second reads it.
    for (const side of sides) {
      await one(side, mode);
      await one(side, mode);
    }
    const samples = sides.map(() => [] as [number, number][]);
    for (let round = 0; round < rounds; round++) {
      for (let i = 0; i < sides.length; i++) {
        const k = (round + i) % sides.length;
        samples[k]!.push(await one(sides[k]!, mode));
      }
    }
    result[mode] = Object.fromEntries(
      sides.map((side, i) => {
        const list = samples[i]!;
        const totals = list.map(([a, b]) => a + b);
        return [
          side.label,
          {
            importMs: median(list.map(([a]) => a)),
            setupMs: median(list.map(([, b]) => b)),
            totalMs: median(totals),
            totalP25Ms: quantile(totals, 0.25),
            totalP75Ms: quantile(totals, 0.75),
            samples: list.length
          }
        ];
      })
    );
  }
  return result;
}

function vitestEntry(root: string): string {
  const entry = join(root, "packages/vitest/dist/index.js");
  if (!existsSync(entry)) throw new Error(`bench:load: ${entry} is missing; build the side first`);
  return entry;
}

/** The execArgv of a Vitest 5 threads worker, plus the conditions Vite's SSR resolution adds. */
function vitestWorkerExecArgv(): string[] {
  const require = createRequire(import.meta.url);
  const vitestRoot = dirname(require.resolve("vitest/package.json"));
  return [
    "--experimental-import-meta-resolve",
    "--require",
    join(vitestRoot, "suppress-warnings.cjs"),
    "--conditions",
    "node",
    "--conditions",
    "development"
  ];
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function quantile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(p * (sorted.length - 1))]!;
}

/** `label=<dir>[@<binding>]` or `<dir>`, comma-separated, as the screen's --sides. */
export function parseSides(value: string, cwd: string): LoadSide[] {
  return value.split(",").map((item) => {
    const [label, rest] = item.includes("=")
      ? (item.split("=", 2) as [string, string])
      : [basename(item), item];
    const [root, binding] = rest.split("@") as [string, string?];
    return {
      label,
      root: resolve(cwd, root),
      ...(binding ? { binding: resolve(cwd, binding) } : {})
    };
  });
}

function parseArguments(args: string[]) {
  const cwd = process.env.INIT_CWD ?? process.cwd();
  let sides: LoadSide[] | undefined;
  let rounds = 40;
  let modes: LoadMode[] = ["browser", "node"];
  let json: string | undefined;
  for (const arg of args) {
    if (arg === "--") continue;
    const [key, value] = splitOption(arg);
    if (key === "--sides") sides = parseSides(value, cwd);
    else if (key === "--rounds") rounds = Number(value);
    else if (key === "--modes") {
      modes = value.split(",").filter(Boolean) as LoadMode[];
      for (const mode of modes) {
        if (!(mode in setupOptions)) throw new Error(`bench:load: unknown mode ${mode}`);
      }
    } else if (key === "--json") json = resolve(cwd, value);
    else throw new Error(`bench:load: unknown option ${arg}`);
  }
  if (!sides?.length) throw new Error("bench:load needs --sides=label=<dir>,...");
  if (!Number.isInteger(rounds) || rounds < 1)
    throw new Error("bench:load: --rounds takes a count");
  return { sides, rounds, modes, json };
}
