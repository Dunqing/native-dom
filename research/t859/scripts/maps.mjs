// t859: anon mappings of a process with a window open: size, Rss, to tell mimalloc's arena from V8 and glibc.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const live = createRequire(import.meta.url)(process.env.T859_BINDING);
const { Window } = await import(process.argv[2]);
const w = new Window({ url: "http://localhost/" });
w.document.body.innerHTML = "<div><span>x</span></div>".repeat(Number(process.argv[3] ?? 0));
globalThis.gc?.();
const text = readFileSync("/proc/self/smaps", "utf8");
const maps = []; let cur;
for (const line of text.split("\n")) {
  const m = /^([0-9a-f]+)-([0-9a-f]+) (\S+) \S+ \S+ \S+\s*(.*)$/.exec(line);
  if (m) { cur = { size: (parseInt(m[2], 16) - parseInt(m[1], 16)) / 2 ** 20, perm: m[3], path: m[4], rss: 0 }; maps.push(cur); }
  else if (line.startsWith("Rss:")) cur.rss = Number(line.split(/\s+/)[1]) / 1024;
}
const anon = maps.filter((m) => !m.path && m.rss > 0.5).sort((a, b) => b.rss - a.rss).slice(0, 12);
console.log(JSON.stringify({ rustLive: live.rustLiveBytes()[0] / 2 ** 20, mi: live.mimallocProcessInfo().map((x) => Math.round(x / 2 ** 20)), anon: anon.map((m) => `${m.size.toFixed(1)}M rss ${m.rss.toFixed(1)} ${m.perm}`) }));
