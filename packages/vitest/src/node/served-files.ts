import { existsSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

/**
 * What Vite's dev server serves, as nativeDomBrowser() reads it from the resolved config. Plain
 * data: environment options reach the workers serialized.
 */
export interface ServedFiles {
  root: string;
  /** Vite's resolved `publicDir`, or "" when there is none. */
  publicDir: string;
  /** `server.fs.allow`: the directories Vite serves files from, besides publicDir. */
  allow: string[];
}

function isServedFiles(value: unknown): value is ServedFiles {
  const files = value as Partial<ServedFiles> | null;
  return (
    typeof files?.root === "string" &&
    typeof files.publicDir === "string" &&
    Array.isArray(files.allow) &&
    files.allow.every((dir) => typeof dir === "string")
  );
}

function inside(dir: string, file: string): boolean {
  const path = relative(dir, file);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

// Query parameters after which Vite still sends the file's CSS: its timestamp and `?direct`.
// Others (`?inline`, `?raw`, `?url`, `?import`) make it send a JavaScript module.
const plainQuery = new Set(["t", "direct"]);

/**
 * The file Vite's dev server sends for a URL path on its origin, as the tester page in Chromium
 * mode loads it: `/@fs/<absolute path>`, a file in publicDir (Vite's public middleware runs
 * first), or a file under the root. Files outside `server.fs.allow` are refused, as Vite refuses
 * them. Null when Vite would serve no file, or would serve something other than the file:
 * a query other than `?t=` or `?direct`, or a CSS module (`.module.css`), whose class names it
 * rewrites. The runtime reads only `.css` files.
 */
export function servedFileResolver(value: unknown): ((url: string) => string | null) | null {
  if (!isServedFiles(value)) return null;
  const { root, publicDir, allow } = value;
  const allowed = (file: string) => allow.some((dir) => inside(dir, file));
  return (url) => {
    let path: string;
    try {
      const parsed = new URL(url);
      if ([...parsed.searchParams.keys()].some((key) => !plainQuery.has(key))) return null;
      path = decodeURIComponent(parsed.pathname);
    } catch {
      return null;
    }
    if (path.includes("\0") || /\.module\.css$/i.test(path)) return null;
    if (path.startsWith("/@fs/")) {
      // `/@fs/C:/dir/file` on Windows, `/@fs//dir/file` nowhere: Vite keeps the path's slashes.
      const file = resolve(/^\/@fs\/[A-Za-z]:\//.test(path) ? path.slice(5) : path.slice(4));
      return allowed(file) ? file : null;
    }
    if (publicDir) {
      const file = join(publicDir, path);
      if (inside(publicDir, file) && existsSync(file)) return file;
    }
    const file = join(root, path);
    return inside(root, file) && allowed(file) ? file : null;
  };
}
