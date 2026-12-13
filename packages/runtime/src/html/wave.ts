import { require } from "../dom/node-helpers.js";

const headerLimit = 64 * 1024;

export async function pcmDuration(url: string): Promise<number> {
  const { resolveObjectURL } = require("node:buffer") as typeof import("node:buffer");
  const blob = resolveObjectURL(url);
  if (!blob || blob.size < 44) return NaN;
  const bytes = new DataView(await blob.slice(0, headerLimit).arrayBuffer());
  const tag = (offset: number) =>
    String.fromCharCode(
      bytes.getUint8(offset),
      bytes.getUint8(offset + 1),
      bytes.getUint8(offset + 2),
      bytes.getUint8(offset + 3)
    );
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return NaN;
  const end = bytes.getUint32(4, true) + 8;
  if (end > blob.size) return NaN;
  let frameSize = 0;
  let rate = 0;
  for (let offset = 12; offset + 8 <= Math.min(bytes.byteLength, end);) {
    const name = tag(offset);
    const size = bytes.getUint32(offset + 4, true);
    offset += 8;
    if (offset + size > end) return NaN;
    if (name === "fmt ") {
      if (size < 16 || offset + 16 > bytes.byteLength || bytes.getUint16(offset, true) !== 1)
        return NaN;
      const channels = bytes.getUint16(offset + 2, true);
      rate = bytes.getUint32(offset + 4, true);
      const byteRate = bytes.getUint32(offset + 8, true);
      frameSize = bytes.getUint16(offset + 12, true);
      const bits = bytes.getUint16(offset + 14, true);
      if (
        !rate ||
        !channels ||
        channels > 2 ||
        (bits !== 8 && bits !== 16) ||
        frameSize !== (channels * bits) / 8 ||
        byteRate !== rate * frameSize
      )
        return NaN;
    } else if (name === "data") {
      if (!frameSize || !size || size % frameSize || offset + frameSize > bytes.byteLength)
        return NaN;
      return size / frameSize / rate;
    }
    offset += size + (size & 1);
  }
  return NaN;
}
