import { beforeAll, afterAll } from "vitest";
import { cdp, commands } from "vitest/browser";

beforeAll(async () => {
    await cdp().send("Profiler.enable");
    await cdp().send("Profiler.setSamplingInterval", { interval: 1000 });
    await cdp().send("Profiler.start");
});
afterAll(async () => {
    const { profile } = await cdp().send("Profiler.stop") as any;
    await commands.writeFile(`prof-chromium/${Date.now()}-${Math.random().toString(36).slice(2)}.cpuprofile`, JSON.stringify(profile));
});
