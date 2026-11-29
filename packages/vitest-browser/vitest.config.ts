import { defineConfig } from "vite-plus/test/config";

export default defineConfig({
  resolve: {
    alias: {
      "@native-dom/runtime": new URL("../runtime/src/index.ts", import.meta.url).pathname
    }
  },
  test: {
    include: ["src/**/*.test.ts"],
    // The gate's default binding has no layout; the layout tests skip themselves on it.
    env: { NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT: "1" },
    exclude: ["dist/**", "node_modules/**"]
  }
});
