// usage: node cpu.mjs <timefile> cmd args... ; writes "user sys" (s) of reaped children
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
const [tf, cmd, ...a] = process.argv.slice(2);
const r = spawnSync(cmd, a, { stdio: "inherit" });
const u = process.resourceUsage();
writeFileSync(tf, `${u.userCPUTime / 1e6} ${u.systemCPUTime / 1e6}\n`);
process.exit(r.status ?? 1);
