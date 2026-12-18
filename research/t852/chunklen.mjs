// Prints the link chunk length of the binding @native-dom/runtime loads (8192: 1024-node chunks, 2048: 256-node).
import { createRequire } from "node:module";
const req = createRequire(process.cwd() + "/package.json");
const rt = req.resolve("@native-dom/runtime");
const p = createRequire(rt).resolve("@native-dom/native-core");
const fs = await import("node:fs");
const m = createRequire(rt)("@native-dom/native-core");
const d = new m.NativeDocument();
console.log(fs.realpathSync(p), "linkChunk(0).length =", d.linkChunk(0)?.length);
