import { test } from "vitest";
test("count", () => {
  let ifaces = 0, protoKeys = 0, accessors = 0, methods = 0, staticKeys = 0;
  for (const name of Object.getOwnPropertyNames(window)) {
    const v = (window as any)[name];
    if (typeof v !== "function" || !v.prototype || !/^[A-Z]/.test(name)) continue;
    // only native-dom interfaces: their prototype chain reaches EventTarget/Node or they are not host builtins
    const src = Function.prototype.toString.call(v);
    if (src.includes("[native code]")) continue;
    ifaces++;
    staticKeys += Object.getOwnPropertyNames(v).length;
    for (const k of Reflect.ownKeys(v.prototype)) {
      protoKeys++;
      const d = Object.getOwnPropertyDescriptor(v.prototype, k)!;
      if (d.get || d.set) accessors++; else if (typeof d.value === "function") methods++;
    }
  }
  console.log(JSON.stringify({ ifaces, protoKeys, accessors, methods, staticKeys, windowKeys: Object.getOwnPropertyNames(window).length }));
});
