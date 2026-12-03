// Installs the fake browser-mode runner state (vitest-internals.ts) before
// @vitest/browser's client code loads. Commands a browser provider would run
// (clicks, typing, screenshots) go to the in-process dispatcher in commands.ts, and
// `cdp()` returns the in-process CDP session (commands/cdp.ts).
import { TestRunner } from "vitest";
import { cdpSession, dispatchCommand } from "./commands.js";
import { followRunnerDeadline, installRunnerState } from "./vitest-internals.js";

installRunnerState(dispatchCommand, cdpSession);
followRunnerDeadline(TestRunner);
