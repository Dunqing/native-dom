// Copies THIRD-PARTY-NOTICES.txt into each platform package in npm/ and lists it in that
// package's `files`, so the published bindings carry their third-party licenses.
// `napi create-npm-dirs` rewrites those package.json files with `files` naming only the
// binary, so the `Release: native core` workflow runs this after it and after `napi artifacts`.

import { copyFileSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const notices = "THIRD-PARTY-NOTICES.txt";
const npmDir = join(packageDir, "npm");

let count = 0;
for (const name of readdirSync(npmDir).sort()) {
  const dir = join(npmDir, name);
  if (!statSync(dir).isDirectory()) continue;
  const manifestPath = join(dir, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  copyFileSync(join(packageDir, notices), join(dir, notices));
  manifest.files = [...new Set([...(manifest.files ?? []), notices])];
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  count++;
}
if (count === 0) throw new Error(`no platform packages in ${npmDir}`);
console.log(`Added ${notices} to ${count} platform packages.`);
