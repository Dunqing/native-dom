import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const [sideRoot, which] = process.argv.slice(2);
const resolved = createRequire(join(sideRoot, "packages/runtime/package.json")).resolve("@native-dom/runtime");
const { Window } = await import(pathToFileURL(resolved).href);
const window = new Window({ url: "http://localhost:3000/", layout: true });
const { document } = window;
const rows = (n, f) => Array.from({ length: n }, f).join("");
const cases = {
  colspans: `<table style='border-collapse:collapse;border:1px solid'><tr>${rows(100, () => "<td colspan=1000>c</td>")}</tr>${rows(1000, () => "<tr><td style='border:1px solid'>x</td><td>y</td></tr>")}</table>`,
  colspansNoBorder: `<table style='border-collapse:collapse'><tr>${rows(100, () => "<td colspan=1000>c</td>")}</tr>${rows(1000, () => "<tr><td style='border:1px solid'>x</td><td>y</td></tr>")}</table>`,
  rowspan0: `<table><tbody>${rows(3000, () => "<tr><td rowspan=0>a</td><td>b</td></tr>")}</tbody></table>`,
  bigspan: `<table style='border-collapse:collapse;border:1px solid'>${rows(200, () => "<tr><td rowspan=65534 colspan=1000 style='border:1px solid'>a</td></tr>")}</table>`,
};
const t = performance.now();
document.body.innerHTML = cases[which];
const h = document.body.firstChild.getBoundingClientRect().height;
console.log(which, Math.round(performance.now() - t), "ms", "rssMB", Math.round(process.memoryUsage().rss / 1e6), h);
