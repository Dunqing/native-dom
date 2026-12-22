import fs from "node:fs";
const t = process.argv[2]; const D = process.env.PROBE_DIR;
const r = (n) => JSON.parse(fs.readFileSync(`${D}/${t}.${n}.json`, "utf8"));
const c = r("chromium"), h = r("head"), b = r("base");
const f = (s) => s ? `${JSON.stringify(s[1])}|${JSON.stringify(s[2])}` : "-";
let stats = { hm: 0, bm: 0, n: 0 };
for (const name of Object.keys(c)) {
  if (typeof h[name] === "string" || typeof b[name] === "string") { console.log(name, "ERR", h[name], b[name]); continue; }
  c[name].forEach((s, i) => {
    const cs = f(s), hs = f(h[name][i]), bs = f(b[name][i]);
    stats.n++; if (cs === hs) stats.hm++; if (cs === bs) stats.bm++;
    const mark = (cs === hs ? "H" : "h") + (cs === bs ? "B" : "b") + (hs === bs ? "=" : "≠");
    if (mark !== "HB=") console.log(`${mark} ${name}#${i} ${s[0]}  chromium=${cs}  head=${hs}  base=${bs}`);
  });
}
console.log(`steps ${stats.n}: head matches ${stats.hm}, base matches ${stats.bm}`);
