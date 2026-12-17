export default class R {
  onInit(v) { this.v = v; }
  onTestRunEnd(modules) {
    for (const p of this.v.projects) console.log("CONFIG", p.name || "(root)", "pool=", p.config.pool, "runner=", p.config.poolRunner?.name, "env=", p.config.environment);
    for (const m of modules) for (const t of m.children.allTests()) {
      const r = t.result(); console.log("RESULT", m.project.name, t.name, r.state, JSON.stringify(t.meta().rt ?? null), r.errors?.[0]?.message?.split("\n")[0] ?? "");
    }
  }
}
