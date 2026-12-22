// t859: does the runtime write and reuse its code cache? Run twice; prints cache files and load time.
import { readdirSync, existsSync } from "node:fs";
const t0 = performance.now();
const { Window } = await import(process.argv[2]);
const t1 = performance.now();
const w = new Window({ url: "http://localhost/" });
w.document.body.innerHTML = "<p>x</p>";
await new Promise((r) => setTimeout(r, 20));
w.close();
await new Promise((r) => setTimeout(r, 20));
const dirs = process.argv.slice(3);
console.log(JSON.stringify({ importMs: Math.round(t1 - t0), caches: dirs.map((d) => existsSync(d) ? readdirSync(d) : null) }));
