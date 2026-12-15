// Writes THIRD-PARTY-NOTICES.txt: the licenses of the Rust crates linked into the
// native-core binding, from `cargo metadata`. Only normal dependencies count (not build or
// dev dependencies, and not proc-macro crates, which run at compile time only), for every
// target, with the default features the published bindings use.
//
//   node scripts/third-party-notices.mjs          write the file
//   node scripts/third-party-notices.mjs --check  fail if the file is out of date
//
// For a crate offered under a choice of licenses, the notice uses the first of PREFERRED that
// the crate offers. A crate's own license and notice files are copied as they are; a crate
// that ships none gets the license's standard text (with its Cargo authors as the copyright
// holders where the license names them), taken from another crate under that license.

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(packageDir, "..", "..");
const output = join(packageDir, "THIRD-PARTY-NOTICES.txt");
const rootCrate = "native_dom_native_core";
const PREFERRED = ["MIT", "Apache-2.0", "BSD-3-Clause", "ISC", "Zlib", "MPL-2.0"];
const FILE_KEYWORDS = {
  MIT: /mit/i,
  "Apache-2.0": /apache/i,
  "BSD-3-Clause": /bsd/i,
  "MPL-2.0": /mpl|mozilla/i
};
const LICENSE_FILE = /^(licen[cs]e|copying|notice|copyright)/i;
const NOTICE_FILE = /^notice/i;

const metadata = JSON.parse(
  execFileSync("cargo", ["metadata", "--format-version", "1", "--locked"], {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024
  })
);
const packages = new Map(metadata.packages.map((p) => [p.id, p]));
const nodes = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
const rootId = metadata.workspace_members.find((id) => packages.get(id).name === rootCrate);
if (!rootId) throw new Error(`${rootCrate} is not a workspace member`);

const linked = new Set();
const queue = [rootId];
while (queue.length > 0) {
  for (const dep of nodes.get(queue.pop()).deps) {
    if (!dep.dep_kinds.some((kind) => kind.kind === null)) continue;
    const pkg = packages.get(dep.pkg);
    if (pkg.targets.some((target) => target.kind.includes("proc-macro"))) continue;
    if (linked.has(dep.pkg)) continue;
    linked.add(dep.pkg);
    queue.push(dep.pkg);
  }
}

function chosenLicense(expression) {
  const normalized = expression.replaceAll("/", " OR ");
  if (/\bAND\b|\bWITH\b/.test(normalized)) return normalized;
  const options = normalized
    .replaceAll(/[()]/g, "")
    .split(/\s+OR\s+/)
    .map((option) => option.trim());
  return PREFERRED.find((id) => options.includes(id)) ?? options[0];
}

function licenseFiles(pkg, license) {
  const dir = dirname(pkg.manifest_path);
  const files = readdirSync(dir)
    .filter((name) => LICENSE_FILE.test(name) && statSync(join(dir, name)).isFile())
    .sort();
  const keyword = FILE_KEYWORDS[license];
  const matching = keyword ? files.filter((name) => keyword.test(name)) : [];
  const licenseTexts =
    matching.length > 0 ? matching : files.filter((name) => !NOTICE_FILE.test(name));
  const notices = files.filter((name) => NOTICE_FILE.test(name) && !licenseTexts.includes(name));
  return [...licenseTexts, ...notices].map((name) => ({
    name,
    text: readFileSync(join(dir, name), "utf8").replaceAll("\r\n", "\n").trimEnd()
  }));
}

const crates = [...linked]
  .map((id) => packages.get(id))
  .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
  .map((pkg) => {
    const license = chosenLicense(pkg.license ?? "UNKNOWN");
    return { pkg, license, files: licenseFiles(pkg, license) };
  });

// Standard texts for crates that ship no license file, from a crate that ships one.
const standardText = new Map();
for (const crate of crates) {
  if (standardText.has(crate.license) || crate.files.length !== 1) continue;
  const { text } = crate.files[0];
  if (crate.license === "MIT" && /^MIT License/m.test(text)) {
    standardText.set("MIT", text.slice(text.indexOf("Permission is hereby granted")));
  } else if (crate.license !== "MIT") {
    standardText.set(crate.license, text);
  }
}
for (const crate of crates) {
  if (crate.files.length > 0) continue;
  const text = standardText.get(crate.license);
  if (!text) throw new Error(`no license text for ${crate.pkg.name} (${crate.license})`);
  const holders =
    crate.pkg.authors.length > 0 ? crate.pkg.authors.join(", ") : `the ${crate.pkg.name} authors`;
  crate.files = [
    {
      name: `${crate.license} (standard text)`,
      text: crate.license === "MIT" ? `MIT License\n\nCopyright (c) ${holders}\n\n${text}` : text
    }
  ];
}

const rule = "-".repeat(79);
const lines = [
  "Third-party notices for @native-dom/native-core",
  "",
  "The native-core binding is a Node-API library built from the Rust crate",
  `${rootCrate}, licensed under the MIT License. It links the ${crates.length} crates below.`,
  "This file is generated by packages/native-core/scripts/third-party-notices.mjs.",
  "",
  "The source code of the MPL-2.0 crates is available from crates.io and from the",
  "repositories listed below. The repository's NOTICE, which covers the user-agent style",
  "sheets compiled into the binding, follows.",
  "",
  rule,
  "NOTICE",
  rule,
  "",
  readFileSync(join(repoRoot, "NOTICE"), "utf8").trimEnd(),
  "",
  rule,
  "Crates",
  rule,
  "",
  ...crates.map(({ pkg, license }) => {
    const offered = pkg.license === license ? "" : ` (offered as ${pkg.license})`;
    const source = pkg.repository ? ` ${pkg.repository}` : "";
    return `${pkg.name} ${pkg.version}: ${license}${offered}${source}`;
  }),
  ""
];

// Group crates whose license texts are identical, so each text appears once.
const groups = new Map();
for (const crate of crates) {
  for (const file of crate.files) {
    const group = groups.get(file.text) ?? { names: [], text: file.text };
    group.names.push(`${crate.pkg.name} ${crate.pkg.version} (${file.name})`);
    groups.set(file.text, group);
  }
}
for (const group of groups.values()) {
  lines.push(rule, ...group.names, rule, "", group.text, "");
}

const contents = `${lines.join("\n").trimEnd()}\n`;
if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(output, "utf8");
  } catch {}
  if (current !== contents) {
    console.error(
      "THIRD-PARTY-NOTICES.txt is out of date: run node scripts/third-party-notices.mjs"
    );
    process.exit(1);
  }
  console.log(`THIRD-PARTY-NOTICES.txt is current (${crates.length} crates).`);
} else {
  writeFileSync(output, contents);
  console.log(
    `Wrote THIRD-PARTY-NOTICES.txt (${crates.length} crates, ${groups.size} license texts).`
  );
}
