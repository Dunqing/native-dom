import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ["*.test.ts"],
    browser: { enabled: true, provider: playwright(), headless: true, instances: [{ browser: "chromium" }] }
  }
});
