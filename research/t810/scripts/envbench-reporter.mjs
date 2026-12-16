import { appendFileSync } from "node:fs";
export default class {
  onTestRunEnd(modules) {
    const env = modules.map((m) => m.diagnostic().environmentSetupDuration).sort((a, b) => a - b);
    const prep = modules.map((m) => m.diagnostic().prepareDuration).sort((a, b) => a - b);
    const med = (a) => a[a.length >> 1];
    appendFileSync(process.env.OUT, JSON.stringify({ side: process.env.SIDE, pool: process.env.POOL, envMedian: med(env), envMean: env.reduce((s, x) => s + x, 0) / env.length, prepMedian: med(prep) }) + "\n");
  }
}
