// ckeditor5.css linked three ways; the block toolbar button must be absolute.
import url from "ckeditor5/ckeditor5.css?url";
import raw from "ckeditor5/ckeditor5.css?raw";
import { expect, test } from "vitest";

const hrefs: Record<string, () => string> = {
  data0: () => "data:text/css;charset=utf-8," + encodeURIComponent(raw),
  url: () => url,
  data: () => "data:text/css;charset=utf-8," + encodeURIComponent(raw),
  dataSmall: () =>
    "data:text/css," + encodeURIComponent(".ck.ck-block-toolbar-button { position: absolute }")
};
for (const [name, href] of Object.entries(hrefs)) {
  test(name, async () => {
    const el = document.createElement("link");
    el.rel = "stylesheet";
    el.href = href();
    await new Promise((res, rej) => {
      el.onload = res;
      el.onerror = rej;
      document.head.append(el);
    });
    document.body.innerHTML = `<div class="ck ck-reset_all ck-rounded-corners"><button class="ck ck-button ck-off ck-block-toolbar-button">x</button></div>`;
    const s = getComputedStyle(document.querySelector("button")!);
    const got = [s.position, el.sheet?.disabled, document.styleSheets.length];
    el.remove();
    expect(got[0]).toBe("absolute");
  });
}
