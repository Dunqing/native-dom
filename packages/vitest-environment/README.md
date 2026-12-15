# vitest-environment-native-dom

The package Vitest loads for `environment: "native-dom"`. Vitest resolves a custom environment name by loading a package named `vitest-environment-${name}`. This one re-exports the environment of [`@native-dom/vitest`](https://www.npmjs.com/package/@native-dom/vitest), which has the documentation.

Moving a suite from jsdom, happy-dom or browser mode? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md). For coding agents, see the [agent guide](https://github.com/Dunqing/native-dom/blob/main/docs/agents.md).

## Usage

```ts
// vitest.config.ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "native-dom"
  }
});
```

Install it with `@native-dom/vitest`, whose environment it re-exports:

```sh
pnpm add -D vitest-environment-native-dom @native-dom/vitest
```

Its only export is the environment. For the reset used with `isolate: false`, use `@native-dom/vitest/reset`.

## Development

See [Contributing](https://github.com/Dunqing/native-dom/blob/main/CONTRIBUTING.md).
