import { TestEnvironment } from "jest-environment-node";
import { nativeDomGlobalNames, register, unregister } from "@native-dom/register";

export default class NativeDomEnvironment extends TestEnvironment {
  readonly #installedGlobals = new Map<string, PropertyDescriptor | undefined>();

  async setup(): Promise<void> {
    await super.setup();
    register();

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
