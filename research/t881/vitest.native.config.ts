import { nativeDomBrowser } from "@native-dom/vitest/browser";
import { defineConfig } from "vitest/config";

export default defineConfig({
    plugins: [nativeDomBrowser()],
    test: {
        pool: "forks",
        browser: {
            enabled: true,
            headless: true,
            ui: false,
            instances: [{ browser: "chromium" }]
        },
        include: ["src/**/*.spec.ts"],
        setupFiles: ["./test/setup.ts"],
        globals: true,
        watch: false,
        reporters: ["default", ["json", { outputFile: process.env.ND_JSON ?? "./test-output/nd.json" }]]
    }
});
