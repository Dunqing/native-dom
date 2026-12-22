import fs from "node:fs";
const [t, ...names] = process.argv.slice(2); const P = process.env.P;
const r = (n) => JSON.parse(fs.readFileSync(`${P}/${t}.${n}.json`, "utf8"));
const c = r("chromium"), h = r("head"), b = r("base");
const f = (s) => s[1][0] === null ? "?" : (JSON.stringify(s[1]) === JSON.stringify(s[2]) ? JSON.stringify(s[2]) : JSON.stringify(s[1]) + ">" + JSON.stringify(s[2]));
for (const n of names) { console.log(n); c[n].forEach((s, i) => console.log(`  ${s[0].padEnd(22)} C=${f(s).padEnd(26)} H=${f(h[n][i]).padEnd(26)} B=${f(b[n][i])}`)); }
