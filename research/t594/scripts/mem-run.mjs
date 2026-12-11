// Wall time, peak PSS and CPU time of a command's whole process tree (Chromium's processes
// included). Samples /proc/<pid>/smaps_rollup every 250 ms. CPU: bash `times` (children of the
// wrapper shell, i.e. every reaped descendant) after the command exits; cross-checked against the
// sampled per-pid utime+stime (sampled misses processes shorter than 250 ms and each process's
// last interval). Appends one JSON line to <out.jsonl>.
//   node mem-run.mjs <out.jsonl> <label> -- <cmd> [args...]
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
const sep = process.argv.indexOf("--");
const [out, label] = process.argv.slice(2, sep);
const cmdArgs = process.argv.slice(sep + 1);
const timesFile = `${os.tmpdir()}/mem-run-times-${process.pid}`;
const TICK = 100; // CLK_TCK
// One pass over /proc: ppid and utime+stime of every process.
function scan() {
  const m = new Map();
  for (const d of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const st = fs.readFileSync(`/proc/${d}/stat`, "utf8");
      const f = st.slice(st.lastIndexOf(")") + 2).split(" ");
      m.set(+d, { ppid: +f[1], cpu: (+f[11] + +f[12]) / TICK });
    } catch {}
  }
  return m;
}
function tree(root, all) {
  const kids = new Map();
  for (const [pid, { ppid }] of all) {
    if (!kids.has(ppid)) kids.set(ppid, []);
    kids.get(ppid).push(pid);
  }
  const o = [root],
    st = [root];
  while (st.length)
    for (const k of kids.get(st.pop()) ?? []) {
      o.push(k);
      st.push(k);
    }
  return o;
}
function pss(pid) {
  try {
    return +(/^Pss:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"))?.[1] ?? 0);
  } catch {
    return 0;
  }
}
const t0 = performance.now();
const child = spawn(
  "bash",
  ["-c", '"$@"; rc=$?; times > "$MEMRUN_TIMES"; exit $rc', "bash", ...cmdArgs],
  { stdio: ["ignore", "inherit", "inherit"], env: { ...process.env, MEMRUN_TIMES: timesFile } }
);
let n = 0,
  peak = 0,
  sum = 0,
  peakProcs = 0,
  pids = [child.pid];
const lastCpu = new Map();
// CPU every 100 ms (a process's last interval is lost when it exits); PSS every 250 ms.
const cpuTimer = setInterval(() => {
  const all = scan();
  pids = tree(child.pid, all);
  for (const p of pids) lastCpu.set(p, all.get(p)?.cpu ?? lastCpu.get(p) ?? 0);
  peakProcs = Math.max(peakProcs, pids.length);
}, 100);
const timer = setInterval(() => {
  let s = 0;
  for (const p of pids) s += pss(p);
  n++;
  sum += s;
  peak = Math.max(peak, s);
}, 250);
const secs = (t) => {
  const m = /(\d+)m([\d.]+)s/.exec(t);
  return m ? +m[1] * 60 + +m[2] : NaN;
};
child.on("exit", (code, signal) => {
  clearInterval(timer);
  clearInterval(cpuTimer);
  const wallS = (performance.now() - t0) / 1000;
  let cpuS = NaN;
  try {
    const [, kids] = fs.readFileSync(timesFile, "utf8").trim().split("\n");
    const [u, s] = kids.trim().split(/\s+/);
    cpuS = secs(u) + secs(s);
    fs.unlinkSync(timesFile);
  } catch {}
  const sampledCpuS = [...lastCpu.values()].reduce((a, b) => a + b, 0);
  const r = {
    label,
    code,
    signal,
    wallS,
    samples: n,
    peakPssMB: Math.round(peak / 1024),
    meanPssMB: Math.round(sum / Math.max(1, n) / 1024),
    peakProcs,
    cpuS: +cpuS.toFixed(2),
    sampledCpuS: +sampledCpuS.toFixed(2),
    cpuUtil: +(Math.max(cpuS, sampledCpuS) / (wallS * os.availableParallelism())).toFixed(3)
  };
  fs.appendFileSync(out, JSON.stringify(r) + "\n");
  console.error("[mem-run] " + JSON.stringify(r));
  process.exit(code ?? 1);
});
