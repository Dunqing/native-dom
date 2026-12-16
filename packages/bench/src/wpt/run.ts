// Runs selected web-platform-tests folders against native-dom, and optionally
// jsdom and happy-dom, in Node, and writes tests/compat/wpt/report.json.
//
//   pnpm --filter @native-dom/bench wpt [--dom=native-dom,jsdom,happy-dom] [--folders=dom/nodes]
//     [--jobs=4] [--timeout=10000] [--long-timeout=60000] [--report=path] [--no-fetch]
//     [--update-pass-counts] [--allow-pass-drops] [--shard=i/n [--timings=path]]
//     [--plan-shards=n] [--merge=a.raw.json,b.raw.json]
//
// --shard runs the i-th of n shards of the selected files (see shard.ts), and
// --merge combines the shards' raw reports into one run, checks that every
// selected file ran once, and classifies it as a whole run is. CI runs the
// shards as parallel jobs (.github/workflows/wpt.yml).
//
// Each test file runs in its own child process (see worker.ts), so a native
// crash or abort loses only that file. Failures are
// classified by tests/compat/wpt/manifest.json; anything it does not list is
// reported as unexpected. tests/compat/wpt/pass-counts.json records the names
// of the subtests each native-dom file passed and failed; a recorded passing
// subtest that fails, or a recorded subtest that no longer runs, is unexpected
// too, so a classification cannot hide a regression. The run exits non-zero
// when native-dom has unexpected failures.
import { execFileSync, fork } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createRecord,
  diffRecord,
  harnessSubtest,
  isDrop,
  recordedPassCount,
  recordedSubtestCount,
  runNames,
  type RecordDiff,
  type SubtestRecords,
  unnamedSubtest
} from "./subtest-records.js";
import { projectRoot } from "../workspace-root.js";
import { splitOption } from "../cli.js";
import { assignShards, effectiveShardCount, parseShard, type Timings } from "./shard.js";
import type { FileResult, WorkerBudget, WorkerInput } from "./worker.ts";

type Dom = WorkerInput["dom"];

interface ManifestEntry {
  file: string;
  subtest?: string;
  category: Category;
  reason: string;
}

type Category = "needs-layout" | "needs-navigation" | "real-gap" | "harness-limitation";

interface Rule {
  category: Exclude<Category, "real-gap">;
  reason: string;
  /** Matches the failure message. */
  message?: string;
  /** Matches the test file's source. */
  source?: string;
  /**
   * Failure messages a source rule leaves alone: they say an API is missing or
   * behaves wrongly, which no browsing context, layout or input would fix.
   */
  exceptMessage?: string;
}

interface Manifest {
  repository: string;
  commit: string;
  folders: string[];
  rules: Rule[];
  realGaps: Omit<ManifestEntry, "category">[];
}

const compatRoot = join(projectRoot, "tests", "compat", "wpt");
const manifest = JSON.parse(readFileSync(join(compatRoot, "manifest.json"), "utf8")) as Manifest;
const defaultReportPath = join(compatRoot, "report.json");
const passCountsPath = join(compatRoot, "pass-counts.json");
const subtestRecords: SubtestRecords = existsSync(passCountsPath)
  ? (JSON.parse(readFileSync(passCountsPath, "utf8")) as SubtestRecords)
  : {};
// parseArguments reads this, so it comes before the call below.
// setTimeout clamps longer delays to 1 ms; runFile adds 5 s to the timeout.
const maxTimeoutMs = 2 ** 31 - 1 - 5_000;

const options = parseArguments(process.argv.slice(2));
const wptRoot = join(projectRoot, ".cache", "wpt");
// The committed report keeps its raw failures out of the tree; any other
// report gets them next to it, so a focused run keeps the full run's file.
const rawReportPath =
  options.report === defaultReportPath
    ? join(projectRoot, "tmp", "wpt-raw-report.json")
    : options.report.replace(/(\.json)?$/, ".raw.json");
const failureSampleLimit = 3;

interface SummaryFile {
  file: string;
  harness: string;
  subtests: number;
  pass: number;
  expectedPass?: number;
  /** Recorded subtests that stopped passing or running; only in report.json. */
  dropped?: string[];
  /** Names of the passing subtests; only in the raw report. */
  passed?: string[];
  /** How long the file took; only in the raw report, for --timings. */
  durationMs?: number;
  failures?: {
    name: string;
    status: string;
    message?: string;
    classification: string;
    /** A subtest another environment or the record has that this run did not. */
    missing?: boolean;
  }[];
}

const rules = manifest.rules.map((rule) => ({
  ...rule,
  messagePattern: rule.message ? new RegExp(rule.message, "i") : undefined,
  sourcePattern: rule.source ? new RegExp(rule.source, "i") : undefined,
  exceptMessagePattern: rule.exceptMessage ? new RegExp(rule.exceptMessage, "i") : undefined
}));
const sources = new Map<string, string>();
// Each folder is walked, and each of its tests read, once per run.
const folderScans = new Map<string, FolderScan>();

if (options.reclassify) {
  reclassify(options.reclassify);
  process.exit();
}

if (options.fetch) {
  ensureCheckout();
}

const unknownFolders = options.folders.filter((folder) => !manifest.folders.includes(folder));
if (unknownFolders.length > 0) {
  console.error(
    `Unknown WPT folders: ${unknownFolders.join(", ")}. Add them to tests/compat/wpt/manifest.json; it selects ${manifest.folders.join(", ")}.`
  );
  process.exit(1);
}

const selected = manifest.folders
  .filter((folder) => options.folders.length === 0 || options.folders.includes(folder))
  .flatMap((folder) => scanFolder(folder).tests);
const timings: Timings = options.timings ? readTimings(options.timings) : {};

if (options.planShards !== undefined) {
  planShards(options.planShards);
  process.exit();
}

if (options.merge) {
  merge(options.merge);
  process.exit();
}

const files = options.shard
  ? assignShards(selected, options.shard.count, timings)[options.shard.index - 1].files
  : selected;
if (options.shard) {
  console.log(
    `shard ${options.shard.index}/${options.shard.count}: ${files.length} of ${selected.length} files`
  );
}
const skipped = manifest.folders.flatMap((folder) => scanFolder(folder).xhtml);

const report: Record<string, unknown> = {
  wpt: { repository: manifest.repository, commit: manifest.commit },
  generatedAt: new Date().toISOString(),
  skippedFiles: {
    reason: "XHTML tests need an XML parser for the test page",
    count: skipped.length
  },
  environments: {}
};

const runs = new Map<Dom, { results: FileResult[]; durationMs: number }>();
for (const dom of options.doms) {
  const started = performance.now();
  const results = await runPool(dom);
  runs.set(dom, { results, durationMs: performance.now() - started });
}

// A file whose setup throws reports one harness error instead of its
// subtests, and one that times out drops the subtests it did not reach. Count
// the subtests another environment ran in that file, or the record lists, as
// not run, so an early error or timeout cannot shrink the denominator.
const subtestNames = new Map<string, Set<string>>();
for (const { results } of runs.values()) {
  for (const result of results) {
    const names = subtestNames.get(result.file) ?? new Set<string>();
    for (const subtest of result.subtests) names.add(subtest.name);
    const record = subtestRecords[result.file];
    for (const name of record && typeof record === "object"
      ? [...record.pass, ...record.fail]
      : []) {
      if (name !== harnessSubtest) names.add(name);
    }
    subtestNames.set(result.file, names);
  }
}

for (const [dom, { results, durationMs }] of runs) {
  const environment = summarize(dom, results, durationMs);
  (report.environments as Record<string, unknown>)[dom] = environment;
  if (dom === "native-dom") {
    checkPassCounts(environment);
  }
  const totals = environment.totals;
  console.log(
    `${dom}: ${totals.pass}/${totals.subtests} subtests pass (${percent(totals.pass, totals.subtests)}), ` +
      `${totals.unexpected} unexpected failures, ${(durationMs / 1000).toFixed(0)} s`
  );
}

finish(report);

// Writes the reports, records the subtests when asked, and exits non-zero when
// native-dom has unexpected failures.
function finish(full: Record<string, unknown>): void {
  writeReports(full);
  const environment = (full.environments as Record<string, Environment | undefined>)["native-dom"];
  const recorded = options.updatePassCounts && updatePassCounts(environment);
  if (!environment) {
    return;
  }
  // Writing the record accepts its own drops; failures no rule covers remain.
  const unexpected =
    environment.totals.unexpected - (recorded ? environment.totals["pass-record"] : 0);
  if (unexpected > 0 || (options.updatePassCounts && !recorded)) {
    console.log(`native-dom has ${unexpected} unexpected failures.`);
    process.exitCode = 1;
  }
}

interface Environment {
  totals: Record<string, number>;
  folders: Record<string, Record<string, number>>;
  files: SummaryFile[];
}

// The subtests a summarized file ran, as a record: the missing ones it counts
// as not run are left out, so they read as missing against the old record.
function currentRecord(file: SummaryFile) {
  if (file.passed === undefined) {
    throw new Error(
      `${file.file} has no passing subtest names: the raw report predates them, so rerun the tests.`
    );
  }
  return runNames(
    file.passed,
    (file.failures ?? []).filter((failure) => !failure.missing).map((failure) => failure.name),
    file.harness
  );
}

// Compares each native-dom file's subtests with pass-counts.json by name. A
// recorded passing subtest that fails, or a recorded subtest that did not run,
// is unexpected whatever classified its failure, as is a file with no record;
// a subtest that passes now and did not, or a new one, is a note to refresh
// the record with --update-pass-counts.
function checkPassCounts(environment: Environment): void {
  const dropped: string[] = [];
  const raised: string[] = [];
  const unrecorded: string[] = [];
  for (const file of environment.files) {
    delete file.expectedPass;
    delete file.dropped;
    const folder = folderOf(file.file);
    const count = (unexpected: number): void => {
      for (const bucket of [environment.totals, environment.folders[folder]]) {
        bucket.unexpected += unexpected;
        bucket["pass-record"] += unexpected;
      }
    };
    const record = subtestRecords[file.file];
    if (record === undefined) {
      unrecorded.push(file.file);
      count(1);
      continue;
    }
    if (
      typeof record !== "number" &&
      (!Array.isArray(record.pass) || !Array.isArray(record.fail))
    ) {
      throw new Error(
        `${relative(projectRoot, passCountsPath)}: ${file.file} has no subtest names`
      );
    }
    const diff = diffRecord(record, currentRecord(file));
    if (diff.gained.length > 0 || diff.added.length > 0) {
      raised.push(`${file.file}: ${describe(diff, ["gained", "added"])}`);
    }
    if (!isDrop(diff)) {
      continue;
    }
    file.expectedPass = recordedPassCount(record);
    file.dropped = [...diff.lost, ...diff.missing];
    dropped.push(`${file.file}: ${describe(diff, ["lost", "missing"])}`);
    // A dropped subtest whose failure nothing classified is unexpected already.
    const unclassified = new Map<string, number>();
    for (const failure of file.failures ?? []) {
      if (failure.classification === "unexpected") {
        unclassified.set(failure.name, (unclassified.get(failure.name) ?? 0) + 1);
      }
    }
    let unexpected = 0;
    for (const name of file.dropped) {
      const left = unclassified.get(name) ?? 0;
      if (left > 0) unclassified.set(name, left - 1);
      else unexpected++;
    }
    count(unexpected);
  }
  if (dropped.length > 0) {
    console.log(`Files whose recorded subtests stopped passing or running (unexpected):`);
    for (const line of dropped) console.log(`  ${line}`);
  }
  if (unrecorded.length > 0) {
    const shown = unrecorded.slice(0, 10).join(", ");
    const more = unrecorded.length > 10 ? `, and ${unrecorded.length - 10} more` : "";
    console.log(
      `${unrecorded.length} files with no record in pass-counts.json (unexpected): ${shown}${more}`
    );
  }
  if (raised.length > 0) {
    console.log(`Files with subtests that pass now or are new:`);
    for (const line of raised) console.log(`  ${line}`);
  }
  if ((raised.length > 0 || unrecorded.length > 0) && !options.updatePassCounts) {
    console.log(
      `Rerun with --update-pass-counts (or --reclassify=... --update-pass-counts) to record them.`
    );
  }
}

function describe(diff: RecordDiff, keys: (keyof RecordDiff)[]): string {
  return keys
    .filter((key) => diff[key].length > 0)
    .map((key) => {
      const names = diff[key].slice(0, 3).map((name) => JSON.stringify(name));
      const more = diff[key].length > 3 ? ` and ${diff[key].length - 3} more` : "";
      return `${diff[key].length} ${key} (${names.join(", ")}${more})`;
    })
    .join("; ");
}

// Records this run's native-dom subtests for the files it ran, keeping the
// others, so a per-folder run refreshes only its folders. A record that loses
// a passing subtest, or a subtest that ran, needs --allow-pass-drops. Returns
// whether it wrote the file.
function updatePassCounts(environment: Environment | undefined): boolean {
  if (!environment) {
    console.log("No native-dom results; pass-counts.json left unchanged.");
    return false;
  }
  const records = { ...subtestRecords };
  const drops: string[] = [];
  for (const file of environment.files) {
    const current = currentRecord(file);
    const previous = subtestRecords[file.file];
    if (previous !== undefined && isDrop(diffRecord(previous, current))) drops.push(file.file);
    records[file.file] = createRecord(current);
  }
  if (drops.length > 0 && !options.allowPassDrops) {
    console.log(
      `pass-counts.json left unchanged: ${drops.length} files would lose recorded subtests ` +
        `(${drops.slice(0, 10).join(", ")}${drops.length > 10 ? ", ..." : ""}). ` +
        `Rerun with --allow-pass-drops once each drop is understood and accepted.`
    );
    return false;
  }
  if (drops.length > 0) {
    console.log(`Accepting lost or missing subtests in ${drops.length} files: ${drops.join(", ")}`);
  }
  const sorted = Object.fromEntries(
    Object.entries(records).sort(([left], [right]) => left.localeCompare(right))
  );
  writeFileSync(passCountsPath, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`wrote ${relative(projectRoot, passCountsPath)} (${environment.files.length} files)`);
  return true;
}

// The raw report keeps every failure, for --reclassify; the committed report
// keeps per-file counts and the first failures of each file, so it stays small.
function writeReports(full: Record<string, unknown>): void {
  mkdirSync(dirname(rawReportPath), { recursive: true });
  writeFileSync(rawReportPath, `${JSON.stringify(full)}\n`);
  const environments = full.environments as Record<string, { files: SummaryFile[] }>;
  const compact = {
    ...full,
    environments: Object.fromEntries(
      Object.entries(environments).map(([dom, environment]) => [
        dom,
        {
          ...environment,
          files: environment.files.map(({ failures, passed: _passed, durationMs: _ms, ...file }) =>
            failures
              ? {
                  ...file,
                  failureCounts: countBy(failures.map((failure) => failure.classification)),
                  // jsdom is a reference point; native-dom's samples are the ones to act on.
                  ...(dom === "native-dom"
                    ? {
                        failureSamples: failures.slice(0, failureSampleLimit).map((failure) => ({
                          ...failure,
                          ...(failure.message ? { message: failure.message.slice(0, 160) } : {})
                        }))
                      }
                    : {})
                }
              : file
          )
        }
      ])
    )
  };
  mkdirSync(dirname(options.report), { recursive: true });
  writeFileSync(options.report, `${JSON.stringify(compact, null, 2)}\n`);
  console.log(
    `wrote ${relative(projectRoot, options.report)} and ${relative(projectRoot, rawReportPath)}`
  );
}

function countBy(values: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
}

function runPool(dom: Dom): Promise<FileResult[]> {
  const queue = [...files];
  const results: FileResult[] = [];
  let done = 0;
  return new Promise((resolve) => {
    // With no files no worker starts, so nothing would ever resolve.
    if (files.length === 0) {
      resolve(results);
      return;
    }
    const next = (): void => {
      const file = queue.shift();
      if (file === undefined) {
        if (results.length === files.length) {
          resolve(results);
        }
        return;
      }
      void runFile(dom, file).then((result) => {
        results.push(result);
        done++;
        if (done % 100 === 0) {
          console.log(`  ${dom}: ${done}/${files.length} files`);
        }
        next();
      });
    };
    for (let index = 0; index < Math.min(options.jobs, queue.length); index++) {
      next();
    }
  });
}

function runFile(dom: Dom, file: string): Promise<FileResult> {
  return new Promise((resolve) => {
    const started = performance.now();
    const input: WorkerInput = {
      wptRoot,
      file,
      dom,
      timeoutMs: options.timeoutMs,
      longTimeoutMs: options.longTimeoutMs
    };
    const child = fork(fileURLToPath(new URL("./worker.ts", import.meta.url)), [], {
      execArgv: ["--import", "tsx"],
      env: { ...process.env, WPT_WORKER_INPUT: JSON.stringify(input) },
      serialization: "advanced",
      stdio: ["ignore", "ignore", "ignore", "ipc"]
    });
    let settled = false;
    const finish = (result: FileResult): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(kill);
      child.kill("SIGKILL");
      resolve(result);
    };
    const failure = (harness: string, message: string): FileResult => ({
      file,
      harness,
      message,
      subtests: [],
      durationMs: performance.now() - started
    });
    // The worker reports a TIMEOUT itself; this catches one that never
    // yields, such as an infinite loop. It runs from the worker's budget once
    // the worker sends it, and until then from the normal timeout.
    let kill: NodeJS.Timeout;
    const armKill = (ms: number): void => {
      clearTimeout(kill);
      kill = setTimeout(() => finish(failure("TIMEOUT", "worker did not finish")), ms + 5000);
    };
    armKill(options.timeoutMs);
    child.on("message", (message: FileResult | WorkerBudget) =>
      "budgetMs" in message ? armKill(message.budgetMs) : finish(message)
    );
    child.on("error", (error) =>
      finish(failure("ERROR", `worker error: ${String(error).slice(0, 300)}`))
    );
    child.on("exit", (code, signal) =>
      finish(
        failure(
          "ERROR",
          signal ? `worker crashed (${signal})` : `worker exited without results (code ${code})`
        )
      )
    );
  });
}

function summarize(dom: Dom, results: FileResult[], durationMs: number) {
  const folders: Record<string, Record<string, number>> = {};
  const fileReports = [];
  const totals = emptyCounts();
  for (const result of results.sort((left, right) => left.file.localeCompare(right.file))) {
    const folder = folderOf(result.file);
    const counts = (folders[folder] ??= emptyCounts());
    const failures: NonNullable<SummaryFile["failures"]> = [];
    const passed: string[] = [];
    // A harness error or timeout with no subtests counts as one failing subtest,
    // so files that never ran are not invisible in the totals.
    const ran = new Set(result.subtests.map((subtest) => subtest.name));
    const notRun = {
      status: "NOTRUN",
      message: `not run: harness ${result.harness}${result.message ? ` (${result.message})` : ""}`,
      missing: true
    };
    const missing = [...(subtestNames.get(result.file) ?? [])]
      .filter((name) => !ran.has(name))
      .map((name) => ({ name, ...notRun }));
    // A file recorded as its count of passes lists no names: count the
    // subtests it no longer reaches as not run all the same.
    const record = dom === "native-dom" ? subtestRecords[result.file] : undefined;
    if (typeof record === "number") {
      const unnamed = recordedSubtestCount(record) - result.subtests.length - missing.length;
      for (let index = 0; index < unnamed; index++)
        missing.push({ name: unnamedSubtest, ...notRun });
    }
    const subtests =
      result.subtests.length > 0 || missing.length > 0 || result.harness === "OK"
        ? [...result.subtests, ...missing]
        : [{ name: harnessSubtest, status: result.harness, message: result.message }];
    for (const subtest of subtests) {
      for (const bucket of [counts, totals]) {
        bucket.subtests++;
      }
      if (subtest.status === "PASS") {
        counts.pass++;
        totals.pass++;
        passed.push(subtest.name);
        continue;
      }
      const key =
        classify(dom, result.file, subtest.name, subtest.message ?? subtest.status) ??
        (dom === "native-dom" ? "unexpected" : "unclassified");
      for (const bucket of [counts, totals]) {
        bucket[key] = (bucket[key] ?? 0) + 1;
      }
      failures.push({
        name: subtest.name,
        status: subtest.status,
        ...(subtest.message ? { message: subtest.message } : {}),
        classification: key,
        ...("missing" in subtest ? { missing: true } : {})
      });
    }
    for (const bucket of [counts, totals]) {
      bucket.files++;
    }
    fileReports.push({
      file: result.file,
      harness: result.harness,
      ...(result.harness !== "OK" && result.message ? { harnessMessage: result.message } : {}),
      subtests: subtests.length,
      pass: subtests.length - failures.length,
      // Only native-dom's are recorded; the others would only grow the raw report.
      ...(dom === "native-dom" ? { passed, durationMs: Math.round(result.durationMs) } : {}),
      ...(failures.length > 0 ? { failures } : {})
    });
  }
  return { dom, durationMs: Math.round(durationMs), totals, folders, files: fileReports };
}

// Message rules mark failures that need something the runner cannot provide.
// The realGaps list then names native-dom's known failures by file, ahead of
// source rules, so a listed file's failures count against native-dom. A source
// rule only says the file uses a capability the runner lacks, so it skips
// failures whose message names a missing API or a wrong result. Failures none
// of these cover are unexpected, so a newly failing file stands out.

// The manifest folder a file belongs to.
function folderOf(file: string): string {
  return manifest.folders.find((folder) => file.startsWith(`${folder}/`))!;
}

function classify(dom: Dom, file: string, subtest: string, message: string): string | undefined {
  const messageRule = rules.find(
    (candidate) => candidate.sourcePattern === undefined && candidate.messagePattern?.test(message)
  );
  if (messageRule) {
    return messageRule.category;
  }
  if (
    dom === "native-dom" &&
    manifest.realGaps.some(
      (entry) => entry.file === file && (entry.subtest === undefined || entry.subtest === subtest)
    )
  ) {
    return "real-gap";
  }
  const source = sources.get(file) ?? readFileSync(join(wptRoot, file), "utf8");
  sources.set(file, source);
  const sourceRule = rules.find(
    (candidate) =>
      candidate.sourcePattern?.test(source) &&
      (candidate.messagePattern?.test(message) ?? true) &&
      !(candidate.exceptMessagePattern?.test(message) ?? false)
  );
  return sourceRule?.category;
}

// Applies the current manifest to a saved report, without running tests, so
// classification changes can be checked in seconds.
function reclassify(path: string): void {
  applyManifest(JSON.parse(readFileSync(path, "utf8")) as SavedReport);
}

interface SavedReport {
  environments: Record<string, Environment & { durationMs?: number }>;
  [key: string]: unknown;
}

function applyManifest(saved: SavedReport): void {
  for (const [dom, environment] of Object.entries(saved.environments)) {
    const totals = emptyCounts();
    const folders: Record<string, Record<string, number>> = {};
    for (const file of environment.files) {
      const folder = folderOf(file.file);
      const counts = (folders[folder] ??= emptyCounts());
      for (const bucket of [counts, totals]) {
        bucket.files++;
        bucket.subtests += file.subtests;
        bucket.pass += file.pass;
      }
      for (const failure of file.failures ?? []) {
        failure.classification =
          classify(dom as Dom, file.file, failure.name, failure.message ?? failure.status) ??
          (dom === "native-dom" ? "unexpected" : "unclassified");
        for (const bucket of [counts, totals]) {
          bucket[failure.classification]++;
        }
      }
    }
    environment.totals = totals;
    environment.folders = folders;
    if (dom === "native-dom") {
      checkPassCounts(environment);
    }
  }
  finish(saved);
}

// Combines the raw reports of a sharded run into one, then classifies it as
// --reclassify does. Every selected file has to come from exactly one shard: a
// shard whose job died would otherwise pass for a smaller, green run. Also
// writes each native-dom file's time next to the report, for the next run's
// --timings.
function merge(paths: string[]): void {
  const shards = paths.map((path) => JSON.parse(readFileSync(path, "utf8")) as SavedReport);
  const merged: SavedReport = { ...shards[0], environments: {} };
  merged.generatedAt = new Date().toISOString();
  const doms = new Set(shards.flatMap((shard) => Object.keys(shard.environments)));
  const selection = new Set(selected);
  const problems: string[] = [];
  for (const dom of doms) {
    const seen = new Map<string, number>();
    const files: SummaryFile[] = [];
    let durationMs = 0;
    for (const shard of shards) {
      const environment = shard.environments[dom];
      if (!environment) {
        problems.push(`a shard has no ${dom} results`);
        continue;
      }
      durationMs = Math.max(durationMs, environment.durationMs ?? 0);
      for (const file of environment.files) {
        seen.set(file.file, (seen.get(file.file) ?? 0) + 1);
        files.push(file);
      }
    }
    const missing = selected.filter((file) => !seen.has(file));
    const twice = [...seen].filter(([, count]) => count > 1).map(([file]) => file);
    const extra = [...seen.keys()].filter((file) => !selection.has(file));
    for (const [label, list] of [
      ["missing from every shard", missing],
      ["in more than one shard", twice],
      ["not in the selection", extra]
    ] as const) {
      if (list.length > 0) {
        problems.push(
          `${dom}: ${list.length} files ${label} (${list.slice(0, 5).join(", ")}${list.length > 5 ? ", ..." : ""})`
        );
      }
    }
    files.sort((left, right) => left.file.localeCompare(right.file));
    merged.environments[dom] = { totals: {}, folders: {}, files, durationMs };
  }
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    console.error(
      `The shards don't add up to the selection; check that every shard job finished and ran the same --folders.`
    );
    process.exit(1);
  }
  const native = merged.environments["native-dom"];
  if (native) {
    const times = Object.fromEntries(
      native.files
        .filter((file) => typeof file.durationMs === "number")
        .map((file) => [file.file, file.durationMs!])
    );
    const timingsPath = rawReportPath.replace(/(\.raw)?\.json$/, ".timings.json");
    mkdirSync(dirname(timingsPath), { recursive: true });
    writeFileSync(timingsPath, `${JSON.stringify(times)}\n`);
    console.log(`wrote ${relative(projectRoot, timingsPath)}`);
  }
  console.log(`merged ${paths.length} shards: ${selected.length} files`);
  applyManifest(merged);
  for (const [dom, environment] of Object.entries(merged.environments)) {
    const totals = environment.totals;
    console.log(
      `${dom}: ${totals.pass}/${totals.subtests} subtests pass (${percent(totals.pass, totals.subtests)}), ` +
        `${totals.unexpected} unexpected failures`
    );
  }
}

// Prints the split --shard would make, as JSON, for CI's plan job: the shard
// count to use (at most one shard per 50 files) and each shard's files and
// estimated time.
function planShards(requested: number): void {
  const count = effectiveShardCount(selected.length, requested);
  const shards = assignShards(selected, count, timings);
  const timed = selected.filter((file) => file in timings).length;
  console.log(
    JSON.stringify({
      files: selected.length,
      timed,
      count,
      shards: shards.map(({ index, files: shardFiles, estimatedMs }) => ({
        index,
        files: shardFiles.length,
        // Without timings every file weighs 1, which is no estimate.
        ...(timed > 0 ? { estimatedMs } : {})
      }))
    })
  );
}

function readTimings(path: string): Timings {
  if (!existsSync(path)) {
    console.log(`no timings at ${relative(process.cwd(), path)}; splitting by file count`);
    return {};
  }
  return JSON.parse(readFileSync(path, "utf8")) as Timings;
}

function emptyCounts(): Record<string, number> {
  return {
    files: 0,
    subtests: 0,
    pass: 0,
    "needs-layout": 0,
    "needs-navigation": 0,
    "real-gap": 0,
    "harness-limitation": 0,
    unexpected: 0,
    "pass-record": 0,
    unclassified: 0
  };
}

interface FolderScan {
  /** testharness.js pages (HTML) and .any.js/.window.js tests, sorted. */
  tests: string[];
  /** testharness.js pages in XHTML, which the runner skips. */
  xhtml: string[];
  /** Scripts the pages and tests load by absolute path. */
  scripts: Set<string>;
}

function scanFolder(folder: string): FolderScan {
  const cached = folderScans.get(folder);
  if (cached) {
    return cached;
  }
  const scan: FolderScan = { tests: [], xhtml: [], scripts: new Set() };
  const addScripts = (source: string) => {
    for (const match of source.matchAll(/(?:src="|META: ?script=)(\/[^"?\s]+\.js)/g)) {
      scan.scripts.add(match[1]);
    }
  };
  const walk = (directory: string): void => {
    for (const entry of readdirSync(join(wptRoot, directory), { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!["support", "resources"].includes(entry.name)) {
          walk(path);
        }
        continue;
      }
      if (/-manual\.|-ref\.|^reference\b/.test(entry.name)) {
        continue;
      }
      if (/\.(any|window)\.js$/.test(entry.name)) {
        scan.tests.push(path);
        addScripts(readFileSync(join(wptRoot, path), "utf8"));
        continue;
      }
      if (!/\.(html?|xhtml)$/.test(entry.name)) {
        continue;
      }
      const source = readFileSync(join(wptRoot, path), "utf8");
      if (!source.includes("/resources/testharness.js")) {
        continue;
      }
      (entry.name.endsWith(".xhtml") ? scan.xhtml : scan.tests).push(path);
      addScripts(source);
    }
  };
  walk(folder);
  scan.tests.sort();
  scan.xhtml.sort();
  folderScans.set(folder, scan);
  return scan;
}

function ensureCheckout(): void {
  if (!existsSync(join(wptRoot, ".git"))) {
    mkdirSync(dirname(wptRoot), { recursive: true });
    git(
      dirname(wptRoot),
      "clone",
      "--filter=blob:none",
      "--no-checkout",
      manifest.repository,
      "wpt"
    );
  }
  const patterns = [
    "/resources/",
    "/common/",
    "/css/support/",
    "/html/resources/",
    // WPT's shared images, which image tests load (the worker serves them).
    "/images/",
    "/dom/*.js",
    ...manifest.folders.map((folder) => `/${folder}/`)
  ];
  // Setting the patterns again would drop the helper scripts added below, which the next
  // step adds back: two updates of the working tree, about 4 s, on every run. Set them only
  // when the checkout lacks one, or has one that is neither a pattern nor a script.
  let current = sparseCheckoutPatterns();
  if (
    !patterns.every((pattern) => current.has(pattern)) ||
    [...current].some((pattern) => !patterns.includes(pattern) && !pattern.endsWith(".js"))
  ) {
    git(wptRoot, "sparse-checkout", "set", "--no-cone", ...patterns);
    current = new Set(patterns);
  }
  const head = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: wptRoot,
    encoding: "utf8"
  }).trim();
  if (head !== manifest.commit) {
    git(wptRoot, "fetch", "--filter=blob:none", "origin", manifest.commit);
    git(wptRoot, "checkout", "--quiet", manifest.commit);
  }
  // Tests load helpers from other folders by absolute path; check those out too. A path
  // that is already a pattern is missing from the commit (/resources/WebIDLParser.js),
  // and adding it again would only update the working tree for nothing.
  const missing = referencedScripts().filter(
    (path) => !existsSync(join(wptRoot, path)) && !current.has(path)
  );
  if (missing.length > 0) {
    git(wptRoot, "sparse-checkout", "add", ...missing);
  }
}

function sparseCheckoutPatterns(): Set<string> {
  try {
    const output = execFileSync("git", ["sparse-checkout", "list"], {
      cwd: wptRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    });
    return new Set(output.split("\n").filter(Boolean));
  } catch {
    // A new clone isn't sparse yet.
    return new Set();
  }
}

function referencedScripts(): string[] {
  return [...new Set(manifest.folders.flatMap((folder) => [...scanFolder(folder).scripts]))].sort();
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", args, { cwd, stdio: ["ignore", "ignore", "inherit"] });
}

function percent(part: number, whole: number): string {
  return whole === 0 ? "-" : `${((part / whole) * 100).toFixed(1)}%`;
}

function parseMilliseconds(name: string, value: string): number {
  const ms = Number(value);
  if (!(value !== "" && Number.isInteger(ms) && ms > 0 && ms <= maxTimeoutMs))
    throw new Error(`${name} takes milliseconds, as ${name}=<ms>; got "${value}"`);
  return ms;
}

function parseArguments(args: string[]) {
  const parsed = {
    doms: ["native-dom"] as Dom[],
    folders: [] as string[],
    jobs: availableParallelism(),
    timeoutMs: 10_000,
    // For files with a long timeout meta, which testharness.js gives 60 s.
    // A few CPU-bound ones, such as
    // dom/nodes/NodeList-static-length-getter-tampered-*.html, need more
    // than 10 s on a CI runner (see tests/compat/wpt/README.md).
    longTimeoutMs: 60_000,
    report: defaultReportPath,
    reclassify: undefined as string | undefined,
    fetch: true,
    updatePassCounts: false,
    allowPassDrops: false,
    shard: undefined as { index: number; count: number } | undefined,
    timings: undefined as string | undefined,
    planShards: undefined as number | undefined,
    merge: undefined as string[] | undefined
  };
  for (const arg of args) {
    if (arg === "--") continue;
    if (arg === "--no-fetch") {
      parsed.fetch = false;
      continue;
    }
    if (arg === "--update-pass-counts") {
      parsed.updatePassCounts = true;
      continue;
    }
    if (arg === "--allow-pass-drops") {
      parsed.allowPassDrops = true;
      continue;
    }
    const [name, value] = splitOption(arg);
    switch (name) {
      case "--dom":
        parsed.doms = value
          .split(",")
          .filter(Boolean)
          .map((dom) => {
            if (dom !== "native-dom" && dom !== "jsdom" && dom !== "happy-dom")
              throw new Error(`Unknown DOM: ${dom}`);
            return dom;
          });
        break;
      case "--folders":
        parsed.folders = value.split(",").filter(Boolean);
        break;
      case "--jobs":
        parsed.jobs = Number(value);
        break;
      case "--timeout":
        parsed.timeoutMs = parseMilliseconds(name, value);
        break;
      case "--long-timeout":
        parsed.longTimeoutMs = parseMilliseconds(name, value);
        break;
      case "--report":
        parsed.report = join(process.cwd(), value);
        break;
      case "--reclassify":
        parsed.reclassify = join(process.cwd(), value);
        break;
      case "--shard":
        parsed.shard = parseShard(value);
        break;
      case "--timings":
        parsed.timings = join(process.cwd(), value);
        break;
      case "--plan-shards":
        parsed.planShards = Number(value);
        if (!(parsed.planShards >= 1)) throw new Error(`--plan-shards takes a count; got ${value}`);
        break;
      case "--merge":
        parsed.merge = value
          .split(",")
          .filter(Boolean)
          .map((path) => join(process.cwd(), path));
        if (parsed.merge.length === 0) throw new Error("--merge takes raw report paths");
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return parsed;
}
