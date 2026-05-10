import { getByLabelText, getByRole, queryByRole } from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { register, unregister } from "@native-dom/register";

describe("Testing Library DOM smoke", () => {
  beforeEach(() => {
    register();
  });

  afterEach(() => {
    unregister();
  });

  it("finds visible controls by role and accessible text", () => {
    document.body.innerHTML = `
      <button>Save</button>
      <button hidden>Hidden</button>
      <div role="button" style="display: none;">Invisible</div>
    `;

    expect(getByRole(document.body, "button", { name: "Save" }).textContent).toBe("Save");
    expect(queryByRole(document.body, "button", { name: "Hidden" })).toBeNull();
    expect(queryByRole(document.body, "button", { name: "Invisible" })).toBeNull();
  });

  it("finds form controls by associated label text", () => {
    document.body.innerHTML = `
      <label for="name">Name</label>
      <input id="name" value="Ada">
    `;

    const input = getByLabelText(document.body, "Name") as HTMLInputElement;

    expect(input.value).toBe("Ada");
    input.focus();
    expect(document.activeElement).toBe(input);
  });
});
