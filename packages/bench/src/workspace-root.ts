import { fileURLToPath } from "node:url";

/** The native-dom workspace root. */
export const projectRoot = fileURLToPath(new URL("../../..", import.meta.url));
