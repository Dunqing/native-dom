function probe2() {
  const out = {};
  const t = (name, f) => { try { const v = f(); out[name] = v === undefined ? "ok" : String(v); } catch (e) { out[name] = "throw " + e.name + ": " + e.message; } };
  t("ctorDiv", () => new MessageEvent("m", {source: document.body}).source === document.body);
  t("ctorET", () => { const et = new EventTarget(); return new MessageEvent("m", {source: et}).source === et; });
  t("ctorProxyWin", () => new MessageEvent("m", {source: new Proxy(window, {})}).source);
  t("ctorPortsStr", () => new MessageEvent("m", {ports: "ab"}).ports.length);
  t("ctorPortsArr", () => { const c = new MessageChannel(); return new MessageEvent("m", {ports: [c.port1]}).ports.length; });
  t("initDiv", () => { const e = new MessageEvent("m"); e.initMessageEvent("x", false, false, null, "", "", document.body); return e.source === document.body; });
  t("initObj", () => { const e = new MessageEvent("m"); e.initMessageEvent("x", false, false, null, "", "", {}); return e.source; });
  t("initPortsNull", () => { const e = new MessageEvent("m"); e.initMessageEvent("x", false, false, null, "", "", null, null); return e.ports.length; });
  t("initPortsUndef", () => { const e = new MessageEvent("m"); e.initMessageEvent("x", false, false, null, "", "", null, undefined); return e.ports.length; });
  t("initNoArgs", () => { const e = new MessageEvent("m"); e.initMessageEvent("x"); return e.type + e.ports.length; });
  return out;
}
