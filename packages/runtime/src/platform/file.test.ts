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

it("keeps Blob and File internals out of enumerable own properties", async () => {
  const window = new Window();
  const blob = new window.Blob(["hello"], { type: "text/plain" });
  const file = new window.File([blob], "hello.txt", { lastModified: 42 });
  expect(Reflect.ownKeys({ ...blob })).toEqual([]);
  expect(Reflect.ownKeys({ ...file })).toEqual([]);
  expect([file.name, file.lastModified, await file.text()]).toEqual(["hello.txt", 42, "hello"]);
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

it("treats Node's Blob and File as the window's, as Chromium has one of each", async () => {
  const window = new Window();
  // Node's Response and Request return Node's Blob from blob().
  const fromResponse = await new window.Response("x").blob();
  const fromRequest = await new window.Request("/upload", { method: "POST", body: "y" }).blob();
  expect(fromResponse).toBeInstanceOf(window.Blob);
  expect(fromResponse).toEqual(expect.any(window.Blob));
  expect(fromRequest).toBeInstanceOf(window.Blob);
  const hostFile = new globalThis.File(["z"], "host.txt");
  expect(hostFile).toBeInstanceOf(window.File);
  expect(hostFile).toBeInstanceOf(window.Blob);
  expect(new globalThis.Blob([])).not.toBeInstanceOf(window.File);
  // The window's Blob and File are Node's, so Node APIs take them, and a File's name and
  // lastModified are prototype getters, as in Chromium.
  const file = new window.File(["abc"], "a.txt", { type: "text/plain", lastModified: 5.9 });
  expect(file).toBeInstanceOf(globalThis.Blob);
  expect(file).toBeInstanceOf(globalThis.File);
  expect(Object.keys(file)).toEqual([]);
  expect(new window.File([], "a", null).name).toBe("a");
  expect([file.name, file.type, file.size, file.lastModified, file.webkitRelativePath]).toEqual([
    "a.txt",
    "text/plain",
    3,
    5,
    ""
  ]);
  expect(String(file)).toBe("[object File]");
  expect(() => new (window.File as unknown as new () => File)()).toThrow(
    "Failed to construct 'File': 2 arguments required, but only 0 present."
  );
  // lastModified is a WebIDL long long, as in Chromium 158.
  for (const [lastModified, expected] of [
    [-0.5, 0],
    [Number.NaN, 0],
    [Infinity, 0]
  ]) {
    expect(new window.File([], "a", { lastModified }).lastModified).toBe(expected);
  }
  // A subclass keeps the ordinary check.
  class OwnBlob extends window.Blob {}
  expect(new OwnBlob([])).toBeInstanceOf(window.Blob);
  expect(new window.Blob([])).not.toBeInstanceOf(OwnBlob);

  // FormData stores Node's Blob and File as the window's File, as Chromium stores a File.
  const formData = new window.FormData();
  formData.append("response", fromResponse);
  formData.append("file", hostFile);
  formData.set("named", fromRequest, "named.txt");
  const stored = formData.get("response") as File;
  expect(stored).toBeInstanceOf(window.File);
  expect([stored.name, await stored.text()]).toEqual(["blob", "x"]);
  const storedFile = formData.get("file") as File;
  expect(storedFile).toBeInstanceOf(window.File);
  expect(storedFile.webkitRelativePath).toBe("");
  expect([storedFile.name, storedFile.lastModified]).toEqual(["host.txt", hostFile.lastModified]);
  expect((formData.get("named") as File).name).toBe("named.txt");
  // Renaming a File keeps its lastModified, and an unrenamed one stays itself.
  formData.set("renamed", file, "b.txt");
  formData.set("same", file);
  expect((formData.get("renamed") as File).lastModified).toBe(5);
  expect(formData.get("same")).toBe(file);
  // FileReader reads Node's Blob.
  const reader = new window.FileReader();
  const loaded = new Promise((resolve) => reader.addEventListener("load", resolve));
  reader.readAsText(fromResponse);
  await loaded;
  expect(reader.result).toBe("x");
});
