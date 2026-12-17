import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
const cf = () => cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } });
export default defineConfig({ plugins: [nativeDom(), cf()], test: { include: ["test/*.test.ts"] } });
