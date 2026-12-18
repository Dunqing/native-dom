import { defineConfig } from "vitest/config";
import { nativeDom } from "@native-dom/vitest/config";
export default defineConfig({ plugins: [nativeDom()] });
