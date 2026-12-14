// Prepares one side of a screen comparison from a commit: a detached worktree with its
// dependencies installed, a release binding built with `alloc-counter` (and `layout` at a
// commit from before layout was always built in), and the packages the probes load built.
// CI runs it for the parent and the head of a push.
//
//   pnpm --filter @native-dom/bench screen:side -- --commit=<sha> --dir=<worktree> [--artifacts=<dir>]
//
// With --artifacts, the built files are restored from <dir> when it holds this commit's
// build (CI caches it by SHA), and saved there after a build. It prints the side's
// `--sides` entry, `<dir>@<binding>`, as its last line.
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { join, resolve } from "node:path";
import { projectRoot as workspaceRoot } from "../realworld-native-dom.js";
import { splitOption } from "../cli.js";

/** What the probes load: the packages' dist directories and the native-core binding. */
const sidePackages = ["runtime", "vitest", "jest-environment"];
const marker = "screen-side.json";

if (import.meta.url === `file://${process.argv[1]}`) {
  const options = parseArguments(process.argv.slice(2));
  const binding = prepareSide(options.commit, options.dir, options.artifacts);
  console.log(`${options.dir}@${binding}`);
}

function prepareSide(commit: string, dir: string, artifacts?: string): string {
  const sha = git(workspaceRoot, "rev-parse", `${commit}^{commit}`);
  if (!existsSync(join(dir, ".git"))) {
    git(workspaceRoot, "worktree", "add", "--detach", dir, sha);
  } else {
    git(dir, "checkout", "--detach", "--quiet", sha);
  }
  run(dir, "pnpm", ["install", "--frozen-lockfile", "--prefer-offline", "--reporter=silent"]);

  const features = bindingFeatures(dir);
  const restored = artifacts ? restore(sha, dir, artifacts, features) : false;
  if (!restored) {
    run(join(dir, "packages/native-core"), "pnpm", [
      "exec",
      "napi",
      "build",
      "--platform",
      "--release",
      "--features",
      features
    ]);
    run(dir, "pnpm", [
      "exec",
      "vp",
      "run",
      ...sidePackages.flatMap((name) => ["--filter", `@native-dom/${name}`]),
      "build"
    ]);
    if (artifacts) save(sha, dir, artifacts, features);
  }
  return bindingOf(dir);
}

/**
 * The Cargo features to build the commit's binding with: `alloc-counter`, and `layout` where the
 * commit's native-core still has it as an optional feature (layout is built in since).
 */
function bindingFeatures(dir: string): string {
  const manifest = readFileSync(join(dir, "packages/native-core/Cargo.toml"), "utf8");
  return /^layout\s*=/m.test(manifest) ? "layout,alloc-counter" : "alloc-counter";
}

function builtFiles(dir: string): string[] {
  const nativeCore = join(dir, "packages/native-core");
  return [
    ...sidePackages.map((name) => `packages/${name}/dist`),
    ...readdirSync(nativeCore)
      .filter((name) => name.endsWith(".node") || name === "index.js" || name === "index.d.ts")
      .map((name) => `packages/native-core/${name}`)
  ];
}

function save(sha: string, dir: string, artifacts: string, features: string): void {
  rmSync(artifacts, { recursive: true, force: true });
  mkdirSync(artifacts, { recursive: true });
  const files = builtFiles(dir);
  for (const file of files) cpSync(join(dir, file), join(artifacts, file), { recursive: true });
  writeFileSync(join(artifacts, marker), JSON.stringify({ commit: sha, features, files }) + "\n");
  console.error(`screen:side: saved ${sha.slice(0, 10)}'s build to ${artifacts}`);
}

function restore(sha: string, dir: string, artifacts: string, features: string): boolean {
  const file = join(artifacts, marker);
  if (!existsSync(file)) return false;
  const saved = JSON.parse(readFileSync(file, "utf8")) as {
    commit: string;
    features: string;
    files: string[];
  };
  if (saved.commit !== sha || saved.features !== features) return false;
  for (const path of saved.files) {
    rmSync(join(dir, path), { recursive: true, force: true });
    cpSync(join(artifacts, path), join(dir, path), { recursive: true });
  }
  console.error(`screen:side: restored ${sha.slice(0, 10)}'s build from ${artifacts}`);
  return true;
}

function bindingOf(dir: string): string {
  const nativeCore = join(dir, "packages/native-core");
  const binding = readdirSync(nativeCore).find((name) => name.endsWith(".node"));
  if (!binding) throw new Error(`screen:side: no binding in ${nativeCore}`);
  return join(nativeCore, binding);
}

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  }
  return result.stdout.trim();
}

function run(cwd: string, command: string, args: string[]): void {
  // Progress goes to stderr, so stdout's last line stays the side's entry.
  const result = spawnSync(command, args, { cwd, stdio: ["ignore", 2, 2] });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed in ${cwd} (exit ${result.status})`);
  }
}

function parseArguments(args: string[]): { commit: string; dir: string; artifacts?: string } {
  const cwd = process.env.INIT_CWD ?? process.cwd();
  let commit: string | undefined;
  let dir: string | undefined;
  let artifacts: string | undefined;
  for (const arg of args) {
    if (arg === "--") continue;
    const [key, value] = splitOption(arg);
    if (key === "--commit") commit = value;
    else if (key === "--dir") dir = resolve(cwd, value);
    else if (key === "--artifacts") artifacts = resolve(cwd, value);
    else throw new Error(`screen:side: unknown option ${arg}`);
  }
  if (!commit || !dir) throw new Error("screen:side needs --commit=<sha> and --dir=<path>");
  return { commit, dir, ...(artifacts ? { artifacts } : {}) };
}
