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
