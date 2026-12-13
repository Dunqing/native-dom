// Runs after `vp pack`: turns the ESM bundle into a classic script, dist/index.script.js, that
// returns the runtime's exports, and replaces the bundle with a small ESM module that compiles it
// with a V8 code cache (code-cache-loader.js). The bundle is dist/index.js when `vp pack` builds
// src/index.ts alone; with the package's other entries (./register, ./internal) it is the chunk
// they share with index.js, and the entries keep importing it under its name.
//
// Usage: node build/script-bundle.mjs [dist directory]
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { minifySync, parseSync } from "vite-plus";

const buildDirectory = fileURLToPath(new URL(".", import.meta.url));
const dist = resolve(process.argv[2] ?? join(buildDirectory, "..", "dist"));
const firstLine = 'import { createRequire } from "node:module";';
// The bundle: the one module that starts with the bundle's only import.
const bundles = readdirSync(dist).filter(
  (name) =>
    name.endsWith(".js") && readFileSync(join(dist, name), "latin1").startsWith(`${firstLine}\n`)
);
if (bundles.length !== 1) {
  throw new Error(`script-bundle: expected one bundle in ${dist}, found ${bundles.join(", ")}`);
}
const bundleName = bundles[0];
const esm = readFileSync(join(dist, bundleName), "latin1");
const esmMap = JSON.parse(readFileSync(join(dist, `${bundleName}.map`), "utf8"));

function fail(message) {
  throw new Error(`script-bundle: ${message}`);
}

const lines = esm.split("\n");
// The bundle's only import; the script receives createRequire as a parameter instead.
if (lines[0] !== firstLine) {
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
// The script returns the exports as an array, in the export list's order: an object
// literal with ~700 properties cost about 0.4 ms and 90 KB per worker to build (t539).
const names = [];
const locals = [];
for (const item of lines[exportLine].slice("export {".length, -"};".length).split(",")) {
  const [local, exported = local] = item.trim().split(/\s+as\s+/);
  names.push(exported);
  locals.push(local);
}
lines[0] = `(function (createRequire, ${metaUrl}) {"use strict";`;
lines[exportLine] = `return [${locals.join(", ")}];`;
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
rmSync(join(dist, `${bundleName}.map`), { force: true });
const loaderSource = readFileSync(join(buildDirectory, "code-cache-loader.js"), "utf8");
const minifiedLoader = minifySync("code-cache-loader.js", loaderSource);
if (minifiedLoader.errors.length > 0) fail(minifiedLoader.errors[0].message);
writeFileSync(join(dist, "code-cache-loader.js"), minifiedLoader.code, "utf8");
writeFileSync(
  join(dist, bundleName),
  [
    "// The runtime is in index.script.js, compiled with a V8 code cache by code-cache-loader.js.",
    'import { loadRuntime } from "./code-cache-loader.js";',
    "",
    `const runtime = loadRuntime(import.meta.url, ${JSON.stringify({ hash, hazard: hazards.length > 0, exports: names.length })});`,
    "",
    ...exportStatements(names),
    ""
  ].join("\n")
);
writeFileSync(join(dist, "code-cache-hazards.json"), `${JSON.stringify(hazards)}\n`);

/**
 * Exports the runtime's array of values under their names. A chunk's names are minified and
 * can be reserved words (`in`), which can't be bindings, so those take a local name.
 */
function exportStatements(names) {
  const bindable = (name) => {
    try {
      new Function(`let ${name};`);
      return true;
    } catch {
      return false;
    }
  };
  const bindings = names.map((name, index) => [
    name,
    bindable(name) ? name : `__nd_export_${index}`,
    index
  ]);
  const pattern = (entries) => entries.map(([, local, index]) => `${index}: ${local}`).join(", ");
  const statements = [
    `export const { ${pattern(bindings.filter(([name, local]) => name === local))} } = runtime;`
  ];
  const renamed = bindings.filter(([name, local]) => name !== local);
  if (renamed.length > 0) {
    statements.push(
      `const { ${pattern(renamed)} } = runtime;`,
      `export { ${renamed.map(([name, local]) => `${local} as ${name}`).join(", ")} };`
    );
  }
  return statements;
}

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
