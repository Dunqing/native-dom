// Runs selected web-platform-tests folders against native-dom, and optionally
// jsdom and happy-dom, in Node, and writes tests/compat/wpt/report.json.
//
//   pnpm --filter @native-dom/bench wpt [--dom native-dom,jsdom,happy-dom] [--folders dom/nodes]
//     [--jobs 4] [--timeout 10000] [--report path] [--no-fetch] [--update-pass-counts]
//
// Each test file runs in its own child process (see worker.ts), so a native
// crash or abort loses only that file. Failures are
// classified by tests/compat/wpt/manifest.json; anything it does not list is
// reported as unexpected. tests/compat/wpt/pass-counts.json records how many
// subtests each file passes; a native-dom file that passes fewer counts the
// difference as unexpected too, so a classification cannot hide a regression.
import { execFileSync, fork } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { FileResult, WorkerInput } from "./worker.ts";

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

const projectRoot = fileURLToPath(new URL("../../../..", import.meta.url));
const compatRoot = join(projectRoot, "tests", "compat", "wpt");
const manifest = JSON.parse(readFileSync(join(compatRoot, "manifest.json"), "utf8")) as Manifest;
const defaultReportPath = join(compatRoot, "report.json");
const passCountsPath = join(compatRoot, "pass-counts.json");
const passCounts: Record<string, number> = existsSync(passCountsPath)
  ? (JSON.parse(readFileSync(passCountsPath, "utf8")) as Record<string, number>)
  : {};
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
  subtests: number;
  pass: number;
  expectedPass?: number;
  failures?: { name: string; status: string; message?: string; classification: string }[];
}

const rules = manifest.rules.map((rule) => ({
  ...rule,
  messagePattern: rule.message ? new RegExp(rule.message, "i") : undefined,
  sourcePattern: rule.source ? new RegExp(rule.source, "i") : undefined,
  exceptMessagePattern: rule.exceptMessage ? new RegExp(rule.exceptMessage, "i") : undefined
}));
const sources = new Map<string, string>();

if (options.reclassify) {
  reclassify(options.reclassify);
  process.exit(0);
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

const files = manifest.folders
  .filter((folder) => options.folders.length === 0 || options.folders.includes(folder))
  .flatMap((folder) => findTests(folder).map((file) => ({ folder, file })));
const skipped = manifest.folders.flatMap((folder) => findTests(folder, true));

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
// subtests. Count the subtests another environment ran in that file as not
// run, so an early error cannot shrink the denominator.
const subtestNames = new Map<string, Set<string>>();
for (const { results } of runs.values()) {
  for (const result of results) {
    const names = subtestNames.get(result.file) ?? new Set<string>();
    for (const subtest of result.subtests) names.add(subtest.name);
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

writeReports(report);
if (options.updatePassCounts) {
  updatePassCounts(report);
}

// Compares each native-dom file's pass count with pass-counts.json. A file
// below its count adds the missing passes to the unexpected counts, whatever
// classified its failures; a file above it, or one with no count, is a note to
// refresh the counts with --update-pass-counts.
function checkPassCounts(environment: {
  totals: Record<string, number>;
  folders: Record<string, Record<string, number>>;
  files: SummaryFile[];
}): void {
  const below: string[] = [];
  const above: string[] = [];
  const unrecorded: string[] = [];
  for (const file of environment.files) {
    delete file.expectedPass;
    const expected = passCounts[file.file];
    if (expected === undefined) {
      unrecorded.push(file.file);
      continue;
    }
    if (file.pass > expected) {
      above.push(`${file.file} ${expected} -> ${file.pass}`);
      continue;
    }
    if (file.pass === expected) {
      continue;
    }
    file.expectedPass = expected;
    below.push(`${file.file} ${expected} -> ${file.pass}`);
    const folder = manifest.folders.find((candidate) => file.file.startsWith(`${candidate}/`))!;
    for (const bucket of [environment.totals, environment.folders[folder]]) {
      bucket.unexpected += expected - file.pass;
      bucket["below-pass-count"] += expected - file.pass;
    }
  }
  if (below.length > 0) {
    console.log(`Files passing fewer subtests than pass-counts.json records (unexpected):`);
    for (const line of below) console.log(`  ${line}`);
  }
  if (above.length > 0 || unrecorded.length > 0) {
    if (above.length > 0) {
      console.log(`Files passing more subtests than pass-counts.json records:`);
      for (const line of above) console.log(`  ${line}`);
    }
    if (unrecorded.length > 0) {
      const shown = unrecorded.slice(0, 10).join(", ");
      const more = unrecorded.length > 10 ? `, and ${unrecorded.length - 10} more` : "";
      console.log(`${unrecorded.length} files with no recorded pass count: ${shown}${more}`);
    }
    if (!options.updatePassCounts) {
      console.log(
        `Rerun with --update-pass-counts (or --reclassify=... --update-pass-counts) to record them.`
      );
    }
  }
}

// Records this run's native-dom pass counts for the files it ran, keeping the
// others, so a per-folder run refreshes only its folders.
function updatePassCounts(full: Record<string, unknown>): void {
  const environment = (full.environments as Record<string, { files: SummaryFile[] } | undefined>)[
    "native-dom"
  ];
  if (!environment) {
    console.log("No native-dom results; pass-counts.json left unchanged.");
    return;
  }
  const counts = { ...passCounts };
  for (const file of environment.files) counts[file.file] = file.pass;
  const sorted = Object.fromEntries(
    Object.entries(counts).sort(([left], [right]) => left.localeCompare(right))
  );
  writeFileSync(passCountsPath, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`wrote ${relative(projectRoot, passCountsPath)} (${environment.files.length} files)`);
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
          files: environment.files.map(({ failures, ...file }) =>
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
      const item = queue.shift();
      if (!item) {
        if (results.length === files.length) {
          resolve(results);
        }
        return;
      }
      void runFile(dom, item.file).then((result) => {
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
    const input: WorkerInput = { wptRoot, file, dom, timeoutMs: options.timeoutMs };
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
    // yields, such as an infinite loop.
    const kill = setTimeout(
      () => finish(failure("TIMEOUT", "worker did not finish")),
      options.timeoutMs + 5000
    );
    child.on("message", (result: FileResult) => finish(result));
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
    const folder = manifest.folders.find((candidate) => result.file.startsWith(`${candidate}/`))!;
    const counts = (folders[folder] ??= emptyCounts());
    const failures = [];
    // A harness error or timeout with no subtests counts as one failing subtest,
    // so files that never ran are not invisible in the totals.
    const ran = new Set(result.subtests.map((subtest) => subtest.name));
    const missing = [...(subtestNames.get(result.file) ?? [])]
      .filter((name) => !ran.has(name))
      .map((name) => ({
        name,
        status: "NOTRUN",
        message: `not run: harness ${result.harness}${result.message ? ` (${result.message})` : ""}`
      }));
    const subtests =
      result.subtests.length > 0 || missing.length > 0 || result.harness === "OK"
        ? [...result.subtests, ...missing]
        : [{ name: "(harness)", status: result.harness, message: result.message }];
    for (const subtest of subtests) {
      for (const bucket of [counts, totals]) {
        bucket.subtests++;
      }
      if (subtest.status === "PASS") {
        counts.pass++;
        totals.pass++;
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
        classification: key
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
  const saved = JSON.parse(readFileSync(path, "utf8")) as {
    environments: Record<
      string,
      {
        totals: Record<string, number>;
        folders: Record<string, Record<string, number>>;
        files: SummaryFile[];
      }
    >;
  };
  for (const [dom, environment] of Object.entries(saved.environments)) {
    const totals = emptyCounts();
    const folders: Record<string, Record<string, number>> = {};
    for (const file of environment.files) {
      const folder = manifest.folders.find((candidate) => file.file.startsWith(`${candidate}/`))!;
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
  writeReports(saved);
  if (options.updatePassCounts) {
    updatePassCounts(saved);
  }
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
    "below-pass-count": 0,
    unclassified: 0
  };
}

function findTests(folder: string, xhtmlOnly = false): string[] {
  const found: string[] = [];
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
        if (!xhtmlOnly) found.push(path);
        continue;
      }
      if (!/\.(html?|xhtml)$/.test(entry.name)) {
        continue;
      }
      if (!readFileSync(join(wptRoot, path), "utf8").includes("/resources/testharness.js")) {
        continue;
      }
      if (entry.name.endsWith(".xhtml") === xhtmlOnly) {
        found.push(path);
      }
    }
  };
  walk(folder);
  return found.sort();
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
  git(
    wptRoot,
    "sparse-checkout",
    "set",
    "--no-cone",
    "/resources/",
    "/common/",
    "/css/support/",
    "/html/resources/",
    "/dom/*.js",
    ...manifest.folders.map((folder) => `/${folder}/`)
  );
  const head = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: wptRoot,
    encoding: "utf8"
  }).trim();
  if (head !== manifest.commit) {
    git(wptRoot, "fetch", "--filter=blob:none", "origin", manifest.commit);
    git(wptRoot, "checkout", "--quiet", manifest.commit);
  }
  // Tests load helpers from other folders by absolute path; check those out too.
  const missing = referencedScripts().filter((path) => !existsSync(join(wptRoot, path)));
  if (missing.length > 0) {
    git(wptRoot, "sparse-checkout", "add", ...missing);
  }
}

function referencedScripts(): string[] {
  const paths = new Set<string>();
  for (const folder of manifest.folders) {
    for (const file of [...findTests(folder), ...findTests(folder, true)]) {
      const source = readFileSync(join(wptRoot, file), "utf8");
      for (const match of source.matchAll(/(?:src="|META: ?script=)(\/[^"?\s]+\.js)/g)) {
        paths.add(match[1]);
      }
    }
  }
  return [...paths].sort();
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", args, { cwd, stdio: ["ignore", "ignore", "inherit"] });
}

function percent(part: number, whole: number): string {
  return whole === 0 ? "-" : `${((part / whole) * 100).toFixed(1)}%`;
}

function parseArguments(args: string[]) {
  const parsed = {
    doms: ["native-dom"] as Dom[],
    folders: [] as string[],
    jobs: availableParallelism(),
    timeoutMs: 10_000,
    report: defaultReportPath,
    reclassify: undefined as string | undefined,
    fetch: true,
    updatePassCounts: false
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
    const [name, value = ""] = arg.split(/=(.*)/s);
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
        parsed.timeoutMs = Number(value);
        break;
      case "--report":
        parsed.report = join(process.cwd(), value);
        break;
      case "--reclassify":
        parsed.reclassify = join(process.cwd(), value);
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return parsed;
}
