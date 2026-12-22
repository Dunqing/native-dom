import { it } from "vite-plus/test";
import { appendFileSync } from "node:fs";
(globalThis as any).__log = (...a: unknown[]) => appendFileSync(process.env.PROBE_OUT ?? "/tmp/claude-0/s/846472296991/scratchpad/out/probe.txt", a.join(" ") + "\n");
import { Window } from "../index.js";
// eslint-disable-next-line
const scenarios = require("./scenarios.cjs");

it("probe t920", async () => {
  const realWait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (const [name, fn] of Object.entries(scenarios)) {
    if (typeof fn !== "function") continue;
    const window = new Window();
    try {
      const result = await (fn as any)(window, realWait);
      (globalThis as any).__log(name, JSON.stringify(result));
    } catch (e) {
      (globalThis as any).__log(name, "ERROR", String(e));
    }
    window.close();
  }
});

import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
it("probe t920 leak", async () => {
  setFlagsFromString("--expose-gc");
  const gc = runInNewContext("gc") as () => void;
  setFlagsFromString("--no-expose-gc");
  const window = new Window();
  const { document } = window;
  document.head.innerHTML = `<style>${scenarios.STYLE}</style>`;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  async function make(): Promise<WeakRef<object>> {
    const target = document.createElement("div");
    target.className = "n";
    document.body.append(target);
    target.getAnimations();
    await wait(150);
    target.remove();
    return new WeakRef(target);
  }
  const reference = await make();
  for (let round = 0; round < 6; round++) {
    (document as any)._sweepDetachedWrappers();
    gc();
    await wait(1);
  }
  (globalThis as any).__log("leak: collected =", reference.deref() === undefined);
  window.close();
});

it("probe t920 cost", async () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const tag = process.env.PROBE_TAG ?? "";
  for (const n of [0, 200, 1000]) {
    for (const fill of ["none", "forwards"]) {
      const window = new Window();
      const { document } = window;
      document.head.innerHTML =
        "<style>@keyframes g { from { opacity: 0 } } .e { animation: g 1ms } " +
        `.i { animation: g 1s infinite ${fill} } .s { animation: g 1s infinite }</style>`;
      document.body.innerHTML = '<div class="i"></div><div class="s"></div>' + '<p class="e"></p>'.repeat(n);
      // An object only for .i; .s spins with no object, which keeps frames running.
      (document.querySelector(".i") as any).getAnimations();
      await wait(50);
      document.querySelector(".i")!.getAnimations();
      const rounds = 200;
      const samples: number[] = [];
      for (let r = 0; r < 5; r++) {
        const start = performance.now();
        for (let i = 0; i < rounds; i++) document.querySelector(".i")!.getAnimations();
        samples.push(((performance.now() - start) / rounds) * 1000);
      }
      samples.sort((a, b) => a - b);
      // Frame cost: CPU over 500 ms of idle time with the spinner running.
      const cpu0 = process.cpuUsage();
      await wait(500);
      const cpu = process.cpuUsage(cpu0);
      (globalThis as any).__log(`${tag} cost n=${n} heldFill=${fill}: getAnimations median ${samples[2].toFixed(1)} us; idle-frames cpu ${((cpu.user + cpu.system) / 1000).toFixed(0)} ms/500ms`);
      window.close();
    }
  }
}, 300000);

it("probe t951 held cost", async () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const tag = process.env.PROBE_TAG ?? "";
  for (const n of [0, 200, 1000]) {
    for (const mode of ["element", "document"]) {
      const window = new Window();
      const { document } = window;
      document.head.innerHTML =
        "<style>@keyframes g { from { opacity: 0 } } .e { animation: g 30ms } " +
        ".i { animation: g 1s infinite } .s { animation: g 1s infinite }</style>";
      document.body.innerHTML = '<div class="i"></div><div class="s"></div>' + '<p class="e"></p>'.repeat(n);
      // element: only .i's object exposed; document: every running .e exposed too.
      if (mode === "document") document.getAnimations();
      else (document.querySelector(".i") as any).getAnimations();
      await wait(100);
      document.querySelector(".i")!.getAnimations();
      const rounds = 200;
      const samples: number[] = [];
      for (let r = 0; r < 5; r++) {
        const start = performance.now();
        for (let i = 0; i < rounds; i++) document.querySelector(".i")!.getAnimations();
        samples.push(((performance.now() - start) / rounds) * 1000);
      }
      samples.sort((a, b) => a - b);
      const cpu0 = process.cpuUsage();
      await wait(500);
      const cpu = process.cpuUsage(cpu0);
      (globalThis as any).__log(`${tag} held n=${n} exposed=${mode}: getAnimations median ${samples[2].toFixed(1)} us; idle-frames cpu ${((cpu.user + cpu.system) / 1000).toFixed(0)} ms/500ms`);
      window.close();
    }
  }
}, 300000);
