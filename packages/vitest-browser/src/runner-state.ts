// Fakes the browser-mode runner globals that @vitest/browser's client code
// reads (window.__vitest_browser_runner__, window.__vitest_worker__), so its
// real `page`, locator and `expect.element` code runs in native-dom's window.
// Commands a browser provider would run (clicks, typing, screenshots) go to
// the in-process dispatcher in commands.ts.
import { dispatchCommand } from "./commands.js";

const w = globalThis as any;
const win = (w.window ?? w) as any;

if (!win.__vitest_worker__ && w.__vitest_worker__) {
  win.__vitest_worker__ = w.__vitest_worker__;
}
const workerConfig = w.__vitest_worker__?.config ?? {};
const browserConfig = {
  ...workerConfig.browser,
  name: "chromium",
  provider: "playwright",
  locators: {
    testIdAttribute: "data-testid",
    errorFormat: "html",
    ...workerConfig.browser?.locators
  },
  // No trace viewer: no snapshots are taken.
  traceView: { mode: "off", ...workerConfig.browser?.traceView },
  providerOptions: { actionTimeout: 5000, ...workerConfig.browser?.providerOptions }
};
if (w.__vitest_worker__?.config) {
  w.__vitest_worker__.config.browser = browserConfig;
}

const state = {
  provider: "playwright",
  sessionId: "native-dom",
  iframeId: "native-dom",
  config: { ...workerConfig, browser: browserConfig },
  runner: {},
  activeTraceTaskIds: new Set(),
  browserTraceAttempts: new Map(),
  cdp: undefined,
  commands: {
    triggerCommand(name: string, args: unknown[]) {
      return dispatchCommand(name, args ?? []);
    }
  }
};
win.__vitest_browser_runner__ = state;
w.__vitest_browser_runner__ = state;
