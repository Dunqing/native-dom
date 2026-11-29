// The "hit" measurement pass of `native-dom compare` for browser-mode suites,
// not a fix. Browser-mode actions act on the element hit at the action point.
// Where that is a wrapper without its own behavior, Chromium usually hits the
// form control inside it; this pass retargets such hits to the first visible
// control, so a test that passes with it fails on where the click landed.
const win = globalThis as any;

const INTERACTIVE =
  "input,textarea,select,button,a[href],label,[contenteditable],[role=button],[role=checkbox],[role=option],[tabindex]";

function retarget(hit: Element | null): Element | null {
  if (!hit || hit.matches(INTERACTIVE)) return hit;
  const controls = Array.from(hit.querySelectorAll("input:not([type=hidden]),textarea,select"));
  const visible = controls.find(
    (c) => !(c as HTMLElement).hidden && c.getAttribute("aria-hidden") !== "true"
  );
  return visible ?? hit;
}

if (win.Document && !win.__nativeDomCompareHit) {
  win.__nativeDomCompareHit = true;
  for (const proto of [win.Document.prototype, win.ShadowRoot?.prototype]) {
    const original = proto?.elementFromPoint;
    if (!original) continue;
    proto.elementFromPoint = function (this: Document, x: number, y: number) {
      return retarget(original.call(this, x, y));
    };
  }
}

export {};
