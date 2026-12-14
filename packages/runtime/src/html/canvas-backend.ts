import { createRequire } from "node:module";

type Skia = typeof import("@napi-rs/canvas");
type Backend = Pick<Skia, "ImageData" | "Path2D"> & {
  createCanvas(width: number, height: number): import("@napi-rs/canvas").Canvas;
};

// The pinned addon's loader returns the same constructors used in its public
// entry. The latter also installs Blob wrappers and scans system fonts. Shapes
// and pixel reads need neither. Never patch the shared prototypes or process.env.
function drawingBackend(require: NodeJS.Require): Backend | undefined {
  if (require.cache[require.resolve("@napi-rs/canvas")]?.loaded) return undefined;
  try {
    if (require("@napi-rs/canvas/package.json").version !== "1.2.1") return undefined;
    const { CanvasElement, ImageData, Path } = require("@napi-rs/canvas/js-binding.js") as {
      CanvasElement: Skia["Canvas"];
      ImageData: Skia["ImageData"];
      Path: Skia["Path2D"];
    };
    if (CanvasElement && ImageData && Path) {
      return {
        createCanvas: (width, height) => new CanvasElement(width, height),
        ImageData,
        Path2D: Path
      };
    }
  } catch (error) {
    // Other package layouts can still have a working public entry point.
    const { code } = error as NodeJS.ErrnoException;
    if (code !== "MODULE_NOT_FOUND" && code !== "ERR_PACKAGE_PATH_NOT_EXPORTED") throw error;
  }
  return undefined;
}

let backend: Backend | null | undefined;
let publicLoaded = false;

// Switching to the public entry retains existing surfaces. Its wrappers are
// installed by the package itself on the same binding's prototypes.
export function skia(mode: "drawing" | "public" = "drawing"): Backend | null {
  const publicApi = mode === "public";
  if (backend !== undefined && (!publicApi || publicLoaded || backend === null)) return backend;
  // Both napi-rs loaders honor this override. Loading native-core as Skia
  // would mutate the core exports and fail while installing Canvas wrappers.
  if (process.env.NAPI_RS_NATIVE_LIBRARY_PATH) return (backend = null);
  const require = createRequire(import.meta.url);
  try {
    if (!publicApi) {
      const drawing = drawingBackend(require);
      if (drawing) return (backend = drawing);
    }
    backend = require("@napi-rs/canvas") as Skia;
    publicLoaded = true;
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (
      !(code === "MODULE_NOT_FOUND" && message.includes("'@napi-rs/canvas'")) &&
      !message.startsWith("Cannot find native binding") &&
      message !== "Failed to load native binding"
    )
      throw error;
    // Optional dependencies may be disabled, or unavailable for this target.
    backend = null;
  }
  return backend;
}
