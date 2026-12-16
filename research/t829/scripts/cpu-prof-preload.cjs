// Preload (NODE_OPTIONS=--require) that CPU-profiles Vitest fork workers.
// Vitest stops forks with SIGTERM, which skips --cpu-prof's write at exit, so
// this profiles in process and writes on SIGTERM or exit.
//   T694_PROF_DIR=<dir> NODE_OPTIONS="--require <this file>"
const dir = process.env.T694_PROF_DIR;
if (dir && process.env.T829_ARGV) require("node:fs").appendFileSync(dir + "/argv.txt", process.pid + " " + JSON.stringify(process.argv.slice(0, 3)) + "\n");
if (dir && /vitest\/dist\/workers\//.test(process.argv[1] ?? "")) {
  const inspector = require("node:inspector");
  const fs = require("node:fs");
  const session = new inspector.Session();
  session.connect();
  session.post("Profiler.enable");
  session.post("Profiler.setSamplingInterval", { interval: Number(process.env.T694_PROF_US ?? 500) });
  session.post("Profiler.start");
  let written = false;
  const write = () => {
    if (written) return;
    written = true;
    session.post("Profiler.stop", (err, { profile } = {}) => {
      if (!err && profile) fs.writeFileSync(`${dir}/fork-${process.pid}.cpuprofile`, JSON.stringify(profile));
    });
  };
  process.on("exit", write);
  process.on("SIGTERM", () => { write(); process.exit(0); });
}
