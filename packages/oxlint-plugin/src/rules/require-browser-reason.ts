// `native-dom/require-browser-reason` asks every test in a component-level
// browser test file (Vitest browser mode, Playwright component testing) to
// either use a browser-only API or say why it needs a real browser in a
// `browser-required: <reason>` comment. End-to-end files are opt-in.

import {
  commentsAbove,
  definitionsOf,
  enclosingDescribe,
  HelperGraph,
  isDescribeCall,
  isFunction,
  isHookCall,
  isTestCall,
  isTypePosition,
  isValueReference,
  statementOf,
  type Comment,
  type Identifier,
  type Node,
  type Rule,
  type SourceCode
} from "../shared.ts";

export interface RequireBrowserReasonOptions {
  /** Treat every linted file as a browser test file. Set it in `overrides`. */
  assumeBrowser?: boolean;
  /**
   * Also check end-to-end files: files that import `@playwright/test`
   * without using Playwright component testing's `mount` fixture.
   */
  e2e?: boolean;
  /** Minimum length of a `browser-required:` reason after trimming. Default 10. */
  minReasonLength?: number;
  /** Extra member names or identifiers that count as browser-only signals. */
  additionalSignals?: string[];
}

/**
 * Module specifiers whose import marks a file as a component-level browser
 * test file, which the rule checks by default: Playwright component
 * testing, Vitest browser mode, and its framework renderers such as
 * `vitest-browser-react`. Entries ending in `*` match by prefix.
 */
export const BROWSER_TEST_MODULES: readonly string[] = [
  "@playwright/experimental-ct-*",
  "vitest/browser",
  "@vitest/browser",
  "@vitest/browser/*",
  "vitest-browser-*"
];

/** Module specifiers whose import marks an end-to-end file (`e2e: true`). */
export const E2E_TEST_MODULES: readonly string[] = ["@playwright/test"];

/**
 * Member property names and identifiers that need a real browser engine:
 * layout geometry, scrolling, hit testing, canvas, screenshots, viewport,
 * pointer devices, media queries, and layout observers.
 */
export const BROWSER_ONLY_SIGNALS: readonly string[] = [
  // Layout geometry.
  "getBoundingClientRect",
  "getClientRects",
  "offsetWidth",
  "offsetHeight",
  "offsetTop",
  "offsetLeft",
  "offsetParent",
  "clientWidth",
  "clientHeight",
  "clientTop",
  "clientLeft",
  // Scrolling.
  "scrollWidth",
  "scrollHeight",
  "scrollTop",
  "scrollLeft",
  "scrollIntoView",
  "scrollTo",
  "scrollBy",
  // Hit testing.
  "elementFromPoint",
  "elementsFromPoint",
  // Canvas.
  "getContext",
  // SVG geometry.
  "getBBox",
  "getCTM",
  "getScreenCTM",
  "getTotalLength",
  "getPointAtLength",
  "getComputedTextLength",
  // Playwright locator geometry and visual comparison.
  "boundingBox",
  "screenshot",
  "toHaveScreenshot",
  "toMatchScreenshot",
  "toBeInViewport",
  // Viewport, pointer devices, and media.
  "setViewportSize",
  "viewport",
  "mouse",
  "touchscreen",
  "matchMedia",
  "emulateMedia",
  // Layout observers.
  "IntersectionObserver",
  "ResizeObserver"
];

const MARKER = "browser-required:";
const MARKER_PATTERN = /^[\s*]*browser-required:/;
const DEFAULT_MIN_REASON_LENGTH = 10;

const MESSAGES = {
  missingReason:
    "This browser test uses no browser-only API (layout, screenshots, viewport, pointer " +
    "coordinates, canvas). Browser tests are much slower than DOM-environment tests: move it " +
    "to a unit or component test that runs in a DOM environment such as native-dom or " +
    "happy-dom, or add `// browser-required: <reason>` above it.",
  shortReason:
    "`browser-required:` needs a reason of at least {{min}} characters that says what this " +
    "test needs a real browser for."
};

export const requireBrowserReason: Rule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Require browser tests to use a browser-only API or explain why they need a real browser.",
      recommended: true
    },
    messages: MESSAGES,
    schema: [
      {
        type: "object",
        properties: {
          assumeBrowser: { type: "boolean" },
          e2e: { type: "boolean" },
          minReasonLength: { type: "integer", minimum: 0 },
          additionalSignals: { type: "array", items: { type: "string" }, uniqueItems: true }
        },
        additionalProperties: false
      }
    ]
  },

  create(context) {
    const options = (context.options[0] ?? {}) as RequireBrowserReasonOptions;
    const minReasonLength = options.minReasonLength ?? DEFAULT_MIN_REASON_LENGTH;
    const signals = new Set([...BROWSER_ONLY_SIGNALS, ...(options.additionalSignals ?? [])]);
    const sourceCode = context.sourceCode;

    const modules =
      options.e2e === true ? [...BROWSER_TEST_MODULES, ...E2E_TEST_MODULES] : BROWSER_TEST_MODULES;

    // Whether the file's imports make it a browser test file. A file can
    // also be one by using the `mount` fixture, which is known only after
    // the whole file has been visited, so every file is collected.
    let importsBrowser = options.assumeBrowser === true;
    let usesMount = false;
    const tests: Node[] = [];
    const testSet = new Set<Node>();
    // Hooks and `test.use(...)` calls; they cover the tests in their
    // enclosing describe, or the whole file at top level.
    const hookSet = new Set<Node>();
    const graph = new HelperGraph(sourceCode, ownerOf);
    // Each owner is a test call, hook call, or helper function.
    const ownersWithSignal = new Set<Node>();
    // Identifiers named like a signal, such as `matchMedia`: signals unless
    // the file declares the name, which is resolved at the end.
    const signalIdentifiers: Identifier[] = [];

    const markSignal = (node: Node) => {
      const owner = ownerOf(node);
      if (owner) ownersWithSignal.add(owner);
    };

    return {
      ImportDeclaration(node) {
        if (!importsBrowser && importsModule(node, modules)) importsBrowser = true;
      },

      // `await import("vitest/browser")`.
      ImportExpression(node) {
        const source = node.source as Node;
        if (
          !importsBrowser &&
          source.type === "Literal" &&
          typeof source.value === "string" &&
          matchesModule(source.value, modules)
        ) {
          importsBrowser = true;
        }
      },

      CallExpression(node) {
        if (isTestCall(node)) {
          tests.push(node);
          testSet.add(node);
          if (!usesMount && destructuresMount(node)) usesMount = true;
        } else if (isHookCall(node)) {
          hookSet.add(node);
          if (!usesMount && destructuresMount(node)) usesMount = true;
        }
      },

      FunctionDeclaration(node) {
        graph.declare(node);
      },

      VariableDeclarator(node) {
        graph.declare(node);
      },

      Identifier(node) {
        const identifier = node as Identifier;
        const parent = node.parent as Node;
        const isMemberName =
          parent.type === "MemberExpression" && parent.property === node && !parent.computed;
        const isKey = parent.type === "Property" && parent.key === node && !parent.computed;
        if (isMemberName || isKey) {
          if (signals.has(identifier.name)) markSignal(node);
          return;
        }
        if (isTypePosition(node)) return;
        if (signals.has(identifier.name)) signalIdentifiers.push(identifier);
        if (isValueReference(node)) graph.reference(identifier);
      },

      MemberExpression(node) {
        const property = node.property as Node;
        if (
          node.computed === true &&
          property.type === "Literal" &&
          typeof property.value === "string" &&
          signals.has(property.value)
        ) {
          markSignal(node);
        }
      },

      "Program:exit"(node) {
        if (!importsBrowser && !usesMount) return;
        const program = node as SourceCode["ast"];

        const reasonComments = new Set<Comment>();
        for (const comment of sourceCode.getAllComments()) {
          const reason = parseReason(comment);
          if (reason === undefined) continue;
          // A too-short reason is reported once at the comment. It still
          // counts as a reason so that the test is not reported twice.
          reasonComments.add(comment);
          if (reason.length < minReasonLength) {
            context.report({
              messageId: "shortReason",
              loc: comment.loc,
              data: { min: minReasonLength }
            });
          }
        }

        if (hasFileLevelReason(program, sourceCode, reasonComments)) return;

        const hasReason = (statement: Node) =>
          commentsAbove(sourceCode, statement).some((comment) => reasonComments.has(comment));

        // Tests that neither use a signal in their own body nor have a
        // reason above them or above an enclosing describe. Only these need
        // the checks below, which run the file's scope analysis.
        const candidates = tests.filter((test) => {
          if (ownersWithSignal.has(test) || hasReason(statementOf(test))) return false;
          for (let current = test.parent; current; current = current.parent) {
            if (
              current.type === "CallExpression" &&
              isDescribeCall(current) &&
              hasReason(statementOf(current))
            ) {
              return false;
            }
          }
          return true;
        });
        if (candidates.length === 0) return;

        for (const identifier of signalIdentifiers) {
          if (definitionsOf(sourceCode, identifier) === undefined) markSignal(identifier);
        }
        const hasSignal = (owner: Node) => ownersWithSignal.has(owner);
        const usesSignal = (owner: Node) => hasSignal(owner) || graph.reaches(owner, hasSignal);

        // Describe calls (or null for the file) whose tests a hook covers.
        const coveredScopes = new Set<Node | null>();
        for (const hook of hookSet) {
          if (usesSignal(hook)) coveredScopes.add(enclosingDescribe(hook));
        }
        if (coveredScopes.has(null)) return;

        for (const test of candidates) {
          if (usesSignal(test)) continue;
          let excused = false;
          for (let current = test.parent; current; current = current.parent) {
            if (current.type === "CallExpression" && coveredScopes.has(current)) {
              excused = true;
              break;
            }
          }
          if (!excused) context.report({ messageId: "missingReason", node: test.callee as Node });
        }
      }
    };

    /**
     * The nearest test call, hook call, or helper function that contains
     * `node`, or undefined for other code.
     */
    function ownerOf(node: Node): Node | undefined {
      let child = node;
      for (let current = node.parent; current; child = current, current = current.parent) {
        if (child !== current.callee && (testSet.has(current) || hookSet.has(current))) {
          return current;
        }
        const helper = graph.byFunction.get(current);
        if (helper) return helper;
      }
      return undefined;
    }
  }
};

/**
 * Whether an import declaration imports one of `modules` for its values:
 * `import type { Locator } from "vitest/browser"` and
 * `import { type Locator } from "vitest/browser"` do not count.
 */
function importsModule(statement: Node, modules: readonly string[]): boolean {
  if (statement.importKind === "type") return false;
  const specifiers = statement.specifiers as Node[];
  if (specifiers.length > 0 && specifiers.every((specifier) => specifier.importKind === "type")) {
    return false;
  }
  const source = (statement.source as Node).value;
  return typeof source === "string" && matchesModule(source, modules);
}

function matchesModule(source: string, modules: readonly string[]): boolean {
  return modules.some((module) =>
    module.endsWith("*") ? source.startsWith(module.slice(0, -1)) : source === module
  );
}

/**
 * Whether a test or hook's function takes Playwright component testing's
 * `mount` fixture: `async ({ mount }) => {}`.
 */
function destructuresMount(call: Node): boolean {
  const body = (call.arguments as Node[]).find(isFunction);
  const param = (body?.params as Node[] | undefined)?.[0];
  if (param?.type !== "ObjectPattern") return false;
  return (param.properties as Node[]).some((property) => {
    const key = property.key as Node | undefined;
    return (
      property.type === "Property" &&
      property.computed !== true &&
      key?.type === "Identifier" &&
      key.name === "mount"
    );
  });
}

/** Returns the trimmed reason of a `browser-required:` comment, or undefined. */
function parseReason(comment: Comment): string | undefined {
  if (comment.type === "Shebang" || !MARKER_PATTERN.test(comment.value)) return undefined;
  const rest = comment.value.slice(comment.value.indexOf(MARKER) + MARKER.length);
  return rest
    .split("\n")
    .map((line) => line.replace(/^\s*\*/, ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A file-level reason is any `browser-required:` comment before the first
 * statement that is not an import, except comments directly above that
 * statement when it is a test or describe: those apply to it alone.
 */
function hasFileLevelReason(
  program: SourceCode["ast"],
  sourceCode: SourceCode,
  reasonComments: Set<Comment>
): boolean {
  const first = program.body.find((statement) => statement.type !== "ImportDeclaration");
  const limit = first ? first.range[0] : Number.POSITIVE_INFINITY;
  const attached =
    first && isTestOrDescribeStatement(first) ? commentsAbove(sourceCode, first) : [];
  for (const comment of reasonComments) {
    if (comment.range[1] <= limit && !attached.includes(comment)) return true;
  }
  return false;
}

function isTestOrDescribeStatement(statement: Node): boolean {
  if (statement.type !== "ExpressionStatement") return false;
  let expression = statement.expression as Node;
  if (expression.type === "AwaitExpression") expression = expression.argument as Node;
  return (
    expression.type === "CallExpression" && (isTestCall(expression) || isDescribeCall(expression))
  );
}
