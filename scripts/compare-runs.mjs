#!/usr/bin/env node
// Records Vitest or Jest runs and compares their JSON reports, for migrating a suite to
// native-dom (docs/agents.md). Needs Node only; copy it into the project under test.
//
//   node compare-runs.mjs run <name> [--cwd <dir>] -- <command...>
//     Runs the command with --outputFile=.native-dom/<name>.json appended, and saves its
//     console output (<name>.log), exit code (<name>.exit) and wall time in seconds
//     (<name>.time). Exits with the command's exit code. --cwd runs the command in <dir>,
//     such as a workspace package; the files stay in .native-dom under the current directory.
//   node compare-runs.mjs compare <before> <after> [--partial]
//     Prints each test with more failures or skips (FAIL, SKIP) or fewer occurrences
//     (MISSING, one line for a file that ran none), files that failed without a failed test
//     grouped by error (SUITE), and whether both runs were clean (exit 0, report success, no
//     unhandled errors). Per-test lines are grouped under their file. A title that left a
//     file is compared with one that joined it when they differ only in it.each formatting:
//     Vitest 5 prints strings without the quotes Vitest 4 added ('English only' became
//     English only) and truncates them at a different length. When a file still loses titles
//     and gains new ones (NEW), a RENAMED? line gives the file's pass/fail/skip counts in
//     both runs and the two lists follow in pairs. --partial compares only the files
//     <after> ran, for a rerun of some files. Exits 1 on a difference, on more unhandled
//     errors, or when <after> isn't clean and <before> was.
//
// Set NATIVE_DOM_RUNS_DIR to keep the files somewhere other than .native-dom.
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const dir = resolve(process.env.NATIVE_DOM_RUNS_DIR ?? ".native-dom");
const [mode, ...args] = process.argv.slice(2);

if (mode === "run") {
  const separator = args.indexOf("--");
  const [name, ...options] = separator === -1 ? [] : args.slice(0, separator);
  const [command, ...commandArgs] = args.slice(separator + 1);
  let cwd;
  if (options.length === 2 && options[0] === "--cwd") cwd = options[1];
  else if (options.length === 1 && options[0].startsWith("--cwd=")) cwd = options[0].slice(6);
  else if (options.length > 0) usage();
  if (!name || separator === -1 || !command || cwd === "") usage();
  process.exit(record(name, command, commandArgs, cwd));
} else if (mode === "compare") {
  const runs = args.filter((arg) => arg !== "--partial");
  if (runs.length !== 2) usage();
  process.exit(compare(runs[0], runs[1], args.includes("--partial")) ? 0 : 1);
} else {
  usage();
}

function usage() {
  console.error(
    "Usage: node compare-runs.mjs run <name> [--cwd <dir>] -- <command...>\n" +
      "       node compare-runs.mjs compare <before> <after> [--partial]"
  );
  process.exit(2);
}

function record(name, command, commandArgs, cwd) {
  mkdirSync(dir, { recursive: true });
  const log = openSync(join(dir, `${name}.log`), "w");
  const start = performance.now();
  const result = spawnSync(command, [...commandArgs, `--outputFile=${join(dir, `${name}.json`)}`], {
    cwd,
    stdio: ["inherit", log, log],
    shell: process.platform === "win32"
  });
  const seconds = ((performance.now() - start) / 1000).toFixed(1);
  closeSync(log);
  const code = result.status ?? 1;
  writeFileSync(join(dir, `${name}.exit`), `${code}\n`);
  writeFileSync(join(dir, `${name}.time`), `${seconds}\n`);
  if (result.error) console.error(result.error.message);
  console.log(`${name}: exit ${code}, ${seconds} s, log ${join(dir, `${name}.log`)}`);
  return code;
}

// Vitest 4 quoted it.each strings, escaping quotes inside them, and Vitest 5 doesn't
// ('English only' became English only), so drop quotes that open after a space, bracket,
// comma, colon or the start, and close before a non-word character. Apostrophes inside
// words (it's, users') stay.
function unquote(title) {
  return title.replace(
    /(?<=^|[\s([{,:=])(['"`])((?:\\.|(?!\1).)*?)\1(?![\p{L}\p{N}_])/gu,
    (_, quote, body) => body.replace(/\\(.)/g, "$1")
  );
}

// Both versions cut an it.each string at 40 characters and add "…", but Vitest 4 counts
// its quotes toward the 40, so the text before each "…" may differ in length.
function sameTitle(a, b) {
  const left = unquote(a).split("…");
  const right = unquote(b).split("…");
  if (left.length !== right.length) return false;
  if (left.length === 1) return left[0] === right[0];
  return left.every((part, i) => part.startsWith(right[i]) || right[i].startsWith(part));
}

function read(run) {
  const file = (ext) => join(dir, `${run}.${ext}`);
  const exit = existsSync(file("exit")) ? readFileSync(file("exit"), "utf8").trim() : "?";
  const log = existsSync(file("log")) ? readFileSync(file("log"), "utf8") : "";
  const errors = log.match(/Vitest caught \d+ unhandled errors?/g) ?? [];
  if (!existsSync(file("json"))) {
    console.log(`${run}: exit ${exit}, no JSON report. Read ${file("log")}.`);
    return null;
  }
  const report = JSON.parse(readFileSync(file("json"), "utf8"));
  const files = new Map();
  const fileCounts = new Map();
  const tests = new Map();
  const suiteErrors = new Map();
  let total = 0;
  for (const result of report.testResults) {
    files.set(result.name, result.status);
    total += result.assertionResults.length;
    if (result.status === "failed" && !result.assertionResults.some((t) => t.status === "failed")) {
      // The first line is often a generic header, so key on the first two.
      const lines = (result.message ?? "").split("\n").map((line) => line.trim());
      const message = lines.filter(Boolean).slice(0, 2).join(" ") || `see ${file("log")}`;
      suiteErrors.set(message, [...(suiteErrors.get(message) ?? []), result.name]);
    }
    // A file run by several projects has one entry per project; add them up, as for tests.
    const fileCount = fileCounts.get(result.name) ?? { passed: 0, failed: 0, skipped: 0 };
    fileCounts.set(result.name, fileCount);
    for (const test of result.assertionResults) {
      if (test.status === "passed") fileCount.passed++;
      const key = `${result.name} > ${test.fullName}`;
      const counts = tests.get(key) ?? { total: 0, failed: 0, skipped: 0 };
      counts.total++;
      if (test.status === "failed") {
        counts.failed++;
        fileCount.failed++;
      }
      if (["pending", "skipped", "todo", "disabled"].includes(test.status)) {
        counts.skipped++;
        fileCount.skipped++;
      }
      tests.set(key, counts);
    }
  }
  for (const [message, names] of suiteErrors) {
    const others = names.length > 1 ? ` and ${names.length - 1} more files` : "";
    console.log("SUITE", run, `${names[0]}${others}:`, message.slice(0, 300));
  }
  const clean = exit === "0" && report.success && errors.length === 0;
  const notes = [...errors, ...(clean ? [] : ["(not clean)"])];
  console.log(`${run}: exit ${exit}, ${report.testResults.length} files, ${total} tests`, ...notes);
  return { files, fileCounts, tests, clean, errors: errors.length };
}

function compare(beforeName, afterName, partial) {
  const before = read(beforeName);
  const after = read(afterName);
  if (!before || !after) return false;
  const fileOf = (key) => key.slice(0, key.indexOf(" > "));
  const inScope = (key) => !partial || after.files.has(fileOf(key));
  const empty = { total: 0, failed: 0, skipped: 0 };
  let differences = 0;
  for (const name of after.files.keys()) {
    if (!before.files.has(name)) console.log("NEW FILE", name);
  }
  // A file that ran no tests gets one line instead of one per missing test.
  const ranTests = new Set([...after.tests.keys()].map(fileOf));
  const emptyFiles = new Map();
  for (const [key, counts] of before.tests) {
    const file = fileOf(key);
    if (inScope(key) && !ranTests.has(file)) {
      emptyFiles.set(file, (emptyFiles.get(file) ?? 0) + counts.total);
    }
  }
  for (const [file, count] of [...emptyFiles].slice(0, 10)) {
    console.log("MISSING", count, "tests ->", 0, file);
  }
  if (emptyFiles.size > 10) console.log("MISSING: and", emptyFiles.size - 10, "more files");
  differences += emptyFiles.size;
  // Per-test lines grouped by file, and titles that left or joined a file, to pair them
  // when both happen (a reformatted title or a likely rename).
  const lines = new Map();
  const gone = new Map();
  const added = new Map();
  const push = (map, file, value) => map.set(file, [...(map.get(file) ?? []), value]);
  const title = (key) => key.slice(fileOf(key).length + 3);
  const check = (key, old, now) => {
    const report = (label, from, to) => {
      push(lines, fileOf(key), `  ${label} ${from} -> ${to} ${title(key)}`);
      differences++;
    };
    if (now.failed > old.failed) report("FAIL", old.failed, now.failed);
    if (now.skipped > old.skipped) report("SKIP", old.skipped, now.skipped);
    if (now.total > 0 && now.total < old.total) report("MISSING", old.total, now.total);
  };
  for (const key of new Set([...before.tests.keys(), ...after.tests.keys()])) {
    if (!inScope(key) || emptyFiles.has(fileOf(key))) continue;
    const old = before.tests.get(key) ?? empty;
    const now = after.tests.get(key) ?? empty;
    if (now.total === 0) push(gone, fileOf(key), key);
    else if (old.total === 0) push(added, fileOf(key), key);
    else check(key, old, now);
  }
  for (const [file, allKeys] of gone) {
    let titles = added.get(file) ?? [];
    // Compare a reformatted title as the same test, under its new title.
    const keys = allKeys.filter((key) => {
      const match = titles.find((other) => sameTitle(title(key), title(other)));
      if (!match) return true;
      titles = titles.filter((other) => other !== match);
      check(match, before.tests.get(key), after.tests.get(match));
      return false;
    });
    if (keys.length > 0 && titles.length > 0) {
      const counts = (run) => {
        const { passed, failed, skipped } = run.fileCounts.get(file);
        return `${passed} passed, ${failed} failed, ${skipped} skipped`;
      };
      const from = counts(before);
      const to = counts(after);
      const change = from === to ? `counts unchanged (${from})` : `counts ${from} -> ${to}`;
      push(lines, file, `  RENAMED? ${keys.length} missing, ${titles.length} new, ${change}`);
    }
    for (let i = 0; i < Math.max(keys.length, titles.length); i++) {
      if (i < keys.length) {
        push(lines, file, `  MISSING ${before.tests.get(keys[i]).total} -> 0 ${title(keys[i])}`);
        differences++;
      }
      if (i < titles.length && keys.length > 0) {
        push(lines, file, `  NEW 0 -> ${after.tests.get(titles[i]).total} ${title(titles[i])}`);
      }
    }
  }
  for (const [file, fileLines] of lines) console.log(`${file}\n${fileLines.join("\n")}`);
  if (after.errors > before.errors) {
    console.log("UNHANDLED", before.errors, "->", after.errors, "unhandled errors");
    differences++;
  }
  // A baseline with known failures can't be clean; then a matching run passes.
  const ok = differences === 0 && (after.clean || !before.clean);
  console.log(ok ? "No new failures, skips or missing tests." : "Check both logs before going on.");
  return ok;
}
