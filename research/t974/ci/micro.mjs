// One fresh process: optional WebAssembly setup as the 18024db code-cache loader does, then a
// fixed JS workload (compile a 1 MB script without a cache, parse JSON, allocate, run hot code).
// usage: node micro.mjs MODE SCRIPT   MODE: none | module | memory | digest
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
const [mode, scriptPath] = process.argv.slice(2);
const wasm = Buffer.from("AGFzbQEAAAABBwFgA39/fwACCAEBbQFtAgAAAwIBAAcFAQFoAAAK7wEB7AEBBH4gAq1C05GMrYjR2p8khSEDQsTmwZvgxeKMEyEEQtDj/MyihM6EpH8hBUKJ2bnijtO+lwghBgNAIAMgACkAAIUiAyADQg2GhSIDIANCB4iFIgMgA0IRhoUhAyAEIAApAAiFIgQgBEINhoUiBCAEQgeIhSIEIARCEYaFIQQgBSAAKQAQhSIFIAVCDYaFIgUgBUIHiIUiBSAFQhGGhSEFIAYgACkAGIUiBiAGQg2GhSIGIAZCB4iFIgYgBkIRhoUhBiAAQSBqIgAgAUkNAAsgASADNwAAIAEgBDcACCABIAU3ABAgASAGNwAYCw==", "base64");
const source = readFileSync(scriptPath, "latin1");
const t0 = performance.now();
if (mode === "module" || mode === "digest") globalThis.mod = new WebAssembly.Module(wasm);
if (mode === "memory" || mode === "digest") {
  const size = 1_100_000;
  const memory = new WebAssembly.Memory({ initial: Math.ceil((size + 64) / 65536) });
  globalThis.mem = memory;
  if (mode === "digest") {
    new Uint8Array(memory.buffer, 0, size).fill(7);
    const { h } = new WebAssembly.Instance(globalThis.mod, { m: { m: memory } }).exports;
    h(0, size & ~31, size);
  }
}
const t1 = performance.now();
new Script(source + "\n//" + process.pid, { filename: "w.js" });
const t2 = performance.now();
const json = JSON.stringify(Array.from({ length: 50_000 }, (_, i) => ({ i, s: "x" + i, a: [i, i + 1] })));
for (let k = 0; k < 5; k++) JSON.parse(json);
const t3 = performance.now();
let keep = [];
for (let i = 0; i < 2_000_000; i++) { keep.push({ i, n: null }); if (keep.length > 50_000) keep = []; }
const t4 = performance.now();
let acc = 0;
for (let i = 0; i < 30_000_000; i++) acc = (acc + Math.imul(i, 2654435761)) | 0;
const t5 = performance.now();
console.log(JSON.stringify({ mode, setup: t1 - t0, compile: t2 - t1, json: t3 - t2, alloc: t4 - t3, hot: t5 - t4, acc }));
