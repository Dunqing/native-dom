import { expect, it } from "vitest";
export function probe(name) {
  it(name, async () => {
    const loaded = () => process.moduleLoadList.some((n) => /undici/.test(n));
    const win = document._associatedWindow;
    const r = { file: name, pid: process.pid, coldAtStart: !loaded() };
    const c = new AbortController();
    const s = AbortSignal.any([c.signal, AbortSignal.timeout(60_000)]);
    r.instanceofOk = c.signal instanceof AbortSignal && s instanceof AbortSignal;
    r.typeofFetch = typeof fetch;
    r.loadedAfterSignals = loaded();
    const d = Object.getOwnPropertyDescriptor(globalThis, "Request");
    r.requestIsWindows = Request === win.Request;
    r.requestDescriptor = d && ("value" in d ? "data" : "accessor");
    r.url = new Request("/api?x=1").url;
    r.loadedAfterRequest = loaded();
    const src = new AbortController();
    const req = new Request("/api", { signal: src.signal });
    const log = [];
    src.signal.addEventListener("abort", () => log.push(`source:${req.signal.aborted}`));
    req.signal.addEventListener("abort", () => log.push("request"));
    src.abort();
    r.order = log.join(",");
    r.fetch = await (await fetch("data:,ok")).text();
    (await import("node:fs")).appendFileSync(process.env.T804_OUT, JSON.stringify(r) + "\n");
    expect(r.fetch).toBe("ok");
  });
}
