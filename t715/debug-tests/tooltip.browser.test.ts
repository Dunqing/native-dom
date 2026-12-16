import { expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { page } from "vitest/browser";
import TooltipSingletonTest from "../tooltip/tooltip-singleton-test.svelte";
import { expectExists } from "../browser-utils";
import { startLog } from "./log";

for (let i = 0; i < 8; i++) {
	it(`prev ${i}`, async () => {
		await render(TooltipSingletonTest, { delayDuration: 50, skipDelayDuration: 0 } as any);
		await page.getByTestId("trigger-1").hover();
		await expectExists(page.getByTestId("content"));
		await page.getByTestId("trigger-2").hover();
	});
	it(`instant ${i}`, async () => {
		const l = startLog();
		await render(TooltipSingletonTest, { delayDuration: 50, skipDelayDuration: 300 } as any);
		l.mark("rendered");
		await page.getByTestId("trigger-1").hover();
		l.mark("hovered trigger-1");
		await expectExists(page.getByTestId("content"));
		const st = page.getByTestId("content").element().getAttribute("data-state");
		l.mark("state " + st);
		l.done(`instant ${i} ${st === "delayed-open" ? "PASS" : "FAIL"}`);
	});
}
