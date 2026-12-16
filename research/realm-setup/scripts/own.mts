import { analyzeOwnCost } from "/home/user/monitor-native-dom/src/realworld-own-cost.ts";
const P = "/home/user/native-dom/packages/";
const libs = ["vitest", "runtime", "native-core", "vitest-environment"].map((p) => P + p);
for (const dir of process.argv.slice(2)) {
  const r = analyzeOwnCost(dir, libs);
  console.log(dir.split("/").pop(), Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === "number" ? Math.round(v) : v])));
}
