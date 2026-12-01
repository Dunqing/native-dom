// `@native-dom/runtime/register`: installs a native-dom window's globals on Node's global
// object, for runners without a test environment of their own.
export {
  createWindowGlobals,
  register,
  unregister,
  type RegisterOptions
} from "./register-globals.js";
