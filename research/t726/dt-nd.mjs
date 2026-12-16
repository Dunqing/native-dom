import { createRequire } from "node:module"; const require = createRequire(import.meta.url);
const dt = require("./dt.js"); const { Window } = await import("/home/user/native-dom/packages/runtime/dist/index.js");
const w = new Window();
for (const [N,R] of JSON.parse(process.argv[2])) { const t = performance.now(); const d = new w.DOMParser().parseFromString(dt(N,R), "application/xml");
console.log(N,R,(performance.now()-t).toFixed(0)+"ms", d.documentElement.nodeName, d.querySelector("parsererror")?.textContent.slice(40,150) ?? ""); }
