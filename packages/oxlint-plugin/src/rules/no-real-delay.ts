// `native-dom/no-real-delay` reports tests and hooks that wait for real
// time, such as `await new Promise((r) => setTimeout(r, 500))`, outside a
// fake-timer region and without a `real-delay: <reason>` comment.

import {
  commentsAbove,
  definitionsOf,
  enclosingDescribe,
  isFunction,
  isHookCall,
  isTestCall,
  memberChain,
  statementOf,
  unwrap,
  type Comment,
  type Identifier,
  type Node,
  type Rule,
  type SourceCode
} from "../shared.ts";

export interface NoRealDelayOptions {
  /** Delays shorter than this many milliseconds are allowed. Default 50. */
  minMs?: number;
}

/** Names of local or imported functions whose numeric-argument calls are delays. */
export const DELAY_FUNCTION_NAMES: readonly string[] = ["sleep", "delay", "wait", "pause"];

const DEFAULT_MIN_MS = 50;
const MARKER_PATTERN = /^[\s*]*real-delay:\s*\S/;
const TIMERS_PROMISES = new Set(["node:timers/promises", "timers/promises"]);
const TIMER_GLOBALS = new Set(["window", "globalThis", "global", "self"]);
const FAKE_TIMER_ROOTS = new Set(["vi", "vitest", "jest"]);
const BEFORE_HOOKS = new Set(["beforeEach", "beforeAll"]);

const MESSAGES = {
  realDelay:
    "This waits {{delay}} of real time, which makes the test slow and flaky. Use fake timers " +
    "(`vi.useFakeTimers()` / `jest.useFakeTimers()`), wait for the condition itself " +
    "(`vi.waitFor`, `findBy*` queries, web-first assertions such as " +
    "`await expect(locator).toBeVisible()`), or await the event the test depends on. If the " +
    "wait must be real, add `// real-delay: <reason>` above the statement."
};

interface Delay {
  node: Node;
  /** Whether fake timers make the delay instant. */
  fakeable: boolean;
  /**
   * The delay in milliseconds (undefined when the rule cannot compute it),
   * or undefined when the call turns out not to be a delay. Called at the
   * end of the file and only for delays that would otherwise be reported,
   * since it may need scope analysis; it may return undefined for a delay
   * shorter than `minMs` without checking the rest.
   */
  resolve: () => { ms: number | undefined } | undefined;
}

interface TimerSwitch {
  node: Node;
  fake: boolean;
}

export const noRealDelay: Rule = {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow real-time waits in tests and hooks.",
      recommended: true
    },
    messages: MESSAGES,
    schema: [
      {
        type: "object",
        properties: { minMs: { type: "number", minimum: 0 } },
        additionalProperties: false
      }
    ]
  },

  create(context) {
    const options = (context.options[0] ?? {}) as NoRealDelayOptions;
    const minMs = options.minMs ?? DEFAULT_MIN_MS;
    const sourceCode = context.sourceCode;

    const testSet = new Set<Node>();
    const hookSet = new Set<Node>();
    const delays: Delay[] = [];
    const switches: TimerSwitch[] = [];
    // Import bindings of `setTimeout` from `node:timers/promises`, and of
    // the module itself (`import * as timers`, `import timers`).
    const timerFunctions = new Set<Node>();
    const timerModules = new Set<Node>();

    return {
      ImportDeclaration(node) {
        const source = (node.source as Node).value;
        if (node.importKind === "type" || typeof source !== "string") return;
        if (!TIMERS_PROMISES.has(source)) return;
        for (const specifier of node.specifiers as Node[]) {
          if (specifier.type === "ImportSpecifier") {
            const imported = specifier.imported as Node;
            const name = imported.type === "Identifier" ? imported.name : imported.value;
            if (name === "setTimeout") timerFunctions.add(specifier);
          } else {
            timerModules.add(specifier);
          }
        }
      },

      CallExpression(node) {
        if (isTestCall(node)) testSet.add(node);
        else if (isHookCall(node)) hookSet.add(node);

        const timerSwitch = fakeTimerSwitch(node);
        if (timerSwitch !== undefined) switches.push({ node, fake: timerSwitch });

        // `page.waitForTimeout(ms)`, awaited or not. Fake timers in the
        // test runner do not affect the browser's clock.
        const callee = node.callee as Node;
        if (
          callee.type === "MemberExpression" &&
          callee.computed !== true &&
          (callee.property as Node).type === "Identifier" &&
          (callee.property as Identifier).name === "waitForTimeout"
        ) {
          const ms = (node.arguments as Node[])[0];
          delays.push({
            node,
            fakeable: false,
            resolve: () => ({ ms: ms ? staticNumber(ms) : 0 })
          });
        }
      },

      AwaitExpression(node) {
        const argument = unwrap(node.argument as Node);
        const promiseDelay = promiseTimeoutDelay(argument);
        if (promiseDelay) {
          delays.push({ node, fakeable: true, resolve: promiseDelay });
          return;
        }
        if (argument.type !== "CallExpression") return;
        const callee = unwrap(argument.callee as Node);
        const args = argument.arguments as Node[];
        const sleepForm =
          callee.type === "Identifier" && DELAY_FUNCTION_NAMES.includes(callee.name as string);
        if (!sleepForm && !mayBeTimersPromisesSetTimeout(callee)) return;
        delays.push({
          node,
          fakeable: true,
          resolve: () => {
            if (isTimersPromisesSetTimeout(callee))
              return { ms: args[0] ? staticNumber(args[0]) : 0 };
            if (!sleepForm) return undefined;
            const definitions = definitionsOf(sourceCode, callee as Identifier);
            if (!definitions?.some((definition) => definition.type !== "Parameter"))
              return undefined;
            const ms = args.length === 1 ? staticNumber(args[0]!) : undefined;
            return ms === undefined ? undefined : { ms };
          }
        });
      },

      "Program:exit"() {
        const fakeAt = fakeTimerState();
        for (const delay of delays) {
          const owner = ownerOf(delay.node);
          if (!owner) continue;
          if (delay.fakeable && fakeAt(owner, delay.node)) continue;
          if (hasReason(sourceCode, statementOf(delay.node))) continue;
          const resolved = delay.resolve();
          if (!resolved || (resolved.ms !== undefined && resolved.ms < minMs)) continue;
          context.report({
            messageId: "realDelay",
            node: delay.node,
            data: { delay: resolved.ms === undefined ? "an unknown time" : `${resolved.ms} ms` }
          });
        }
      }
    };

    /** The nearest test or hook call that contains `node`. */
    function ownerOf(node: Node): Node | undefined {
      let child = node;
      for (let current = node.parent; current; child = current, current = current.parent) {
        if (child !== current.callee && (testSet.has(current) || hookSet.has(current))) {
          return current;
        }
      }
      return undefined;
    }

    /**
     * Returns a function that says whether fake timers are on at `node`
     * inside `owner`. The last `useFakeTimers` / `useRealTimers` call
     * before it in the same test or hook decides; without one, a
     * `beforeEach` / `beforeAll` hook of the nearest enclosing describe (or
     * the file) that switches timers does, then top-level calls. A call in
     * a describe body counts as top level: describe bodies all run while
     * the file is collected, before any test, so the last such call is in
     * force for every test in the file.
     */
    function fakeTimerState(): (owner: Node, node: Node) => boolean {
      // Per test or hook, its switches in source order; top-level ones
      // (outside every test and hook) under null.
      const byOwner = new Map<Node | null, TimerSwitch[]>();
      for (const timerSwitch of switches) {
        const owner = ownerOf(timerSwitch.node) ?? null;
        let list = byOwner.get(owner);
        if (!list) byOwner.set(owner, (list = []));
        list.push(timerSwitch);
      }
      // Per describe (or null for the file), whether its before hooks
      // leave fake timers on.
      const byScope = new Map<Node | null, boolean>();
      for (const [owner, list] of byOwner) {
        if (owner === null || !hookSet.has(owner) || !isBeforeHook(owner)) continue;
        const scope = enclosingDescribe(owner);
        byScope.set(scope, (byScope.get(scope) ?? false) || list[list.length - 1]!.fake);
      }
      const topLevel = byOwner.get(null);
      if (topLevel && !byScope.has(null)) byScope.set(null, topLevel[topLevel.length - 1]!.fake);

      return (owner, node) => {
        const own = (byOwner.get(owner) ?? []).filter(
          (timerSwitch) => timerSwitch.node.range[0] < node.range[0]
        );
        if (own.length > 0) return own[own.length - 1]!.fake;
        for (let scope = enclosingDescribe(owner); ; scope = scope && enclosingDescribe(scope)) {
          const state = byScope.get(scope);
          if (state !== undefined) return state;
          if (scope === null) return false;
        }
      };
    }

    /**
     * Whether a callee has a shape that `isTimersPromisesSetTimeout` can
     * accept, which it checks only once the imports are known.
     */
    function mayBeTimersPromisesSetTimeout(callee: Node): boolean {
      if (callee.type === "Identifier") return true;
      return (
        callee.type === "MemberExpression" &&
        callee.computed !== true &&
        (callee.property as Node).type === "Identifier" &&
        (callee.property as Identifier).name === "setTimeout" &&
        unwrap(callee.object as Node).type === "Identifier"
      );
    }

    function isTimersPromisesSetTimeout(callee: Node): boolean {
      if (callee.type === "Identifier") {
        if (timerFunctions.size === 0) return false;
        return (
          definitionsOf(sourceCode, callee as Identifier)?.some((definition) =>
            timerFunctions.has(definition.node)
          ) ?? false
        );
      }
      if (
        callee.type === "MemberExpression" &&
        callee.computed !== true &&
        (callee.property as Node).type === "Identifier" &&
        (callee.property as Identifier).name === "setTimeout"
      ) {
        const object = unwrap(callee.object as Node);
        return (
          timerModules.size > 0 &&
          object.type === "Identifier" &&
          (definitionsOf(sourceCode, object as Identifier)?.some((definition) =>
            timerModules.has(definition.node)
          ) ??
            false)
        );
      }
      return false;
    }

    /**
     * For `new Promise((resolve) => setTimeout(resolve, ms))` and its
     * equivalent forms, a `Delay.resolve` for it; otherwise undefined. The
     * executor must do nothing but schedule the resolve, so promises that
     * also settle on an event, or reject on a timeout, are not delays.
     * `Promise` and a bare `setTimeout` must be the globals, which the
     * returned function checks.
     */
    function promiseTimeoutDelay(node: Node): Delay["resolve"] | undefined {
      if (node.type !== "NewExpression") return undefined;
      const callee = node.callee as Node;
      if (callee.type !== "Identifier" || callee.name !== "Promise") return undefined;
      const executor = (node.arguments as Node[])[0];
      if (!executor || !isFunction(executor)) return undefined;
      const resolve = (executor.params as Node[])[0];
      if (resolve?.type !== "Identifier") return undefined;

      const call = onlyCall(executor.body as Node);
      const timer = call && unwrap(call.callee as Node);
      if (!timer || !isSetTimeoutShape(timer)) return undefined;
      const [handler, ms] = call.arguments as Node[];
      if (!handler || !callsOnly(handler, resolve.name as string)) return undefined;
      return () => {
        const delay = ms ? staticNumber(ms) : 0;
        if (delay !== undefined && delay < minMs) return undefined;
        if (definitionsOf(sourceCode, callee as Identifier)) return undefined;
        if (timer.type === "Identifier" && definitionsOf(sourceCode, timer as Identifier)) {
          return undefined;
        }
        return { ms: delay };
      };
    }

    /**
     * A numeric literal, a sign or arithmetic on numbers, or a `const` in
     * the file bound to one; undefined otherwise.
     */
    function staticNumber(node: Node, depth = 0): number | undefined {
      const value = unwrap(node);
      if (depth > 8) return undefined;
      if (value.type === "Literal")
        return typeof value.value === "number" ? value.value : undefined;
      if (value.type === "UnaryExpression") {
        const argument = staticNumber(value.argument as Node, depth + 1);
        if (argument === undefined) return undefined;
        if (value.operator === "-") return -argument;
        if (value.operator === "+") return argument;
        return undefined;
      }
      if (value.type === "BinaryExpression") {
        const left = staticNumber(value.left as Node, depth + 1);
        const right = staticNumber(value.right as Node, depth + 1);
        if (left === undefined || right === undefined) return undefined;
        switch (value.operator) {
          case "+":
            return left + right;
          case "-":
            return left - right;
          case "*":
            return left * right;
          case "/":
            return left / right;
          default:
            return undefined;
        }
      }
      if (value.type === "Identifier") {
        const definitions = definitionsOf(sourceCode, value as Identifier);
        const definition = definitions?.length === 1 ? definitions[0] : undefined;
        const declarator = definition?.node;
        if (
          definition?.type === "Variable" &&
          definition.parent?.kind === "const" &&
          declarator?.type === "VariableDeclarator" &&
          declarator.init
        ) {
          return staticNumber(declarator.init as Node, depth + 1);
        }
      }
      return undefined;
    }
  }
};

/**
 * For `vi.useFakeTimers()` / `jest.useFakeTimers()`, true; for
 * `useRealTimers()`, false; otherwise undefined. Options that leave
 * timeouts real, or let them take real time, make it false: a `toFake`
 * list without `setTimeout`, `setTimeout` in Vitest's `toNotFake` or
 * Jest's `doNotFake`, Vitest's `shouldAdvanceTime: true`, and Jest's
 * `advanceTimers` set to `true` or a number.
 */
function fakeTimerSwitch(call: Node): boolean | undefined {
  const chain = memberChain(call.callee as Node);
  if (!chain || !FAKE_TIMER_ROOTS.has(chain.root) || chain.members.length !== 1) return undefined;
  const method = chain.members[0];
  if (method === "useRealTimers") return false;
  if (method !== "useFakeTimers") return undefined;
  const config = (call.arguments as Node[])[0];
  if (config?.type !== "ObjectExpression") return true;
  for (const property of config.properties as Node[]) {
    if (property.type !== "Property" || property.computed === true) continue;
    const key = property.key as Node;
    const name = key.type === "Identifier" ? key.name : key.value;
    const value = property.value as Node;
    switch (name) {
      case "toFake":
        if (value.type === "ArrayExpression" && !listsSetTimeout(value)) return false;
        break;
      case "toNotFake":
      case "doNotFake":
        if (value.type === "ArrayExpression" && listsSetTimeout(value)) return false;
        break;
      case "shouldAdvanceTime":
        if (value.type === "Literal" && value.value === true) return false;
        break;
      case "advanceTimers":
        if (value.type === "Literal" && (value.value === true || typeof value.value === "number")) {
          return false;
        }
        break;
    }
  }
  return true;
}

function listsSetTimeout(list: Node): boolean {
  return (list.elements as (Node | null)[]).some(
    (element) => element?.type === "Literal" && element.value === "setTimeout"
  );
}

function isBeforeHook(hook: Node): boolean {
  const chain = memberChain(hook.callee as Node);
  const name = chain?.members.length ? chain.members[chain.members.length - 1] : chain?.root;
  return name !== undefined && BEFORE_HOOKS.has(name);
}

/**
 * The single call that a function body consists of: `() => f()`,
 * `() => { f(); }`, `() => { return f(); }`, or `() => void f()`.
 */
function onlyCall(body: Node): Node | undefined {
  let expression: Node | undefined = body;
  if (body.type === "BlockStatement") {
    const statements = body.body as Node[];
    if (statements.length !== 1) return undefined;
    const statement = statements[0]!;
    if (statement.type === "ExpressionStatement") expression = statement.expression as Node;
    else if (statement.type === "ReturnStatement") expression = statement.argument as Node;
    else return undefined;
  }
  if (!expression) return undefined;
  expression = unwrap(expression);
  if (expression.type === "UnaryExpression" && expression.operator === "void") {
    expression = unwrap(expression.argument as Node);
  }
  return expression.type === "CallExpression" ? expression : undefined;
}

/**
 * Whether a timer handler only resolves: the `resolve` reference itself,
 * or a function whose body is a single `resolve(...)` call.
 */
function callsOnly(handler: Node, resolve: string): boolean {
  const value = unwrap(handler);
  if (value.type === "Identifier") return value.name === resolve;
  if (!isFunction(value)) return false;
  const call = onlyCall(value.body as Node);
  const callee = call && unwrap(call.callee as Node);
  return callee?.type === "Identifier" && callee.name === resolve;
}

function hasReason(sourceCode: SourceCode, statement: Node): boolean {
  return commentsAbove(sourceCode, statement).some(
    (comment: Comment) => comment.type !== "Shebang" && MARKER_PATTERN.test(comment.value)
  );
}

/** `setTimeout`, or `window.setTimeout` and the other global objects' forms. */
function isSetTimeoutShape(node: Node): boolean {
  if (node.type === "Identifier") return node.name === "setTimeout";
  const chain = memberChain(node);
  return (
    chain !== undefined &&
    TIMER_GLOBALS.has(chain.root) &&
    chain.members.length === 1 &&
    chain.members[0] === "setTimeout"
  );
}
