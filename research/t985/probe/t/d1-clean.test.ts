import { expect, test } from "vitest";
test("clean DOM file", async () => {
  document.body.innerHTML = "<button>hi</button>";
  await new Promise((r) => setTimeout(r, 20));
  const id = setInterval(() => {}, 10); clearInterval(id);
  expect(document.querySelector("button")!.textContent).toBe("hi");
});
