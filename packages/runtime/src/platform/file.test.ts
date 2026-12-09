import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";

it("converts Blob parts as Chromium does", async () => {
  const window = new Window();
  // A part that isn't a buffer or a Blob becomes its string, as in Chromium.
  const parts = new window.Blob([undefined, null, 1] as unknown as BlobPart[]);
  expect(await parts.text()).toBe("undefinednull1");
  // Node's own Blob, which Response.prototype.blob() returns, is a Blob part too.
  const hostBlob = new globalThis.Blob(["image bytes"]);
  const wrapped = new window.Blob([hostBlob], { type: "Image/PNG" });
  expect(wrapped.type).toBe("image/png");
  expect(wrapped.size).toBe(11);
  expect(await wrapped.slice(0, 5).text()).toBe("image");
});

it("slices a Blob into the window's Blob", async () => {
  const window = new Window();
  const blob = new window.Blob(["0123456789"], { type: "text/plain" });
  const slice = blob.slice(-4, -1, "Text/HTML");
  expect(slice).toBeInstanceOf(window.Blob);
  expect(slice.type).toBe("text/html");
  expect(await slice.text()).toBe("678");
  expect(blob.slice().type).toBe("");
  expect(await blob.slice(6, 2).text()).toBe("");
  // Indices convert as [Clamp] long long, as in Chromium 158.
  expect(await blob.slice(Number.NaN, 3).text()).toBe("012");
  expect(await blob.slice(0, Infinity).text()).toBe("0123456789");
  expect(await blob.slice(Infinity).text()).toBe("");
  expect(await blob.slice(-Infinity, 3).text()).toBe("012");
  expect(await blob.slice(1.5).text()).toBe("23456789");
  expect(await blob.slice(2.5).text()).toBe("23456789");
  expect(await blob.slice(-1.5).text()).toBe("89");
  expect(await blob.slice(0, -2.5).text()).toBe("01234567");
  expect(await blob.slice("2" as unknown as number).text()).toBe("23456789");
  const file = new window.File(["abc"], "a.txt");
  expect(await file.slice(1).text()).toBe("bc");
  expect(file.slice(1)).not.toBeInstanceOf(window.File);
});
