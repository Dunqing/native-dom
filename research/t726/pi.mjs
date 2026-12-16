import * as O from "./p-old.ts"; import * as N from "./p-new.ts";
for (const doc of ["<?target ?>", "<?target x?>", "<?target?>"]) for (const [k, M] of [["old", O], ["new", N]]) {
  const log = []; const sink = { startElement(){log.push("S")}, endElement(){}, characters(t){log.push("T"+t)}, cdata(){}, comment(){}, processingInstruction(a,b){log.push("P"+JSON.stringify([a,b]))}, doctype(){} };
  try { new M.XmlParser(doc, sink).run(); log.push("OK"); } catch (e) { log.push("ERR " + (e.message ?? e)); }
  console.log(k, JSON.stringify(doc), log.join(" | "));
}
