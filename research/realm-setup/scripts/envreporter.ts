import { appendFileSync } from "node:fs";
export default class {
  onTestRunEnd(modules: any[]) {
    const v = modules.map((m) => m.diagnostic().environmentSetupDuration).sort((a, b) => a - b);
    const sum = v.reduce((a, b) => a + b, 0);
    const line = JSON.stringify({ pool: process.env.T730_POOL, env: process.env.T730_ENV ?? "native-dom", n: v.length, sum: Math.round(sum), median: v[v.length >> 1], p25: v[v.length >> 2], p75: v[(3 * v.length) >> 2] });
    appendFileSync(process.env.T730_OUT ?? "/dev/stderr", line + "\n");
  }
}
