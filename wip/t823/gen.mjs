// node gen.mjs <root> : writes the realm-warnings fixture plus a docblock file set and config.
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2];
rmSync(root, { recursive: true, force: true });
const dep = join(root, "node_modules", "hold-listener");
mkdirSync(dep, { recursive: true });
writeFileSync(join(dep, "package.json"), '{"name":"hold-listener","main":"index.cjs"}');
writeFileSync(join(dep, "index.cjs"), `module.exports = (mb) => { const kept = new Array(mb * 125_000).fill(0.5); process.on('nd-held', () => kept); };`);
const held = (mb) => `import { it } from 'vitest';\nimport hold from 'hold-listener';\nit('holds', () => { hold(${mb}); });`;
const collect = `import { it } from 'vitest';\nimport vm from 'node:vm';\nit('collects', () => vm.runInThisContext('globalThis').gc());`;
const w = (f, s) => writeFileSync(join(root, f), s);
w("a-0.test.js", held(1));
for (let i = 1; i <= 3; i++) w(`a-${i}.test.js`, collect);
for (let i = 0; i < 3; i++) w(`b-hold-${i}.test.js`, held(80));
w("c-gc.test.js", `import { it } from 'vitest';\nimport vm from 'node:vm';\nit('collects', async () => { const host = vm.runInThisContext('globalThis'); for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 10)); host.gc(); } });`);
for (let i = 0; i < 3; i++) w(`d-after-${i}.test.js`, `import { it } from 'vitest';\nit('runs', () => {});`);
w("e-happy.test.js", `// @vitest-${"environment"} happy-dom\nimport { it } from 'vitest';\nit('runs', () => {});`);
w("g-docblock.test.js", `// @vitest-${"environment"} native-dom\nimport { it } from "vitest";\nit("runs", () => {});`);
w("f-env.test.js", "import { it } from 'vitest';\nimport { appendFileSync } from 'node:fs';\nit('env', () => { const c = globalThis.__vitest_worker__.ctx; appendFileSync('/tmp/claude-0/s/696279847316/scratchpad/h/envlog', 'ENVNAME=' + c.environment.name + ' POOL=' + JSON.stringify(c.config.pool).replace(/ /g, '') + String.fromCharCode(10)); });");

w("h-node.test.js", "// @vitest-" + "environment node\nimport { it } from 'vitest';\nimport { appendFileSync } from 'node:fs';\nit('env', () => { const c = globalThis.__vitest_worker__.ctx; appendFileSync('/tmp/claude-0/s/696279847316/scratchpad/h/envlog', 'NODEDOC_ENVNAME=' + c.environment.name + ' POOL=' + JSON.stringify(c.config.pool).replace(/ /g, '') + String.fromCharCode(10)); });");
