// CSS Font Loading: FontFace, FontFaceSet and document.fonts. native-dom doesn't load or
// render fonts, so a set is always loaded: `ready` resolves at once, `check()` answers true
// and `load()` finds no face to wait for, as in a Chromium page whose fonts have loaded.
import { defineEventHandlerAttributes, EventTarget } from "../events/event.js";
import { assertIllegalConstructor, ILLEGAL_CONSTRUCTOR_SYMBOL } from "../internal-symbols.js";
import { defineToStringTags } from "../window/window-members.js";

export interface FontFaceDescriptors {
  style?: string;
  weight?: string;
  stretch?: string;
  unicodeRange?: string;
  featureSettings?: string;
  display?: string;
  ascentOverride?: string;
  descentOverride?: string;
  lineGapOverride?: string;
}

type FontFaceLoadStatus = "unloaded" | "loading" | "loaded" | "error";

export class FontFace {
  family: string;
  style: string;
  weight: string;
  stretch: string;
  unicodeRange: string;
  featureSettings: string;
  display: string;
  ascentOverride: string;
  descentOverride: string;
  lineGapOverride: string;
  #status: FontFaceLoadStatus;
  readonly #loaded: Promise<FontFace>;
  #resolveLoaded!: (face: FontFace) => void;

  constructor(
    family: string,
    source: string | ArrayBuffer | ArrayBufferView,
    descriptors: FontFaceDescriptors = {}
  ) {
    if (arguments.length < 2) {
      throw new TypeError(
        `Failed to construct 'FontFace': 2 arguments required, but only ${arguments.length} present.`
      );
    }
    this.family = String(family);
    this.style = descriptors.style ?? "normal";
    this.weight = descriptors.weight ?? "normal";
    this.stretch = descriptors.stretch ?? "normal";
    this.unicodeRange = descriptors.unicodeRange ?? "U+0-10FFFF";
    this.featureSettings = descriptors.featureSettings ?? "normal";
    this.display = descriptors.display ?? "auto";
    this.ascentOverride = descriptors.ascentOverride ?? "normal";
    this.descentOverride = descriptors.descentOverride ?? "normal";
    this.lineGapOverride = descriptors.lineGapOverride ?? "normal";
    this.#loaded = new Promise((resolve) => {
      this.#resolveLoaded = resolve;
    });
    // Binary data is parsed at once; a URL source waits for load().
    this.#status = typeof source === "string" ? "unloaded" : "loaded";
    if (this.#status === "loaded") {
      this.#resolveLoaded(this);
    }
  }

  get status(): FontFaceLoadStatus {
    return this.#status;
  }

  get loaded(): Promise<FontFace> {
    return this.#loaded;
  }

  /** Nothing is fetched: the face is loaded at once. */
  load(): Promise<FontFace> {
    if (this.#status !== "loaded") {
      this.#status = "loaded";
      this.#resolveLoaded(this);
    }
    return this.#loaded;
  }
}

export class FontFaceSet extends EventTarget {
  readonly #faces = new Set<FontFace>();
  readonly #ready: Promise<FontFaceSet>;

  constructor(illegalConstructorSymbol?: symbol) {
    super();
    assertIllegalConstructor(illegalConstructorSymbol);
    this.#ready = Promise.resolve(this);
  }

  get ready(): Promise<FontFaceSet> {
    return this.#ready;
  }

  get status(): "loading" | "loaded" {
    return "loaded";
  }

  get size(): number {
    return this.#faces.size;
  }

  add(face: FontFace): this {
    if (!(face instanceof FontFace)) {
      throw new TypeError(
        "Failed to execute 'add' on 'FontFaceSet': parameter 1 is not of type 'FontFace'."
      );
    }
    this.#faces.add(face);
    return this;
  }

  delete(face: FontFace): boolean {
    return this.#faces.delete(face);
  }

  has(face: FontFace): boolean {
    return this.#faces.has(face);
  }

  clear(): void {
    this.#faces.clear();
  }

  forEach(
    callback: (face: FontFace, key: FontFace, set: FontFaceSet) => void,
    thisArg?: unknown
  ): void {
    for (const face of this.#faces) {
      callback.call(thisArg, face, face, this);
    }
  }

  entries(): IterableIterator<[FontFace, FontFace]> {
    return this.#faces.entries();
  }

  keys(): IterableIterator<FontFace> {
    return this.#faces.keys();
  }

  values(): IterableIterator<FontFace> {
    return this.#faces.values();
  }

  [Symbol.iterator](): IterableIterator<FontFace> {
    return this.#faces.values();
  }

  /** Whether the fonts `font` names are loaded; with no font loading, always. */
  check(font: string, _text = " "): boolean {
    if (arguments.length === 0) {
      throw new TypeError(
        "Failed to execute 'check' on 'FontFaceSet': 1 argument required, but only 0 present."
      );
    }
    String(font);
    return true;
  }

  /** Loads the faces `font` matches: none need loading here. */
  load(font: string, _text = " "): Promise<FontFace[]> {
    if (arguments.length === 0) {
      return Promise.reject(
        new TypeError(
          "Failed to execute 'load' on 'FontFaceSet': 1 argument required, but only 0 present."
        )
      );
    }
    String(font);
    return Promise.resolve([]);
  }
}

defineEventHandlerAttributes(FontFaceSet.prototype, ["loading", "loadingdone", "loadingerror"]);

defineToStringTags({ FontFace, FontFaceSet });

const documentFonts = new WeakMap<object, FontFaceSet>();

/** A document's FontFaceSet, made on first read. */
export function fontsOf(document: object): FontFaceSet {
  let fonts = documentFonts.get(document);
  if (fonts === undefined) {
    fonts = new FontFaceSet(ILLEGAL_CONSTRUCTOR_SYMBOL);
    documentFonts.set(document, fonts);
  }
  return fonts;
}
