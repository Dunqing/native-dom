import { createElement as h } from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";

afterEach(cleanup);

function setup(tag: "textarea" | "input" | "select") {
  const calls: string[] = [];
  const onChange = (event: { target: { value: string } }) => calls.push(event.target.value);
  const children =
    tag === "select"
      ? [h("option", { key: "a", value: "a" }, "a"), h("option", { key: "b", value: "b" }, "b")]
      : undefined;
  const { container } = render(h(tag, { "data-testid": "c", onChange, defaultValue: "a" }, children));
  const el = container.querySelector(tag) as HTMLTextAreaElement;
  return { calls, el };
}

for (const tag of ["textarea", "input", "select"] as const) {
  test(`${tag}: assign value then fireEvent.change`, () => {
    const { calls, el } = setup(tag);
    const proto = Object.getPrototypeOf(el);
    const ownDesc = Object.getOwnPropertyDescriptor(el, "value");
    const protoDesc = Object.getOwnPropertyDescriptor(el.constructor.prototype, "value");
    el.value = "b";
    fireEvent.change(el);
    console.log(
      JSON.stringify({
        tag,
        calls,
        trackerInstalled: !!ownDesc,
        sameProto: proto === el.constructor.prototype,
        protoHasValue: !!protoDesc,
        protoGetSet: protoDesc ? [typeof protoDesc.get, typeof protoDesc.set] : null
      })
    );
    expect(true).toBe(true);
  });
  test(`${tag}: fireEvent.change with target.value`, () => {
    const { calls, el } = setup(tag);
    fireEvent.change(el, { target: { value: "b" } });
    console.log(JSON.stringify({ tag, mode: "target", calls }));
  });
}
