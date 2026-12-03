import { describe, expect, it } from "vite-plus/test";
import {
  compareWithHappyDom,
  compareWithHappyDomAsync,
  createHappyWindow,
  createNativeWindow,
  type WindowLike
} from "./happy-dom-compat-helpers.js";

describe("happy-dom selected observer compatibility", () => {
  it("matches basic MutationObserver child, attribute, and character data records", async () => {
    await compareWithHappyDomAsync(async (window) => {
      const target = window.document.createElement("section");
      const records: any[] = [];

      window.document.body.appendChild(target);
      new window.MutationObserver((batch: any[]) => records.push(...batch)).observe(target, {
        childList: true,
        attributes: true,
        attributeOldValue: true,
        subtree: true,
        characterData: true,
        characterDataOldValue: true
      });

      const child = window.document.createElement("button");
      target.appendChild(child);
      child.setAttribute("data-kind", "save");
      child.textContent = "Save";
      child.firstChild.data = "Saved";
      await Promise.resolve();

      return records.map((record) => ({
        type: record.type,
        target: record.target.nodeName,
        attributeName: record.attributeName,
        oldValue: record.oldValue,
        addedNodes: [...record.addedNodes].map((node: any) => node.nodeName),
        removedNodes: [...record.removedNodes].map((node: any) => node.nodeName)
      }));
    });
  });

  it("matches MutationObserver option normalization and child removal metadata", async () => {
    await compareWithHappyDomAsync(async (window) => {
      const host = window.document.createElement("div");
      host.innerHTML = "<span id='a'></span><span id='b'></span>";
      const text = window.document.createTextNode("old");
      const records: any[] = [];
      const errors: string[] = [];

      host.firstChild.appendChild(text);
      new window.MutationObserver((batch: any[]) => records.push(...batch)).observe(host, {
        // Lowercase: happy-dom lowercases the filter, Chromium and native-dom match it as given.
        attributeFilter: ["data-state"],
        attributeOldValue: true,
        subtree: true,
        characterDataOldValue: true,
        childList: true
      });

      for (const options of [
        {},
        { attributes: false, attributeOldValue: true },
        { attributes: false, attributeFilter: ["data-state"] },
        { characterData: false, characterDataOldValue: true }
      ]) {
        try {
          new window.MutationObserver(() => {}).observe(host, options);
        } catch (error: any) {
          errors.push(error.message);
        }
      }

      host.setAttribute("data-state", "ready");
      host.setAttribute("data-other", "ignored");
      text.data = "new";
      // Single-node operations: for several nodes at once (replaceChildren(), append(a, b))
      // native-dom queues one record as Chromium does (runtime layout/observers.test.ts), while
      // happy-dom queues one per node.
      host.firstChild.remove();
      host.lastChild.remove();
      host.append("x");
      host.append(window.document.createElement("em"));
      await Promise.resolve();

      return {
        errors: errors.map((message) => message.replace(/^Failed to execute.*?: /, "")),
        records: records.map((record) => ({
          type: record.type,
          target: record.target.nodeName,
          attributeName: record.attributeName,
          oldValue: record.oldValue,
          addedNodes: [...record.addedNodes].map((node: any) => node.nodeName),
          removedNodes: [...record.removedNodes].map((node: any) => node.nodeName),
          // happy-dom leaves an addition record's siblings null; native-dom fills them
          // as Chromium does (runtime range.test.ts), so compare them for removals only.
          ...(record.addedNodes.length === 0 && {
            previousSibling: record.previousSibling?.nodeName ?? null,
            nextSibling: record.nextSibling?.nodeName ?? null
          })
        }))
      };
    });
  });
});
