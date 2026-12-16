On hold (user, 2026-12-16): not to be posted.

<!-- Draft for vitest-dev/vitest. Not posted; needs the user's approval of this exact text. -->

# Browser locators ignore CSS `content` alternative text, unlike Playwright

### Describe the bug

`page.getByRole(role, { name })` computes accessible names differently depending on where the locator resolves. `expect.element()` and `locator.elements()` resolve it in the page with Vitest's bundled selector engine, which takes `::before`/`::after` content verbatim. `userEvent.click()` with the Playwright provider resolves it in Playwright, whose engine (`parseCSSContentPropertyAsString` in 1.66) uses the alternative text after `/`. For `content: "\ea50" / ""` the name is `Beta` in Playwright and `Beta\uea50" / "` in the page, so one locator matches for a click and not for an assertion.

### Reproduction

```ts
import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";

const html = `<style>h2::after { content: "\\ea50" / "" }</style><h2>Beta</h2>`;
const heading = () => page.getByRole("heading", { name: "Beta", exact: true });

test("userEvent.click finds the heading", async () => {
  document.body.innerHTML = html;
  await userEvent.click(heading(), { timeout: 2000 }); // passes
});

test("expect.element finds the heading", async () => {
  document.body.innerHTML = html;
  await expect.element(heading(), { timeout: 2000 }).toBeInTheDocument(); // times out
});
```

Vitest 5.1.2, `@vitest/browser-playwright` 5.1.2, Playwright 1.66.0, Chromium 158.0.8127.88 (headless), Linux.

### Cause

In `@vitest/browser/dist/locators-*.js`, the pseudo-element content reader returns the computed `content` without its quotes when it starts and ends with a quote. Chromium computes `"\ea50" / ""`, so the reader returns `" / "`. Playwright tokenizes the value and, after a `/`, uses only the strings and `attr()` that follow.

### Suggested fix

Port Playwright's `parseCSSContentPropertyAsString` (and its use for `::before`/`::after`) to the in-page engine.
