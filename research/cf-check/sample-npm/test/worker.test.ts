import { env, SELF } from "cloudflare:test";
import { expect, it } from "vitest";
it("worker", async ({ task }) => {
  const rt = ({ ua: globalThis.navigator?.userAgent, doc: typeof document, node: (globalThis as any).process?.versions?.node ?? null }); task.meta.rt = rt; console.log("WORKER-RT", JSON.stringify(rt));
  const res = await SELF.fetch("https://x.test/a");
  expect(await res.text()).toBe("stored:hello");
  expect(await env.KV.get("/a")).toBe("hello");
});
