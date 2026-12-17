import { playwright } from "@vitest/browser-playwright";
import { nativeDomBrowser } from "@native-dom/vitest/browser";
import { defineConfig } from "vitest/config";

export default defineConfig({
    plugins: [nativeDomBrowser()],
    test: {
        pool: (process.env.ND_POOL as any) || "forks",
        browser: {
            enabled: true,
            provider: playwright({ contextOptions: { locale: "en-US" } }),
            headless: true,
            ui: false,
            instances: [{ browser: "chromium" }]
        },
        include: ["src/**/*.spec.ts"],
        setupFiles: ["./test/setup.ts"],
        globals: true,
        watch: false
    }
});
