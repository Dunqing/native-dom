// Writes environment.json: machine, commits, Vitest/Vite/bundler versions.
// Run inside monitor-native-dom with NATIVE_DOM_REALWORLD_ROOT set (after `bench:real:setup`).
const { createRequire } = require("node:module");
const { execFileSync } = require("node:child_process");
const { join } = require("node:path");
const root = process.env.NATIVE_DOM_REALWORLD_ROOT;
const run = (command, ...args) => execFileSync(command, args, { encoding: "utf8" }).trim();
const git = (dir) => run("git", "-C", dir, "rev-parse", "HEAD");
const packages = {
  preact: ".",
  directus: "app",
  "element-web": "apps/web",
  n8n: "packages/frontend/editor-ui",
  vuetify: "packages/vuetify"
};
const suites = {};
for (const [suite, sub] of Object.entries(packages)) {
  const dir = join(root, suite);
  const local = createRequire(join(dir, sub, "package.json"));
  const vitest = createRequire(local.resolve("vitest/package.json"));
  const vite = createRequire(vitest.resolve("vite/package.json"));
  const bundler = vite("./package.json").dependencies.rolldown ? "rolldown" : "rollup";
  suites[suite] = {
    commit: git(dir),
    vitest: vitest("./package.json").version,
    vite: vite("./package.json").version,
    [bundler]: vite(bundler + "/package.json").version
  };
}
const install = join(root, ".native-dom-install");
const binding = require(join(install, "native-dom-source.json"));
const info = {
  chip: run("sysctl", "-n", "machdep.cpu.brand_string"),
  os: run("sw_vers", "-productVersion"),
  build: run("sw_vers", "-buildVersion"),
  cores: require("node:os").availableParallelism(),
  pCores: Number(run("sysctl", "-n", "hw.perflevel0.physicalcpu")),
  eCores: Number(run("sysctl", "-n", "hw.perflevel1.physicalcpu")),
  ramBytes: Number(run("sysctl", "-n", "hw.memsize")),
  node: process.version,
  v8: process.versions.v8,
  monitor: git("."),
  nativeDom: binding.commit,
  dirty: binding.dirty,
  nativeSha256: Object.entries(binding.files).find(([key]) => key.endsWith(".node"))[1],
  canvas: require(join(install, "node_modules/@napi-rs/canvas/package.json")).version,
  suites
};
console.log(JSON.stringify(info, null, 2));
