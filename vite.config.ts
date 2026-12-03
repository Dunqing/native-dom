import { defineConfig } from "vite-plus";

const ignoredPaths = [
  "**/dist/**",
  "**/node_modules/**",
  "benchmarks/history/**",
  // Copied into external repositories, whose modules they import.
  "benchmarks/realworld-configs/**",
  "benchmarks/browser-mode-configs/**",
  "coverage/**",
  "packages/native-core/npm/**",
  "target/**",
  "tmp/**"
];

export default defineConfig({
  resolve: {
    alias: {
      "@native-dom/jest-environment": new URL(
        "./packages/jest-environment/src/index.ts",
        import.meta.url
      ).pathname,
      // Subpaths before their package: an alias also matches the specifiers under it.
      "@native-dom/runtime/internal": new URL("./packages/runtime/src/internal.ts", import.meta.url)
        .pathname,
      "@native-dom/runtime/register": new URL("./packages/runtime/src/register.ts", import.meta.url)
        .pathname,
      "@native-dom/runtime": new URL("./packages/runtime/src/index.ts", import.meta.url).pathname,
      "@native-dom/vitest/internal": new URL("./packages/vitest/src/internal.ts", import.meta.url)
        .pathname,
      "@native-dom/vitest": new URL("./packages/vitest/src/index.ts", import.meta.url).pathname,
      "vitest-environment-native-dom": new URL(
        "./packages/vitest-environment/src/index.ts",
        import.meta.url
      ).pathname
    }
  },
  test: {
    include: ["packages/{bench,runtime}/src/**/*.{test,bench}.ts"],
    exclude: ["**/dist/**", "**/node_modules/**"],
    fileParallelism: false
  },
  lint: {
    ignorePatterns: ignoredPaths,
    options: {
      typeAware: true,
      typeCheck: true
    },
    rules: {
      "no-unsafe-optional-chaining": "off",
      "no-unused-expressions": "off",
      "no-unused-vars": "off",
      "typescript/no-base-to-string": "off",
      "typescript/no-duplicate-type-constituents": "off",
      "typescript/no-implied-eval": "off",
      "typescript/no-misused-spread": "off",
      "typescript/no-redundant-type-constituents": "off",
      "typescript/unbound-method": "off",
      "typescript/no-this-alias": "off"
    }
  },
  fmt: {
    // pass-counts.json is written by the WPT runner's --update-pass-counts
    // (JSON.stringify with two-space indent); formatting it would make every
    // update need a separate fmt step.
    ignorePatterns: [...ignoredPaths, "tests/compat/wpt/pass-counts.json"],
    printWidth: 100,
    semi: true,
    singleQuote: false,
    sortPackageJson: false,
    trailingComma: "none"
  },
  pack: {
    dts: true,
    fixedExtension: false,
    root: "src",
    // Bundled: unbundled, the runtime's 65 modules cost each worker about
    // 12 ms of module resolution on import.
    // ASCII output: a non-ASCII character makes Node decode the whole bundle
    // into a two-byte string (runtime-compile-cache.test.ts checks it).
    outputOptions: { charset: "ascii" },
    sourcemap: true
  },
  run: {
    cache: {
      scripts: false,
      tasks: true
    },
    enablePrePostScripts: true
  },
  staged: {
    "*.{cjs,cts,js,json,jsonc,md,mjs,mts,ts,yaml,yml}":
      "vp check --fix --no-error-on-unmatched-pattern"
  }
});
