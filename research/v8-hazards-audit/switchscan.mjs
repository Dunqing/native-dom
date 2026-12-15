// Lists switch statements in the bundle with >= 12 string-literal cases: function, line, case count.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire("/home/user/native-dom/packages/runtime/package.json");
const vp = await import(require.resolve("vite-plus")); const parseSync = vp.parseSync ?? vp.default?.parseSync;
const src = readFileSync(process.argv[2], "latin1");
const { program } = parseSync("x.js", src, { sourceType: "script" });
const lineOf = (pos) => src.slice(0, pos).split("\n").length;
function walk(n, fn) {
  if (!n || typeof n.type !== "string") return;
  if (/Function/.test(n.type) && n.type !== "FunctionBody") fn = n.id?.name ?? fn;
  if (n.type === "SwitchStatement") {
    const s = n.cases.filter((c) => c.test && (c.test.type === "StringLiteral" || c.test.type === "Literal" && typeof c.test.value === "string")).length;
    if (s >= 12) console.log(`${lineOf(n.start)}\t${s} string cases\tin ${fn}\tdiscriminant ${src.slice(n.discriminant.start, n.discriminant.end)}`);
  }
  for (const k of Object.keys(n)) { const v = n[k]; if (Array.isArray(v)) v.forEach((c) => walk(c, fn)); else if (v && typeof v === "object" && k !== "type") walk(v, fn); }
}
walk(program, "(top)");
