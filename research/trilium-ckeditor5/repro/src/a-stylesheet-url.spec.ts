// (a) A stylesheet Vite serves, linked by the URL `?url` gives.
import url from "ckeditor5/ckeditor5.css?url";
import { expect, test } from "vitest";

test("a ?url stylesheet loads", async () => {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = url;
  const event = await new Promise<string>((resolve) => {
    link.onload = () => resolve("load");
    link.onerror = () => resolve("error");
    document.head.append(link);
  });
  console.log("url", url, "href", link.href, "event", event, "rules", link.sheet?.cssRules.length);
  expect(event).toBe("load");
  expect(link.sheet!.cssRules.length).toBeGreaterThan(100);
  link.remove();
});
