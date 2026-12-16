import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";
import { playwright } from "../../vitest/node_modules/@vitest/browser-playwright/dist/index.js";

const include = ["repro.test.tsx"];
export default defineConfig({
  test: {
    projects: [
      { plugins: [nativeDom()], test: { name: "native-dom", include, environment: "/home/user/native-dom/packages/vitest-environment/dist/index.js", pool: "forks" } },
      { test: { name: "jsdom", include, environment: "jsdom" } },
      { test: { name: "happy-dom", include, environment: "happy-dom" } },
      {
        test: {
          name: "chromium",
          include,
          browser: { enabled: true, headless: true, provider: playwright({ launchOptions: { executablePath: "/opt/pw-browsers/chromium" } }), instances: [{ browser: "chromium" }] }
        }
      }
    ]
  }
});
