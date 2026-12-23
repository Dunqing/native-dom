// usage: node --expose-gc time.mjs <sideRoot> <table|notable> <ops>
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const [sideRoot, kind, opsArg] = process.argv.slice(2);
const dir = join(sideRoot, "packages", "runtime");
const resolved = createRequire(join(dir, "package.json")).resolve("@native-dom/runtime");
const { Window } = await import(pathToFileURL(resolved).href);
const window = new Window({ url: "http://localhost:3000/", layout: true });
const { document } = window;
const root = document.createElement("div");
if (kind === "table") {
  root.innerHTML = "<table>" + Array.from({ length: 1000 }, (_, i) => `<tr><td>Row ${i}</td><td>cell with some words</td><td>${i * 7}</td></tr>`).join("") + "</table>";
} else {
  root.innerHTML = Array.from({ length: 1000 }, (_, i) => `<div style="display:flex"><span>Row ${i}</span><p style="margin:2px">cell with some words</p><b>${i * 7}</b></div>`).join("");
}
document.body.appendChild(root);
const target = root.querySelector(kind === "table" ? "tr:nth-child(500) td" : "div:nth-child(500) p");
if (!target.getBoundingClientRect().height) throw new Error("no layout");
const ops = Number(opsArg || 50);
for (let i = 0; i < 5; i++) { root.style.width = 600 + (i & 7) * 10 + "px"; target.getBoundingClientRect(); }
const t = process.hrtime.bigint();
for (let i = 0; i < ops; i++) {
  root.style.width = 600 + (i & 7) * 10 + "px";
  target.getBoundingClientRect().height;
}
const ns = Number(process.hrtime.bigint() - t) / ops;
console.log(JSON.stringify({ kind, usPerOp: +(ns / 1000).toFixed(1), h: target.getBoundingClientRect().height }));
window.close?.();
