// Generates bench.mjs: the runtime's 81-case switch vs a lazily built Map,
// both constructing the wrapper (so the Map side pays its megamorphic `new`).
import fs from "node:fs";
const pairs = JSON.parse(fs.readFileSync(new URL("./cases.json", import.meta.url)));
const classes = [...new Set(pairs.map((p) => p[1]))];
let out = `class Base { constructor(d, id, n) { this.d = d; this.id = id; this.n = n; this.r = null; } }\n`;
out += `class Plain extends Base {}\n`;
for (const c of classes) out += `class ${c} extends Base {}\n`;
out += `function viaSwitch(d, id, n) {\n  switch (n) {\n`;
let i = 0;
while (i < pairs.length) {
  const cls = pairs[i][1];
  while (i < pairs.length && pairs[i][1] === cls) out += `    case ${JSON.stringify(pairs[i++][0])}:\n`;
  out += `      return new ${cls}(d, id, n);\n`;
}
out += `    default: return new Plain(d, id, n);\n  }\n}\n`;
out += `let table;\nfunction viaMap(d, id, n) {\n  table ??= new Map([${pairs.map(([t, c]) => `[${JSON.stringify(t)}, ${c}]`).join(", ")}]);\n  const C = table.get(n);\n  return C === undefined ? new Plain(d, id, n) : new C(d, id, n);\n}\n`;
out += fs.readFileSync(new URL("./driver.mjs", import.meta.url), "utf8");
fs.writeFileSync(new URL("./bench.mjs", import.meta.url), out);
