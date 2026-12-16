import { analyzeOwnCost } from "/home/user/monitor-native-dom/src/realworld-own-cost.ts";
import { realpathSync, readdirSync } from "node:fs";
const base = process.env.ND_BASE!;
const libs = readdirSync(base).map((p) => realpathSync(base + p));
for (const dir of process.argv.slice(2)) {
  const r = analyzeOwnCost(dir, libs);
  console.log(dir.split("/").slice(-2).join("/"), ["workerCpuMs","environmentSetupCpuMs","domCpuMs","domSelfCpuMs","domInEnvironmentSetupCpuMs"].map((k) => `${k}=${Math.round((r as any)[k])}`).join(" "));
}
