import { readFileSync } from "node:fs";
const { environment } = await import("/home/user/native-dom/packages/vitest/dist/index.js");
const src = readFileSync("/home/user/native-dom/packages/runtime/src/interface-tags.ts", "utf8");
const names = [...src.match(/taggedInterfaceNames[^=]*= \[([\s\S]*?)\];/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
for (const options of [{ "@native-dom/vitest/realmPool": true }, { "@native-dom/vitest/realmPool": true, nativeDom: { browser: "chromium", layout: true }, "@native-dom/vitest/browser": { integerTimerIds: true, images: true } }]) {
  const vm = await environment.setupVM(options);
  const g = vm.getVmContext();
  const w = g.window ?? g;
  const fail = names.filter((n) => { const v = w[n]; return !(typeof v === "function" && v.prototype?.constructor === v && (v.name === n || v.name === "Window" + n)); });
  const tagged = names.filter((n) => typeof w[n] === "function" && Object.prototype.toString.call(w[n].prototype) === `[object ${n}]`);
  console.log(JSON.stringify(options).slice(0, 60), "fail:", fail, "tagged:", tagged.length, "/", names.length);
  await vm.teardown();
}
