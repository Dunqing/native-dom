// One fresh process: optional WebAssembly setup as the 18024db code-cache loader does, then a
// fixed JS workload (compile a 1 MB script without a cache, parse JSON, allocate, run hot code).
// usage: node micro.mjs MODE SCRIPT   MODE: none | module | memory | digest | memory64 | zlib | jsdigest
import { readFileSync } from "node:fs";
import { Script } from "node:vm";
const [mode, scriptPath] = process.argv.slice(2);
const wasm = Buffer.from(
  "AGFzbQEAAAABBwFgA39/fwACCAEBbQFtAgAAAwIBAAcFAQFoAAAK7wEB7AEBBH4gAq1C05GMrYjR2p8khSEDQsTmwZvgxeKMEyEEQtDj/MyihM6EpH8hBUKJ2bnijtO+lwghBgNAIAMgACkAAIUiAyADQg2GhSIDIANCB4iFIgMgA0IRhoUhAyAEIAApAAiFIgQgBEINhoUiBCAEQgeIhSIEIARCEYaFIQQgBSAAKQAQhSIFIAVCDYaFIgUgBUIHiIUiBSAFQhGGhSEFIAYgACkAGIUiBiAGQg2GhSIGIAZCB4iFIgYgBkIRhoUhBiAAQSBqIgAgAUkNAAsgASADNwAAIAEgBDcACCABIAU3ABAgASAGNwAYCw==",
  "base64"
);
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
if (mode === "memory64") {
  globalThis.mem = new WebAssembly.Memory({ initial: 17n, address: "i64" });
}
if (mode === "zlib") {
  const { crc32 } = process.getBuiltinModule("node:zlib");
  globalThis.d = crc32(Buffer.alloc(1_100_000, 7));
}
if (mode === "jsdigest") {
  // Four 32-bit xorshift lanes over the bytes as Int32 words, as a JS stand-in for the digest.
  const words = new Int32Array(new ArrayBuffer(1_100_032));
  new Uint8Array(words.buffer).fill(7, 0, 1_100_000);
  let a = 0x243f6a88 | 0,
    b = 0x85a308d3 | 0,
    c = 0x13198a2e | 0,
    e = 0x03707344 | 0;
  for (let i = 0; i < words.length; i += 4) {
    a ^= words[i];
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    b ^= words[i + 1];
    b ^= b << 13;
    b ^= b >>> 17;
    b ^= b << 5;
    c ^= words[i + 2];
    c ^= c << 13;
    c ^= c >>> 17;
    c ^= c << 5;
    e ^= words[i + 3];
    e ^= e << 13;
    e ^= e >>> 17;
    e ^= e << 5;
  }
  globalThis.d = [a, b, c, e];
}
const t1 = performance.now();
new Script(source + "\n//" + process.pid, { filename: "w.js" });
const t2 = performance.now();
const json = JSON.stringify(
  Array.from({ length: 50_000 }, (_, i) => ({ i, s: "x" + i, a: [i, i + 1] }))
);
for (let k = 0; k < 5; k++) JSON.parse(json);
const t3 = performance.now();
let keep = [];
for (let i = 0; i < 2_000_000; i++) {
  keep.push({ i, n: null });
  if (keep.length > 50_000) keep = [];
}
const t4 = performance.now();
let acc = 0;
for (let i = 0; i < 30_000_000; i++) acc = (acc + Math.imul(i, 2654435761)) | 0;
const t5 = performance.now();
console.log(
  JSON.stringify({
    mode,
    setup: t1 - t0,
    compile: t2 - t1,
    json: t3 - t2,
    alloc: t4 - t3,
    hot: t5 - t4,
    acc
  })
);
