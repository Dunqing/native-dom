import { mergeConfig } from "vitest/config";
import { nativeDomBrowser } from "@native-dom/vitest/browser";
import base from "./vitest.config.ts";

export default mergeConfig(base, {
    plugins: [nativeDomBrowser()],
    test: { pool: "forks" }
});
