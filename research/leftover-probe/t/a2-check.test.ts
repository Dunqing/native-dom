import http from "node:http"; import net from "node:net"; import dgram from "node:dgram"; import fs from "node:fs"; import { test } from "vitest";
const tryListen = (s: any, start: () => void) => new Promise<string>((r) => { s.once("error", (e: any) => r(e.code)); s.once("listening", () => { s.close(); r("free"); }); start(); });
test("look for them", async () => {
  const st = JSON.parse(fs.readFileSync(process.env.OUT + ".state", "utf8"));
  const before = fs.readFileSync(process.env.OUT + ".log", "utf8").length;
  fs.writeFileSync("watched/x", String(Math.random()));
  await new Promise((r) => setTimeout(r, 600));
  const seen = [...new Set(fs.readFileSync(process.env.OUT + ".log", "utf8").slice(before).split("\n").filter(Boolean))];
  const a = http.createServer(), b = net.createServer(), d = dgram.createSocket("udp4");
  let child = "alive"; try { process.kill(st.child, 0); } catch { child = "dead"; }
  const out = { sameProcess: st.worker === process.pid, http: await tryListen(a, () => a.listen(41877, "127.0.0.1")), tcp: await tryListen(b, () => b.listen(41878, "127.0.0.1")), udp: await tryListen(d, () => d.bind(41879, "127.0.0.1")), child, callbacksRunning: seen };
  fs.writeFileSync(process.env.OUT!, JSON.stringify(out));
});
