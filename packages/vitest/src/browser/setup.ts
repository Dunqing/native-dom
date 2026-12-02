// The first setup file of a project using nativeDomBrowser(). Installs
// Vitest's real Playwright locators (page.getByRole etc.) and the real
// expect.element matchers on top of the in-process `vitest/browser` module.
import "./context.js";
import "@vitest/browser-playwright/dist/locators.js";
import { Locator, selectorEngine } from "@vitest/browser/locators";
import "@vitest/browser/dist/expect-element.js";
import { beforeEach } from "vitest";
import { installLocators, nativeWindowApi, resetUser } from "./commands.js";
import { refreshWarmModulesAfterEntry, runnerConfig } from "./vitest-internals.js";

installLocators({ Locator, selectorEngine });
refreshWarmModulesAfterEntry();

// The style Vitest's browser tester page puts in <head>: with it, body fills
// the viewport, so a click on document.body lands on body, not on whatever
// a test rendered at the top of the page.
const testerStyle = `html {
  padding: 0;
  margin: 0;
}
body {
  padding: 0;
  margin: 0;
  min-height: 100vh;
}`;

function ensureTesterStyle() {
  const document = (globalThis as any).document;
  if (!document?.head || document.getElementById("vitest-tester-style")) return;
  const style = document.createElement("style");
  style.id = "vitest-tester-style";
  style.textContent = testerStyle;
  document.head.prepend(style);
}

ensureTesterStyle();

// Vitest's orchestrator sizes the tester iframe to browser.viewport (default
// 414x896) before it runs a test file, so a file starts at that size even after
// an earlier one called page.viewport(). Native-dom's window would otherwise
// stay at its own 1024x768 default.
function applyConfiguredViewport() {
  const viewport = runnerConfig()?.browser?.viewport;
  const width = viewport?.width ?? 414;
  const height = viewport?.height ?? 896;
  const window = (globalThis as any).window;
  if (window?._viewportWidth === width && window?._viewportHeight === height) return;
  nativeWindowApi()?.setWindowSize({ width, height });
}

applyConfiguredViewport();

beforeEach(() => {
  ensureTesterStyle();
  resetUser();
});
