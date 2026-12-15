// argv: impl (switch|map), scenario (a tag, or "mix"), iterations
const [impl, scenario, itersArg] = process.argv.slice(2);
const fn = impl === "switch" ? viaSwitch : viaMap;
const iters = Number(itersArg ?? 2e7);
// Names made at run time, not internalized, as the runtime's are.
const fresh = (s) => [...s].map((c) => c).join("");
// A Mantine-like mix: mostly DIV/SPAN, then buttons, inputs, labels, P, A, lists, tables.
const MIX = ["DIV","DIV","DIV","DIV","SPAN","SPAN","SPAN","BUTTON","INPUT","LABEL","P","A","UL","LI","LI","TABLE","TR","TD","TD","TH","TBODY","THEAD","IMG","FORM","TEXTAREA","SELECT","OPTION","H2","SECTION","STYLE","SCRIPT","CUSTOM-EL"];
const names = (scenario === "mix" ? MIX : [scenario]).map(fresh);
const sink = [];
function run(n) {
  let s = 0;
  const len = names.length;
  for (let i = 0; i < n; i++) {
    const o = fn(null, i, names[i % len]);
    s += o.id & 1;
    if ((i & 1023) === 0) sink[i & 7] = o;
  }
  return s;
}
run(1e6); // warm up
const samples = [];
for (let r = 0; r < 7; r++) {
  const t = process.hrtime.bigint();
  run(iters / 7);
  samples.push(Number(process.hrtime.bigint() - t) / (iters / 7));
}
samples.sort((a, b) => a - b);
console.log(JSON.stringify({ impl, scenario, node: process.version, nsMedian: +samples[3].toFixed(2), nsMin: +samples[0].toFixed(2) }));
