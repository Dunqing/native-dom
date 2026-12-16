// t829: CPU-profiles a Vitest fork worker when /home/user/t829/prof-dir.txt names a directory.
// Imported first by the suite's patched dist/workers/{forks,vmForks}.js (patch-worker-entry.sh).
// Vitest stops forks with SIGTERM, which skips --cpu-prof's write, so this profiles in process,
// in chunks of T829_CHUNK_MS (default 15 s), so a long worker's profile never gets too large.
const fs = require("node:fs");
let dir = "";
try { dir = fs.readFileSync("/home/user/t829/prof-dir.txt", "utf8").trim(); } catch {}
if (dir) {
  const log = (m) => fs.appendFileSync(`${dir}/hook.log`, `${m}\n`);
  log(`start ${process.pid} ${process.argv[1]}`);
  const inspector = require("node:inspector");
  const session = new inspector.Session();
  session.connect();
  session.post("Profiler.enable");
  session.post("Profiler.setSamplingInterval", { interval: Number(process.env.T829_PROF_US ?? 500) });
  session.post("Profiler.start");
  let chunk = 0;
  let done = false;
  const flush = (restart) => {
    session.post("Profiler.stop", (err, res) => {
      if (err || !res?.profile) log(`stop-error ${process.pid} ${err?.message ?? "no profile"}`);
      else {
        try { fs.writeFileSync(`${dir}/fork-${process.pid}-${chunk++}.cpuprofile`, JSON.stringify(res.profile)); }
        catch (e) { log(`write-error ${process.pid} ${e.message}`); }
      }
      if (restart) session.post("Profiler.start");
    });
  };
  const timer = setInterval(() => flush(true), Number(process.env.T829_CHUNK_MS ?? 15000));
  timer.unref();
  const end = (why) => { if (done) return; done = true; clearInterval(timer); flush(false); log(`exit ${process.pid} ${why} chunks=${chunk}`); };
  process.on("exit", (c) => end(`code ${c}`));
  process.on("SIGTERM", () => { end("SIGTERM"); process.exit(0); });
  process.on("disconnect", () => end("disconnect"));
}
