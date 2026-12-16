import { mergeConfig } from "vitest/config";
import { nativeDomBrowser } from "@native-dom/vitest/browser";
import base from "./vitest.config.ts";

// Experiment (t751): resolve test-file imports with the client conditions Chromium mode uses
// (Vite's defaultClientConditions without "module", which Vitest drops outside browser mode).
const browserConditions = {
  name: "t751-browser-conditions",
  enforce: "post" as const,
  config(config: any) {
    config.resolve ??= {};
    config.resolve.conditions = ["browser", "development|production"];
  }
};

export default mergeConfig(base, {
  plugins: [nativeDomBrowser(), browserConditions],
  test: { pool: "forks" }
});
