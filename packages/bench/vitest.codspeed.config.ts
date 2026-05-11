import codspeedPlugin from "@codspeed/vitest-plugin";
import { defineConfig } from "vitest/config";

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
