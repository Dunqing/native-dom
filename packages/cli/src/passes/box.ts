// The "box" measurement pass of `native-dom compare`, not a fix: every rendered
// element with content reports a 10x10 border box at the origin (or its own px
// width and height when the cascade gives them) where native-dom gives an empty
// one. A test that passes with it only needs a non-empty box, as Testing
// Library's and Playwright's visibility checks do.
const win = globalThis as any;

if (win.Element && !win.__nativeDomCompareBox) {
  win.__nativeDomCompareBox = true;
  const proto = win.Element.prototype;
  const original = proto.getBoundingClientRect;
  const rendered = (el: Element): boolean => {
    if (!el.isConnected) return false;
    for (let n: Element | null = el; n; n = n.parentElement) {
      if (win.getComputedStyle(n).display === "none") return false;
    }
    const style = win.getComputedStyle(el);
    if (style.visibility === "hidden" || style.visibility === "collapse") return false;
    return (
      el.childNodes.length > 0 ||
      /^(INPUT|TEXTAREA|SELECT|IMG|SVG|CANVAS|VIDEO|BUTTON|IFRAME)$/i.test(el.tagName)
    );
  };
  const px = (value: string) => (value.endsWith("px") ? parseFloat(value) : NaN);
  const size = (el: Element) => {
    const style = win.getComputedStyle(el);
    return {
      width: px(style.width) > 0 ? px(style.width) : 10,
      height: px(style.height) > 0 ? px(style.height) : 10
    };
  };
  proto.getBoundingClientRect = function (this: Element) {
    const real = original.call(this);
    if ((real.width > 0 && real.height > 0) || !rendered(this)) return real;
    const { width, height } = size(this);
    return new win.DOMRect(0, 0, width, height);
  };
  proto.getClientRects = function (this: Element) {
    const r = this.getBoundingClientRect();
    return r.width > 0 || r.height > 0 ? [r] : [];
  };
  const html = win.HTMLElement?.prototype;
  if (html) {
    for (const [name, axis] of [
      ["offsetWidth", "width"],
      ["offsetHeight", "height"],
      ["clientWidth", "width"],
      ["clientHeight", "height"]
    ] as const) {
      const descriptor =
        Object.getOwnPropertyDescriptor(html, name) ??
        Object.getOwnPropertyDescriptor(win.Element.prototype, name);
      if (!descriptor?.get) continue;
      const get = descriptor.get;
      Object.defineProperty(html, name, {
        ...descriptor,
        get(this: HTMLElement) {
          const real = get.call(this);
          return real > 0 || !rendered(this) ? real : size(this)[axis];
        }
      });
    }
  }
}

export {};
