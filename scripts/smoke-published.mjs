import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const jsPackages = [
  "@native-dom/runtime",
  "@native-dom/register",
  "@native-dom/vitest",
  "vitest-environment-native-dom",
  "@native-dom/jest-environment"
];

const thirdPartyPackages = ["@testing-library/dom@10.4.1", "jest@30.4.2"];

// Vitest 4 and 5; see packages/bench/src/vitest-environment-consumer-smoke.ts.
// Starts at 4.1 rather than 4.0 because releases published before the
// vitest/environments fallback import vitest/runtime, which 4.0 lacks.
const vitestMatrix = ["4.1.0", "5.1.2"];

const options = parseArgs(process.argv.slice(2));
const version = options.version ?? process.env.NATIVE_DOM_PUBLISHED_VERSION ?? "latest";
const nativeCoreVersion =
  options.nativeCoreVersion ?? process.env.NATIVE_DOM_NATIVE_CORE_VERSION ?? "latest";
const keepFixture =
  options.keep || /^(1|true|yes)$/i.test(process.env.NATIVE_DOM_KEEP_PUBLISHED_SMOKE ?? "");
const fixtureRoot = mkdtempSync(join(tmpdir(), "native-dom-published-smoke-"));

console.log(`published package smoke: JS packages ${version}`);
console.log(`published package smoke: native core ${nativeCoreVersion}`);
console.log(`fixture: ${fixtureRoot}`);

try {
  writeFixture(fixtureRoot);

  run(
    "npm",
    [
      "install",
      "--no-audit",
      "--no-fund",
      "--package-lock=false",
      packageSpec("@native-dom/native-core", nativeCoreVersion),
      ...jsPackages.map((name) => packageSpec(name, version)),
      ...thirdPartyPackages,
      `vitest@${vitestMatrix[0]}`
    ],
    fixtureRoot,
    { retries: 6, retryDelayMs: 10_000 }
  );

  run("npm", ["run", "smoke:node"], fixtureRoot);
  run("npm", ["run", "smoke:jest"], fixtureRoot);
  for (const vitest of vitestMatrix) {
    run(
      "npm",
      [
        "install",
        "--no-audit",
        "--no-fund",
        "--package-lock=false",
        // Releases published before the range covered Vitest 5 declare <5.
        "--legacy-peer-deps",
        `vitest@${vitest}`,
        // Without peer installs, Vitest 5's vite peer has to be named.
        "vite@8.0.12"
      ],
      fixtureRoot,
      { retries: 6, retryDelayMs: 10_000 }
    );
    run("npm", ["run", "smoke:vitest:name"], fixtureRoot);
    run("npm", ["run", "smoke:vitest:bridge"], fixtureRoot);
    console.log(`published package smoke passed on vitest ${vitest}`);
  }

  console.log("published package smoke passed");
} finally {
  if (keepFixture) {
    console.log(`published package smoke fixture kept at ${fixtureRoot}`);
  } else {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
}

function parseArgs(args) {
  const parsed = { keep: false, nativeCoreVersion: undefined, version: undefined };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--") {
      continue;
    } else if (arg === "--keep") {
      parsed.keep = true;
    } else if (arg === "--version") {
      const value = args[++index];
      if (!value) {
        throw new Error("--version requires a value");
      }
      parsed.version = value;
    } else if (arg.startsWith("--version=")) {
      parsed.version = arg.slice("--version=".length);
    } else if (arg === "--native-core-version") {
      const value = args[++index];
      if (!value) {
        throw new Error("--native-core-version requires a value");
      }
      parsed.nativeCoreVersion = value;
    } else if (arg.startsWith("--native-core-version=")) {
      parsed.nativeCoreVersion = arg.slice("--native-core-version=".length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (parsed.version === "") {
    throw new Error("--version cannot be empty");
  }
  if (parsed.nativeCoreVersion === "") {
    throw new Error("--native-core-version cannot be empty");
  }

  return parsed;
}

function packageSpec(name, version) {
  return `${name}@${version}`;
}

function writeFixture(root) {
  writeJson(join(root, "package.json"), {
    private: true,
    type: "module",
    scripts: {
      "smoke:node": "node smoke-node.mjs",
      "smoke:vitest:name": "vitest run --config vitest.name.config.mjs",
      "smoke:vitest:bridge": "vitest run --config vitest.bridge.config.mjs",
      "smoke:jest": "jest --config jest.config.cjs --runInBand"
    }
  });

  writeFileSync(
    join(root, "smoke-node.mjs"),
    `import assert from "node:assert/strict";
import { Window, DOMParser } from "@native-dom/runtime";
import { register, unregister } from "@native-dom/register";
import vitestEnvironment, { environment as namedVitestEnvironment } from "@native-dom/vitest";
import packageNameEnvironment from "vitest-environment-native-dom";
import JestEnvironment from "@native-dom/jest-environment";

assert.equal(vitestEnvironment, namedVitestEnvironment);
assert.equal(vitestEnvironment.name, "native-dom");
assert.equal(packageNameEnvironment.name, "native-dom");
assert.equal(typeof JestEnvironment, "function");

const window = new Window("<main id='app'><button class='primary'>Save</button></main>", "https://example.test/path");
const button = window.document.querySelector("button.primary");
assert.equal(window.document.getElementById("app")?.textContent, "Save");
assert.equal(button?.closest("main")?.id, "app");

let clicked = 0;
button?.addEventListener("click", (event) => {
  clicked += 1;
  assert.equal(event.bubbles, true);
});
button?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
assert.equal(clicked, 1);

const parsed = new DOMParser().parseFromString("<section><h1>Title</h1></section>", "text/html");
assert.equal(parsed.querySelector("h1")?.textContent, "Title");

const hadDocument = "document" in globalThis;
const previousDocument = globalThis.document;
const installedWindow = register();
try {
  assert.equal(globalThis.window, installedWindow);
  assert.equal(globalThis.document, installedWindow.document);
  document.body.innerHTML = "<form><button type='submit'>Go</button></form>";
  assert.equal(document.querySelector("button") instanceof HTMLButtonElement, true);
} finally {
  unregister();
}
assert.equal("document" in globalThis, hadDocument);
if (hadDocument) {
  assert.equal(globalThis.document, previousDocument);
}
`
  );

  writeFileSync(
    join(root, "vitest.name.config.mjs"),
    `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "native-dom",
    include: ["vitest-name.test.js"]
  }
});
`
  );

  writeFileSync(
    join(root, "native-dom-environment.mjs"),
    `export { default } from "@native-dom/vitest";
`
  );

  writeFileSync(
    join(root, "vitest.bridge.config.mjs"),
    `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "./native-dom-environment.mjs",
    include: ["vitest-bridge.test.js"]
  }
});
`
  );

  writeFileSync(
    join(root, "vitest-name.test.js"),
    `import { getByRole } from "@testing-library/dom";
import { expect, it } from "vitest";

it("loads native-dom through Vitest's package-name environment", () => {
  document.body.innerHTML = "<main><button class='primary'>Save</button></main>";
  const button = getByRole(document.body, "button", { name: "Save" });

  let clicked = 0;
  button.addEventListener("click", () => {
    clicked += 1;
  });
  button.dispatchEvent(new MouseEvent("click", { bubbles: true }));

  expect(button).toBeInstanceOf(HTMLButtonElement);
  expect(clicked).toBe(1);
  expect(window.document).toBe(document);
});
`
  );

  writeFileSync(
    join(root, "vitest-bridge.test.js"),
    `import { expect, it } from "vitest";

it("loads native-dom through an explicit @native-dom/vitest bridge", () => {
  const host = document.createElement("section");
  host.innerHTML = "<p data-kind='message'>Hello</p>";
  document.body.appendChild(host);

  expect(document.querySelector("[data-kind='message']")?.textContent).toBe("Hello");
  expect(globalThis.HTMLElement).toBe(window.HTMLElement);
});
`
  );

  writeFileSync(
    join(root, "jest.config.cjs"),
    `module.exports = {
  testEnvironment: "@native-dom/jest-environment",
  testMatch: ["**/jest.test.cjs"]
};
`
  );

  writeFileSync(
    join(root, "jest.test.cjs"),
    `test("loads native-dom through Jest's environment", () => {
  document.body.innerHTML = "<main><button>Save</button></main>";
  const button = document.querySelector("button");

  expect(button).toBeInstanceOf(HTMLButtonElement);
  expect(button.textContent).toBe("Save");
  expect(window.document).toBe(document);
});
`
  );
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function run(command, args, cwd, options = {}) {
  const retries = options.retries ?? 0;
  const retryDelayMs = options.retryDelayMs ?? 0;
  let lastError;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const result = spawnSync(resolveCommand(command), args, {
      cwd,
      env: cleanEnv(),
      encoding: "utf8"
    });

    if (result.status === 0) {
      if (result.stdout.trim()) {
        console.log(result.stdout.trim());
      }
      if (result.stderr.trim()) {
        console.error(result.stderr.trim());
      }
      return;
    }

    lastError = commandError(command, args, cwd, result);
    if (attempt < retries) {
      console.error(`${lastError.message}\n\nRetrying (${attempt + 1}/${retries})...`);
      if (retryDelayMs > 0) {
        sleep(retryDelayMs);
      }
    }
  }

  throw lastError;
}

function commandError(command, args, cwd, result) {
  return new Error(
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

function resolveCommand(command) {
  return process.platform === "win32" ? `${command}.cmd` : command;
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function cleanEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.toLowerCase().startsWith("npm_config_")) {
      delete env[key];
    }
  }
  return env;
}
