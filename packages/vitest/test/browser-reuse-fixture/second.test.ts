// Run by src/browser/index.test.ts on one reused worker (nativeDom({ reuseWorkers: true })):
// every file starts from an empty document, without the other file's CSS imports, and gets
// working locators, and a fresh instance of a pre-bundled dependency.
import { threadId } from "node:worker_threads";
import { expect, test } from "vitest";
import { commands, page } from "vitest/browser";
import { visit } from "reuse-state";
import "./second.css";
import "./shared.css";

test("starts from an empty document, with locators of this file", async () => {
  expect(visit()).toBe(1);
  expect(document.body.children).toHaveLength(0);
  const styles = [...document.querySelectorAll("style[data-vite-dev-id]")].map((style) =>
    style.getAttribute("data-vite-dev-id")!.replace(/^.*\//, "")
  );
  expect(styles.sort()).toEqual(["second.css", "shared.css"]);
  document.body.innerHTML = `<p data-testid="text">second</p>`;
  await expect.element(page.getByTestId("text")).toHaveTextContent("second");
  await (commands as any).record(threadId);
});
