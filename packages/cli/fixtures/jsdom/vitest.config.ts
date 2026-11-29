// A jsdom project for compare.test.ts. The runtime comes from source, as the
// package tests run before the workspace build.
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@native-dom/runtime": new URL("../../../runtime/src/index.ts", import.meta.url).pathname
    }
  },
  test: {
    environment: "jsdom",
    include: ["*.spec.ts"]
  }
});
