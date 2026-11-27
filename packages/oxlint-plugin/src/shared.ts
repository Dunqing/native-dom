// Shared AST types and test-structure helpers for the plugin's rules.

// Minimal ESLint-shaped AST and rule types. Oxlint does not export its
// plugin types from a public entry point, so the rules describe only what
// they read.

export interface Node {
  type: string;
  parent?: Node | null;
  range: [number, number];
  [key: string]: unknown;
}

export interface Comment {
  type: "Line" | "Block" | "Shebang";
  value: string;
  range: [number, number];
  loc: { start: { line: number; column: number }; end: { line: number; column: number } };
}

export interface Identifier extends Node {
  type: "Identifier";
  name: string;
}

export interface Definition {
  type: string;
  node: Node;
  parent: Node | null;
}

export interface Scope {
  upper: Scope | null;
  set: Map<string, { defs: Definition[] }>;
}

export interface SourceCode {
  ast: Node & { body: Node[] };
  getAllComments(): Comment[];
  getText(node?: Node): string;
  getCommentsBefore(node: Node): Comment[];
  getScope(node: Node): Scope;
}

export interface ReportDescriptor {
  messageId: string;
  node?: Node;
  loc?: Comment["loc"];
  data?: Record<string, string | number>;
}

export type Visitors = Record<string, (node: Node) => void>;

export interface RuleContext {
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
  create(context: RuleContext): Visitors;
}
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

/** The statement whose leading comments describe this call. */
export function statementOf(node: Node): Node {
  let current = node;
  while (current.parent && !isStatementList(current.parent)) current = current.parent;
  return current;
}

export function isStatementList(node: Node): boolean {
  return node.type === "Program" || node.type === "BlockStatement" || node.type === "SwitchCase";
}

export function isTypePosition(node: Node): boolean {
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

export function isFunction(node: Node): boolean {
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
export function hasTestBody(call: Node): boolean {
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
export function isHookCall(call: Node): boolean {
  const chain = memberChain(call.callee as Node);
  if (!chain) return false;
  if (chain.members.length === 0) return HOOK_NAMES.has(chain.root);
  return (
    TEST_NAMES.has(chain.root) &&
    chain.members.length === 1 &&
    (HOOK_NAMES.has(chain.members[0]!) || chain.members[0] === "use")
  );
}

export function enclosingDescribe(node: Node): Node | null {
  for (let current = node.parent; current; current = current.parent) {
    if (current.type === "CallExpression" && isDescribeCall(current)) return current;
  }
  return null;
}

/**
 * Splits a callee such as `test.skip` into its root identifier and member
 * names. Returns undefined for computed members or other shapes.
 */
export function memberChain(node: Node): { root: string; members: string[] } | undefined {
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
export function isTestCall(call: Node): boolean {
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
export function isDescribeCall(call: Node): boolean {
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

/**
 * The definitions of the nearest binding of this identifier's name, or
 * undefined for a global or an undeclared name.
 */
export function definitionsOf(
  sourceCode: SourceCode,
  identifier: Identifier
): Definition[] | undefined {
  for (let scope: Scope | null = sourceCode.getScope(identifier); scope; scope = scope.upper) {
    const variable = scope.set.get(identifier.name);
    if (variable && variable.defs.length > 0) return variable.defs;
  }
  return undefined;
}

/** Skips TypeScript wrappers such as `x as T`, `x!`, and `<T>x`, and parentheses. */
export function unwrap(node: Node): Node {
  let current = node;
  while (
    current.type === "TSAsExpression" ||
    current.type === "TSNonNullExpression" ||
    current.type === "TSSatisfiesExpression" ||
    current.type === "TSTypeAssertion" ||
    current.type === "ParenthesizedExpression"
  ) {
    current = current.expression as Node;
  }
  return current;
}

/** The nearest ancestor that is not a TypeScript wrapper or parentheses. */
export function parentOf(node: Node): Node | null | undefined {
  let current = node.parent;
  while (current && unwrap(current) !== current) current = current.parent;
  return current;
}
