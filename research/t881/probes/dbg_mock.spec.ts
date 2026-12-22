import { commands } from "vitest/browser";
import { it, vi } from "vitest";
vi.mock("mathlive", () => ({
    get MathfieldElement(): never {
        throw new Error("Failed to fetch dynamically imported module");
    }
}));
it("probe", async () => {
    const out: any = {};
    try { const m: any = await import("mathlive"); out.resolved = true; out.keys = Object.keys(m); out.isProxy = String(m); try { void m.MathfieldElement; out.read = "ok"; } catch (e) { out.read = "threw " + (e as Error).message; } }
    catch (e) { out.resolved = false; out.error = (e as Error).message; }
    await commands.writeFile("./test-output/probe.json", JSON.stringify(out));
});
