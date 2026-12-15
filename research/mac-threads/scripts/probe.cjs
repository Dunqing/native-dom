// Each stage waits for its parent to read the live process's thread names and footprint.
const { createRequire } = require("node:module");
const { createInterface } = require("node:readline");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const input = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const local = createRequire(join(process.cwd(), "package.json"));
const canvas = process.argv[2] === "canvas";
const load = canvas
  ? local
  : createRequire(createRequire(local.resolve("vitest/package.json")).resolve("vite/package.json"));
const version = load((canvas ? "@napi-rs/canvas" : "rolldown") + "/package.json").version;

async function stage(label, action) {
  const cpu = process.cpuUsage();
  const t = performance.now();
  const value = await action();
  const ms = performance.now() - t;
  await delay(30);
  const { user, system } = process.cpuUsage(cpu);
  console.log(JSON.stringify({ pid: process.pid, version, label, ms, user, system }));
  await input.next();
  return value;
}

async function main() {
  await stage("base", () => null);
  if (canvas) {
    await stage("require", () => load("@napi-rs/canvas"));
    return;
  }
  const utils = await stage("require", () => load("rolldown/utils"));
  await stage("sync", () => utils.transformSync("demo.ts", "export const n: number = 42"));
  await stage("bundle", async () => {
    const { rolldown } = load("rolldown");
    const build = await rolldown({
      input: "demo.js",
      plugins: [
        {
          name: "demo",
          resolveId: (id) => id,
          load: () => "export const n = 42"
        }
      ]
    });
    await build.generate({});
    await build.close();
  });
}
main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  }
);
