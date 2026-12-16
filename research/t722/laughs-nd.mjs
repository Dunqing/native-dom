import { createRequire } from "node:module"; const s = createRequire(import.meta.url)("./laughs.js");
const { Window } = await import("/home/user/native-dom/packages/runtime/dist/index.js"); const w = new Window(); const t = performance.now();
try { const d = new w.DOMParser().parseFromString(s, "application/xml"); console.log((performance.now()-t).toFixed(0)+"ms", d.documentElement.nodeName, d.documentElement.textContent.length, d.querySelector("parsererror")?.textContent.slice(0,200)); } catch (e) { console.log("throw", e.message); }
