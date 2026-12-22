// Event dispatch, listener registration and form input.
import {
  benchEach,
  benchShared,
  byId,
  closeWindow,
  consume,
  NativeWindow,
  pageHtml
} from "./shared.js";

const typedText = "native-dom@example.com";

export function eventBenchmarks(): void {
  // Fresh state per call: a document keeps each target's event path until it changes, and a
  // test usually clicks a button once after rendering.
  benchEach(
    "dispatch delegated click on 100 buttons",
    {
      setup: () => {
        const window = new NativeWindow(pageHtml);
        window.document.body.addEventListener("click", () => {
          consume(1);
        });
        const buttons = Array.from(window.document.querySelectorAll("button"));
        return { window, buttons };
      },
      teardown: closeWindow
    },
    ({ window, buttons }) => {
      // A dispatched click also runs a button's activation behavior.
      for (let index = 0; index < 100; index++) {
        buttons[index * 2].dispatchEvent(
          new window.MouseEvent("click", { bubbles: true, cancelable: true })
        );
      }
    }
  );

  benchShared(
    "addEventListener and removeEventListener on 250 elements",
    {
      setup: () => {
        const window = new NativeWindow(pageHtml);
        const buttons = Array.from(window.document.querySelectorAll("button"));
        return { window, buttons };
      },
      teardown: closeWindow
    },
    ({ buttons }) => {
      const onClick = () => {};
      const onKeyDown = () => {};
      for (const button of buttons) {
        button.addEventListener("click", onClick);
        button.addEventListener("keydown", onKeyDown, { passive: true });
      }
      for (const button of buttons) {
        button.removeEventListener("click", onClick);
        button.removeEventListener("keydown", onKeyDown);
      }
    }
  );

  benchEach(
    "type 22 characters into an input",
    {
      setup: () => {
        const window = new NativeWindow(
          '<form id="form"><label for="email">Email</label><input id="email" name="email" type="text"><button>Send</button></form>'
        );
        const form = byId(window, "form");
        // Listeners on an ancestor, as React's root listeners are.
        for (const type of [
          "keydown",
          "keyup",
          "beforeinput",
          "input",
          "change",
          "focusin",
          "focusout"
        ]) {
          form.addEventListener(type, () => {
            consume(1);
          });
        }
        return { window, input: byId(window, "email") as HTMLInputElement };
      },
      teardown: closeWindow
    },
    ({ window, input }) => {
      // The events user-event's type() fires for each character.
      input.focus();
      for (const key of typedText) {
        input.dispatchEvent(
          new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })
        );
        input.dispatchEvent(
          new window.InputEvent("beforeinput", {
            bubbles: true,
            cancelable: true,
            data: key,
            inputType: "insertText"
          })
        );
        input.value += key;
        input.dispatchEvent(
          new window.InputEvent("input", { bubbles: true, data: key, inputType: "insertText" })
        );
        input.dispatchEvent(
          new window.KeyboardEvent("keyup", { bubbles: true, cancelable: true, key })
        );
      }
      input.dispatchEvent(new window.Event("change", { bubbles: true }));
      input.blur();
      consume(input.value.length);
    }
  );
}
