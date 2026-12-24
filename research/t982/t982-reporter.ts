// t982: sums each test module's diagnostic phases and writes them to $T982_PHASES.
import { writeFileSync } from 'node:fs'

export default class PhaseReporter {
  onTestRunEnd(modules: readonly any[]) {
    const out = process.env.T982_PHASES
    if (!out) return
    const sum: Record<string, number> = {}
    for (const m of modules) {
      const d = m.diagnostic()
      for (const k of ['environmentSetupDuration', 'prepareDuration', 'collectDuration', 'setupDuration', 'duration']) sum[k] = (sum[k] ?? 0) + (d[k] ?? 0)
    }
    for (const k in sum) sum[k] = Math.round(sum[k] / 100) / 10
    writeFileSync(out, `${JSON.stringify({ files: modules.length, ...sum })}\n`)
  }
}
