import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const core = require("/home/user/native-dom/packages/native-core/native_dom_native_core.linux-x64-gnu.node");
const N = 20000; const keep = [];
const cases = {
  parse: () => core.parseHtmlDocumentNative("", false),
  parseHeld: () => { const d = core.parseHtmlDocumentNative("", false); d.heldChunk(0); d.enableNodeFreeing(); return d; },
  parseHeldLink: () => { const d = core.parseHtmlDocumentNative("", false); d.heldChunk(0); d.enableNodeFreeing(); d.linkChunk(0); return d; },
  parseHeldLinkStatus: () => { const d = core.parseHtmlDocumentNative("", false); d.heldChunk(0); d.enableNodeFreeing(); d.linkChunk(0); d.statusChunk(); return d; },
  ta32k: () => new Uint32Array(8192),
};
for (let r = 0; r < 3; r++) for (const [k, f] of Object.entries(cases)) {
  for (let i = 0; i < 2000; i++) f();
  const t = process.hrtime.bigint(); for (let i = 0; i < N; i++) f(); const dt = Number(process.hrtime.bigint() - t) / N;
  if (r === 2) console.log(k.padEnd(22), (dt / 1000).toFixed(2), "us");
}
