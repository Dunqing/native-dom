// Alternative to the case ladder: one Map lookup from node name to a constructor index.
// Usage: node mapbench.mjs <TAG>
import { readFileSync } from "node:fs";
const names = [...readFileSync(new URL("./ladder.js", import.meta.url), "utf8").matchAll(/case "([A-Z0-9]+)"/g)].map((m) => m[1]);
const table = new Map(names.map((n, i) => [n, i + 1]));
const lookup = (nodeName) => table.get(nodeName) ?? 0;
const tag = process.argv[2];
const name = String.fromCharCode(...[...tag].map((c) => c.charCodeAt(0)));
const OPS = 2e7; let s = 0;
for (let i = 0; i < OPS / 10; i++) s += lookup(name);
const t0 = process.hrtime.bigint(); for (let i = 0; i < OPS; i++) s += lookup(name);
console.log(JSON.stringify({ tag, node: process.version, ns: +(Number(process.hrtime.bigint() - t0) / OPS).toFixed(2), s }));
