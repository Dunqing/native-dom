import { expect, it } from "vite-plus/test";
import { Window } from "./index.js";
import { getRuntimeStats, resetRuntimeStats } from "./stats.js";

it("profiles runtime operation counters when enabled", () => {
  resetRuntimeStats(true);
  try {
    const window = new Window();
    const element = window.document.createElement("div");
    element.setAttribute("data-kind", "profile");
    element.textContent = "Hello";
    window.document.body.appendChild(element);

    const stats = getRuntimeStats();
    expect(stats.nativeCalls.parseHtmlDocumentNative).toBe(1);
    expect(stats.nativeCalls.createElement).toBe(1);
    expect(stats.nativeCalls.setAttribute ?? 0).toBe(0);
    expect(stats.nativeCalls.setTextContent ?? 0).toBe(0);
    expect(stats.nativeCalls.appendChild ?? 0).toBe(0);
    expect(stats.nativeCalls.appendChildWithElementInit ?? 0).toBe(0);
    expect(stats.nativeCalls.appendChildWithAttributeAndTextInit).toBe(1);
    expect(stats.operations.createElement).toBe(1);
    expect(stats.operations.setAttribute).toBe(1);
    expect(stats.operations.textContentSet).toBe(1);
    expect(stats.operations.appendChild).toBe(1);
    expect(stats.operations.mutationBumps).toBe(3);
    expect(stats.wrappers.created).toBeGreaterThanOrEqual(3);
    expect(stats.wrappers.byKind.DIV).toBe(1);
  } finally {
    resetRuntimeStats(false);
  }
});
