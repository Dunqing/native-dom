import type { Environment } from "vitest/environments";
import { register, unregister } from "@native-dom/register";

const environment: Environment = {
  name: "native-dom",
  transformMode: "web",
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
