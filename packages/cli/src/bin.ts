#!/usr/bin/env node
import { parseArgs } from "node:util";
import { compare } from "./compare.js";

const HELP = `Usage: native-dom compare [options] [-- vitest options and filters]

Runs the project's Vitest suite under its current environment (jsdom,
happy-dom, or browser mode) and under native-dom, reruns the files that differ
with measurement passes, and prints the differing tests grouped by cause with
the migration guide's fix for each.

Options:
  --root <dir>         project directory (default: the current directory)
  --config <file>      Vitest config (default: vitest.config.* or vite.config.* in the root)
  --layout             run native-dom with layout on (jsdom and happy-dom suites)
  --no-passes          skip the layout, box and hit measurement passes
  --split [file]       write a Vitest config that keeps the differing files on the
                       current environment (default: vitest.native-dom.config.ts)
  --json <file>        write the comparison as JSON
  --out-dir <dir>      reports and logs (default: node_modules/.native-dom-compare)
  --environment <path> native-dom environment module (default: @native-dom/vitest)
  --setup <file>       a setup file for the native-dom runs only, such as in-process
                       versions of custom browser commands (repeatable)
  --all                list every differing test, not the first 10 per cause
  -h, --help           show this help
`;

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (!command || command === "-h" || command === "--help") {
    process.stdout.write(HELP);
    return command ? 0 : 1;
  }
  if (command !== "compare") {
    process.stderr.write(`native-dom: unknown command ${JSON.stringify(command)}\n\n${HELP}`);
    return 1;
  }
  const dash = rest.indexOf("--");
  const own = dash < 0 ? rest : rest.slice(0, dash);
  const vitestArgs = dash < 0 ? [] : rest.slice(dash + 1);
  const splitIndex = own.indexOf("--split");
  // A bare --split takes the default file name.
  if (
    splitIndex >= 0 &&
    (own[splitIndex + 1] === undefined || own[splitIndex + 1]!.startsWith("-"))
  ) {
    own.splice(splitIndex + 1, 0, "vitest.native-dom.config.ts");
  }
  const { values } = parseArgs({
    args: own,
    allowNegative: true,
    options: {
      root: { type: "string" },
      config: { type: "string" },
      layout: { type: "boolean", default: false },
      passes: { type: "boolean", default: true },
      split: { type: "string" },
      json: { type: "string" },
      "out-dir": { type: "string" },
      environment: { type: "string" },
      setup: { type: "string", multiple: true },
      all: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false }
    }
  });
  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }
  const result = await compare({
    root: values.root ?? process.cwd(),
    config: values.config,
    layout: values.layout!,
    passes: values.passes!,
    split: values.split,
    json: values.json,
    outDir: values["out-dir"],
    environment: values.environment,
    setup: values.setup,
    limit: values.all ? Infinity : 10,
    vitestArgs,
    log: (line) => process.stdout.write(line + "\n")
  });
  return result.differences.length ? 2 : 0;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: Error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
);
