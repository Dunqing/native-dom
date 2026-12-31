import http from "node:http"; import net from "node:net"; import dgram from "node:dgram"; import fs from "node:fs";
import { spawn } from "node:child_process"; import { Worker } from "node:worker_threads"; import timers from "node:timers"; import { once } from "node:events";
import { afterAll, test } from "vitest";
const close: (() => unknown)[] = [];
afterAll(async () => { for (const c of close) await c(); });
test("opens everything and closes it in afterAll", async () => {
  const h = http.createServer((_q, r) => r.end("x")); h.listen(0, "127.0.0.1"); await once(h, "listening");   const port = (h.address() as any).port;
  const res = await fetch(`http://127.0.0.1:${port}/`); await res.text();
  const c = net.connect(port, "127.0.0.1"); await once(c, "connect"); close.push(() => c.destroy());
  const u = dgram.createSocket("udp4"); u.bind(0, "127.0.0.1"); await once(u, "listening"); close.push(() => new Promise((r) => u.close(r)));
  const child = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: "ignore" }); await once(child, "spawn"); close.push(async () => { child.kill(); await once(child, "exit"); });
  const w = new Worker(`setInterval(()=>{},50)`, { eval: true }); await once(w, "online"); close.push(() => w.terminate());
  const wa = fs.watch("watched"); close.push(() => wa.close());
  const t = timers.setInterval(() => {}, 50); close.push(() => timers.clearInterval(t));
  close.push(() => (h as any).closeAllConnections?.()); close.push(() => new Promise((r) => h.close(r)));
});
