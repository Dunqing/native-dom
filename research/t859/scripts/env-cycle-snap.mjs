// t859: what a Vitest environment setup+teardown cycle leaves behind. Snapshots after A and A+B cycles.
// usage: node --expose-gc env-cycle-snap.mjs <@native-dom/vitest environment entry> <outdir> [A] [B]
import v8 from "node:v8";
const [, , entry, out, aArg, bArg] = process.argv;
const { default: environment } = await import(entry);
const cycle = async () => { const { teardown } = await environment.setup(globalThis, {}); await teardown(globalThis); await new Promise((r) => setImmediate(r)); };
const gc = async () => { for (let i = 0; i < 4; i++) { globalThis.gc(); await new Promise((r) => setImmediate(r)); } };
for (let i = 0; i < Number(aArg ?? 5); i++) await cycle();
await gc(); const h1 = process.memoryUsage().heapUsed; v8.writeHeapSnapshot(`${out}/a.heapsnapshot`);
for (let i = 0; i < Number(bArg ?? 50); i++) await cycle();
await gc(); const h2 = process.memoryUsage().heapUsed; v8.writeHeapSnapshot(`${out}/b.heapsnapshot`);
console.log(JSON.stringify({ perCycle: (h2 - h1) / Number(bArg ?? 50) }));
