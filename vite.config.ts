import { defineConfig } from "vite-plus";

const ignoredPaths = [
  "**/dist/**",
  "**/node_modules/**",
  "benchmarks/history/**",
  "coverage/**",
  "packages/native-core/npm/**",
  "target/**",
  "tmp/**"
];

export default defineConfig({
  test: {
    include: ["packages/{bench,register,runtime}/src/**/*.{test,bench}.ts"],
    exclude: ["**/dist/**", "**/node_modules/**"],
    fileParallelism: false
  },
  lint: {
    ignorePatterns: ignoredPaths,
    options: {
      typeAware: false,
      typeCheck: false
    },
    rules: {
      "no-unsafe-optional-chaining": "off",
      "no-unused-expressions": "off",
      "no-unused-vars": "off",
      "typescript/no-this-alias": "off"
    }
  },
  fmt: {
    ignorePatterns: ignoredPaths,
    printWidth: 100,
    semi: true,
    singleQuote: false,
    sortPackageJson: false,
    trailingComma: "none"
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
