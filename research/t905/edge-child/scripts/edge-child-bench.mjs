// RESEARCH t905: t885's CSS-in-JS page (one <style> per component, :where() hash scopes,
// custom properties), with and without one :first-child rule. Times 20 component appends,
// each followed by a getComputedStyle read, as a rendering library does.
// usage: node edge-child-bench.mjs <runtime dist/index.js> [rounds]
const { Window: NativeWindow } = await import(process.argv[2]);
const rounds = Number(process.argv[3] ?? 30);
const themeCss = `.theme { ${Array.from({ length: 120 }, (_, i) => `--token-${i}: rgb(${i}, ${(i * 7) % 256}, 200);`).join(" ")} --token-size: 14px; --token-radius: 6px; --token-padding: 4px 15px; }`;
const parts = ["root", "icon", "label", "addon", "suffix", "content", "extra", "footer"];
const sheets = Array.from({ length: 30 }, (_, c) => {
  const base = `:where(.css-h${c}).c${c}`;
  let s = `${base}-root { display: inline-flex; box-sizing: border-box; color: var(--token-${c}); font-size: var(--token-size); border-radius: var(--token-radius); padding: var(--token-padding); transition: all 0.2s; }`;
  s += `${base}-root:hover { color: var(--token-${c + 1}); }`;
  s += `${base}-root[disabled], ${base}-root.c${c}-disabled { opacity: 0.5; cursor: not-allowed; }`;
  s += `${base}-root.c${c}-lg { font-size: calc(var(--token-size) + 2px); }`;
  for (const [i, p] of parts.entries())
    s += `${base}-${p} { margin-inline-start: ${i}px; color: var(--token-${(c + i) % 120}); background: var(--token-${(c * 3 + i) % 120}, transparent); }`;
  return s;
});
function run(extra) {
  const window = new NativeWindow('<div class="theme"><main id="app"></main></div>');
  const document = window.document;
  for (const sheet of [themeCss, ...sheets, ...extra]) {
    const style = document.createElement("style");
    style.textContent = sheet;
    document.head.appendChild(style);
  }
  const app = document.getElementById("app");
  const components = Array.from({ length: 20 }, (_, index) => {
    const c = index % sheets.length;
    const root = document.createElement("div");
    root.className = `css-h${c} c${c}-root${index % 4 === 0 ? ` c${c}-lg` : ""}`;
    for (const p of parts) {
      const child = document.createElement("span");
      child.className = `css-h${c} c${c}-${p}`;
      child.textContent = p;
      root.appendChild(child);
    }
    return root;
  });
  window.getComputedStyle(app).getPropertyValue("color");
  const t = process.hrtime.bigint();
  let out = 0;
  for (const root of components) {
    app.appendChild(root);
    out += window.getComputedStyle(root.lastChild).getPropertyValue("color").length;
  }
  const ms = Number(process.hrtime.bigint() - t) / 1e6;
  const firstColor = window.getComputedStyle(app.firstChild.firstChild).getPropertyValue("color");
  window.close?.();
  return { ms, firstColor };
}
const cases = { none: [], "first-child": ["main > div:first-child { outline: 1px solid red }"], "div+div": ["main > div + div { outline: 1px solid red }"] };
const res = {};
for (let r = 0; r < rounds; r++)
  for (const [name, extra] of Object.entries(cases)) (res[name] ??= []).push(run(extra).ms);
for (const [name, v] of Object.entries(res)) {
  v.sort((a, b) => a - b);
  console.log(`${name.padEnd(12)} median ${v[v.length >> 1].toFixed(2)} ms  min ${v[0].toFixed(2)}  max ${v[v.length - 1].toFixed(2)}`);
}
