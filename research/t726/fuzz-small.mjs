import * as O from "./p-small-nobulk.ts"; import * as N from "./p-small.ts";
function run(M, doc) {
  const log = [];
  const sink = { startElement: (n, a, d) => log.push("S" + JSON.stringify([n, a, [...d]])), endElement: () => log.push("E"),
    characters: t => log.push("T" + JSON.stringify(t)), cdata: t => log.push("C" + JSON.stringify(t)), comment: t => log.push("M" + JSON.stringify(t)),
    processingInstruction: (a, b) => log.push("P" + JSON.stringify([a, b])), doctype: (a, b, c) => log.push("D" + JSON.stringify([a, b, c])) };
  try { new M.XmlParser(doc, sink).run(); log.push("OK"); } catch (e) { log.push("ERR " + (e instanceof M.XmlSyntaxError ? `${e.line}:${e.column} ${e.message}` : String(e))); }
  return log.join("\n");
}
const pieces = ["<b c=\"1\" d=\"&e;\"/>", "<bcde/>", "<?pqrs t?>", "<!--1234567-->", "&e;&e;&e;", "&f;&f;", "xxxxxxxxxx", "中中中中", "/", "]", "]]", ">", "/>", "]]>", "\r", "\n", "\r\n", "\t", " ", "x", "yz", "&e;", "&f;", "&g;", "&amp;", "&#x3e;", "&#13;", ";", "=", '"', "'", "<b>", "</b>", "<c/>", "<!--c-->", "<![CDATA[d]]>", "<?p q?>", "\u0001", "\u0085", "\u007f", "😀", "\ud800", "中", "é", "￾", "-", "?", "<", "&"];
const ents = ["/", "]", "]]", "/x", "]x", "]]x", "x/", "x]", "a]]>b", "/>", "<b/>", "&e;", "\r", "😀", "中/", "x\u0001", "]\r", "/\n", "</a>", "]>", "&#13;"];
let seed = +(process.argv[2] ?? 1); const rnd = n => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) % n; };
const N_ = +(process.argv[3] ?? 20000); let diffs = 0; const stats = {};
for (let i = 0; i < N_; i++) {
  const pick = () => pieces[rnd(pieces.length)];
  const e = ents[rnd(ents.length)] + ents[rnd(ents.length)], f = ents[rnd(ents.length)], g = "&e;" + ents[rnd(ents.length)];
  const xml11 = rnd(4) === 0 ? '<?xml version="1.1"?>' : "";
  let body = ""; const len = rnd(12); for (let j = 0; j < len; j++) body += pick();
  const doc = `${xml11}<!DOCTYPE a [<!ENTITY e "${e.replace(/"/g,"&#34;")}"><!ENTITY f "${f}"><!ENTITY g "${g}">]>${rnd(2) ? "\n" : ""}<a>${body}</a>${rnd(3) === 0 ? pick() : ""}`;
  const a = run(O, doc), b = run(N, doc);
  stats[b.split("\n").pop().replace(/[0-9]+:[0-9]+ /,"").slice(0,40)] = (stats[b.split("\n").pop().replace(/[0-9]+:[0-9]+ /,"").slice(0,40)] ?? 0) + 1;
  if (a !== b) { diffs++; if (diffs <= 5) console.log("DIFF", JSON.stringify(doc), "\nold:", a.slice(-300), "\nnew:", b.slice(-300)); }
}
console.log("diffs", diffs, "of", N_); console.log(Object.entries(stats).sort((x,y)=>y[1]-x[1]).slice(0,14));
