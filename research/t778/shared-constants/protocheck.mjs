// Window.prototype chain metadata per realm, across option sets: must be identical.
const { environment } = await import("/home/user/native-dom/packages/vitest/dist/index.js");
const meta = (w) => {
  const acc = [], on = [], seen = new Set();
  for (let p = Object.getPrototypeOf(w); p; p = Object.getPrototypeOf(p))
    for (const k of Object.getOwnPropertyNames(p)) {
      if (seen.has(k)) continue; seen.add(k);
      const d = Object.getOwnPropertyDescriptor(p, k);
      if (d && !("value" in d)) { acc.push(k); if (k.startsWith("on") && d.get && d.set) on.push(k); }
    }
  return JSON.stringify([acc, on]);
};
const sets = [
  { "@native-dom/vitest/realmPool": true },
  { "@native-dom/vitest/realmPool": true, nativeDom: { browser: "chromium", layout: true }, "@native-dom/vitest/browser": { integerTimerIds: true, images: true } },
  { "@native-dom/vitest/realmPool": true, nativeDom: { layout: false, url: "https://example.com/x" } },
  { "@native-dom/vitest/realmPool": true }
];
const seen = new Set();
for (const o of sets) {
  const vm = await environment.setupVM(o);
  const g = vm.getVmContext();
  // The window, not the global: the environment keeps it as the document's view.
  const w = Object.getPrototypeOf(g.document).constructor && g.document.defaultView;
  const m = meta(Object.create(g.Window.prototype)); seen.add(m); console.log(typeof g.Window, m.length);
  await vm.teardown();
}
console.log("distinct metadata across option sets:", seen.size);
