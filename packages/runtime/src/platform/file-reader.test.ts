import { expect, it } from "vite-plus/test";
import { Window } from "../index.js";
import { HAPPY_DOM_API } from "../internal-symbols.js";

it("supports FileReader data URL, binary string, and Blob validation", async () => {
  const window = new Window();
  const dataReader = new window.FileReader();
  const binaryReader = new window.FileReader();
  const blob = new window.Blob(["TEST"], { type: "text/plain;charset=utf-8" });

  dataReader.readAsDataURL(blob);
  binaryReader.readAsBinaryString(blob);
  await window[HAPPY_DOM_API].waitUntilComplete();

  expect(dataReader.result).toBe("data:text/plain;charset=utf-8;base64,VEVTVA==");
  expect(binaryReader.result).toBe("TEST");
  expect(() => dataReader.readAsText("invalid" as unknown as Blob)).toThrow(
    "Failed to execute 'readAsText' on 'FileReader': parameter 1 is not of type 'Blob'."
  );
  expect(() => dataReader.readAsArrayBuffer("invalid" as unknown as Blob)).toThrow(
    "Failed to execute 'readAsArrayBuffer' on 'FileReader': parameter 1 is not of type 'Blob'."
  );
});
