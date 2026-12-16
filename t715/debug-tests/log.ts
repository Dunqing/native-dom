export function startLog() {
	const log: string[] = [];
	const t0 = performance.now();
	const name = (el: any) => (el && el.getAttribute ? el.getAttribute("data-testid") ?? el.tagName : String(el));
	const types = ["scroll", "scrollend", "pointerover", "pointerenter", "pointerleave", "pointerdown", "pointerup", "contextmenu", "click", "focusin"];
	const h = (e: any) => {
		if ((e.type === "pointerenter" || e.type === "pointerleave") && !e.target.getAttribute?.("data-testid")) return;
		log.push(`${Math.round(performance.now() - t0)} ${e.type} ${name(e.target)} rel=${name(e.relatedTarget)} @${e.clientX},${e.clientY}`);
	};
	for (const t of types) document.addEventListener(t, h, true);
	const hw = (e: any) => log.push(`${Math.round(performance.now() - t0)} window-${e.type} target=${e.target === document ? "document" : name(e.target)} scrollY=${scrollY} docScrollTop=${document.documentElement.scrollTop}`);
	window.addEventListener("scroll", hw, true);
	const mo = new MutationObserver((ms) => {
		for (const m of ms) {
			const el = m.target as Element;
			if (m.type === "attributes" && name(el) && el.getAttribute?.("data-testid")) log.push(`${Math.round(performance.now() - t0)} attr ${name(el)} ${m.attributeName}=${el.getAttribute(m.attributeName!)}`);
			if (m.type === "childList") for (const n of m.removedNodes) if ((n as any).querySelectorAll) for (const c of [n, ...(n as any).querySelectorAll("[data-testid]")]) if ((c as any).getAttribute?.("data-testid")) log.push(`${Math.round(performance.now() - t0)} removed ${name(c)}`);
			if (m.type === "childList") for (const n of m.addedNodes) if ((n as any).querySelectorAll) for (const c of [n, ...(n as any).querySelectorAll("[data-testid]")]) if ((c as any).getAttribute?.("data-testid")) log.push(`${Math.round(performance.now() - t0)} added ${name(c)}`);
		}
	});
	mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state"] });
	return {
		mark: (s: string) => log.push(`${Math.round(performance.now() - t0)} -- ${s}`),
		done: async (label: string) => {
			await new Promise((r) => setTimeout(r, 300));
			for (const t of types) document.removeEventListener(t, h, true);
			window.removeEventListener("scroll", hw, true);
			mo.disconnect();
			console.log(`DBG ${label}\n` + log.join("\n"));
		},
	};
}
