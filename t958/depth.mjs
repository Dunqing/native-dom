// depth.mjs <runtime-entry>: time width changes of nested flex rows with ratio-only svgs, depths 1-12.
const { Window } = await import(process.argv[2]);
const svg = `<svg viewBox="0 0 40 20"></svg>`;
const variants = {
  inner: (d) => { let h = `<div style="width:30px;min-width:0"></div>${svg}`; for (let i = 0; i < d; i++) h = `<div style="display:flex;flex:1;min-width:0"><div style="width:10px;min-width:0"></div>${h}</div>`; return h; },
  every: (d) => { let h = `<div style="width:30px;min-width:0"></div>${svg}`; for (let i = 0; i < d; i++) h = `<div style="display:flex;flex:1;min-width:0">${svg}${h}</div>`; return h; },
  inline: (d) => { let h = `<div style="width:30px;min-width:0"></div>${svg}`; for (let i = 0; i < d; i++) h = `<div style="display:inline-flex">${svg}${h}</div>`; return h; },
};
const reps = 40;
for (const [name, f] of Object.entries(variants)) {
  const row = [];
  for (let d = 1; d <= 12; d++) {
    const w = new Window({ html: `<!DOCTYPE html><html><head><style>body{margin:0}</style></head><body><div id=wrap style="width:400px">${f(d)}</div></body></html>`, layout: true });
    const doc = w.document, wrap = doc.getElementById("wrap"), s = doc.querySelector("svg");
    s.getBoundingClientRect();
    const ts = [];
    for (let r = 0; r < 5; r++) {
      const t0 = process.hrtime.bigint();
      for (let i = 0; i < reps; i++) { wrap.style.width = (300 + (i % 7) * 13) + "px"; s.getBoundingClientRect(); }
      ts.push(Number(process.hrtime.bigint() - t0) / 1e3 / reps);
    }
    ts.sort((a, b) => a - b);
    row.push(ts[2].toFixed(1));
    w.close?.();
  }
  console.log(name, row.join(" "));
}
