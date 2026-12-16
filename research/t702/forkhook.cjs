// Counts realm-fork (vmForks.js) and node-fork (forks.js) starts: appends one line per start
// to $T702_FORK_LOG. Loaded through NODE_OPTIONS in every Node process of a run.
const log = process.env.T702_FORK_LOG;
const script = process.argv[1] || "";
if (log && /workers[\\/](vm)?[fF]orks\.js$/.test(script)) {
  require("fs").appendFileSync(log, (/vmForks/.test(script) ? "vm" : "node") + " " + process.pid + "\n");
}
