// The first setup file of a project using nativeDomBrowser(). Installs
// Vitest's real Playwright locators (page.getByRole etc.) and the real
// expect.element matchers on top of the in-process `vitest/browser` module.
import "./context.js";
import "@vitest/browser-playwright/dist/locators.js";
import { selectorEngine } from "@vitest/browser/locators";
import "@vitest/browser/dist/expect-element.js";
import { beforeEach } from "vitest";
import { installElementEngine, resetUser } from "./commands.js";

installElementEngine(selectorEngine);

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

beforeEach(() => {
  ensureTesterStyle();
  resetUser();
});
