import { appendFileSync } from "node:fs";
export default class {
  start = 0;
  onTestRunStart() { this.start = performance.now(); }
  onTestRunEnd(modules: any[]) {
    const v = modules.map((m) => m.diagnostic().environmentSetupDuration).sort((a, b) => a - b);
    const sum = v.reduce((a, b) => a + b, 0);
    const line = JSON.stringify({ label: process.env.T779_LABEL, n: v.length, wallMs: Math.round(performance.now() - this.start), envSum: Math.round(sum), median: +v[v.length >> 1].toFixed(2), p25: +v[v.length >> 2].toFixed(2), p75: +v[(3 * v.length) >> 2].toFixed(2) });
    appendFileSync(process.env.T779_OUT ?? "/dev/stderr", line + "\n");
  }
}
