// t982 probe: logs each Node process's start and exit (wall, CPU, RSS, heap, GC time) to $T982_PROBE.
const out = process.env.T982_PROBE;
if (out) {
  const fs = require('node:fs');
  const { performance, PerformanceObserver } = require('node:perf_hooks');
  const t0 = Date.now();
  let gcMs = 0, gcMajorMs = 0, gcCount = 0, gcMajor = 0;
  try {
    const obs = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        gcMs += e.duration; gcCount++;
        // NODE_PERFORMANCE_GC_MAJOR = 4
        const kind = e.detail ? e.detail.kind : e.kind;
        if (kind === 4) { gcMajorMs += e.duration; gcMajor++; }
      }
    });
    obs.observe({ entryTypes: ['gc'] });
    obs.unref?.();
  } catch {}
  const role = process.send ? 'child' : 'main';
  const write = (rec) => { try { fs.appendFileSync(out, JSON.stringify(rec) + '\n'); } catch {} };
  write({ ev: 'start', pid: process.pid, ppid: process.ppid, role, t: t0, boot_ms: Math.round(performance.now()) });
  process.on('exit', () => {
    const ru = process.resourceUsage();
    const m = process.memoryUsage();
    write({ ev: 'exit', pid: process.pid, role, t: Date.now(), life_ms: Date.now() - t0,
      cpu_ms: Math.round((ru.userCPUTime + ru.systemCPUTime) / 1000), maxrss_mb: Math.round(ru.maxRSS / 1024),
      rss_mb: Math.round(m.rss / 1048576), heap_mb: Math.round(m.heapUsed / 1048576),
      gc_ms: Math.round(gcMs), gc_major_ms: Math.round(gcMajorMs), gc_n: gcCount, gc_major_n: gcMajor });
  });
}
