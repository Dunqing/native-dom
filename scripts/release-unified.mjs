import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { spawnSync } from "node:child_process";

const versionFiles = [
  "packages/native-core/package.json",
  "packages/native-core/Cargo.toml",
  "packages/runtime/package.json",
  "packages/register/package.json",
  "packages/vitest/package.json",
  "packages/vitest-browser/package.json",
  "packages/cli/package.json",
  "packages/vitest-environment/package.json",
  "packages/jest-environment/package.json"
];

const args = process.argv.slice(2).filter((arg) => arg !== "--");

run("pnpm", [
  "exec",
  "bumpp",
  ...versionFiles,
  "--execute",
  "npm run release:unified:check",
  "--commit",
  "release: native-dom v%s",
  "--tag",
  "native-core-v%s",
  "--all",
  ...args
]);

const version = packageVersion("packages/native-core/package.json");
for (const file of versionFiles.filter((file) => file.endsWith("package.json"))) {
  const current = packageVersion(file);
  if (current !== version) {
    throw new Error(`${file} is ${current}, expected ${version}`);
  }
}

const head = output("git", ["rev-parse", "HEAD"]);
const packagesTag = `packages-v${version}`;
ensureTagAtHead(packagesTag, head);

const branch = output("git", ["branch", "--show-current"]);
if (branch) {
  run("git", ["push", "origin", `${branch}:${branch}`]);
}
pushTag(packagesTag);

console.log(`Unified release ${version} is tagged as native-core-v${version} and ${packagesTag}.`);

function packageVersion(file) {
  return JSON.parse(readFileSync(file, "utf8")).version;
}

function ensureTagAtHead(tag, head) {
  const existing = tryOutput("git", ["rev-list", "-n", "1", tag]);
  if (existing) {
    if (existing !== head) {
      throw new Error(`${tag} points at ${existing}, expected ${head}`);
    }
    return;
  }
  run("git", ["tag", tag]);
}

function pushTag(tag) {
  const remote = tryOutput("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`]);
  if (remote) {
    console.log(`${tag} already exists on origin.`);
    return;
  }
  run("git", ["push", "origin", tag]);
}

function output(command, args) {
  const result = spawnSync(resolveCommand(command), args, {
    encoding: "utf8"
  });
  if (result.status !== 0) {
    throw commandError(command, args, result);
  }
  return result.stdout.trim();
}

function tryOutput(command, args) {
  const result = spawnSync(resolveCommand(command), args, {
    encoding: "utf8"
  });
  return result.status === 0 ? result.stdout.trim() : "";
}

function run(command, args) {
  const result = spawnSync(resolveCommand(command), args, {
    stdio: "inherit"
  });
  if (result.status !== 0) {
    throw commandError(command, args, result);
  }
}

function commandError(command, args, result) {
  return new Error(
    [
      `Command failed: ${basename(command)} ${args.join(" ")}`,
      result.stdout?.trim(),
      result.stderr?.trim()
    ]
      .filter(Boolean)
      .join("\n\n")
  );
}

function resolveCommand(command) {
  return process.platform === "win32" ? `${command}.cmd` : command;
}
