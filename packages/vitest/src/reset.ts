// A setup file for reused workers (`isolate: false`): after every test file, it puts the
// environment's window back to its starting state, so the next file in the worker starts as
// it would in a fresh one. See the README, "Reused workers".
import * as vitest from "vitest";
import { registerFileReset } from "./node/file-reset.js";

registerFileReset(vitest);
