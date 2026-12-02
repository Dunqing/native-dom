// Run by src/browser/index.test.ts on one reused worker (nativeDom({ reuseWorkers: true })):
// every file starts from an empty document and gets working locators.
import { threadId } from "node:worker_threads";
import { expect, test } from "vitest";
import { commands, page } from "vitest/browser";

test("starts from an empty document, with locators of this file", async () => {
  expect(document.body.children).toHaveLength(0);
  document.body.innerHTML = `<p data-testid="text">second</p>`;
  await expect.element(page.getByTestId("text")).toHaveTextContent("second");
  await (commands as any).record(threadId);
});
