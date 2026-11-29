// `@native-dom/vitest/reset` under this package's name; see its README, "Reused workers".
// It calls registerFileReset itself: Vitest evaluates a setup file again for every test file,
// but not the modules it imports.
import * as vitest from "vitest";
import { registerFileReset } from "@native-dom/vitest";

registerFileReset(vitest);
