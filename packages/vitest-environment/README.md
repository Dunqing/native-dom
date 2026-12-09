# vitest-environment-native-dom

The package Vitest loads for `environment: "native-dom"`. Vitest resolves a custom
environment name by loading a package named `vitest-environment-${name}`; this one
re-exports the environment of [`@native-dom/vitest`](https://www.npmjs.com/package/@native-dom/vitest),
which has the documentation.

Moving a suite from jsdom, happy-dom or browser mode? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md); coding agents, the [agent guide](https://github.com/Dunqing/native-dom/blob/main/docs/agents.md).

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

Install it with `@native-dom/vitest`, whose environment it re-exports. Until 0.0.11 is released, the current
version is on the `next` tag:

```sh
pnpm add -D vitest-environment-native-dom@next @native-dom/vitest@next
```

Its only export is the environment. For the reused-worker reset, use `@native-dom/vitest/reset`
(`vitest-environment-native-dom/reset` was removed in 0.0.11).

## Development

See [Contributing](https://github.com/Dunqing/native-dom/blob/main/docs/contributing.md).
