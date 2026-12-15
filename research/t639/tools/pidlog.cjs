// t639: records each Node process a suite run starts (pid, ppid, argv), to count realm-pool worker forks.
const dir = process.env.T639_PIDLOG;
if (dir) {
  try {
    require("node:fs").appendFileSync(
      `${dir}/procs.txt`,
      `${process.pid} ${process.ppid} ${Date.now()} ${JSON.stringify(process.argv.slice(1, 3))}\n`
    );
  } catch {}
}
