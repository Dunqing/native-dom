import { TestEnvironment } from "jest-environment-node";
import { nativeDomGlobalNames, register, unregister } from "@native-dom/register";

type EnvironmentConfig = ConstructorParameters<typeof TestEnvironment>[0];
type EnvironmentContext = ConstructorParameters<typeof TestEnvironment>[1];

export default class NativeDomEnvironment extends TestEnvironment {
  readonly #installedGlobals = new Map<string, PropertyDescriptor | undefined>();
  readonly #layout: boolean;

  /** `testEnvironmentOptions: { nativeDom: { layout: true } }` turns native layout on. */
  constructor(config: EnvironmentConfig, context: EnvironmentContext) {
    super(config, context);
    const options = config.projectConfig.testEnvironmentOptions as {
      nativeDom?: { layout?: unknown };
    };
    this.#layout = options?.nativeDom?.layout === true;
  }

  async setup(): Promise<void> {
    await super.setup();
    register({ layout: this.#layout });

    for (const name of nativeDomGlobalNames) {
      this.#installGlobal(name, (globalThis as Record<string, unknown>)[name]);
    }
  }

  async teardown(): Promise<void> {
    this.#restoreGlobals();
    unregister();
    await super.teardown();
  }

  #installGlobal(name: string, value: unknown): void {
    if (!this.#installedGlobals.has(name)) {
      this.#installedGlobals.set(name, Object.getOwnPropertyDescriptor(this.global, name));
    }

    Object.defineProperty(this.global, name, {
      configurable: true,
      writable: true,
      value
    });
  }

  #restoreGlobals(): void {
    for (const [name, descriptor] of this.#installedGlobals) {
      if (descriptor) {
        Object.defineProperty(this.global, name, descriptor);
      } else {
        Reflect.deleteProperty(this.global, name);
      }
    }
    this.#installedGlobals.clear();
  }
}
