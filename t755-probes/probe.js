// Runs in the page (Chromium) or in a native-dom window. Returns JSON-able results.
async function probe() {
  const r = {};
  r.etOn = Object.getOwnPropertyNames(EventTarget.prototype).filter(n => n.startsWith("on")).length;
  r.textOnclick = "onclick" in document.createTextNode("");
  r.owners = ["HTMLElement","SVGElement","MathMLElement","Document","Element","Window"].map(i => [i, Object.getOwnPropertyNames(globalThis[i].prototype).filter(n=>n.startsWith("on")).length]);
  const wait = (t, ev) => new Promise(res => { t.addEventListener(ev, e => res(e.isTrusted), {once:true}); setTimeout(()=>res("timeout"), 2000); });
  const f1 = document.createElement("iframe"); const p1 = wait(f1, "load"); document.body.append(f1); r.iframeBlank = await p1;
  const f2 = document.createElement("iframe"); f2.srcdoc = "<p>x"; const p2 = wait(f2, "load"); document.body.append(f2); r.iframeSrcdoc = await p2;
  const img = document.createElement("img"); const p3 = wait(img, "error"); img.src = "data:image/png;base64,AAAA"; document.body.append(img); r.imgError = await p3;
  try { new MessageEvent("message", {source: {}}); r.msgSource = "no throw"; } catch (e) { r.msgSource = e.name; }
  try { new MessageEvent("message", {ports: null}); r.msgPortsNull = "no throw"; } catch (e) { r.msgPortsNull = e.name; }
  r.msgSourceNull = new MessageEvent("message", {source: null}).source;
  r.msgSourceWin = new MessageEvent("message", {source: window}).source === window;
  // zone.js-style patch of HTMLElement.prototype.onclick before any dispatch
  const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "onclick") || Object.getOwnPropertyDescriptor(EventTarget.prototype, "onclick");
  Object.defineProperty(HTMLElement.prototype, "onclick", { configurable: true, enumerable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); } });
  window.hit = 0; const b = document.createElement("button"); b.setAttribute("onclick", "window.hit++"); document.body.append(b); b.click(); r.patchedAttr = window.hit;
  b.onclick = () => window.hit += 10; b.click(); r.patchedProp = window.hit;
  if (Object.getOwnPropertyDescriptor(EventTarget.prototype, "onclick")) delete HTMLElement.prototype.onclick; else Object.defineProperty(HTMLElement.prototype, "onclick", d);
  // TextTrackList handler round trip
  const v = document.createElement("video"); const fn = () => {}; v.textTracks.onaddtrack = fn; r.ttlAddtrack = v.textTracks.onaddtrack === fn; v.textTracks.onchange = fn; r.ttlChange = v.textTracks.onchange === fn;
  // body WindowEventHandlers attributes / props
  r.bodyOnmessageIn = "onmessage" in document.body; r.bodyOnhashchangeIn = "onhashchange" in document.body;
  r.divOnmessageIn = "onmessage" in document.createElement("div");
  // per-interface prototype on* lists
  const lists = {};
  for (const name of Object.getOwnPropertyNames(globalThis)) {
    const C = globalThis[name];
    if (typeof C !== "function" || !C.prototype || !(C.prototype instanceof EventTarget)) continue;
    const own = Object.getOwnPropertyNames(C.prototype).filter(n => n.startsWith("on") && Object.getOwnPropertyDescriptor(C.prototype, n).get);
    if (own.length) lists[name] = own.sort();
  }
  r.lists = lists;
  return r;
}
