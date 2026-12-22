// t859: resident anon memory by mapping size class, threads and V8 heap, after loading a DOM and rendering.
// usage: node --expose-gc anon-buckets.mjs <native|happy|none> <entry>
import { readFileSync, readdirSync } from "node:fs";
import v8 from "node:v8";
const [, , which, entry] = process.argv;
if (which === "native") { const { Window } = await import(entry); const w = new Window({ url: "http://localhost/" }); w.document.body.innerHTML = "<div class=a><span>x</span></div>".repeat(2000); w.getComputedStyle(w.document.body.firstChild).color; globalThis.keep = w; }
if (which === "happy") { const { Window } = await import(entry); const w = new Window({ url: "http://localhost/" }); w.document.body.innerHTML = "<div class=a><span>x</span></div>".repeat(2000); w.getComputedStyle(w.document.body.firstChild).color; globalThis.keep = w; }
globalThis.gc(); await new Promise((r) => setTimeout(r, 200)); globalThis.gc();
const buckets = {}; let cur;
for (const line of readFileSync("/proc/self/smaps", "utf8").split("\n")) {
  const m = /^([0-9a-f]+)-([0-9a-f]+) \S+ \S+ \S+ \S+\s*(.*)$/.exec(line);
  if (m) { const mib = (parseInt(m[2], 16) - parseInt(m[1], 16)) / 2 ** 20; cur = m[3] ? (m[3].startsWith("[") ? m[3] : "file") : mib >= 1000 ? "anon 1G" : mib === 32 ? "anon 32M" : mib >= 60 && mib <= 64 ? "anon ~64M" : mib >= 1.9 && mib <= 8.1 ? "anon 2-8M" : mib < 1.9 ? "anon <2M" : "anon other " + Math.round(mib) + "M"; }
  else if (line.startsWith("Rss:")) buckets[cur] = (buckets[cur] ?? 0) + Number(line.split(/\s+/)[1]) / 1024;
}
const h = v8.getHeapStatistics();
console.log(which, "threads", readdirSync("/proc/self/task").length, "v8phys", (h.total_physical_size / 2 ** 20).toFixed(1), "malloced", (h.malloced_memory / 2 ** 20).toFixed(1), Object.entries(buckets).filter(([, v]) => v > 0.3).map(([k, v]) => `${k}:${v.toFixed(1)}`).join("  "));
