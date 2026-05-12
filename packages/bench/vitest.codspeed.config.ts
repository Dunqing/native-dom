import codspeedPlugin from "@codspeed/vitest-plugin";
import { defineConfig } from "vite-plus/test/config";

export default defineConfig({
  plugins: [codspeedPlugin()],
  resolve: {
    alias: {
      "@native-dom/runtime": new URL("../runtime/src/index.ts", import.meta.url).pathname
    }
  },
  test: {
    include: ["src/**/*.bench.ts"],
    exclude: ["**/dist/**", "**/node_modules/**"],
    benchmark: {
      include: ["src/**/*.bench.ts"],
      exclude: ["**/dist/**", "**/node_modules/**"]
    }
  }
});
