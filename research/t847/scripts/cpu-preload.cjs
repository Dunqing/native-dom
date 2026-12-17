// t847: append this process's CPU time at exit (pid, ppid, user+system ms, argv)
const fs = require("node:fs");
process.on("exit", () => {
  const u = process.cpuUsage();
  try { fs.appendFileSync(process.env.T847_CPU_LOG, `${process.pid} ${process.ppid} ${((u.user + u.system) / 1000).toFixed(0)} ${process.argv.slice(1).join(" ").slice(0, 160)}\n`); } catch {}
});
