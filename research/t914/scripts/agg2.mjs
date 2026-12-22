import fs from "node:fs";
const dir = process.argv[2]; const byPid = new Map();
for (const f of fs.readdirSync(dir)) { const c = JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8")); if (!c.native) continue;
  const rc = c.native.slice(5); const pid = f.split("-")[1]; const prev = byPid.get(pid); if (!prev || rc[0] > prev[0]) byPid.set(pid, rc); }
const s = new Array(28).fill(0); for (const rc of byPid.values()) rc.forEach((v, i) => (s[i] += v));
console.log(`processes ${byPid.size}; restyles ${s[3]}; narrow-path child-list changes ${s[23]}; styled elements under their parents ${s[24]}; restyled on the narrow path ${s[25]}; whole-container restyles of styled parents with parent flags ${s[26]}`);
