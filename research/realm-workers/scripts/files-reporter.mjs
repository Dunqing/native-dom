// Vitest reporter: one JSON line per test file with Vitest's own phase timings
// (wall time inside the worker, so contention inflates them). Plain JS so suites
// whose Babel plugin parses external modules (Preact) can load it.
import { appendFileSync } from "node:fs";
import { relative } from "node:path";

export default class FilesReporter {
  onTestRunEnd(modules) {
    const out = process.env.RW_OUT;
    if (!out) return;
    const lines = [];
    for (const module of modules) {
      const t = module.task;
      let tests = 0;
      for (const _ of module.children.allTests()) tests++;
      lines.push(
        JSON.stringify({
          file: relative(process.cwd(), module.moduleId),
          project: module.project.name,
          state: module.state(),
          tests,
          start: t.result?.startTime,
          env: t.environmentLoad,
          prepare: t.prepareDuration,
          setup: t.setupDuration,
          setupFetch: t.setupFetchDuration,
          collect: t.collectDuration,
          collectFetch: t.collectFetchDuration,
          duration: t.result?.duration
        })
      );
    }
    appendFileSync(out + ".files.jsonl", lines.join("\n") + "\n");
  }
}
