import type { Environment } from "vitest/runtime";
import { environment } from "./index.js";

const legacyEnvironment: Environment & { transformMode: "web" } = {
  ...environment,
  transformMode: "web" as const
};

export default legacyEnvironment;
