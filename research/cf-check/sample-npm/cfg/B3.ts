import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
const cf = () => cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } });
export default defineConfig({ plugins: [nativeDom()], test: { projects: [
  { extends: false, plugins: [cf()], test: { name: "worker", include: ["test/worker.test.ts"] } },
  { extends: true, test: { name: "dom", environment: "native-dom", include: ["test/dom.test.ts"] } },
] } });
