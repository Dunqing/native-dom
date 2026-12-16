import { createRequire } from "node:module";
import { defineConfig } from "vitest/config";
import { nativeDom, realmPool } from "@native-dom/vitest/config";
const require = createRequire(import.meta.url);
// T779_ENV=name: environment "native-dom" (what users write); path: the module's absolute path.
const env =
  process.env.T779_ENV === "path"
    ? require.resolve("vitest-environment-native-dom").replace(/\/index\.c?js$/, "/index.js")
    : "native-dom";
export default defineConfig({
  plugins: [nativeDom()],
  test: {
    environment: env,
    pool: realmPool(),
    include: [process.env.T779_GLOB ?? "tests/**/*.test.ts"],
    maxWorkers: Number(process.env.T779_WORKERS ?? 3),
    reporters: ["dot", "./envreporter.ts"],
  },
});
