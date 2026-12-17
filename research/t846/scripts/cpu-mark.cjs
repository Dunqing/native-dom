// Preloaded in every Node process of a run: Vitest fork workers (process.send exists) append
// their own CPU time (user+sys, ms) to $T846_CPU_FILE when they exit or receive SIGTERM.
const fs = require("node:fs");
const file = process.env.T846_CPU_FILE;
if (file && typeof process.send === "function") {
  let done = false;
  const write = () => {
    if (done) return; done = true;
    const u = process.cpuUsage();
    fs.appendFileSync(file, JSON.stringify({ pid: process.pid, node: process.version, user: u.user / 1000, sys: u.system / 1000 }) + "\n");
  };
  process.on("exit", write);
  process.on("SIGTERM", () => { write(); process.exit(0); });
}
