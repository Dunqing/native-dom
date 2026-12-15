// Samples every process descended from ROOT_PID: per thread, its name and CPU ticks.
// Writes a summary JSON on SIGTERM/SIGINT or when the root exits.
// usage: node threads-sampler.mjs <root-pid> <out.json> [interval-ms]
import fs from "node:fs";

const [rootPid, out, intervalArg] = process.argv.slice(2);
const interval = Number(intervalArg ?? 250);
const tickHz = 100;
const threads = new Map(); // key pid:tid -> { pid, comm, cmd, cpu }
const procs = new Map(); // pid -> { cmd, maxThreads, kind }

function read(path) {
  try {
    return fs.readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function children() {
  const parent = new Map();
  for (const name of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    const stat = read(`/proc/${name}/stat`);
    if (!stat) continue;
    const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
    parent.set(Number(name), ppid);
  }
  const all = new Set([Number(rootPid)]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [pid, ppid] of parent) {
      if (!all.has(pid) && all.has(ppid)) {
        all.add(pid);
        grew = true;
      }
    }
  }
  return all;
}

function kind(cmd) {
  if (/vitest\.mjs|vitest\/dist\/cli|bin\/vitest|vitest run/.test(cmd)) return "vitest-main";
  if (/workers\/(forks|vmForks)|dist\/workers/.test(cmd)) return "vitest-worker";
  if (/chrom/.test(cmd)) return "chromium";
  if (/node/.test(cmd)) return "node-other";
  return "other";
}

function sample() {
  for (const pid of children()) {
    const cmd = (read(`/proc/${pid}/cmdline`) ?? "").replaceAll("\0", " ").slice(0, 200);
    let tids;
    try {
      tids = fs.readdirSync(`/proc/${pid}/task`);
    } catch {
      continue;
    }
    const p = procs.get(pid) ?? { cmd, kind: kind(cmd), maxThreads: 0 };
    p.maxThreads = Math.max(p.maxThreads, tids.length);
    if (/vitest\.mjs|bin\/vitest|\.pnpm\/vitest@/.test(cmd) && !/--require|pnpm exec|bench:/.test(cmd)) {
      const roll = read(`/proc/${pid}/smaps_rollup`);
      const m = roll && /Pss:\s+(\d+)/.exec(roll);
      if (m) p.maxPssMB = Math.max(p.maxPssMB ?? 0, Number(m[1]) / 1024);
    }
    procs.set(pid, p);
    for (const tid of tids) {
      const stat = read(`/proc/${pid}/task/${tid}/stat`);
      if (!stat) continue;
      const comm = stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
      const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const cpu = (Number(f[11]) + Number(f[12])) / tickHz;
      const key = `${pid}:${tid}`;
      const t = threads.get(key) ?? { pid, comm, cpu: 0 };
      t.cpu = Math.max(t.cpu, cpu);
      t.comm = comm;
      threads.set(key, t);
    }
  }
}

function summary() {
  const byKind = {};
  for (const t of threads.values()) {
    const k = procs.get(t.pid)?.kind ?? "?";
    const group = (byKind[k] ??= { processes: new Set(), byComm: {} });
    group.processes.add(t.pid);
    const c = (group.byComm[t.comm] ??= { threads: 0, cpuS: 0 });
    c.threads += 1;
    c.cpuS = Math.round((c.cpuS + t.cpu) * 100) / 100;
  }
  const result = {};
  for (const [k, g] of Object.entries(byKind)) {
    const maxThreads = Math.max(...[...g.processes].map((pid) => procs.get(pid).maxThreads));
    result[k] = { processes: g.processes.size, maxThreadsPerProcess: maxThreads, byComm: g.byComm };
  }
  const perProcess = [...procs.entries()].map(([pid, p]) => {
    let cpu = 0; const comms = {};
    for (const t of threads.values()) if (t.pid === pid) { cpu += t.cpu; comms[t.comm] = (comms[t.comm] ?? 0) + 1; }
    return { pid, cmd: p.cmd.slice(0, 140), maxThreads: p.maxThreads, maxPssMB: p.maxPssMB && Math.round(p.maxPssMB), cpuS: Math.round(cpu * 100) / 100, comms };
  }).filter((p) => p.cpuS > 0.2).sort((a, b) => b.cpuS - a.cpuS);
  const totalCpuS = Math.round([...threads.values()].reduce((a, t) => a + t.cpu, 0) * 100) / 100;
  fs.writeFileSync(out, JSON.stringify({ totalCpuS, byKind: result, perProcess }, null, 2));
}

const timer = setInterval(() => {
  sample();
  if (!fs.existsSync(`/proc/${rootPid}`)) {
    clearInterval(timer);
    summary();
  }
}, interval);
for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    clearInterval(timer);
    summary();
    process.exit(0);
  });
}
