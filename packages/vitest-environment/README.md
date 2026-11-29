# vitest-environment-native-dom

Vitest environment package for `native-dom`.

Vitest resolves custom environment names by loading a package named `vitest-environment-${name}`. This package is the adapter that lets projects configure `environment: "native-dom"` while the implementation lives in `@native-dom/vitest`.

Moving a suite from jsdom, happy-dom or browser mode? See the [migration guide](https://github.com/Dunqing/native-dom/blob/main/docs/migration.md).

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

Install this package with the runtime:

```sh
pnpm add -D vitest-environment-native-dom @native-dom/runtime
```

## Development

```sh
pnpm --filter vitest-environment-native-dom build
pnpm --filter vitest-environment-native-dom typecheck
pnpm --filter vitest-environment-native-dom test
```
