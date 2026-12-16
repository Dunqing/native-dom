// In-process replacement for the browser provider. Vitest's client code sends
// `__vitest_*` commands (and project-defined commands) over RPC to Playwright;
// here they run against native-dom's DOM, acting where Chromium would: once
// the target passes Playwright's actionability checks, at the element hit at
// the action point, with Chromium's event order (input/pointer.ts), and with
// Playwright's keyboard (input/keyboard.ts) and form actions. This module is the
// command table; the actions are in commands/.
import { readFileSync, statSync } from "node:fs";
import { basename, resolve } from "node:path";
import { inject } from "vitest";
import { resetCaret } from "./input/caret.js";
import { dispatchInput, enterNewDocument, moveToAsync, resetPointer } from "./input/pointer.js";
import { actInTurn, actionable, pointAt, retarget } from "./commands/actionability.js";
import { clickAction } from "./commands/click.js";
import { fill } from "./commands/fill.js";
import { keyboardSession, resetKeyboard } from "./commands/keys.js";
import {
  ActionTimeoutError,
  actionTimeout,
  LocatorTimeoutError,
  resolveSelector,
  selectorOf,
  waitForSelector
} from "./commands/locate.js";
import { connectMainCommands, MAIN_COMMANDS_KEY, type MainCommandsInfo } from "./commands/main.js";
import { optionsToSelect, selectOptions } from "./commands/select.js";
import {
  focusTester,
  inputAction,
  inputTurn,
  NeedsBrowserError,
  providerLatency,
  realNow,
  retryWait
} from "./commands/support.js";
import { mimeTypeOf, setInputFiles } from "./commands/upload.js";
import { currentTestPath, runnerConfig } from "./vitest-internals.js";

// The plugin's other modules and commands-public.ts import these from here.
export { hitsElement, pointAt } from "./commands/actionability.js";
export { cdpSession } from "./commands/cdp.js";
export { clickAtPoint } from "./commands/click.js";
export {
  createLocator,
  elementSelector,
  installLocators,
  locatorsInstalled,
  resolveSelector
} from "./commands/locate.js";
export { NeedsBrowserError, nativeWindowApi, realSetTimeout } from "./commands/support.js";

type Handler = (...args: any[]) => unknown;

/** Forgets the keyboard and pointer state between tests (setup.ts). */
export function resetUser(): void {
  resetKeyboard();
  resetCaret();
  resetPointer();
}

/** resetUser() as a test file starts, in a new document under the resting mouse (setup.ts). */
export function resetUserForFile(): void {
  resetKeyboard();
  resetCaret();
  enterNewDocument();
}

const builtins: Record<string, Handler> = {
  async __vitest_click(selector: any, options?: any) {
    await clickAction("click", selector, options, options?.clickCount ?? 1);
  },
  async __vitest_dblClick(selector: any, options?: any) {
    await clickAction("dblclick", selector, options, 2);
  },
  async __vitest_tripleClick(selector: any, options?: any) {
    await clickAction("click", selector, options, 3);
  },
  async __vitest_fill(selector: any, text: string, options?: any) {
    await fillAction("fill", selector, text, options);
  },
  async __vitest_clear(selector: any, options?: any) {
    await fillAction("clear", selector, "", options);
  },
  async __vitest_hover(selector: any, options?: any) {
    await inputAction(async (ticket) => {
      ticket.start();
      const timeout = actionTimeout(options);
      const found = await waitForSelector(selector, timeout, { action: "hover", timeout });
      // unhover is hover("html > body"); its center can lie over the element being
      // left, so leave by moving to the body itself.
      if (/^(BODY|HTML)$/.test(found.tagName)) {
        await inputTurn(ticket, () => {
          const r = found.getBoundingClientRect();
          return moveToAsync(found, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
        });
        return;
      }
      await actInTurn(ticket, "hover", selector, ["visible"], options, (element, point) =>
        point
          ? moveToAsync(point.target, { x: point.coords.clientX, y: point.coords.clientY })
          : moveToAsync(element, { x: 0, y: 0 })
      );
    });
    // After the action ends, so an action queued behind it doesn't wait for this.
    await providerLatency();
  },
  async __vitest_selectOptions(selector: any, values: any[], options?: any) {
    const timeout = actionTimeout(options);
    const deadline = realNow() + timeout;
    for (let attempt = 0; ; attempt++) {
      // Each attempt waits for an actionable select within what is left of the timeout.
      const { element } = await actionable("selectOption", selector, ["visible", "enabled"], {
        ...options,
        timeout: Math.max(1, deadline - realNow())
      }).catch((error) => {
        if (error instanceof ActionTimeoutError) {
          throw new ActionTimeoutError("selectOption", timeout, error.reason);
        }
        if (error instanceof LocatorTimeoutError) {
          throw new LocatorTimeoutError("selectOption", timeout, selectorOf(selector));
        }
        throw error;
      });
      const select = retarget(element);
      if (select.localName !== "select") throw new Error("Element is not a <select> element");
      const wanted = values.map((v) => (typeof v === "string" ? v : resolveSelector(v.element)));
      const chosen = optionsToSelect(select as HTMLSelectElement, wanted);
      if (typeof chosen !== "string") {
        selectOptions(select as HTMLSelectElement, chosen);
        await providerLatency();
        return;
      }
      if (realNow() >= deadline) {
        throw new ActionTimeoutError("selectOption", timeout, chosen);
      }
      await retryWait(attempt, deadline);
    }
  },
  async __vitest_upload(selector: any, files: any[], options?: any) {
    // Playwright's setInputFiles has no actionability checks beyond attachment.
    const timeout = actionTimeout(options);
    const el = retarget(
      await waitForSelector(selector, timeout, { action: "setInputFiles", timeout })
    );
    const root = runnerConfig()?.root ?? process.cwd();
    const list = files.map((f) => {
      if (typeof f === "string") {
        const path = resolve(root, f);
        return new File([readFileSync(path)], basename(path), {
          type: mimeTypeOf(path),
          lastModified: statSync(path).mtimeMs
        });
      }
      const bytes = Buffer.from(f.base64, "base64");
      return new File([bytes], f.name, { type: f.mimeType || mimeTypeOf(f.name) });
    });
    setInputFiles(el, list);
    await providerLatency();
  },
  async __vitest_dragAndDrop(source: any, target: any, options?: any) {
    // Loaded on first use, with HTML drag and drop (input/drag.ts).
    const { dragAndDrop } = await import("./commands/drag.js");
    await dragAndDrop(source, target, options);
  },
  async __vitest_wheel(selector: any, options: any) {
    const times = options?.times ?? 1;
    // As Playwright: hover the element's center, then wheel there through
    // native-dom's user-input hook, which scrolls unless the page cancels the event.
    const { element: el, point } = (await actionable(
      "hover",
      selector,
      ["visible"],
      undefined,
      true
    )) as { element: any; point: ReturnType<typeof pointAt> };
    const ndWindow = (globalThis as any).document?._associatedWindow;
    const userWheel = ndWindow?.[Symbol.for("nativeDom.userWheel")];
    if (point && typeof userWheel === "function") {
      const at = { x: point.coords.clientX, y: point.coords.clientY };
      await moveToAsync(point.target, at);
      for (let i = 0; i < times; i++) {
        userWheel.call(ndWindow, point.target, {
          ...point.coords,
          deltaX: options?.delta?.x ?? 0,
          deltaY: options?.delta?.y ?? 0
        });
        await providerLatency();
      }
      return;
    }
    for (let i = 0; i < times; i++) {
      dispatchInput(
        el,
        new (globalThis as any).WheelEvent("wheel", {
          bubbles: true,
          cancelable: true,
          deltaX: options?.delta?.x ?? 0,
          deltaY: options?.delta?.y ?? 0
        })
      );
    }
  },
  __vitest_type(selector: any, text: string, options?: any) {
    // Vitest's Playwright type: focus (no click, so the caret stays where the
    // test put it), then play the keystrokes; {selectall} selects the element's text.
    return inputAction(async (ticket) => {
      ticket.start();
      const el: any = await waitForSelector(selector);
      const unreleased = new Set<string>(options?.unreleased ?? []);
      const selectText = () => {
        if (typeof el.select === "function") el.select();
        else el.ownerDocument.defaultView?.getSelection()?.selectAllChildren(el);
      };
      const { keyboard, runKeyboard } = await keyboardSession();
      await inputTurn(ticket, () => {
        if (!options?.skipClick && (globalThis as any).document.activeElement !== el) el.focus();
        return runKeyboard(keyboard, unreleased, text, selectText, Boolean(options?.skipAutoClose));
      });
      return { unreleased: [...unreleased] };
    });
  },
  __vitest_tab(options?: any) {
    // Playwright's press("Tab") or press("Shift+Tab").
    return inputAction(async (ticket) => {
      const { keyboard } = await keyboardSession();
      await inputTurn(ticket, async () => {
        if (options?.shift) await keyboard.down("Shift");
        try {
          await keyboard.press("Tab");
        } finally {
          if (options?.shift) await keyboard.up("Shift");
        }
      });
    });
  },
  // The keys held across calls are the client's (state.unreleased, which type() with
  // skipAutoClose also holds), as Vitest's Playwright provider keeps them.
  __vitest_keyboard(text: string, state?: { unreleased?: string[] }) {
    return inputAction(async (ticket) => {
      const { keyboard, runKeyboard, selectActive } = await keyboardSession();
      const pressed = new Set<string>(state?.unreleased ?? []);
      await inputTurn(ticket, () => {
        focusTester();
        return runKeyboard(keyboard, pressed, text, selectActive, true);
      });
      return { unreleased: [...pressed] };
    });
  },
  // userEvent.cleanup(): releases the keys the client holds.
  async __vitest_cleanup(state?: { unreleased?: string[] }) {
    if (!state?.unreleased?.length) return;
    const { keyboard, releaseKeys } = await keyboardSession();
    await releaseKeys(keyboard, state.unreleased);
  },
  __vitest_screenshot() {
    throw new NeedsBrowserError("page.screenshot()");
  },
  __vitest_screenshotMatcher() {
    throw new NeedsBrowserError("toMatchScreenshot()");
  },
  // Against the project's root, as Vitest's own (its preview provider's upload calls it).
  __vitest_fileInfo(path: string, encoding?: BufferEncoding) {
    const full = resolve(runnerConfig()?.root ?? process.cwd(), path);
    return {
      content: readFileSync(full, encoding || "base64"),
      basename: basename(full),
      mime: mimeTypeOf(full)
    };
  },
  __vitest_markTrace() {},
  __vitest_groupTraceStart() {},
  __vitest_groupTraceEnd() {},
  __vitest_recordBrowserTrace() {}
};

const custom: Record<string, Handler> = {};

/**
 * In-process versions of a project's custom browser commands, for commands
 * that act on the page (through Playwright in Chromium mode) and so can't run
 * in Vitest's main process, where the project's `test.browser.commands` run
 * (commands/main.ts). Call it from a setup file; `commands.name(...)` from
 * `vitest/browser` then calls `commands[name](...args)`, in place of the
 * project's command of the same name.
 */
export function registerCommands(commands: Record<string, Handler>): void {
  Object.assign(custom, commands);
}

/** Playwright's fill() and clear(): wait for an editable element, then fill it. */
async function fillAction(action: string, selector: any, text: string, options?: any) {
  const { element } = await actionable(
    action,
    selector,
    ["visible", "enabled", "editable"],
    options
  );
  await fill(retarget(element), text);
}

let main: ReturnType<typeof connectMainCommands> | null | undefined;
function mainCommands() {
  if (main === undefined) {
    const info = inject(MAIN_COMMANDS_KEY as never) as MainCommandsInfo | undefined;
    main = info ? connectMainCommands(info) : null;
  }
  return main;
}

export async function dispatchCommand(name: string, args: unknown[]): Promise<unknown> {
  const handler = builtins[name] ?? custom[name];
  try {
    if (handler) return await handler(...args);
    const project = mainCommands();
    if (project?.has(name)) return await project.call(name, args, currentTestPath());
    throw new NeedsBrowserError(`browser command "${name}"`);
  } finally {
    await providerLatency();
  }
}
