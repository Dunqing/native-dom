import { expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { page, userEvent } from "vitest/browser";
import LinkPreviewTest from "../link-preview/link-preview-test.svelte";
import { expectExists, expectNotExists } from "../browser-utils";
import { startLog } from "./log";

const r = (el: Element | null) => {
	if (!el) return "null";
	const b = el.getBoundingClientRect();
	return `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}`;
};
async function open(props: any) {
	await render(LinkPreviewTest, props);
	await expectNotExists(page.getByTestId("content"));
	await page.getByTestId("trigger").hover();
	await expectExists(page.getByTestId("content"));
}
for (let i = 0; i < 8; i++) {
	it(`prev ${i}`, async () => {
		await open({ contentProps: { escapeKeydownBehavior: "ignore" } });
		await page.getByTestId("content").click();
		await userEvent.keyboard("{Escape}");
		await expectExists(page.getByTestId("content"));
	});
	it(`lp ${i}`, async () => {
		const l = startLog();
		await open({ contentProps: { interactOutsideBehavior: "ignore" } });
		await page.getByTestId("content").click();
		const content = page.getByTestId("content").element();
		const outside = page.getByTestId("outside").element();
		const ob = outside.getBoundingClientRect();
		const cx = ob.left + ob.width / 2, cy = ob.top + ob.height / 2;
		const hit = document.elementFromPoint(cx, cy);
		l.mark(`viewport ${innerWidth}x${innerHeight} trigger ${r(page.getByTestId("trigger").element())} content ${r(content)} outside ${r(outside)} hit@outside=${hit?.getAttribute("data-testid") ?? hit?.tagName} sel="${getSelection()?.toString()}"`);
		await page.getByTestId("outside").click({ force: true });
		l.mark(`after click content=${!!document.querySelector('[data-testid="content"]')}`);
		await new Promise((res) => setTimeout(res, 300));
		const ok = !!document.querySelector('[data-testid="content"]');
		l.done(`lp ${i} ${ok ? "PASS" : "FAIL"}`);
	});
}
