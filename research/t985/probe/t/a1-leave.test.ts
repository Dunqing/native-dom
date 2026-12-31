import http from "node:http"; import net from "node:net"; import dgram from "node:dgram"; import fs from "node:fs";
import { spawn } from "node:child_process"; import { Worker } from "node:worker_threads"; import timers from "node:timers"; import { once } from "node:events";
import { test } from "vitest";
const log = (k: string) => fs.appendFileSync(process.env.OUT + ".log", k + "\n");
test("leave everything open", async () => {
  const h = http.createServer((_q, r) => r.end("file a1")); h.listen(41877, "127.0.0.1"); await once(h, "listening");
  const n = net.createServer((s) => s.on("data", () => log("socket"))); n.listen(41878, "127.0.0.1"); await once(n, "listening");
  const c = net.connect(41878, "127.0.0.1"); await once(c, "connect");
  const u = dgram.createSocket("udp4"); u.bind(41879, "127.0.0.1"); await once(u, "listening");
  const child = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: "ignore" }); await once(child, "spawn");
  const w = new Worker(`const {parentPort}=require("node:worker_threads");setInterval(()=>parentPort.postMessage(1),50)`, { eval: true });
  w.on("message", () => log("worker")); await once(w, "online");
  fs.watch("watched", () => log("watch"));
  timers.setInterval(() => { log("nodeTimer"); c.write("x"); }, 50);
  setInterval(() => log("windowTimer"), 50);
  fs.writeFileSync(process.env.OUT + ".state", JSON.stringify({ worker: process.pid, child: child.pid }));
});
