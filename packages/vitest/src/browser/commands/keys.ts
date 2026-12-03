import type { Keyboard } from "../input/keyboard.js";

// The keyboard (keyboard-session.ts, with input/keyboard.ts's key tables and default actions)
// loads on a file's first keyboard action. These modules run through Vite (index.ts,
// inlineDependencies), so every test file's worker fetches what it imports from the main
// process, and the main process's peak memory grows with those bytes times the files: loaded
// up front, the keyboard raised Preact's browser-mode peak PSS by 20 to 30 MB without a key
// pressed (docs/design/performance.md, "Browser-mode modules").
let session: typeof import("./keyboard-session.js") | undefined;

/** The keyboard session, loading it on first use. */
export async function keyboardSession(): Promise<typeof import("./keyboard-session.js")> {
  return (session ??= await import("./keyboard-session.js"));
}

/** The keyboard, if an earlier action loaded it; keys it holds down apply to clicks. */
export function loadedKeyboard(): Keyboard | undefined {
  return session?.keyboard;
}

/** Forgets the held keys between tests (nothing to forget before the keyboard loads). */
export function resetKeyboard(): void {
  session?.resetKeyboard();
}
