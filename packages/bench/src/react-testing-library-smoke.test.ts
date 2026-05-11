import { cleanup, fireEvent, render } from "@testing-library/react";
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { register, unregister } from "@native-dom/register";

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
});
