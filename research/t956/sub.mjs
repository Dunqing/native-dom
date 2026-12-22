import fs from "node:fs"; const [i, o, ...names] = process.argv.slice(2);
const j = JSON.parse(fs.readFileSync(i)); j.cases = j.cases.filter((c) => names.includes(c.name)); fs.writeFileSync(o, JSON.stringify(j));
