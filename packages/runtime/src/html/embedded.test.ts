import { expect, it } from "vite-plus/test";
import { HTMLElement, HTMLImageElement, Window } from "../index.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";

it("reports invalid iframe sandbox flags once", () => {
  const window = new Window();
  const iframe = window.document.createElement("iframe") as HTMLElement & { sandbox: string };

  iframe.sandbox = "invalid";

  expect(window[HAPPY_DOM_API].virtualConsolePrinter.readAsString()).toBe(
    "Error while parsing the 'sandbox' attribute: 'invalid' is an invalid sandbox flag.\n"
  );
});

it("supports basic image elements", () => {
  const window = new Window("", "https://example.test/base/page.html");
  const image = window.document.createElement("img") as HTMLImageElement;

  expect(image).toBeInstanceOf(window.HTMLImageElement);
  expect(image).toBeInstanceOf(window.HTMLElement);
  expect(image.alt).toBe("");
  expect(image.src).toBe("");
  expect(image.currentSrc).toBe("");
  expect(image.complete).toBe(false);
  expect(image.naturalWidth).toBe(0);
  expect(image.naturalHeight).toBe(0);
  expect(image.width).toBe(0);
  expect(image.height).toBe(0);
  expect(image.loading).toBe("auto");
  expect(image.decoding).toBe("auto");
  expect(image.crossOrigin).toBeNull();
  expect(image.referrerPolicy).toBe("");

  image.alt = "Alt";
  image.src = "/image.png";
  image.width = 320;
  image.height = 240;
  image.loading = "lazy";
  image.decoding = "async";
  image.crossOrigin = "anonymous";
  image.referrerPolicy = "no-referrer";
  image.sizes = "100vw";
  image.srcset = "/small.png 1x, /large.png 2x";

  expect(image.src).toBe("https://example.test/image.png");
  expect(image.currentSrc).toBe("https://example.test/image.png");
  expect(image.getAttribute("src")).toBe("/image.png");
  expect(image.width).toBe(320);
  expect(image.height).toBe(240);
  expect(image.outerHTML).toBe(
    '<img alt="Alt" src="/image.png" width="320" height="240" loading="lazy" decoding="async" crossorigin="anonymous" referrerpolicy="no-referrer" sizes="100vw" srcset="/small.png 1x, /large.png 2x">'
  );

  const constructed = new window.Image(10, 20);

  expect(constructed).toBeInstanceOf(window.Image);
  expect(constructed).toBeInstanceOf(window.HTMLImageElement);
  expect(constructed.width).toBe(10);
  expect(constructed.height).toBe(20);
  expect(constructed.outerHTML).toBe('<img width="10" height="20">');
});

it("defines Image and Audio as legacy factory functions", () => {
  const window = new Window("", "https://example.test/");

  expect(window.Image.prototype).toBe(window.HTMLImageElement.prototype);
  expect(window.Audio.prototype).toBe(window.HTMLAudioElement.prototype);
  expect(Object.getOwnPropertyDescriptor(window.Image, "prototype")).toMatchObject({
    configurable: false,
    enumerable: false,
    writable: false
  });
  expect(window.Image.name).toBe("Image");
  expect(window.Image.length).toBe(0);
  expect(window.Audio.length).toBe(0);
  expect(new window.Image().constructor).toBe(window.HTMLImageElement);
  expect(new window.Image()).not.toBe(new window.Image());
  expect(new window.Image().ownerDocument).toBe(window.document);
  expect(() => (window.Image as unknown as () => unknown)()).toThrow(TypeError);
  expect(() => (window.Audio as unknown as () => unknown)()).toThrow(TypeError);
  expect(new window.Audio().outerHTML).toBe('<audio preload="auto"></audio>');
  expect(new window.Audio("a.mp3").outerHTML).toBe('<audio preload="auto" src="a.mp3"></audio>');
});
