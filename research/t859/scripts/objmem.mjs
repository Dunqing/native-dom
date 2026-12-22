// Bytes per live object on a fixture: JS heap, reported external and RSS growth per object.
// Usage: node --expose-gc objmem.mjs <runtime dist index.js> <scenario> [n]
// One scenario per process. RSS - heap growth approximates native memory (store, Stylo, layout).
import { readFileSync } from "node:fs";
import v8 from "node:v8";
import { createRequire } from "node:module";
const live = process.env.T859_BINDING ? createRequire(import.meta.url)(process.env.T859_BINDING) : null;
const rust = () => (live?.rustLiveBytes ? live.rustLiveBytes()[0] : 0);
const phys = () => v8.getHeapStatistics().total_physical_size;
const [, , runtimePath, scenario, nArg] = process.argv;
const n = Number(nArg ?? 20000);
const { Window } = await import(runtimePath);
const gc = async () => { for (let i = 0; i < 4; i++) { globalThis.gc(); await new Promise((r) => setImmediate(r)); } };
const rssKb = () => { const m = /VmRSS:\s+(\d+)/.exec(readFileSync("/proc/self/status", "utf8")); return Number(m[1]); };
const layout = /layout|box|span|empty/.test(scenario);
const window = new Window({ url: "http://localhost:3000/", ...(layout ? { layout: true } : {}) });
const { document } = window;
const root = document.createElement("div");
document.body.appendChild(root);
const held = new Array(n).fill(0);
const listener = () => {};
const text = "hello world";
const longText = "x".repeat(200);
// Warm every path once so code and shape setup isn't counted.
{
  const w = document.createElement("div"); w.setAttribute("data-x", "1"); w.addEventListener("click", listener);
  w.style.color = "red"; w.className = "a b"; w.classList.contains("a"); root.appendChild(w);
  w.appendChild(document.createTextNode("warm")).data; window.getComputedStyle(w).color;
  if (layout) w.getBoundingClientRect(); w.remove();
}
const ext = () => (typeof document.reportedExternalMemory === "function" ? document.reportedExternalMemory() : (document._native?.reportedExternalMemory?.() ?? 0));
await gc();
const before = { heap: process.memoryUsage().heapUsed, rss: rssKb() * 1024, ext: ext(), phys: phys(), rust: rust() };
const scenarios = {
  "native-div"() { root.innerHTML = "<div></div>".repeat(n); },
  "parsed-div-wrapped"() { root.innerHTML = "<div></div>".repeat(n); const c = root.children; for (let i = 0; i < n; i++) held[i] = c[i]; },
  "div"() { for (let i = 0; i < n; i++) held[i] = root.appendChild(document.createElement("div")); },
  "div-unheld"() { for (let i = 0; i < n; i++) root.appendChild(document.createElement("div")); },
  "text"() { for (let i = 0; i < n; i++) held[i] = root.appendChild(document.createTextNode(text)); },
  "text-read"() { for (let i = 0; i < n; i++) { const t = root.appendChild(document.createTextNode(text)); t.data; held[i] = t; } },
  "text-long"() { for (let i = 0; i < n; i++) held[i] = root.appendChild(document.createTextNode(longText + i)); },
  "text-long-read"() { for (let i = 0; i < n; i++) { const t = root.appendChild(document.createTextNode(longText + i)); t.data; held[i] = t; } },
  "parsed-text-read"() { root.innerHTML = "<b>hello world</b>".repeat(n); const c = root.children; for (let i = 0; i < n; i++) { const t = c[i].firstChild; t.data; held[i] = t; } },
  "div-attr1"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.setAttribute("data-x", "v"); held[i] = root.appendChild(e); } },
  "div-attr3"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.setAttribute("data-x", "v"); e.setAttribute("id", "id" + i); e.setAttribute("title", "t"); held[i] = root.appendChild(e); } },
  "div-id"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.setAttribute("id", "id" + i); held[i] = root.appendChild(e); } },
  "div-title"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.setAttribute("title", "t"); held[i] = root.appendChild(e); } },
  "div-classlist-empty"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.classList.contains("a"); held[i] = root.appendChild(e); } },
  "div-classlist-add"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.classList.add("a"); held[i] = root.appendChild(e); } },
  "div-style-read"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.style; held[i] = root.appendChild(e); } },
  "div-style-setprop"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.style.setProperty("color", "red"); held[i] = root.appendChild(e); } },
  "div-style2"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.style.color = "red"; e.style.width = "10px"; held[i] = root.appendChild(e); } },
  "div-styled-flush"() { for (let i = 0; i < n; i++) held[i] = root.appendChild(document.createElement("div")); window.getComputedStyle(held[n - 1]).color; },
  "div-attrnode"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.setAttribute("data-x", "v"); e.getAttributeNode("data-x"); held[i] = root.appendChild(e); } },
  "div-class"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.className = "a b"; held[i] = root.appendChild(e); } },
  "div-classlist"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.className = "a b"; e.classList.contains("a"); held[i] = root.appendChild(e); } },
  "div-listener1"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.addEventListener("click", listener); held[i] = root.appendChild(e); } },
  "div-listener3"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.addEventListener("click", listener); e.addEventListener("keydown", listener); e.addEventListener("focus", listener); held[i] = root.appendChild(e); } },
  "div-listener-2same"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.addEventListener("click", listener); e.addEventListener("click", () => {}); held[i] = root.appendChild(e); } },
  "div-onclick"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.onclick = listener; held[i] = root.appendChild(e); } },
  "div-style"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.style.color = "red"; held[i] = root.appendChild(e); } },
  "div-styleattr"() { for (let i = 0; i < n; i++) { const e = document.createElement("div"); e.setAttribute("style", "color: red"); held[i] = root.appendChild(e); } },
  "div-computed"() { for (let i = 0; i < n; i++) { const e = root.appendChild(document.createElement("div")); window.getComputedStyle(e).color; held[i] = e; } },
  "div-box"() { for (let i = 0; i < n; i++) held[i] = root.appendChild(document.createElement("div")); held[0].getBoundingClientRect(); },
  "div-box-noread"() { for (let i = 0; i < n; i++) held[i] = root.appendChild(document.createElement("div")); },
  "span-box"() { const p = root.appendChild(document.createElement("p")); for (let i = 0; i < n; i++) { const s = document.createElement("span"); s.textContent = "w"; held[i] = p.appendChild(s); } p.getBoundingClientRect(); },
  "span-box-noread"() { const p = root.appendChild(document.createElement("p")); for (let i = 0; i < n; i++) { const s = document.createElement("span"); s.textContent = "w"; held[i] = p.appendChild(s); } },
  "empty-span-box"() { const p = root.appendChild(document.createElement("p")); for (let i = 0; i < n; i++) held[i] = p.appendChild(document.createElement("span")); p.getBoundingClientRect(); },
  "empty-span-box-noread"() { const p = root.appendChild(document.createElement("p")); for (let i = 0; i < n; i++) held[i] = p.appendChild(document.createElement("span")); },
  "div-rect-each"() { for (let i = 0; i < n; i++) held[i] = root.appendChild(document.createElement("div")); for (let i = 0; i < n; i++) held[i].getBoundingClientRect(); },
};
const run = scenarios[scenario];
if (!run) throw new Error("unknown scenario " + scenario);
run();
await gc();
const after = { heap: process.memoryUsage().heapUsed, rss: rssKb() * 1024, ext: ext(), phys: phys(), rust: rust() };
const per = (k) => Math.round((after[k] - before[k]) / n);
console.log(JSON.stringify({ scenario, n, heapB: per("heap"), rssB: per("rss"), extB: per("ext"), physB: per("phys"), rustB: per("rust"), rssMinusPhysB: per("rss") - per("phys") }));
window.close?.();
