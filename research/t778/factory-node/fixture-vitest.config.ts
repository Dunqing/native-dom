import { defineConfig } from "vitest/config";
import { nativeDom, realmPool } from "@native-dom/vitest/config";
const pool = process.env.T730_POOL ?? "realm";
const env = process.env.T730_ENV ?? "native-dom";
export default defineConfig({
  plugins: env === "native-dom" ? [nativeDom()] : [],
  test: {
    environment: env,
    pool: pool === "realm" ? realmPool() : pool,
    include: [process.env.T730_GLOB ?? "tests/**/*.test.ts"],
    maxWorkers: Number(process.env.T730_WORKERS ?? 3),
    execArgv: process.env.T778_EXECARGV ? process.env.T778_EXECARGV.split(" ") : [],
    reporters: ["default", "./envreporter.ts"],
  },
});
