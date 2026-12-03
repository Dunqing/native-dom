import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const tempRoot = join(projectRoot, "tmp");
const consumerViteVersion = "8.0.12";
const consumerVitestVersion = "5.1.2";
const consumerJestVersion = "30.4.2";
// Browser mode's optional peer of @native-dom/vitest, installed for the browser-mode test only.
const browserPeers = [`@vitest/browser-playwright@${consumerVitestVersion}`];
// Browser mode doesn't use Testing Library: the browser-mode test runs without it installed.
const absentPackages = ["@testing-library/user-event", "@testing-library/dom"];
mkdirSync(tempRoot, { recursive: true });

const fixtureRoot = mkdtempSync(join(tempRoot, "native-dom-consumer-smoke."));
// The browser-mode project: its own Vite workspace root, with its packages installed outside it
// (node_modules links to the fixture's), as pnpm's global virtual store installs them.
const browserRoot = join(fixtureRoot, "browser-app");
const packDirectory = join(fixtureRoot, "packs");
mkdirSync(packDirectory, { recursive: true });

try {
  run("pnpm", ["--filter", "@native-dom/native-core", "build:native:debug"], projectRoot);
  run("pnpm", ["--filter", "@native-dom/runtime", "build"], projectRoot);
  run("pnpm", ["--filter", "@native-dom/vitest", "build"], projectRoot);
  run("pnpm", ["--filter", "vitest-environment-native-dom", "build"], projectRoot);
  run("pnpm", ["--filter", "@native-dom/jest-environment", "build"], projectRoot);

  const nativeBindingPath = findNativeBindingPath();

  pack("@native-dom/native-core");
  pack("@native-dom/runtime");
  pack("@native-dom/vitest");
  pack("vitest-environment-native-dom");
  pack("@native-dom/jest-environment");

  writeFixture();

  const tarballs = readdirSync(packDirectory)
    .filter((file) => file.endsWith(".tgz"))
    .map((file) => join(packDirectory, file))
    .sort();

  if (tarballs.length !== 5) {
    throw new Error(`Expected 5 packed packages, found ${tarballs.length}: ${tarballs.join(", ")}`);
  }

  // First without browser mode's optional peers: the environment, ./config and the runtime's
  // entries must load without them.
  run(
    "npm",
    ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false", ...tarballs],
    fixtureRoot,
    consumerEnv()
  );

  installLocalNativeBinding(nativeBindingPath);
  // pnpm's NODE_PATH reaches the workspace's packages, the peers among them.
  run("node", ["without-browser-peers.mjs"], fixtureRoot, { ...consumerEnv(), NODE_PATH: "" });
  run("npm", ["test"], fixtureRoot, consumerEnv());

  run(
    "npm",
    [
      "install",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--package-lock=false",
      ...browserPeers
    ],
    fixtureRoot,
    consumerEnv()
  );
  installLocalNativeBinding(nativeBindingPath);
  run("node", ["without-testing-library.mjs"], fixtureRoot, { ...consumerEnv(), NODE_PATH: "" });
  // The packed binding is the default build, without layout.
  run("npm", ["run", "test:browser"], browserRoot, {
    ...consumerEnv(),
    NATIVE_DOM_VITEST_ALLOW_NO_LAYOUT: "1"
  });
  run("npm", ["run", "test:jest"], fixtureRoot, consumerEnv());

  console.log("native-dom consumer smoke passed");
} finally {
  if (!process.env.NATIVE_DOM_KEEP_CONSUMER_SMOKE) {
    rmSync(fixtureRoot, { recursive: true, force: true });
  } else {
    console.log(`consumer smoke fixture kept at ${fixtureRoot}`);
  }
}

function pack(packageName: string): void {
  run(
    "pnpm",
    ["--filter", packageName, "pack", "--pack-destination", packDirectory, "--json"],
    projectRoot
  );
}

function installLocalNativeBinding(nativeBindingPath: string): void {
  const packageDirectory = join(fixtureRoot, "node_modules", "@native-dom", "native-core");
  mkdirSync(packageDirectory, { recursive: true });
  copyFileSync(nativeBindingPath, join(packageDirectory, basename(nativeBindingPath)));
}

function writeFixture(): void {
  writeFileSync(
    join(fixtureRoot, "package.json"),
    `${JSON.stringify(
      {
        private: true,
        type: "module",
        scripts: {
          test: "vitest run",
          "test:jest": "jest --config jest.config.cjs --runInBand"
        },
        devDependencies: {
          jest: consumerJestVersion,
          vite: consumerViteVersion,
          vitest: consumerVitestVersion
        }
      },
      null,
      2
    )}\n`
  );

  writeFileSync(
    join(fixtureRoot, "vitest.config.mjs"),
    `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "native-dom",
    include: ["dom.test.ts"]
  }
});
`
  );

  writeFileSync(
    join(fixtureRoot, "dom.test.ts"),
    `import { expect, it } from "vitest";

it("loads native-dom through Vitest's environment package convention", () => {
  const host = document.createElement("main");
  host.innerHTML = '<button class="primary">Save</button>';
  document.body.appendChild(host);

  expect(window.document).toBe(document);
  expect(document.querySelector("button.primary")?.textContent).toBe("Save");
  expect(globalThis.HTMLElement).toBe(window.HTMLElement);
});

it("keeps the host fetch transport available after global setup", async () => {
  const response = await fetch("data:text/plain,hello");
  await expect(response.text()).resolves.toBe("hello");
});
`
  );

  writeFileSync(
    join(fixtureRoot, "without-browser-peers.mjs"),
    `import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
for (const peer of ${JSON.stringify(browserPeers.map((spec) => spec.slice(0, spec.lastIndexOf("@"))))}) {
  let found = true;
  try {
    require.resolve(peer + "/package.json");
  } catch {
    found = false;
  }
  if (found) throw new Error(peer + " is installed; this check needs it absent");
}
const environment = await import("@native-dom/vitest");
const config = await import("@native-dom/vitest/config");
const alias = await import("vitest-environment-native-dom");
const { register, unregister } = await import("@native-dom/runtime/register");
if (environment.default.name !== "native-dom" || alias.default !== environment.default) {
  throw new Error("unexpected environment exports: " + Object.keys(environment).join(", "));
}
if (typeof config.nativeDom !== "function") throw new Error("nativeDom() is missing");
// The plugin module loads too; nativeDomBrowser() asks for the peers when a config calls it.
const browser = await import("@native-dom/vitest/browser");
if (typeof browser.nativeDomBrowser !== "function") throw new Error("nativeDomBrowser() is missing");
register();
document.body.innerHTML = "<p>ok</p>";
if (document.querySelector("p").textContent !== "ok") throw new Error("register() failed");
unregister();
console.log("@native-dom/vitest loads without browser mode's peers");
`
  );

  writeFileSync(
    join(fixtureRoot, "without-testing-library.mjs"),
    `import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
for (const name of ${JSON.stringify(absentPackages)}) {
  let found = true;
  try {
    require.resolve(name + "/package.json");
  } catch {
    found = false;
  }
  if (found) throw new Error(name + " is installed; the browser-mode test needs it absent");
}
`
  );

  mkdirSync(browserRoot);
  writeFileSync(
    join(browserRoot, "package.json"),
    `${JSON.stringify(
      {
        private: true,
        type: "module",
        scripts: { "test:browser": "vitest run --config vitest.browser.config.mjs" }
      },
      null,
      2
    )}\n`
  );
  // Makes the project Vite's workspace root, which server.fs.allow starts from, instead of
  // native-dom's checkout above it.
  writeFileSync(join(browserRoot, "pnpm-workspace.yaml"), "packages: []\n");
  symlinkSync(join(fixtureRoot, "node_modules"), join(browserRoot, "node_modules"), "dir");
  writeFileSync(
    join(browserRoot, "vitest.browser.config.mjs"),
    `import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";
import { nativeDomBrowser } from "@native-dom/vitest/browser";

export default defineConfig({
  plugins: [nativeDomBrowser()],
  test: {
    include: ["browser.test.ts"],
    browser: { enabled: true, provider: playwright(), instances: [{ browser: "chromium" }] }
  }
});
`
  );

  writeFileSync(
    join(browserRoot, "browser.test.ts"),
    `import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";

it("runs a browser-mode test in Node through @native-dom/vitest/browser", async () => {
  document.body.innerHTML = '<label>Name <input></label><button>Save</button>';
  let clicks = 0;
  document.querySelector("button")!.addEventListener("click", () => clicks++);
  await userEvent.fill(page.getByRole("textbox", { name: "Name" }), "Ada");
  await page.getByRole("button", { name: "Save" }).click();
  expect(document.querySelector("input")!.value).toBe("Ada");
  expect(clicks).toBe(1);
  await expect.element(page.getByRole("button", { name: "Save" })).toBeInTheDocument();
});

it("copies, pastes and uploads without @testing-library/user-event", async () => {
  document.body.innerHTML = '<input id="a" value="hello"><input id="b"><input id="f" type="file">';
  const [a, b, f] = document.querySelectorAll("input");
  a.focus();
  a.setSelectionRange(1, 4);
  await userEvent.copy();
  b.focus();
  await userEvent.paste();
  expect(b.value).toBe("ell");
  await userEvent.upload(f, new File(["hi"], "a.txt", { type: "text/plain" }));
  expect(f.files![0].name).toBe("a.txt");
});
`
  );

  writeFileSync(
    join(fixtureRoot, "jest.config.cjs"),
    `module.exports = {
  testEnvironment: "@native-dom/jest-environment",
  testMatch: ["**/jest.test.cjs"]
};
`
  );

  writeFileSync(
    join(fixtureRoot, "jest.test.cjs"),
    `test("loads native-dom through Jest's environment package", () => {
  document.body.innerHTML = "<main><button>Save</button></main>";
  const button = document.querySelector("button");

  expect(button).toBeInstanceOf(HTMLButtonElement);
  expect(button.textContent).toBe("Save");
  expect(window.document).toBe(document);
});
`
  );
}

function findNativeBindingPath(): string {
  for (const candidate of nativeBindingCandidates()) {
    const path = join(projectRoot, "packages", "native-core", candidate);
    if (existsSync(path)) {
      return path;
    }
  }

  const available = readdirSync(join(projectRoot, "packages", "native-core"))
    .filter((file) => file.startsWith("native_dom_native_core.") && file.endsWith(".node"))
    .sort();

  throw new Error(
    `Could not find a native binding for ${process.platform}/${process.arch}. Available bindings: ${available.join(", ")}`
  );
}

function nativeBindingCandidates(): string[] {
  switch (process.platform) {
    case "darwin":
      return [
        `native_dom_native_core.darwin-${process.arch}.node`,
        "native_dom_native_core.darwin-universal.node"
      ];
    case "linux":
      return [`native_dom_native_core.linux-${process.arch}-${isMusl() ? "musl" : "gnu"}.node`];
    case "win32":
      return [`native_dom_native_core.win32-${process.arch}-msvc.node`];
    default:
      return [];
  }
}

function isMusl(): boolean {
  if (process.platform !== "linux") {
    return false;
  }

  try {
    return readFileSync("/usr/bin/ldd", "utf8").includes("musl");
  } catch {}

  const report = process.report?.getReport() as
    | { header?: Record<string, unknown>; sharedObjects?: string[] }
    | undefined;
  if (report?.header && "glibcVersionRuntime" in report.header) {
    return false;
  }
  if (
    report?.sharedObjects?.some((file) => file.includes("libc.musl-") || file.includes("ld-musl-"))
  ) {
    return true;
  }

  try {
    return execFileSync("ldd", ["--version"], { encoding: "utf8" }).includes("musl");
  } catch {
    return false;
  }
}

function run(
  command: string,
  args: readonly string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env
): void {
  const result = spawnSync(resolveCommand(command), [...args], {
    cwd,
    env,
    encoding: "utf8"
  });

  if (result.status !== 0) {
    throw new Error(
      [
        `Command failed: ${command} ${args.join(" ")}`,
        `cwd: ${cwd}`,
        result.stdout.trim(),
        result.stderr.trim()
      ]
        .filter(Boolean)
        .join("\n\n")
    );
  }
}

function resolveCommand(command: string): string {
  return process.platform === "win32" ? `${command}.cmd` : command;
}

function consumerEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.toLowerCase().startsWith("npm_config_")) {
      delete env[key];
    }
  }
  return env;
}
