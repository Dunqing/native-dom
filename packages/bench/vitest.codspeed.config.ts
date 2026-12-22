import codspeedPlugin from "@codspeed/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [codspeedPlugin()],
  resolve: {
    alias: {
      // Subpaths before the package: an alias also matches the specifiers under it.
      "@native-dom/runtime/register": new URL("../runtime/src/register.ts", import.meta.url)
        .pathname,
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
