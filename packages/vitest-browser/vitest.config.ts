import { defineConfig } from "vite-plus/test/config";

export default defineConfig({
  resolve: {
    alias: {
      "@native-dom/runtime": new URL("../runtime/src/index.ts", import.meta.url).pathname
    }
  },
  test: {
    include: ["src/**/*.test.ts"],
    exclude: ["dist/**", "node_modules/**"]
  }
});
