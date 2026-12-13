import { defineConfig } from "vite-plus/test/config";

const alias = {
  // Subpaths before the package: an alias also matches the specifiers under it.
  "@native-dom/runtime/internal": new URL("../runtime/src/internal.ts", import.meta.url).pathname,
  "@native-dom/runtime/register": new URL("../runtime/src/register.ts", import.meta.url).pathname,
  "@native-dom/runtime": new URL("../runtime/src/index.ts", import.meta.url).pathname
};

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "environment",
          include: ["src/**/*.test.ts"],
          exclude: ["dist/**", "node_modules/**", "src/browser/**"]
        }
      },
      {
        resolve: { alias },
        test: {
          name: "browser",
          include: ["src/browser/**/*.test.ts"],
          // CI's tests without layout use a binding without it; the layout tests skip themselves there.
          env: { NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT: "1" },
          exclude: ["dist/**", "node_modules/**"]
        }
      }
    ]
  }
});
