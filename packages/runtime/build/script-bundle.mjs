// Runs after `vp pack`: turns the ESM bundle dist/index.js into a classic script,
// dist/index.script.js, that returns the runtime's exports, and replaces dist/index.js with a
// small ESM entry that compiles it with a V8 code cache (code-cache-loader.js).
//
// Usage: node build/script-bundle.mjs [dist directory]
import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "vite-plus";

const buildDirectory = fileURLToPath(new URL(".", import.meta.url));
const dist = resolve(process.argv[2] ?? join(buildDirectory, "..", "dist"));
const esm = readFileSync(join(dist, "index.js"), "latin1");
const esmMap = JSON.parse(readFileSync(join(dist, "index.js.map"), "utf8"));

function fail(message) {
  throw new Error(`script-bundle: ${message}`);
}

const lines = esm.split("\n");
// The bundle's only import; the script receives createRequire as a parameter instead.
if (lines[0] !== 'import { createRequire } from "node:module";') {
  fail(`unexpected first line: ${lines[0]}`);
}
const exportLine = lines.findLastIndex((line) => line.startsWith("export {"));
if (exportLine === -1 || !lines[exportLine].endsWith("};")) fail("no single-line export list");
for (const [index, line] of lines.entries()) {
  if (index !== 0 && /^\s*import[\s{*]/.test(line)) fail(`another import at line ${index + 1}`);
}

// Edits keep every line and, but for the first and the export line, every column, so the
// bundle's source map still applies. The parameter is as long as import.meta.url.
const metaUrl = "__nd_import_url";
const names = [];
const entries = [];
for (const item of lines[exportLine].slice("export {".length, -"};".length).split(",")) {
  const [local, exported = local] = item.trim().split(/\s+as\s+/);
  names.push(exported);
  entries.push(exported === local ? local : `${exported}: ${local}`);
}
lines[0] = `(function (createRequire, ${metaUrl}) {"use strict";`;
lines[exportLine] = `return { ${entries.join(", ")} };`;
let body = lines.join("\n").replace(/\n\/\/# sourceMappingURL=.*\n?$/, "\n");
body = body.replaceAll("import.meta.url", metaUrl);
if (/\bimport\s*\.\s*meta\b|\bimport\s*\(/.test(body)) fail("import.meta or import() left");
const script = `${body}})\n//# sourceMappingURL=index.script.js.map\n`;

const program = parseSync("index.script.js", script, { sourceType: "script" });
if (program.errors.length > 0) fail(program.errors[0].message);
const hazards = findCodeCacheHazards(program.program);

const hash = createHash("sha256").update(script).digest("hex").slice(0, 32);
writeFileSync(join(dist, "index.script.js"), script, "latin1");
writeFileSync(
  join(dist, "index.script.js.map"),
  JSON.stringify({ ...esmMap, file: "index.script.js" })
);
rmSync(join(dist, "index.js.map"), { force: true });
copyFileSync(join(buildDirectory, "code-cache-loader.js"), join(dist, "code-cache-loader.js"));
writeFileSync(
  join(dist, "index.js"),
  [
    "// The runtime is in index.script.js, compiled with a V8 code cache by code-cache-loader.js.",
    'import { loadRuntime } from "./code-cache-loader.js";',
    "",
    `const runtime = loadRuntime(import.meta.url, ${JSON.stringify({ hash, hazard: hazards.length > 0 })});`,
    "",
    `export const { ${names.join(", ")} } = runtime;`,
    ""
  ].join("\n")
);
writeFileSync(join(dist, "code-cache-hazards.json"), `${JSON.stringify(hazards)}\n`);

/**
 * Classes that V8 before 13.7 can miscompile from a code cache: more than 75 context locals in
 * the class scope (private names, the brand and the class variable) and a static private method
 * or accessor, whose brand check reads the class variable (docs/design/performance.md, "Code
 * caching"). The margin below 75 keeps near misses out too.
 */
function findCodeCacheHazards(root) {
  const found = [];
  const visit = (node) => {
    if (Array.isArray(node)) {
      for (const child of node) visit(child);
      return;
    }
    if (node === null || typeof node !== "object") return;
    if (node.type === "ClassBody") {
      const privateNames = new Set();
      let staticPrivateMethod = false;
      for (const member of node.body) {
        if (member.key?.type !== "PrivateIdentifier") continue;
        privateNames.add(member.key.name);
        if (member.type === "MethodDefinition" && member.static) staticPrivateMethod = true;
      }
      if (staticPrivateMethod && privateNames.size + 2 > 60) {
        found.push({ offset: node.start, privateNames: privateNames.size });
      }
    }
    for (const key in node) {
      if (key !== "parent") visit(node[key]);
    }
  };
  visit(root);
  return found;
}
