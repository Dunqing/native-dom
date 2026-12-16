import { startVitest } from "/home/user/native-dom/packages/vitest/node_modules/vitest/dist/node.js";
import { nativeDomBrowser } from "/home/user/native-dom/packages/vitest/dist/browser/index.js";
const vitest = await startVitest("test", [process.argv[2]], { root: "/home/user/native-dom/packages/vitest/test/browser-fixture", config: false, watch: false, environment: "/home/user/native-dom/packages/vitest/dist/index.js" }, { plugins: [nativeDomBrowser()] });
await vitest.close();
