import { defineConfig } from "vitest/config";

export default defineConfig({
  optimizeDeps: { include: ["lib-a"] },
  test: {
    environment: "happy-dom",
    // OPTIMIZER=off runs without the optimizer (passes).
    deps: { optimizer: { client: { enabled: process.env.OPTIMIZER !== "off" } } }
  }
});
