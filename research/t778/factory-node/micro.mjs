// Microbenchmarks of the runtime factory's patterns, each compiled once and run in a new vm
// context per iteration (cold closures, as each realm runs the runtime script).
// Usage: node micro.mjs [iterations]; prints one JSON line per case (median ms per run).
import vm from "node:vm";
const iters = Number(process.argv[2] ?? 200);
const N = 400; // interfaces, as the factory's 418
const cases = {
  // 400 classes with 6 methods and 6 accessors each, in a chain of 4.
  classDefinition: `
    let Base = class {};
    for (let i = 0; i < ${N}; i++) {
      const P = i % 4 === 0 ? class {} : Base;
      Base = class extends P {
        constructor() { super(); this.x = 1; }
        m0() { return 0; } m1() { return 1; } m2() { return 2; }
        m3() { return 3; } m4() { return 4; } m5() { return 5; }
        get a0() { return 0; } set a0(v) {} get a1() { return 1; } set a1(v) {}
        get a2() { return 2; } set a2(v) {} get a3() { return 3; }
        get a4() { return 4; } get a5() { return 5; }
        static s = 1;
      };
    }`,
  // The same members added with defineProperty after the class, no dictionary switch.
  defineFast: defineCase(false),
  // As beginPrototypeSetup: switch the prototype to dictionary mode first.
  defineDictionary: defineCase(true),
  // 20 accessors with fresh closures per property, as defineStyleAttributes builds them.
  closuresAndDescriptors: `
    const out = [];
    for (let i = 0; i < ${N * 20}; i++) {
      const name = "p" + i;
      out.push({ configurable: true, enumerable: true,
        get() { return name; }, set(v) { this[name] = v; } });
    }`
};
function defineCase(dictionary) {
  return `
    const names = []; for (let j = 0; j < 20; j++) names.push("k" + j);
    for (let i = 0; i < ${N}; i++) {
      const C = class {};
      const p = C.prototype;
      ${dictionary ? `Object.defineProperty(p, "__d", { configurable: true, value: true }); delete p.__d;` : ""}
      for (let j = 0; j < 20; j++) {
        const n = names[j];
        Object.defineProperty(p, n, { configurable: true, enumerable: true,
          get() { return n; }, set(v) {} });
      }
    }`;
}
const med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
for (const [name, source] of Object.entries(cases)) {
  const script = new vm.Script(source, { filename: name + ".js" });
  const times = [];
  for (let i = 0; i < iters + 20; i++) {
    const context = vm.createContext({});
    const t0 = performance.now();
    script.runInContext(context);
    const t = performance.now() - t0;
    if (i >= 20) times.push(t);
  }
  console.log(JSON.stringify({ node: process.version, case: name, medianMs: +med(times).toFixed(3) }));
}
