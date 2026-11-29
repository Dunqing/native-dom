// Reads Vitest's JSON reporter output into per-test results keyed so that runs
// of the same suite in different environments line up.
import { readFileSync } from "node:fs";
import { relative } from "node:path";

export type Status = "passed" | "failed" | "skipped" | "pending" | "todo" | "disabled";

export interface TestResult {
  /** File path relative to the project root, with forward slashes. */
  file: string;
  /** Describe blocks and title joined with " > ". */
  name: string;
  status: Status;
  message: string;
}

export interface FileResult {
  file: string;
  /** The file's own error, when it failed before or outside its tests. */
  error?: string;
}

export interface Report {
  tests: Map<string, TestResult>;
  files: Map<string, FileResult>;
}

interface JsonAssertion {
  ancestorTitles?: string[];
  title?: string;
  fullName?: string;
  status: string;
  failureMessages?: string[];
}

interface JsonFile {
  name: string;
  status?: string;
  message?: string;
  assertionResults: JsonAssertion[];
}

// oxlint-disable-next-line no-control-regex -- ANSI color codes
const ANSI = /\x1b\[[0-9;]*m/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, "");
}

export function testKey(file: string, name: string, occurrence: number): string {
  return `${file}::${name}${occurrence ? `#${occurrence}` : ""}`;
}

export function parseReport(json: { testResults?: JsonFile[] }, root: string): Report {
  const tests = new Map<string, TestResult>();
  const files = new Map<string, FileResult>();
  for (const f of json.testResults ?? []) {
    const file = relative(root, f.name).split("\\").join("/");
    const seen = new Map<string, number>();
    let failedTests = 0;
    for (const t of f.assertionResults) {
      const name = t.ancestorTitles
        ? [...t.ancestorTitles, t.title ?? ""].join(" > ")
        : (t.fullName ?? t.title ?? "");
      const occurrence = seen.get(name) ?? 0;
      seen.set(name, occurrence + 1);
      const status = t.status as Status;
      if (status === "failed") failedTests++;
      tests.set(testKey(file, name, occurrence), {
        file,
        name,
        status,
        message: stripAnsi(t.failureMessages?.[0] ?? "")
      });
    }
    const entry: FileResult = { file };
    if (f.status === "failed" && failedTests === 0 && f.message) entry.error = stripAnsi(f.message);
    files.set(file, entry);
  }
  return { tests, files };
}

export function readReport(path: string, root: string): Report {
  return parseReport(JSON.parse(readFileSync(path, "utf8")), root);
}
