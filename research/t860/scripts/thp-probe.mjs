// t860: RSS, PSS and AnonHugePages of one process with a window holding N nodes.
// Usage: node --expose-gc thp-probe.mjs <runtime entry> <repeat count>
import { readFileSync } from "node:fs";
const { Window } = await import(process.argv[2]);
const w = new Window({ url: "http://localhost/" });
w.document.body.innerHTML = "<div class=a><span>x</span></div>".repeat(Number(process.argv[3] ?? 0));
globalThis.gc?.();
const roll = readFileSync("/proc/self/smaps_rollup", "utf8");
const kb = (k) => Number(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(roll)?.[1] ?? NaN) / 1024;
const status = readFileSync("/proc/self/status", "utf8");
const thp = /^THP_enabled:\s*(\d)/m.exec(status)?.[1] ?? "n/a";
let hugeMadvised = 0;
const smaps = readFileSync("/proc/self/smaps", "utf8");
for (const block of smaps.split(/\n(?=[0-9a-f]+-)/)) if (/^VmFlags:.*\bhg\b/m.test(block)) hugeMadvised += Number(/^Rss:\s+(\d+)/m.exec(block)[1]) / 1024;
console.log(JSON.stringify({ rss: kb("Rss").toFixed(1), pss: kb("Pss").toFixed(1), anonHuge: kb("AnonHugePages").toFixed(1), rssInMadvHuge: hugeMadvised.toFixed(1), processTHPenabled: thp }));
