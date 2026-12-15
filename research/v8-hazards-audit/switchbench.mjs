// The bundle's createBuiltinHTMLElementWrapper case ladder (ladder.js, returns the case index), timed per
// tag with node names made at run time (not internalized, as asciiUppercase and native strings are)
// and with literal (internalized) names. Usage: node switchbench.mjs <TAG> <computed|literal>
import { readFileSync } from "node:fs";
const ladder = new Function(readFileSync(new URL("./ladder.js", import.meta.url), "utf8") + "\nreturn ladder;")();
const [tag, kind] = process.argv.slice(2);
const name = kind === "literal" ? tag : String.fromCharCode(...[...tag].map((c) => c.charCodeAt(0))); // a fresh, non-internalized string
const OPS = 2e7; let s = 0;
for (let i = 0; i < OPS / 10; i++) s += ladder(name);
const t0 = process.hrtime.bigint(); for (let i = 0; i < OPS; i++) s += ladder(name);
console.log(JSON.stringify({ tag, kind, node: process.version, ns: +(Number(process.hrtime.bigint() - t0) / OPS).toFixed(2), s }));
