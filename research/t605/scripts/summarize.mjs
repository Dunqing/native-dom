// node summarize.mjs <data dir>: medians over rounds r1..r3 (r0 = eligibility run, discarded as first in a fresh root)
import fs from "node:fs";
const d = process.argv[2];
const rows = fs.readFileSync(`${d}/bm.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
for (const side of ["chromium", "ndD", "ndR", "ndR2"]) {
  const rs = rows.filter((r) => r.label.endsWith(" " + side) && !r.label.startsWith("r0"));
  const cnt = new Set(rs.map((r) => { const j = JSON.parse(fs.readFileSync(`${d}/${r.label.split(" ")[0]}-umbraco-ui-${side}.json`)); return `${j.numPassedTests}/${j.numFailedTests}/${j.numPendingTests + j.numTodoTests}`; }));
  console.log(side, "wall", rs.map((r) => r.wallS.toFixed(1)).join(","), "med", med(rs.map((r) => r.wallS)).toFixed(1), "cpu", med(rs.map((r) => r.cpuS)).toFixed(1), "pss", rs.map((r) => r.peakPssMB).join(","), "med", med(rs.map((r) => r.peakPssMB)), "counts", [...cnt].join(";"));
}
