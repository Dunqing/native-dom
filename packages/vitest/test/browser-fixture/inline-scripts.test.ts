import { expect, test } from "vitest";

test("runs a dynamically inserted classic script synchronously and only once", () => {
  const marker = document.createElement("span");
  const script = document.createElement("script");
  script.textContent = `
    document.currentScript.previousElementSibling.append("ran");
    document.currentScript.dataset.realm = String(document === window.document);
  `;
  script.onload = () => marker.append("load");
  document.body.append(marker);
  try {
    marker.after(script);
    expect(marker.textContent).toBe("ran");
    expect(script.dataset.realm).toBe("true");
    expect(document.currentScript).toBeNull();
    script.remove();
    marker.after(script);
    expect(marker.textContent).toBe("ran");
  } finally {
    marker.remove();
    script.remove();
  }
});

test("executes nested scripts when the subtree connects and restores currentScript", () => {
  const fragment = document.createDocumentFragment();
  const host = document.createElement("div");
  const outer = document.createElement("script");
  outer.textContent = `(() => {
    const inner = document.createElement("script");
    inner.textContent = 'document.currentScript.parentNode.append("inner")';
    document.currentScript.parentNode.append(inner);
    document.currentScript.dataset.after = "outer";
  })()`;
  host.append(outer);
  fragment.append(host);
  expect(outer.dataset.after).toBeUndefined();
  try {
    document.body.append(fragment);
    expect(host.lastChild?.textContent).toBe("inner");
    expect(outer.dataset.after).toBe("outer");
    expect(document.currentScript).toBeNull();
  } finally {
    host.remove();
  }
});

test("leaves parsed markup, data blocks, external and nomodule scripts inert", () => {
  const host = document.createElement("div");
  const code = 'document.currentScript.parentNode.dataset.ran = "yes"';
  host.innerHTML = `<script>${code}</script>`;
  const parsed = host.firstChild!;
  const outer = document.createElement("script");
  const data = document.createElement("script");
  data.type = "application/json";
  data.textContent = 'document.currentScript.parentNode.dataset.ran = "nested"';
  outer.append(data);
  host.append(outer);
  for (const attributes of [{ type: "application/json" }, { noModule: true }, { src: "" }]) {
    const script = document.createElement("script");
    Object.assign(script, attributes);
    script.textContent = code;
    host.appendChild(script);
  }
  try {
    document.body.append(host);
    host.append(parsed, parsed.cloneNode(true));
    expect(host.dataset.ran).toBeUndefined();
  } finally {
    host.remove();
  }
});

test("reports exceptions on the window and restores currentScript", () => {
  const messages: string[] = [];
  function onError(event: ErrorEvent) {
    messages.push(event.error.message);
    event.preventDefault();
  }
  const script = document.createElement("script");
  script.textContent = 'throw new Error("inline failure")';
  window.addEventListener("error", onError);
  try {
    document.body.appendChild(script);
    expect(messages).toEqual(["inline failure"]);
    expect(document.currentScript).toBeNull();
  } finally {
    window.removeEventListener("error", onError);
    script.remove();
  }
});

test("classifies dynamic scripts before consuming them on connection", () => {
  const cases: [Record<string, string>, "first" | "second" | "never"][] = [
    [{ type: "", language: "json" }, "first"],
    [{ type: "\tApplication/X-JavaScript\n" }, "first"],
    [{ language: "JavaScript1.5" }, "first"],
    [{ for: " Window ", event: "onLoad()" }, "first"],
    [{ event: "onclick" }, "first"],
    [{ type: " " }, "second"],
    [{ type: "\u00a0text/javascript\u00a0" }, "second"],
    [{ type: " module " }, "second"],
    [{ language: "json" }, "second"],
    [{ language: " javascript " }, "second"],
    [{ type: "application/json", src: "" }, "second"],
    [{ type: "MODULE" }, "never"],
    [{ type: "importmap" }, "never"],
    [{ type: "speculationrules" }, "never"],
    [{ type: "webbundle" }, "never"],
    [{ nomodule: "" }, "never"],
    [{ src: "" }, "never"],
    [{ for: "item", event: "onclick" }, "never"]
  ];
  for (const [attributes, expected] of cases) {
    const script = document.createElement("script");
    for (const [name, value] of Object.entries(attributes)) script.setAttribute(name, value);
    script.textContent = 'document.currentScript.dataset.ran = "first"';
    try {
      document.body.append(script);
      expect(script.dataset.ran, JSON.stringify(attributes)).toBe(
        expected === "first" ? "first" : undefined
      );
      script.remove();
      for (const name of Object.keys(attributes)) script.removeAttribute(name);
      script.textContent = 'document.currentScript.dataset.ran = "second"';
      document.body.append(script);
      expect(script.dataset.ran, JSON.stringify(attributes)).toBe(
        expected === "never" ? undefined : expected
      );
    } finally {
      script.remove();
    }
  }
});

test("only an external script is consumed when initially empty", () => {
  for (const external of [false, true]) {
    const script = document.createElement("script");
    if (external) script.setAttribute("src", "");
    try {
      document.body.append(script);
      script.remove();
      script.removeAttribute("src");
      script.textContent = 'document.currentScript.dataset.ran = "yes"';
      document.body.append(script);
      expect(script.dataset.ran).toBe(external ? undefined : "yes");
    } finally {
      script.remove();
    }
  }
});
