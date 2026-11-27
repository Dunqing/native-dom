/**
 * Oxlint JS plugin for native-dom.
 *
 * `native-dom/require-browser-reason` asks every test in a component-level
 * browser test file (Vitest browser mode, Playwright component testing) to
 * either use a browser-only API or say why it needs a real browser in a
 * `browser-required: <reason>` comment. End-to-end files are opt-in.
 */

// Minimal ESLint-shaped AST and rule types. Oxlint does not export its
// plugin types from a public entry point, so the rule describes only what
// it reads.

interface Node {
  type: string;
  parent?: Node | null;
  range: [number, number];
  [key: string]: unknown;
}

interface Comment {
  type: "Line" | "Block" | "Shebang";
  value: string;
  range: [number, number];
  loc: { start: { line: number; column: number }; end: { line: number; column: number } };
}

interface Identifier extends Node {
  type: "Identifier";
  name: string;
}

interface Scope {
  upper: Scope | null;
  set: Map<string, { defs: { node: Node }[] }>;
}

interface SourceCode {
  ast: Node & { body: Node[] };
  getAllComments(): Comment[];
  getCommentsBefore(node: Node): Comment[];
  getScope(node: Node): Scope;
}

interface ReportDescriptor {
  messageId: string;
  node?: Node;
  loc?: Comment["loc"];
  data?: Record<string, string | number>;
}

interface RuleContext {
  options: readonly unknown[];
  sourceCode: SourceCode;
  report(descriptor: ReportDescriptor): void;
}

export interface Rule {
  meta: {
    type: "problem" | "suggestion" | "layout";
    docs: { description: string; recommended?: boolean; url?: string };
    messages: Record<string, string>;
    schema: unknown[];
  };
  create(context: RuleContext): Record<string, (node: Node) => void>;
}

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
 * test file, which the rule checks by default. Entries ending in `*` match
 * by prefix.
 */
export const BROWSER_TEST_MODULES: readonly string[] = [
  "@playwright/experimental-ct-*",
  "vitest/browser",
  "@vitest/browser",
  "@vitest/browser/*"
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

const TEST_NAMES = new Set(["test", "it"]);
const TEST_MODIFIERS = new Set(["only", "skip", "fixme", "fail", "concurrent", "sequential"]);
const TEST_FACTORIES = new Set(["each", "for", "skipIf", "runIf"]);
const DESCRIBE_MODIFIERS = new Set([
  "only",
  "skip",
  "fixme",
  "concurrent",
  "sequential",
  "serial",
  "parallel",
  "shuffle",
  "todo"
]);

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

    // Whether the file's imports make it a browser test file. A file can
    // also be one by using the `mount` fixture, which is known only after
    // the whole file has been visited, so every file is collected.
    let importsBrowser = false;
    let usesMount = false;
    const tests: Node[] = [];
    const testSet = new Set<Node>();
    // Hooks and `test.use(...)` calls; they cover the tests in their
    // enclosing describe, or the whole file at top level.
    const hookSet = new Set<Node>();
    // Named functions (`function f() {}`, `const f = () => {}`), as their
    // declaration nodes, which scope analysis resolves references to, and
    // a map from each function node to its declaration.
    const helpers = new Set<Node>();
    const helperByFunction = new Map<Node, Node>();
    const helperNames = new Set<string>();
    // Each owner is a test call, hook call, or helper function.
    const ownersWithSignal = new Set<Node>();
    const candidateReferences: Identifier[] = [];

    const markSignal = (node: Node) => {
      const owner = ownerOf(node);
      if (owner) ownersWithSignal.add(owner);
    };

    return {
      Program(node) {
        const program = node as SourceCode["ast"];
        const modules =
          options.e2e === true
            ? [...BROWSER_TEST_MODULES, ...E2E_TEST_MODULES]
            : BROWSER_TEST_MODULES;
        importsBrowser =
          options.assumeBrowser === true ||
          program.body.some((statement) => importsModule(statement, modules));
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
        const id = node.id as Identifier | null;
        if (id) {
          helpers.add(node);
          helperByFunction.set(node, node);
          helperNames.add(id.name);
        }
      },

      VariableDeclarator(node) {
        const id = node.id as Identifier;
        const init = node.init as Node | null;
        if (id.type === "Identifier" && init && isFunction(init)) {
          helpers.add(node);
          helperByFunction.set(init, node);
          helperNames.add(id.name);
        }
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
        if (signals.has(identifier.name) && !isDeclared(identifier)) markSignal(node);
        candidateReferences.push(identifier);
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

        // Which helpers each owner references.
        const references = new Map<Node, Set<Node>>();
        for (const identifier of candidateReferences) {
          if (!helperNames.has(identifier.name)) continue;
          const helper = resolveHelper(identifier);
          if (!helper) continue;
          const owner = ownerOf(identifier);
          if (!owner || owner === helper) continue;
          let set = references.get(owner);
          if (!set) references.set(owner, (set = new Set()));
          set.add(helper);
        }

        const usesSignal = (owner: Node, seen = new Set<Node>()): boolean => {
          if (ownersWithSignal.has(owner)) return true;
          if (seen.has(owner)) return false;
          seen.add(owner);
          for (const helper of references.get(owner) ?? []) {
            if (usesSignal(helper, seen)) return true;
          }
          return false;
        };

        // Describe calls (or null for the file) whose tests a hook covers.
        const coveredScopes = new Set<Node | null>();
        for (const hook of hookSet) {
          if (usesSignal(hook)) coveredScopes.add(enclosingDescribe(hook));
        }

        const hasReason = (statement: Node) =>
          sourceCode.getCommentsBefore(statement).some((comment) => reasonComments.has(comment));

        if (hasFileLevelReason(program, sourceCode, reasonComments)) return;

        for (const test of tests) {
          if (usesSignal(test) || coveredScopes.has(null)) continue;
          if (hasReason(statementOf(test))) continue;
          let excused = false;
          for (let current = test.parent; current; current = current.parent) {
            if (current.type === "CallExpression" && isDescribeCall(current)) {
              if (coveredScopes.has(current) || hasReason(statementOf(current))) {
                excused = true;
                break;
              }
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
        const helper = helperByFunction.get(current);
        if (helper) return helper;
      }
      return undefined;
    }

    /** Whether a binding in the file declares this identifier's name. */
    function isDeclared(identifier: Identifier): boolean {
      for (let scope: Scope | null = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name);
        if (variable && variable.defs.length > 0) return true;
      }
      return false;
    }

    function resolveHelper(identifier: Identifier): Node | undefined {
      for (let scope: Scope | null = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name);
        if (!variable) continue;
        for (const definition of variable.defs) {
          if (helpers.has(definition.node)) return definition.node;
        }
        return undefined;
      }
      return undefined;
    }
  }
};

const plugin = {
  meta: { name: "native-dom" },
  rules: { "require-browser-reason": requireBrowserReason }
};

export default plugin;

function importsModule(statement: Node, modules: readonly string[]): boolean {
  if (statement.type !== "ImportDeclaration" || statement.importKind === "type") return false;
  const source = (statement.source as Node).value;
  if (typeof source !== "string") return false;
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
    first && isTestOrDescribeStatement(first) ? sourceCode.getCommentsBefore(first) : [];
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

/** The statement whose leading comments describe this call. */
function statementOf(node: Node): Node {
  let current = node;
  while (current.parent && !isStatementList(current.parent)) current = current.parent;
  return current;
}

function isStatementList(node: Node): boolean {
  return node.type === "Program" || node.type === "BlockStatement" || node.type === "SwitchCase";
}

function isTypePosition(node: Node): boolean {
  const parent = node.parent;
  return (
    parent !== null &&
    parent !== undefined &&
    parent.type.startsWith("TS") &&
    parent.type !== "TSAsExpression" &&
    parent.type !== "TSNonNullExpression" &&
    parent.type !== "TSSatisfiesExpression" &&
    parent.type !== "TSTypeAssertion"
  );
}

function isFunction(node: Node): boolean {
  return (
    node.type === "ArrowFunctionExpression" ||
    node.type === "FunctionExpression" ||
    node.type === "FunctionDeclaration"
  );
}

/**
 * Whether a call's arguments include a test body: a function after the
 * title, as in `test(name, fn)`, `test(name, fn, timeout)`, or
 * `test(name, options, fn)`, or, with a string title and no function, a
 * function reference or a call that returns the body as the last
 * argument: `test(name, body)` or `test(name, makeBody({ ... }))`.
 */
function hasTestBody(call: Node): boolean {
  const args = call.arguments as Node[];
  if (args.slice(1).some(isFunction)) return true;
  const title = args[0];
  const last = args[args.length - 1];
  return (
    args.length >= 2 &&
    (last?.type === "Identifier" || last?.type === "CallExpression") &&
    (title?.type === "TemplateLiteral" ||
      (title?.type === "Literal" && typeof title.value === "string"))
  );
}

const HOOK_NAMES = new Set(["beforeEach", "afterEach", "beforeAll", "afterAll"]);

/** `beforeEach(...)` and the other hooks, `test.beforeEach(...)`, and `test.use(...)`. */
function isHookCall(call: Node): boolean {
  const chain = memberChain(call.callee as Node);
  if (!chain) return false;
  if (chain.members.length === 0) return HOOK_NAMES.has(chain.root);
  return (
    TEST_NAMES.has(chain.root) &&
    chain.members.length === 1 &&
    (HOOK_NAMES.has(chain.members[0]!) || chain.members[0] === "use")
  );
}

function enclosingDescribe(node: Node): Node | null {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "CallExpression" && isDescribeCall(current)) return current;
  }
  return null;
}

/**
 * Splits a callee such as `test.skip` into its root identifier and member
 * names. Returns undefined for computed members or other shapes.
 */
function memberChain(node: Node): { root: string; members: string[] } | undefined {
  const members: string[] = [];
  let current = node;
  while (current.type === "MemberExpression") {
    const property = current.property as Node;
    if (current.computed === true || property.type !== "Identifier") return undefined;
    members.unshift(property.name as string);
    current = current.object as Node;
  }
  if (current.type !== "Identifier") return undefined;
  return { root: current.name as string, members };
}

/**
 * `test(...)`, `it(...)`, `test.only(...)` and other modifier forms, and
 * `test.each(table)(...)` / `test.each\`table\`(...)`, with a test body
 * (see `hasTestBody`).
 */
function isTestCall(call: Node): boolean {
  if (!hasTestBody(call)) return false;
  let callee = call.callee as Node;
  let factory = false;
  if (callee.type === "CallExpression") {
    callee = callee.callee as Node;
    factory = true;
  } else if (callee.type === "TaggedTemplateExpression") {
    callee = callee.tag as Node;
    factory = true;
  }
  const chain = memberChain(callee);
  if (!chain || !TEST_NAMES.has(chain.root)) return false;
  const members = [...chain.members];
  if (factory) {
    const last = members.pop();
    if (last === undefined || !TEST_FACTORIES.has(last)) return false;
  }
  return members.every((member) => TEST_MODIFIERS.has(member));
}

/** `describe(...)`, `test.describe(...)` and their modifier and `.each` forms. */
function isDescribeCall(call: Node): boolean {
  let callee = call.callee as Node;
  let factory = false;
  if (callee.type === "CallExpression") {
    callee = callee.callee as Node;
    factory = true;
  } else if (callee.type === "TaggedTemplateExpression") {
    callee = callee.tag as Node;
    factory = true;
  }
  const chain = memberChain(callee);
  if (!chain) return false;
  const members = [...chain.members];
  if (chain.root === "describe") {
    // `describe` itself is the root.
  } else if (TEST_NAMES.has(chain.root) && members[0] === "describe") {
    members.shift();
  } else {
    return false;
  }
  if (factory) {
    const last = members.pop();
    if (last === undefined || !TEST_FACTORIES.has(last)) return false;
  }
  return members.every((member) => DESCRIBE_MODIFIERS.has(member));
}
