import type { Environment } from "vitest/environments";
import { register, unregister } from "@native-dom/register";

const environment: Environment = {
  name: "native-dom",
  viteEnvironment: "client",
  setup() {
    const window = register();
    return {
      teardown() {
        window.close();
        unregister();
      }
    };
  }
};

export default environment;
