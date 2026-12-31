import http from "node:http"; import { once } from "node:events"; import { beforeAll, expect, test } from "vitest";
beforeAll(async () => { const s = http.createServer((_q, r) => r.end("ok")); s.listen(41880, "127.0.0.1"); await once(s, "listening"); });
test("server answers", async () => { const [r] = await once(http.get("http://127.0.0.1:41880/"), "response"); expect(r.statusCode).toBe(200); });
