// Random child-list and text mutations under positional selectors; returns a snapshot of
// every element's matched rules after each batch. Runs unchanged in Chromium and native-dom.
function harness(win, seed, steps, variant) {
  const doc = win.document;
  const RULES = [
    ":first-child", ":last-child", ":only-child", ":empty", ":nth-child(2)", ":nth-child(odd)",
    ":nth-last-child(2)", ":nth-child(2 of .x)", ":first-of-type", ":last-of-type",
    ".x + *", ".x ~ i", ":first-child + *", "* + :last-child", ":is(:first-child, :last-child) > *",
    ":not(:last-child)", ":not(:only-child) > b", ":where(:first-child) .x",
    ":first-child .x", ":last-child > i:first-child", ":nth-child(1 of i, b)",
    ":has(> :first-child.x)", ":has(> :last-child)", ":has(> :only-child)", ":has(+ :last-child)",
    ":has(~ .x:last-child)", ":has(:first-child + .x)", ":has(> :empty)", ":empty + *",
    ":nth-last-child(1 of .x)", ":only-of-type", ":is(.x:first-child) ~ *",
  ];
  const hasRules = !variant.startsWith("nohas");
  const rules = RULES.map((s, i) => [s, i]).filter(([s]) => hasRules || !s.includes(":has("));
  const css =
    `:where(*) { ${rules.map(([, i]) => `--r${i}: initial;`).join(" ")} }\n` +
    rules.map(([s, i]) => `${s} { --r${i}: 1 }`).join("\n");
  const shadowCss =
    css +
    "\n::slotted(:first-child) { --s0: 1 } ::slotted(:last-child) { --s1: 1 } :host(:first-child) { --s2: 1 } ::slotted(.x + *) { --s3: 1 }";
  const PROPS = rules.map(([, i]) => `--r${i}`).concat(["--s0", "--s1", "--s2", "--s3"]);
  let st = seed >>> 0 || 1;
  const rnd = () => {
    st ^= st << 13; st >>>= 0;
    st ^= st >>> 17;
    st ^= st << 5; st >>>= 0;
    return st / 4294967296;
  };
  const below = (n) => Math.floor(rnd() * n);
  const pick = (a) => a[below(a.length)];
  const style = doc.createElement("style");
  style.textContent = css;
  doc.head.appendChild(style);
  const root = doc.createElement("div");
  root.id = "root";
  doc.body.appendChild(root);
  const TAGS = ["div", "i", "b", "p"];
  const make = () => {
    const e = doc.createElement(pick(TAGS));
    if (rnd() < 0.4) e.className = "x";
    if (rnd() < 0.2) e.appendChild(doc.createTextNode("t"));
    return e;
  };
  for (let i = 0; i < 3; i++) {
    const c = make();
    root.appendChild(c);
    for (let j = 0; j < 3; j++) c.appendChild(make());
  }
  const host = doc.createElement("section");
  root.appendChild(host);
  const sr = host.attachShadow({ mode: "open" });
  const ss = doc.createElement("style");
  ss.textContent = shadowCss;
  sr.appendChild(ss);
  sr.appendChild(doc.createElement("slot"));
  for (let j = 0; j < 2; j++) sr.appendChild(make());
  for (let j = 0; j < 2; j++) host.appendChild(make());
  // Containers: elements in the tree (not style/slot), and the shadow root.
  const all = () => {
    const out = [];
    const walk = (n) => {
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType !== 1 || c.localName === "style") continue;
        out.push(c);
        walk(c);
        if (c.shadowRoot) walk(c.shadowRoot);
      }
    };
    walk(root);
    return out;
  };
  const parents = () => [root, sr, ...all().filter((e) => e.localName !== "slot")];
  const kids = (p) => Array.from(p.childNodes).filter((c) => !(c.nodeType === 1 && (c.localName === "style" || c.localName === "slot")));
  const snapshot = () => {
    if (variant.endsWith("-full")) { style.textContent = style.textContent + " "; ss.textContent = ss.textContent + " "; }
    const out = [];
    const walk = (n, path) => {
      let k = 0;
      for (let c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType !== 1 || c.localName === "style") continue;
        const p = `${path}/${c.localName}${c.className ? "." + c.className : ""}[${k++}]`;
        const cs = win.getComputedStyle(c);
        const on = PROPS.filter((q) => cs.getPropertyValue(q).trim() === "1").map((q) => q.slice(2));
        out.push(`${p} ${on.join(",")}`);
        walk(c, p);
        if (c.shadowRoot) walk(c.shadowRoot, p + "#sr");
      }
    };
    walk(root, "");
    return out;
  };
  const log = [];
  const snaps = [];
  snaps.push(snapshot());
  log.push("init");
  for (let s = 0; s < steps; s++) {
    const batch = 1 + below(3);
    const ops = [];
    for (let b = 0; b < batch; b++) {
      const op = pick(["append", "prepend", "insert", "remove", "remove", "move", "move", "text", "text", "class"]);
      const p = pick(parents());
      const ks = kids(p);
      if (op === "append") { p.appendChild(make()); }
      else if (op === "prepend") { p.insertBefore(make(), p === sr ? sr.firstChild : p.firstChild); }
      else if (op === "insert") { p.insertBefore(make(), ks.length ? pick(ks) : null); }
      else if (op === "remove") { const els = ks.filter((c) => c.nodeType === 1); if (els.length) pick(els).remove(); }
      else if (op === "move") {
        const els = all().filter((e) => e.localName !== "slot");
        const e = pick(els);
        const target = pick(parents());
        const incl = (x, t) => { for (let n = t; n; n = n.parentNode || n.host) if (n === x) return true; return false; };
        if (e && !incl(e, target)) {
          const tk = kids(target);
          const where = pick(["start", "end", "mid"]);
          const ref = where === "end" || !tk.length ? null : where === "start" ? tk[0] : pick(tk);
          if (ref !== e) target.insertBefore(e, ref);
        }
      } else if (op === "text") {
        const texts = ks.filter((c) => c.nodeType === 3);
        const r = rnd();
        if (texts.length && r < 0.35) pick(texts).remove();
        else if (texts.length && r < 0.6) pick(texts).data = pick(["", "t", " "]);
        else p.insertBefore(doc.createTextNode(pick(["", "t"])), ks.length ? pick(ks) : null);
      } else if (op === "class") {
        const els = all().filter((e) => e.localName !== "slot");
        const e = pick(els);
        if (e) e.classList.toggle("x");
      }
      ops.push(op);
    }
    log.push(ops.join("+"));
    snaps.push(snapshot());
  }
  return { log, snaps };
}
if (typeof module !== "undefined") module.exports = harness;
