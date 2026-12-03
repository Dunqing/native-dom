import { describe, expect, it } from "vite-plus/test";
import { Window } from "../index.js";

describe("link activation", () => {
  // Checked against Chromium.
  it("follows same-document links by changing the fragment", async () => {
    const window = new Window({ url: "http://localhost:9/page" });
    const { document } = window;
    document.body.innerHTML =
      `<a id=a href="#target"><span id=s>go</span></a><a id=c href="#other" onclick="event.preventDefault()">c</a>` +
      `<a id=d href="#other" target="_blank">d</a><a id=e href="/elsewhere#x">e</a><div id=target></div>`;
    let changes = 0;
    window.addEventListener("hashchange", () => changes++);
    const click = async (id: string) => {
      (document.getElementById(id) as unknown as { click(): void }).click();
      await new Promise((resolve) => setTimeout(resolve, 10));
      return [window.location.hash, changes];
    };
    expect(await click("s")).toEqual(["#target", 1]);
    expect(await click("c")).toEqual(["#target", 1]);
    expect(await click("d")).toEqual(["#target", 1]);
    expect(await click("e")).toEqual(["#target", 1]);
  });
});
