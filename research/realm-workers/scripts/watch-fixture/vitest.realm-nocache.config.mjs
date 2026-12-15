import {
  realmPool,
  nativeDom
} from "/private/tmp/nd-realm-workers.bQ4RBv/suites/.native-dom-install-main/suites/realm-element-web/node_modules/@native-dom/vitest/dist/config.js";
export default {
  plugins: [nativeDom()],
  test: {
    pool: realmPool(),
    isolate: false,
    environment:
      "/private/tmp/nd-realm-workers.bQ4RBv/suites/.native-dom-install-main/suites/realm-element-web/node_modules/@native-dom/vitest/dist/index.js",
    include: ["test/**/*.test.ts"],
    fsModuleCache: false
  }
};
