// t987: writes package.json for minimal/ or css-repro/ with Vitest from a tarball directory,
// Vite 8.4.6 (or $VITE) and native-dom from a packed directory.
//   node make-pkg.mjs <project dir> <vitest tarballs dir> <native-dom packed dir>
import { readdirSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
const [dir, tarballs, packed] = process.argv.slice(2).map((p) => resolve(p));
const vitest = {};
for (const f of readdirSync(tarballs).filter((f) => f.endsWith(".tgz"))) {
  const b = f.slice(0, -4);
  vitest[b === "vitest" ? "vitest" : "@" + b.replace("vitest-", "vitest/")] = "file:" + join(tarballs, f);
}
const nd = {};
for (const f of readdirSync(packed).filter((f) => f.endsWith(".tgz"))) {
  const m = /^native-dom-(native-core|runtime|vitest|jest-environment)-/.exec(f);
  if (m) nd["@native-dom/" + m[1]] = "file:" + join(packed, f);
}
const overrides = { ...vitest, vite: process.env.VITE ?? "8.4.6", ...nd };
const dev = {
  vitest: vitest.vitest,
  "@vitest/browser": vitest["@vitest/browser"],
  "@vitest/browser-playwright": vitest["@vitest/browser-playwright"],
  vite: overrides.vite,
  playwright: "1.66.0",
  preact: "10.27.2",
  jsdom: "27.0.0",
  "happy-dom": "20.0.0",
  ...Object.fromEntries(["native-core", "runtime", "vitest"].map((n) => ["@native-dom/" + n, nd["@native-dom/" + n]]))
};
writeFileSync(
  join(dir, "package.json"),
  JSON.stringify({ name: "t987-" + basename(dir), private: true, type: "module", devDependencies: dev, pnpm: { overrides } }, null, 2) + "\n"
);
