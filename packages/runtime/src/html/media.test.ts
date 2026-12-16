import { expect, it } from "vite-plus/test";
import {
  type HTMLMediaElement,
  type HTMLSourceElement,
  type HTMLTemplateElement,
  type HTMLTrackElement,
  type TextTrackList,
  Window
} from "../index.js";

function pcm(window: Window, frames: number, truncate = false): string {
  const bytes = new Uint8Array(54 + frames * 4);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) =>
    bytes.set(new TextEncoder().encode(value), offset);
  text(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  text(8, "WAVEJUNK");
  view.setUint32(16, 1, true);
  text(22, "fmt ");
  view.setUint32(26, 16, true);
  view.setUint16(30, 1, true);
  view.setUint16(32, 2, true);
  view.setUint32(34, 16000, true);
  view.setUint32(38, 64000, true);
  view.setUint16(42, 4, true);
  view.setUint16(44, 16, true);
  text(46, "data");
  view.setUint32(50, frames * 4, true);
  return window.URL.createObjectURL(
    new window.Blob([truncate ? bytes.subarray(0, 55) : bytes], { type: "audio/wav" })
  );
}

function once(element: HTMLMediaElement, name: string) {
  return new Promise<void>((resolve) =>
    element.addEventListener(name, () => resolve(), { once: true })
  );
}

it("loads PCM data from a blob and seeks from the metadata handler", async () => {
  const window = new Window();
  const audio = window.document.createElement("audio") as HTMLMediaElement;
  const url = pcm(window, 20000);
  const events: string[] = [];
  for (const name of ["durationchange", "loadedmetadata", "loadeddata", "canplay"]) {
    audio.addEventListener(name, () => events.push(name));
  }
  audio.addEventListener("loadedmetadata", () => {
    audio.currentTime = 0.5;
  });
  try {
    const ready = once(audio, "canplay");
    const sought = once(audio, "seeked");
    audio.src = url;
    expect(events).toEqual([]);
    expect(audio.duration).toBeNaN();
    await Promise.all([ready, sought]);
    expect(events).toEqual(["durationchange", "loadedmetadata", "loadeddata", "canplay"]);
    expect(audio.currentSrc).toBe(url);
    expect(audio.duration).toBe(1.25);
    expect(audio.currentTime).toBe(0.5);
    expect(audio.paused).toBe(true);
    expect(audio.readyState).toBe(audio.HAVE_ENOUGH_DATA);
    expect(audio.networkState).toBe(audio.NETWORK_IDLE);
    expect(audio.buffered.end(0)).toBe(1.25);
    expect(audio.seekable.length).toBe(1);
    const done = once(audio, "seeked");
    audio.currentTime = -1;
    expect(audio.currentTime).toBe(0);
    audio.currentTime = 9;
    expect(audio.currentTime).toBe(1.25);
    expect(audio.seeking).toBe(true);
    await done;
    expect(audio.seeking).toBe(false);
  } finally {
    window.URL.revokeObjectURL(url);
    window.close();
  }
});

it("holds a selected child source until load and cancels superseded loads", async () => {
  const window = new Window();
  const video = window.document.createElement("video") as HTMLMediaElement;
  const source = window.document.createElement("source") as HTMLSourceElement;
  const first = pcm(window, 8000);
  const second = pcm(window, 24000);
  const loaded: number[] = [];
  video.addEventListener("loadeddata", () => loaded.push(video.duration));
  try {
    source.src = first;
    const ready = once(video, "loadeddata");
    video.appendChild(source);
    expect(video.networkState).toBe(video.NETWORK_NO_SOURCE);
    await ready;
    video.currentTime = 0.25;
    source.src = second;
    expect(video.currentSrc).toBe(first);
    expect(video.duration).toBe(0.5);
    const replaced = once(video, "loadeddata");
    video.load();
    expect(video.currentTime).toBe(0);
    expect(video.duration).toBeNaN();
    await replaced;
    expect(video.currentSrc).toBe(second);
    const changed = once(video, "loadeddata");
    video.setAttribute("src", first);
    expect(video.duration).toBeNaN();
    video.src = second;
    await changed;
    expect(loaded).toEqual([0.5, 1.5, 1.5]);
  } finally {
    window.URL.revokeObjectURL(first);
    window.URL.revokeObjectURL(second);
    window.close();
  }
});

it("loads media that innerHTML or a fragment inserts into the document", async () => {
  const window = new Window();
  const { document } = window;
  const url = pcm(window, 8000);
  try {
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = `<audio src="${url}"></audio><video><source src="${url}"></video>`;
    const audio = host.querySelector("audio") as HTMLMediaElement;
    const video = host.querySelector("video") as HTMLMediaElement;
    const template = document.createElement("template") as HTMLTemplateElement;
    template.innerHTML = `<video><source src="${url}"></video>`;
    const fromFragment = template.content.firstElementChild as HTMLMediaElement;
    const fragmentReady = once(fromFragment, "loadeddata");
    document.body.append(template.content);
    // A document without a browsing context loads nothing.
    const inert = document.implementation.createHTMLDocument();
    inert.body.innerHTML = `<audio src="${url}"></audio>`;
    const inertAudio = inert.querySelector("audio") as HTMLMediaElement;
    await Promise.all([once(audio, "loadeddata"), once(video, "loadeddata"), fragmentReady]);
    expect([audio.duration, video.duration, fromFragment.duration]).toEqual([0.5, 0.5, 0.5]);
    expect(inertAudio.duration).toBeNaN();
  } finally {
    window.URL.revokeObjectURL(url);
    window.close();
  }
});

it("discards pending data events when metadata handling replaces the source", async () => {
  const window = new Window();
  const audio = window.document.createElement("audio") as HTMLMediaElement;
  const first = pcm(window, 1000);
  const second = pcm(window, 2000);
  const events: string[] = [];
  audio.addEventListener(
    "loadedmetadata",
    () => {
      audio.src = second;
    },
    { once: true }
  );
  audio.addEventListener("loadeddata", () => events.push(audio.currentSrc));
  try {
    const ready = once(audio, "canplay");
    audio.src = first;
    await ready;
    expect(events).toEqual([second]);
    expect(audio.duration).toBe(0.125);
  } finally {
    window.URL.revokeObjectURL(first);
    window.URL.revokeObjectURL(second);
    window.close();
  }
});

it("does not announce data for truncated, empty or revoked blobs", async () => {
  const window = new Window();
  const revoked = pcm(window, 500);
  window.URL.revokeObjectURL(revoked);
  const urls = [pcm(window, 15000, true), pcm(window, 0), revoked];
  const events: string[] = [];
  try {
    for (const url of urls) {
      const audio = window.document.createElement("audio") as HTMLMediaElement;
      for (const name of ["loadedmetadata", "loadeddata", "canplay"]) {
        audio.addEventListener(name, () => events.push(name));
      }
      audio.src = url;
    }
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(events).toEqual([]);
  } finally {
    for (const url of urls) window.URL.revokeObjectURL(url);
    window.close();
  }
});

// happy-dom's TextTrackList tests construct the list from an array of tracks.
it("constructs a TextTrackList from an array of tracks", () => {
  const window = new Window();
  try {
    const symbol = Symbol.for("illegalConstructor");
    const Constructor = window.TextTrackList as unknown as new (
      symbol: symbol,
      tracks: unknown[]
    ) => TextTrackList;
    const tracks = [new window.TextTrack(symbol as never), new window.TextTrack(symbol as never)];
    const list = new Constructor(symbol, tracks);
    expect([list.length, list[0], list[1]]).toEqual([2, tracks[0], tracks[1]]);
    expect(new Constructor(symbol, []).length).toBe(0);
  } finally {
    window.close();
  }
});

it("stores and runs the TextTrackList's event handlers", () => {
  const window = new Window();
  try {
    const video = window.document.createElement("video") as HTMLMediaElement;
    const track = video.addTextTrack("subtitles");
    const list = video.textTracks;
    const handlers = () => video.textTracks as unknown as Record<string, unknown>;
    for (const type of ["addtrack", "change", "removetrack"]) {
      const property = `on${type}`;
      const calls: [Event, unknown, unknown][] = [];
      const handler = function (this: unknown, event: Event) {
        calls.push([event, event.target, this]);
      };
      handlers()[property] = handler;
      expect(handlers()[property]).toBe(handler);
      const event = new window.Event(type);
      list.dispatchEvent(event);
      expect(calls).toHaveLength(1);
      expect(calls[0]![0]).toBe(event);
      expect(calls[0]![1]).toBe(list);
      expect(calls[0]![2]).toBe(list);
      handlers()[property] = 5;
      expect(handlers()[property]).toBeNull();
      handlers()[property] = handler;
      handlers()[property] = null;
      expect(handlers()[property]).toBeNull();
    }
    // Chromium 158 has no indexed setter: strict-mode index writes throw.
    expect(() => (list[0] = track)).toThrow(TypeError);
    expect(() => (list[1] = track)).toThrow(TypeError);
    expect(() => Object.defineProperty(list, "0", { value: 1 })).toThrow(TypeError);
    expect(Object.keys(list)).toEqual(["0"]);
    Object.defineProperty(list, "4294967295", { value: 1, configurable: true });
    expect(Reflect.get(list, "4294967295")).toBe(1);
    expect(Reflect.deleteProperty(list, "4294967295")).toBe(true);
    expect(() => delete list[0]).toThrow(TypeError);
    expect(Reflect.deleteProperty(list, "1")).toBe(true);
    expect(list.length).toBe(1);
    expect(list[0]).toBe(track);
    expect(Object.hasOwn(list, "1")).toBe(false);
    expect(list.hasOwnProperty(0)).toBe(true);
    // [SameObject] and live, as in Chromium 158.
    expect(video.textTracks).toBe(list);
    expect(list.addEventListener).toBe(list.addEventListener);
    const second = video.addTextTrack("captions");
    expect(list.length).toBe(2);
    expect(list[1]).toBe(second);
    const element = window.document.createElement("track") as HTMLTrackElement;
    video.append(element);
    expect([...list]).toEqual([track, second, element.track]);
    expect(list.getTrackById("")).toBe(track);
    element.remove();
    expect(list.length).toBe(2);
  } finally {
    window.close();
  }
});
