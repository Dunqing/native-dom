import {
  fireEvent,
  getByDisplayValue,
  getByLabelText,
  getByPlaceholderText,
  getByRole,
  getByTestId,
  getByText,
  getByTitle,
  queryByRole
} from "@testing-library/dom";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { register, unregister } from "@native-dom/runtime/register";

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
      <section style="visibility: hidden;"><button>Covered</button></section>
    `;

    expect(getByRole(document.body, "button", { name: "Save" }).textContent).toBe("Save");
    expect(queryByRole(document.body, "button", { name: "Hidden" })).toBeNull();
    expect(queryByRole(document.body, "button", { name: "Invisible" })).toBeNull();
    expect(queryByRole(document.body, "button", { name: "Covered" })).toBeNull();
  });

  it("filters ARIA and native controls by checked state", () => {
    document.body.innerHTML = `
      <div role="radiogroup">
        <span role="radio" aria-checked="false" aria-label="Auto"></span>
        <span role="radio" aria-checked="true" aria-label="Pinned"></span>
      </div>
      <input type="checkbox" aria-label="Native" checked>
    `;

    expect(getByRole(document.body, "radio", { checked: true }).getAttribute("aria-label")).toBe(
      "Pinned"
    );
    expect(getByRole(document.body, "radio", { checked: false }).getAttribute("aria-label")).toBe(
      "Auto"
    );
    expect(getByRole(document.body, "checkbox", { checked: true }).getAttribute("aria-label")).toBe(
      "Native"
    );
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

  it("supports common Testing Library queries and form events", () => {
    document.body.innerHTML = `
      <main>
        <h1>Profile</h1>
        <label for="display-name">Display name</label>
        <input id="display-name" placeholder="Name" value="Ada">
        <span title="status">Ready</span>
        <button data-testid="save">Save</button>
      </main>
    `;
    const input = getByPlaceholderText(document.body, "Name") as HTMLInputElement;
    const events: string[] = [];

    input.addEventListener("input", () => events.push(`input:${input.value}`));
    input.addEventListener("change", () => events.push(`change:${input.value}`));

    expect(getByText(document.body, "Profile").nodeName).toBe("H1");
    expect(getByDisplayValue(document.body, "Ada")).toBe(input);
    expect(getByTitle(document.body, "status").textContent).toBe("Ready");
    expect(getByTestId(document.body, "save").textContent).toBe("Save");

    fireEvent.input(input, { target: { value: "Grace" } });
    fireEvent.change(input, { target: { value: "Lin" } });

    expect(events).toEqual(["input:Grace", "change:Lin"]);
    expect(input.value).toBe("Lin");
  });
});
