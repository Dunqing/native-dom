// usage: node blocks.mjs <sideRoot> <plain|floats> <ops>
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
const section = (i) => `<section style="margin:4px 0;padding:2px"><h3 style="margin:2px 0">Heading ${i}</h3><p style="margin:2px 0">Some paragraph text ${i} with a few words in it.</p><div><div style="padding:1px"><div>nested ${i}</div><div>more</div></div><ul style="margin:0"><li>one</li><li>two</li></ul></div></section>`;
const floatHead = kind === "floats" ? `<div style="float:left;width:120px;height:40px"></div>` : "";
root.innerHTML = floatHead + Array.from({ length: 1500 }, (_, i) => section(i)).join("");
document.body.appendChild(root);
const target = root.querySelector("section:nth-child(700) p");
if (!target.getBoundingClientRect().height) throw new Error("no layout");
const ops = Number(opsArg || 5);
for (let i = 0; i < ops; i++) {
  root.style.width = 600 + (i & 7) * 10 + "px";
  target.getBoundingClientRect().height;
}
console.log(JSON.stringify({ kind, h: target.getBoundingClientRect().height, y: target.getBoundingClientRect().y }));
