import { defineConfig } from "vite-plus/test/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    exclude: ["dist/**", "node_modules/**"],
    fileParallelism: false
  }
});
