import { Worker } from "node:worker_threads";
import { once } from "node:events";
import { createRequire } from "node:module";
const req = createRequire(process.cwd() + "/packages/lexical/package.json");
const prettier = req.resolve("prettier");
const rss = () => Math.round(process.memoryUsage().rss / 1048576);
const r0 = rss(); const ws = [];
for (let i = 1; i <= 12; i++) {
  const w = new Worker(`const {parentPort}=require("node:worker_threads");import(${JSON.stringify(prettier)}).then(async p=>{await (p.format??p.default.format)("const a = {b:1}",{parser:"babel"});parentPort.postMessage(1);parentPort.on("message",()=>{})})`, { eval: true });
  w.unref(); await once(w, "message"); ws.push(w);
  if (i % 4 === 0) console.log(`${i} idle prettier threads: rss +${rss() - r0} MB`);
}
process.exit(0);
