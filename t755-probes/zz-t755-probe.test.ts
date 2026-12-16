import { it } from "vite-plus/test";
import { readFileSync, writeFileSync } from "node:fs";
import { Window } from "../index.js";

const dir = "/tmp/claude-0/s/055256796561/scratchpad/probe/";
it("t755 probe", async () => {
  const window = new Window() as any;
  const out: Record<string, unknown> = {};
  for (const [file, fn] of [["probe.js", "probe"], ["probe2.js", "probe2"]]) {
    const src = readFileSync(dir + file, "utf8").replaceAll("globalThis[", "window[").replace("Object.getOwnPropertyNames(globalThis)", "Object.getOwnPropertyNames(window)");
    const run = new Function("window", `with (window) { ${src}; return ${fn}(); }`);
    try { out[fn] = await run(window); } catch (e) { out[fn] = "probe threw " + String(e); }
  }
  writeFileSync(dir + (process.env.T755_OUT ?? "native.json"), JSON.stringify(out, null, 1));
}, 30000);
