import { createRequire } from "node:module"; const require = createRequire(import.meta.url);
const { cases, dump } = require("./xml-cases.js");
const { Window } = await import("/home/user/native-dom/packages/runtime/dist/index.js");
const w = new Window();
const r = cases.map(([d,t]) => { try { return dump(new w.DOMParser().parseFromString(d,t)); } catch (e) { return "throw " + e.name + " " + e.message; } });
const chr = JSON.parse(require("fs").readFileSync("xml-chr.json","utf8")); let bad = 0;
r.forEach((x,i) => { if (x !== chr[i]) { bad++; if (bad <= 8) console.log("DIFF", JSON.stringify(cases[i]), "\n--chromium\n"+chr[i]+"\n--native-dom\n"+x+"\n"); } });
console.log(`${cases.length - bad}/${cases.length} match`);
