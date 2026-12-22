// RESEARCH t905: takes each process's native counters once (the last dump by size of
// counter 0) and sums JS call counts over threads.
import fs from "node:fs";
const dir = process.argv[2];
const byPid = new Map();
let calls = 0,
  ns = 0;
for (const f of fs.readdirSync(dir)) {
  const c = JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8"));
  calls += c.calls;
  ns += c.ns;
  const pid = f.split("-")[1];
  if (c.native) {
    const rc = c.native.slice(5);
    const prev = byPid.get(pid);
    if (!prev || rc[0] > prev[0]) byPid.set(pid, rc);
  }
}
const s = new Array(24).fill(0);
for (const rc of byPid.values()) rc.forEach((v, i) => (s[i] += v));
const ms = (x) => (x / 1e6).toFixed(0) + " ms";
console.log(`processes ${byPid.size}, JS read calls ${calls}, read time ${ms(ns)}`);
console.log(
  `flushes ${s[0]} (read ${s[1]}, other ${s[2]}); read flushes with deferred restyles ${s[22]}; reads hitting pending ${s[21]}`
);
console.log(`full world: ${s[3]} restyles, ${ms(s[4])}; in read flushes ${s[5]}, ${ms(s[6])}`);
console.log(
  `lazy: read chain now ${s[7]} ${ms(s[8])}; pending needed by later read ${s[9]} ${ms(s[10])}; pending styled by full-need flush ${s[11]} ${ms(s[12])}; non-read flush restyles ${s[19]} ${ms(s[20])}`
);
console.log(
  `saved: merged ${s[13]} ${ms(s[14])}; removed ${s[15]} ${ms(s[16])}; still pending ${s[17]} ${ms(s[18])}`
);
const lazy = s[8] + s[10] + s[12] + s[20];
console.log(
  `lazy total ${ms(lazy)} vs full ${ms(s[4])}: saving ${ms(s[4] - lazy)} (${((1 - lazy / s[4]) * 100).toFixed(1)}%)`
);
