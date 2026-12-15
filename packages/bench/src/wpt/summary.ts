// Prints a WPT report (tests/compat/wpt/report.json's shape) as Markdown, for
// a CI job summary: per-folder totals, then the files with unexpected failures.
//
//   tsx src/wpt/summary.ts <report.json> [commit]
import { readFileSync } from "node:fs";

interface ReportFile {
  file: string;
  harness: string;
  subtests: number;
  pass: number;
  expectedPass?: number;
  dropped?: string[];
  failureCounts?: Record<string, number>;
}

interface Report {
  wpt: { commit: string };
  environments: Record<
    string,
    {
      durationMs: number;
      totals: Record<string, number>;
      folders: Record<string, Record<string, number>>;
      files: ReportFile[];
    }
  >;
}

const columns = [
  "real-gap",
  "needs-layout",
  "needs-navigation",
  "harness-limitation",
  "unexpected"
] as const;
const listedFiles = 50;

const [path, commit] = process.argv.slice(2);
if (!path) {
  console.error("usage: tsx src/wpt/summary.ts <report.json> [commit]");
  process.exit(1);
}
const report = JSON.parse(readFileSync(path, "utf8")) as Report;
const lines: string[] = [];

for (const [dom, environment] of Object.entries(report.environments)) {
  const totals = environment.totals;
  const verdict = dom !== "native-dom" ? "" : totals.unexpected > 0 ? " ❌" : " ✅";
  lines.push(
    `### WPT: ${dom}${commit ? ` at \`${commit.slice(0, 10)}\`` : ""}${verdict}`,
    "",
    `${totals.pass}/${totals.subtests} subtests pass (${percent(totals.pass, totals.subtests)}) in ${totals.files} files, ` +
      `${totals.unexpected} unexpected. WPT \`${report.wpt.commit.slice(0, 10)}\`; ` +
      `slowest shard ${Math.round(environment.durationMs / 1000)} s.`,
    "",
    `| Folder | Files | Pass | ${columns.join(" | ")} |`,
    `| --- | ---: | ---: | ${columns.map(() => "---:").join(" | ")} |`
  );
  const rows = [...Object.entries(environment.folders), ["**total**", totals] as const];
  for (const [folder, counts] of rows) {
    lines.push(
      `| ${folder} | ${counts.files} | ${counts.pass}/${counts.subtests} (${percent(counts.pass, counts.subtests)}) | ` +
        `${columns.map((column) => counts[column] || "").join(" | ")} |`
    );
  }
  const unexpected = environment.files.filter(
    (file) => (file.failureCounts?.unexpected ?? 0) > 0 || (file.dropped?.length ?? 0) > 0
  );
  if (dom === "native-dom" && unexpected.length > 0) {
    lines.push("", `#### Files with unexpected failures (${unexpected.length})`, "");
    for (const file of unexpected.slice(0, listedFiles)) {
      const dropped = file.dropped?.length
        ? `; ${file.dropped.length} recorded subtests stopped passing or running (record passes ${file.expectedPass})`
        : "";
      lines.push(
        `- \`${file.file}\`: ${file.pass}/${file.subtests} pass, ` +
          `${file.failureCounts?.unexpected ?? 0} unexpected, harness ${file.harness}${dropped}`
      );
    }
    if (unexpected.length > listedFiles) {
      lines.push(`- and ${unexpected.length - listedFiles} more: see the wpt-report artifact`);
    }
  }
  lines.push("");
}

console.log(lines.join("\n"));

function percent(part: number, whole: number): string {
  return whole === 0 ? "-" : `${((part / whole) * 100).toFixed(1)}%`;
}
