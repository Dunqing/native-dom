import net from "node:net"; import fs from "node:fs"; import { Worker, MessageChannel } from "node:worker_threads"; import timers from "node:timers"; import { once } from "node:events";
import { test } from "vitest";
test("leaves unref'd things", async () => {
  const s = net.createServer(); s.listen(0, "127.0.0.1"); await once(s, "listening"); s.unref();
  const w = new Worker(`setInterval(()=>{},50)`, { eval: true }); await once(w, "online"); w.unref();
  timers.setInterval(() => {}, 1000).unref();
  timers.setTimeout(() => {}, 5000);
  fs.watchFile("watched", () => {});
  const { port1 } = new MessageChannel(); port1.on("message", () => {});
});
