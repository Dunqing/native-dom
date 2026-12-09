import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";

it("supports basic document cookies", () => {
  const window = new Window();

  expect(window.navigator.cookieEnabled).toBe(true);
  expect(window.document.cookie).toBe("");

  window.document.cookie = "a=1";
  window.document.cookie = "b = two words";
  window.document.cookie = "a=2";
  window.document.cookie = "bad";
  window.document.cookie = "empty=";

  expect(window.document.cookie).toBe("b=two words; a=2; bad; empty=");

  window[HAPPY_DOM_API].setURL("https://sub.test.com/path/to/cookie/");
  window.document.cookie = "a=3; domain=invalid.com";
  expect(window.document.cookie).toBe("b=two words; a=2; bad; empty=");
  window.document.cookie = "a=3; domain=test.com";
  window.document.cookie = "a";
  window.document.cookie = "a=4";
  window.document.cookie = "a";
  expect(window.document.cookie).toBe("b=two words; bad; empty=; a=4; a");
  window.document.cookie = "path=bad; path=/cookie/";
  expect(window.document.cookie).toBe("b=two words; bad; empty=; a=4; a");
  window.document.cookie = "path=ok; path=path/to";
  expect(window.document.cookie).toBe("b=two words; bad; empty=; a=4; a; path=ok");
  window.document.cookie = "a=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
  window.document.cookie = "a; expires=Thu, 01 Jan 1970 00:00:00 GMT";
  expect(window.document.cookie).toBe("b=two words; bad; empty=; path=ok");
});

it("deletes a cookie with Max-Age zero or less and ignores HttpOnly cookies, as Chromium", () => {
  const { document } = new Window({ url: "http://localhost/" });
  document.cookie = "c=3";
  document.cookie = "k=1";
  document.cookie = "m=2; max-age=3600; expires=Thu, 01 Jan 1970 00:00:00 GMT";
  document.cookie = "c=; max-age=0";
  document.cookie = "k=; Max-Age=-1; path=/";
  document.cookie = "i=9; HttpOnly";
  document.cookie = "n=1; max-age=1x";
  expect(document.cookie).toBe("m=2; n=1");
});

it("gives a document without a browsing context no cookies", () => {
  const { document } = new Window({ url: "http://localhost/" });
  document.cookie = "a=1";
  const created = document.implementation.createHTMLDocument("");
  created.cookie = "z=1";
  expect(created.cookie).toBe("");
  expect(document.cookie).toBe("a=1");
});

it("matches cookie paths and domains as Chromium does", () => {
  const { document } = new Window({ url: "http://sub.a.test/foobar/baz" });
  // /foo doesn't path-match /foobar/baz; /foobar and /foobar/ do.
  document.cookie = "x=1; path=/foo";
  document.cookie = "y=1; path=/foobar";
  // An empty Domain attribute is ignored, "." is not a domain.
  document.cookie = "d=1; domain=";
  document.cookie = "d2=1; domain=.";
  // A Path that doesn't start with "/", or is empty, means the default path (/foobar).
  document.cookie = "p=1; path=nofoo";
  document.cookie = "q=1; path=/foobar/";
  document.cookie = "r=1; path=";
  // The last Path attribute counts.
  document.cookie = "s=1; path=/other; path=/foobar";
  // Chromium puts longer paths first ("q=1; y=1; d=1; p=1; r=1; s=1"); native-dom keeps
  // creation order.
  expect(document.cookie).toBe("y=1; d=1; p=1; q=1; r=1; s=1");
});
