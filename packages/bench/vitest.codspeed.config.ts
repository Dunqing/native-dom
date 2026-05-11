import codspeedPlugin from "@codspeed/vitest-plugin";
import { defineConfig } from "vite-plus/test/config";

export default defineConfig({
  plugins: [codspeedPlugin()],
  test: {
    include: ["src/**/*.bench.ts"],
    exclude: ["**/dist/**", "**/node_modules/**"],
    benchmark: {
      include: ["src/**/*.bench.ts"],
      exclude: ["**/dist/**", "**/node_modules/**"]
    }
  }
});
