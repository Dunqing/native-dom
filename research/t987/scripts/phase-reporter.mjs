// t986: writes each file's phase fields (Vitest 5 file task) to $T986_PHASES_OUT as JSON.
// fetch wait = setupFetchDuration + collectFetchDuration; evaluation = the rest of setup + collect.
import { writeFileSync } from "node:fs";

export default class PhaseReporter {
  onTestRunEnd(testModules) {
    const out = process.env.T986_PHASES_OUT;
    if (!out) return;
    const files = testModules.map(({ task: f, moduleId }) => ({
      file: moduleId,
      environmentLoad: f.environmentLoad ?? 0,
      setup: f.setupDuration ?? 0,
      setupFetch: f.setupFetchDuration ?? 0,
      collect: f.collectDuration ?? 0,
      collectFetch: f.collectFetchDuration ?? 0,
      tests: f.result?.duration ?? 0
    }));
    writeFileSync(out, JSON.stringify(files));
  }
}
