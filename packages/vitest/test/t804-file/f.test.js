import { expect, it } from "vitest";
it("file page", async () => {
  const out = {};
  out.href = location.href;
  try { out.fetchUrl = (await fetch("/x").catch((e) => e)).message ?? "resolved"; } catch (e) { out.fetchUrl = "threw " + e.message; }
  try { out.request = new Request("/api").url; } catch (e) { out.request = "threw " + e.message; }
  (await import("node:fs")).appendFileSync(process.env.T804_OUT, JSON.stringify(out) + "\n");
});
