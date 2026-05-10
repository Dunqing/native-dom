import type { Environment } from "vitest/environments";
import { register, unregister } from "@native-dom/register";

const environment: Environment = {
  name: "native-dom",
  viteEnvironment: "client",
  setup() {
    register();
    return {
      teardown() {
        unregister();
      }
    };
  }
};

export default environment;
