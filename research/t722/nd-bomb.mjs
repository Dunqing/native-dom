import { createRequire } from "node:module"; const require = createRequire(import.meta.url);
const bomb = require("./bomb.js");
const { Window } = await import("/home/user/native-dom/packages/runtime/dist/index.js");
const w = new Window();
for (const [N,R] of JSON.parse(process.argv[2])) {
  const t = performance.now(); let r;
  try { const d = new w.DOMParser().parseFromString(bomb(N,R), "application/xml");
    r = d.documentElement.nodeName + " len=" + d.documentElement.textContent.length + " " + (d.querySelector("parsererror")?.textContent.slice(0,120) ?? ""); }
  catch (e) { r = "throw " + e.message; }
  console.log(N, R, (performance.now()-t).toFixed(0)+"ms", r, "rss", (process.memoryUsage().rss/2**20|0)+"MB");
}
