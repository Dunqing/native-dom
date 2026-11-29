import { expect, it } from "vitest";

it("renders a button", () => {
  document.body.innerHTML = "<button>Save</button>";
  expect(document.querySelector("button")!.textContent).toBe("Save");
});
