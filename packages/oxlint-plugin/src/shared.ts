// Shared AST types and test-structure helpers for the plugin's rules.

// Minimal ESLint-shaped AST and rule types. Oxlint's plugin types are in
// `@oxlint/plugins`, which this package does not depend on, so the rules
// describe only what they read.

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
  text: string;
  getAllComments(): Comment[];
  getText(node?: Node): string;
  getCommentsBefore(node: Node): Comment[];
  /**
   * The scope that contains `node`. Oxlint analyzes the scopes of the
   * whole file on the first call, which takes about a fifth of the
   * plugin's lint time, so the rules call it only at `Program:exit` and
   * only for nodes that can still change a report.
   */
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
// `fail` is Playwright's, `fails` Vitest's.
const TEST_MODIFIERS = new Set([
  "only",
  "skip",
  "fixme",
  "fail",
  "fails",
  "concurrent",
  "sequential"
]);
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

/** TypeScript expressions that wrap a value: `x as T`, `x!`, `x satisfies T`, `<T>x`. */
const TS_VALUE_WRAPPERS = new Set([
  "TSAsExpression",
  "TSNonNullExpression",
  "TSSatisfiesExpression",
  "TSTypeAssertion"
]);

export function isTypePosition(node: Node): boolean {
  const parent = node.parent;
  return (
    parent !== null &&
    parent !== undefined &&
    parent.type.startsWith("TS") &&
    !TS_VALUE_WRAPPERS.has(parent.type)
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
  for (let index = 1; index < args.length; index++) if (isFunction(args[index]!)) return true;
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
  const chain = factoryChain(call);
  return (
    chain !== undefined &&
    TEST_NAMES.has(chain.root) &&
    chain.members.every((member) => TEST_MODIFIERS.has(member)) &&
    hasTestBody(call)
  );
}

/** `describe(...)`, `test.describe(...)` and their modifier and `.each` forms. */
export function isDescribeCall(call: Node): boolean {
  const chain = factoryChain(call);
  if (!chain) return false;
  const { members } = chain;
  if (chain.root === "describe") {
    // `describe` itself is the root.
  } else if (TEST_NAMES.has(chain.root) && members[0] === "describe") {
    members.shift();
  } else {
    return false;
  }
  return members.every((member) => DESCRIBE_MODIFIERS.has(member));
}

/**
 * The member chain of a call's callee, with a `.each`-style factory
 * (`test.each(table)(...)`, `test.each\`table\`(...)`) unwrapped and its
 * name dropped. Undefined for other shapes or an unknown factory.
 */
function factoryChain(call: Node): { root: string; members: string[] } | undefined {
  const callee = call.callee as Node;
  const factory =
    callee.type === "CallExpression"
      ? (callee.callee as Node)
      : callee.type === "TaggedTemplateExpression"
        ? (callee.tag as Node)
        : undefined;
  const chain = memberChain(factory ?? callee);
  if (chain && factory && !TEST_FACTORIES.has(chain.members.pop() ?? "")) return undefined;
  return chain;
}

/**
 * The nearest call that contains `node`, other than as its callee, for
 * which `isOwner` holds, or the nearer helper declaration `graph` maps an
 * enclosing function to.
 */
export function nearestOwner(
  node: Node,
  isOwner: (call: Node) => boolean,
  graph?: HelperGraph
): Node | undefined {
  let child = node;
  for (let current = node.parent; current; child = current, current = current.parent) {
    if (child !== current.callee && isOwner(current)) return current;
    const helper = graph?.byFunction.get(current);
    if (helper) return helper;
  }
  return undefined;
}

/** The name of a non-computed member's identifier property, as `b` in `a.b`. */
export function staticPropertyName(member: Node): string | undefined {
  const property = member.property as Node;
  return member.computed !== true && property.type === "Identifier"
    ? (property.name as string)
    : undefined;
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

/**
 * Skips TypeScript wrappers such as `x as T`, `x!`, and `<T>x`, parentheses,
 * and the optional-chain wrapper, so that `el?.querySelector(".a")` is the
 * call inside it.
 */
export function unwrap(node: Node): Node {
  let current = node;
  while (
    TS_VALUE_WRAPPERS.has(current.type) ||
    current.type === "ParenthesizedExpression" ||
    current.type === "ChainExpression"
  ) {
    current = current.expression as Node;
  }
  return current;
}

/**
 * The comments directly above `node`: those between it and the previous
 * token that start their own line. A trailing comment on the previous
 * statement's line, as in `const a = 1; // real-delay: ...`, belongs to
 * that statement.
 */
export function commentsAbove(sourceCode: SourceCode, node: Node): Comment[] {
  const text = sourceCode.text;
  return sourceCode.getCommentsBefore(node).filter((comment) => {
    for (let index = comment.range[0] - 1; index >= 0; index--) {
      const char = text[index];
      if (char === "\n" || char === "\r") return true;
      if (char !== " " && char !== "\t") return false;
    }
    return true;
  });
}

/**
 * Whether an identifier can refer to a binding at run time: not a member
 * name (`a.name`), an object key (`{ name: 1 }`), a type, or the name a
 * `const` declares.
 */
export function isValueReference(node: Node): boolean {
  const parent = node.parent as Node;
  if (parent.type === "MemberExpression")
    return parent.property !== node || parent.computed === true;
  if (parent.type === "Property" && parent.key === node) {
    return parent.computed === true || parent.shorthand === true;
  }
  if (parent.type === "VariableDeclarator" && parent.id === node) return false;
  return !isTypePosition(node);
}

/**
 * Named functions declared in the file (`function f() {}`,
 * `const f = () => {}`) and which of them each test, hook, or helper
 * calls, for rules that follow a test into its helpers.
 *
 * The rule passes declarations to `declare` and identifiers to
 * `reference` while visiting, and asks `references` or `reaches` at
 * `Program:exit`, once every helper is known: a helper may be declared
 * after the test that calls it. Names are matched and references resolved
 * only then, and only when the rule asks, since resolving runs the file's
 * scope analysis.
 */
export class HelperGraph {
  /** Helpers as their declaration nodes, which scope analysis resolves references to. */
  readonly helpers = new Set<Node>();
  /** Each helper's function node, mapped to its declaration. */
  readonly byFunction = new Map<Node, Node>();
  private readonly names = new Set<string>();
  private readonly identifiers: Identifier[] = [];
  private map: Map<Node, Set<Node>> | undefined;
  private readonly sourceCode: SourceCode;
  private readonly ownerOf: (node: Node) => Node | undefined;

  /**
   * @param ownerOf The nearest test, hook, or helper declaration that
   *   contains a node, as the rule defines them.
   */
  constructor(sourceCode: SourceCode, ownerOf: (node: Node) => Node | undefined) {
    this.sourceCode = sourceCode;
    this.ownerOf = ownerOf;
  }

  /** Records a `FunctionDeclaration` or `VariableDeclarator` that declares a named function. */
  declare(node: Node): void {
    if (node.type === "FunctionDeclaration") {
      const id = node.id as Identifier | null;
      if (!id) return;
      this.add(node, node, id.name);
    } else {
      const id = node.id as Node;
      const init = node.init as Node | null;
      if (id.type === "Identifier" && init && isFunction(init))
        this.add(node, init, id.name as string);
    }
  }

  /** Records an identifier that may call a helper (see `isValueReference`). */
  reference(identifier: Identifier): void {
    this.identifiers.push(identifier);
  }

  /** The helper declaration an identifier resolves to, or undefined. */
  resolve(identifier: Identifier): Node | undefined {
    return definitionsOf(this.sourceCode, identifier)?.find((definition) =>
      this.helpers.has(definition.node)
    )?.node;
  }

  /** Which helpers each owner references, built on the first call. */
  references(): Map<Node, Set<Node>> {
    if (this.map) return this.map;
    const map = new Map<Node, Set<Node>>();
    for (const identifier of this.identifiers) {
      if (!this.names.has(identifier.name)) continue;
      const helper = this.resolve(identifier);
      if (!helper) continue;
      const owner = this.ownerOf(identifier);
      if (!owner || owner === helper) continue;
      let set = map.get(owner);
      if (!set) map.set(owner, (set = new Set()));
      set.add(helper);
    }
    return (this.map = map);
  }

  /**
   * Whether `owner` references, directly or through other helpers, a
   * helper for which `test` holds.
   */
  reaches(owner: Node, test: (helper: Node) => boolean, seen = new Set<Node>()): boolean {
    if (seen.has(owner)) return false;
    seen.add(owner);
    for (const helper of this.references().get(owner) ?? []) {
      if (test(helper) || this.reaches(helper, test, seen)) return true;
    }
    return false;
  }

  private add(declaration: Node, fn: Node, name: string): void {
    this.helpers.add(declaration);
    this.byFunction.set(fn, declaration);
    this.names.add(name);
  }
}
