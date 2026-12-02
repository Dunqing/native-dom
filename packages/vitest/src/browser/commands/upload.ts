import { extname } from "node:path";

// As Playwright's setInputFiles: a file input gets the files (replacing its selection, even
// with the same files), then input and change; other inputs are left alone.
export function setInputFiles(el: Element, files: File[]) {
  if (el.localName !== "input") throw new Error("Node is not an HTMLInputElement");
  const input = el as HTMLInputElement;
  if (input.type.toLowerCase() !== "file") return;
  if (files.length > 1 && !input.multiple) {
    throw new Error("Non-multiple file input can only accept single file");
  }
  const transfer = new (globalThis as any).DataTransfer();
  for (const file of files) transfer.items.add(file);
  input.files = transfer.files;
  const EventCtor = (globalThis as any).Event;
  input.dispatchEvent(new EventCtor("input", { bubbles: true, composed: true }));
  input.dispatchEvent(new EventCtor("change", { bubbles: true }));
}

// The types Chromium gives common file extensions (Playwright's buffers without a type, and
// paths); others are application/octet-stream.
const MIME_TYPES: Record<string, string> = {
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".css": "text/css",
  ".csv": "text/csv",
  ".gif": "image/gif",
  ".htm": "text/html",
  ".html": "text/html",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript",
  ".json": "application/json",
  ".md": "text/markdown",
  ".mjs": "text/javascript",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain",
  ".wasm": "application/wasm",
  ".wav": "audio/wav",
  ".webm": "video/webm",
  ".webp": "image/webp",
  ".xml": "text/xml",
  ".zip": "application/zip"
};

export function mimeTypeOf(name: string): string {
  return MIME_TYPES[extname(name).toLowerCase()] ?? "application/octet-stream";
}
