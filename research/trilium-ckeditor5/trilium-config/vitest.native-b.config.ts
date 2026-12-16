import { mergeConfig } from "vitest/config";
import { nativeDomBrowser } from "@native-dom/vitest/browser";
import base from "./vitest.config.ts";

export default mergeConfig(base, {
  plugins: [nativeDomBrowser()],
  resolve: {
    alias: [
      { find: /^mathlive$/, replacement: "/home/user/tri/node_modules/mathlive/mathlive.mjs" }
    ]
  },
  test: { pool: "forks" }
});
