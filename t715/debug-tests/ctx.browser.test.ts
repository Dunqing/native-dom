import { expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { page } from "vitest/browser";
import ContextMenuIntegrationTest from "../context-menu/context-menu-integration-test.svelte";
import ContextMenuNestedTest from "../context-menu/context-menu-nested-test.svelte";
import { expectExists, expectNotExists, waitForDismissibleLayer } from "../browser-utils";
import { startLog } from "./log";

const r = (el: Element | null) => {
	if (!el) return "null";
	const b = el.getBoundingClientRect();
	return `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}`;
};
for (let i = 0; i < 8; i++) {
	it(`prev ${i}`, async () => {
		await render(ContextMenuIntegrationTest);
		await page.getByTestId("select-trigger-1").click();
		await expectExists(page.getByTestId("select-content-1"));
		await waitForDismissibleLayer(page.getByTestId("select-content-1"));
		await page.getByTestId("select-trigger-2").click();
		await new Promise((resolve) => setTimeout(resolve, 50));
		await expectNotExists(page.getByTestId("select-content-1"));
		await expectExists(page.getByTestId("select-content-2"));
	});
	it(`nested ${i}`, async () => {
		const l = startLog();
		await render(ContextMenuNestedTest);
		l.mark("rendered trigger " + r(page.getByTestId("trigger").element()));
		await page.getByTestId("trigger").click({ button: "right" });
		await expectExists(page.getByTestId("content"));
		l.mark("content " + r(page.getByTestId("content").element()) + " nested-trigger " + r(page.getByTestId("nested-trigger").element()));
		await page.getByTestId("nested-trigger").click({ button: "right" });
		l.mark("right-clicked nested-trigger");
		let ok = true;
		try { await expect.element(page.getByTestId("nested-content"), { timeout: 1000 }).toBeInTheDocument(); } catch { ok = false; }
		l.mark("content now " + r(document.querySelector('[data-testid="content"]')));
		l.done(`nested ${i} ${ok ? "PASS" : "FAIL"}`);
	});
}
