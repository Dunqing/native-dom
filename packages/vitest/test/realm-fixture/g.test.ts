import { expect, it } from "vitest";

it("disposes `using` declarations with the host's dispose symbols", async () => {
  expect(typeof Symbol.dispose).toBe("symbol");
  expect(typeof Symbol.asyncDispose).toBe("symbol");
  const log: string[] = [];
  {
    using a = {
      [Symbol.dispose]() {
        log.push("a");
      }
    };
    await using b = {
      async [Symbol.asyncDispose]() {
        log.push("b");
      }
    };
    // Node's own disposables key by the host's symbol; disposing clears the timer.
    using timer = setTimeout(() => log.push("timer"), 0);
    log.push("body");
  }
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(log).toEqual(["body", "b", "a"]);
});
