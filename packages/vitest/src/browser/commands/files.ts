// Vitest's built-in file commands (`commands.readFile`, `writeFile` and `removeFile` from
// `vitest/browser`), which @vitest/browser runs in Vitest's main process next to the provider.
// They run there here too, served with the project's own commands (main.ts), with the same
// semantics: a path relative to the project's root, Vite's `server.fs` access check, writes
// refused when the API server is exposed (`api.allowWrite`), UTF-8 by default. Vitest's own
// (`builtinCommands` in @vitest/browser) aren't public.
import { existsSync } from "node:fs";
import { mkdir, readFile as read, rm, writeFile as write } from "node:fs/promises";
import { dirname, resolve } from "node:path";

// The parts of Vitest's TestProject the commands read.
interface Project {
  config: { root: string; api: { allowWrite?: boolean } };
  vite: { config: object };
  vitest: { config: { api: { allowWrite?: boolean } }; vite: { config: object } };
}

interface Context {
  project: Project;
}

type Options = BufferEncoding | { encoding?: BufferEncoding | null; flag?: string } | undefined;

// The messages are Vitest's (assertBrowserFileAccess and assertBrowserApiWrite in @vitest/browser).
async function assertFileAccess(project: Project, path: string): Promise<void> {
  const { isFileLoadingAllowed } = await import("vitest/node");
  const normalized = path.replaceAll("\\", "/");
  if (
    !isFileLoadingAllowed(project.vite.config as never, normalized) &&
    !isFileLoadingAllowed(project.vitest.vite.config as never, normalized)
  ) {
    throw new Error(
      `Access denied to "${path}". See Vite config documentation for "server.fs": ` +
        "https://vitejs.dev/config/server-options.html#server-fs-strict."
    );
  }
}

function assertWrite(project: Project, path: string): void {
  if (!project.config.api.allowWrite || !project.vitest.config.api.allowWrite) {
    throw new Error(
      `Cannot modify file "${path}". File writing is disabled because the server is exposed ` +
        "to the internet, see https://vitest.dev/config/browser/api."
    );
  }
}

export const fileCommands = {
  async readFile({ project }: Context, path: string, options: Options = {}) {
    const file = resolve(project.config.root, path);
    await assertFileAccess(project, file);
    // Never a Buffer.
    if (typeof options === "object" && !options.encoding)
      options = { ...options, encoding: "utf-8" };
    return read(file, options);
  },
  async writeFile({ project }: Context, path: string, data: string, options?: Options) {
    assertWrite(project, path);
    const file = resolve(project.config.root, path);
    await assertFileAccess(project, file);
    if (!existsSync(dirname(file))) await mkdir(dirname(file), { recursive: true });
    await write(file, data, options);
  },
  async removeFile({ project }: Context, path: string) {
    assertWrite(project, path);
    const file = resolve(project.config.root, path);
    await assertFileAccess(project, file);
    await rm(file);
  }
};
