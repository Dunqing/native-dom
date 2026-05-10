import type { Environment } from "vitest/environments";
import { register } from "@native-dom/register";

const environment: Environment = {
  name: "native-dom",
  transformMode: "web",
  setup() {
    register();
    return {
      teardown() {
        Reflect.deleteProperty(globalThis, "window");
        Reflect.deleteProperty(globalThis, "document");
      }
    };
  }
};

export default environment;

