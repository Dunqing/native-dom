// Diagnostics only. Record native libraries as they load, without full paths.
const { appendFileSync } = require("node:fs");
const { basename } = require("node:path");
const { threadId } = require("node:worker_threads");
const log = (name) =>
  appendFileSync(process.env.MAC_OUT + ".loads", [process.pid, threadId, name].join(",") + "\n");
log("start");
const original = process.dlopen;
process.dlopen = function (module, file, ...args) {
  const result = original.call(this, module, file, ...args);
  log(basename(file));
  const version = String(file).match(/binding-darwin-arm64@([\d.]+(?:-rc\.\d+)?)/);
  if (version) log("version-" + version[1]);
  if (process.env.MAC_DIAG === "diag-ps" && /rolldown-binding|native_dom_native_core/.test(file)) {
    const ps = require("node:child_process").execFileSync("ps", ["-M", String(process.pid)], {
      encoding: "utf8"
    });
    log("ps-" + (ps.trim().split("\n").length - 1));
  }
  return result;
};
// Identify the large translation suite without recording test text or file paths.
if (process.send && process.env.MAC_DIAG !== "diag") {
  process.on("message", (message) => {
    if (
      message?.__vitest_worker_request__ &&
      message.type === "run" &&
      message.context.files.some((f) => f.filepath.endsWith("/lang/translations.test.ts"))
    )
      log("translations");
  });
}
