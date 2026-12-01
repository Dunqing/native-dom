import { act, cleanup, fireEvent, render } from "@testing-library/react";
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { register, unregister } from "@native-dom/runtime/register";

describe("React Testing Library smoke", () => {
  beforeEach(() => {
    register();
  });

  afterEach(() => {
    cleanup();
    unregister();
  });

  it("renders a stateful button and handles a click", () => {
    function SaveButton(): React.ReactElement {
      const [saved, setSaved] = useState(false);
      return React.createElement(
        "button",
        { onClick: () => setSaved(true), type: "button" },
        saved ? "Saved" : "Save"
      );
    }

    const view = render(React.createElement(SaveButton));
    fireEvent.click(view.getByText("Save"));

    expect(view.getByText("Saved")).toBeTruthy();
  });

  it("reports clicks on controlled checkboxes and radios to onChange", () => {
    const changes: string[] = [];
    function Controls(): React.ReactElement {
      const [checked, setChecked] = useState(false);
      const [choice, setChoice] = useState("a");
      return React.createElement(
        "div",
        null,
        React.createElement("input", {
          "aria-label": "toggle",
          checked,
          onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            changes.push(`toggle:${event.target.checked}`);
            setChecked(event.target.checked);
          },
          type: "checkbox"
        }),
        ...["a", "b"].map((value) =>
          React.createElement("input", {
            "aria-label": value,
            checked: choice === value,
            key: value,
            name: "choice",
            onChange: () => {
              changes.push(`choice:${value}`);
              setChoice(value);
            },
            type: "radio"
          })
        )
      );
    }

    const view = render(React.createElement(Controls));
    const toggle = view.getByLabelText("toggle") as HTMLInputElement;
    fireEvent.click(toggle);
    act(() => toggle.click());
    fireEvent.click(view.getByLabelText("b"));

    expect(changes).toEqual(["toggle:true", "toggle:false", "choice:b"]);
    expect(toggle.checked).toBe(false);
    expect((view.getByLabelText("b") as HTMLInputElement).checked).toBe(true);
    expect((view.getByLabelText("a") as HTMLInputElement).checked).toBe(false);
  });
});
