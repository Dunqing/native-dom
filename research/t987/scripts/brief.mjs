// t987: one line per result of time-sides.mjs (stdin: its output).
let s = "";
process.stdin.on("data", (d) => (s += d)).on("end", () => {
  for (const l of s.split("\n").filter((l) => l.startsWith('{"side'))) {
    const r = JSON.parse(l);
    const p = r.perFile ?? {};
    console.log(
      [r.label, `rc=${r.code}`, `wall=${r.wallMs}`, `cpu=${r.cpuS}`, `pss=${r.peakPssMB}`, `pass=${r.passed}`, `fail=${r.failed}`,
        `env=${p.envMs} fetch=${p.fetchWaitMs} eval=${p.evalMs} tests=${p.testsMs}`,
        `build=${(r.bundleBuild ?? []).map((b) => b.ms).join("+")}`, r.fetches ? `fetches=${JSON.stringify(r.fetches)}` : ""].join(" ")
    );
  }
});
