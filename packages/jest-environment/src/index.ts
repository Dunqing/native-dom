import { TestEnvironment } from "jest-environment-node";
import { register, unregister } from "@native-dom/register";

export default class NativeDomEnvironment extends TestEnvironment {
  async setup(): Promise<void> {
    await super.setup();
    const window = register();
    this.global.window = window as never;
    this.global.document = window.document as never;
  }

  async teardown(): Promise<void> {
    unregister();
    Reflect.deleteProperty(this.global, "window");
    Reflect.deleteProperty(this.global, "document");
    await super.teardown();
  }
}
