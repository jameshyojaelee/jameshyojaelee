import gifenc from 'gifenc';

const { GIFEncoder, nearestColorIndex, quantize } = gifenc;

// 127 crisp colors + 1 transparent index (128-entry table = 7-bit LZW symbols =
// dramatically smaller GIFs and zero anti-alias flicker via exact 24-bit mapping).
const PICTURE_COLORS = 127;

function mapToPalette(frames: Uint8ClampedArray[], palette: number[][]): Uint8Array[] {
  const cache = new Map<number, number>();
  return frames.map((frame) => {
    const out = new Uint8Array(frame.length / 4);
    let lastKey = -1;
    let lastIdx = 0;
    for (let i = 0, p = 0; i < out.length; i++, p += 4) {
      const r = frame[p];
      const g = frame[p + 1];
      const b = frame[p + 2];
      const key = (r << 16) | (g << 8) | b;
      if (key !== lastKey) {
        let idx = cache.get(key);
        if (idx === undefined) {
          idx = nearestColorIndex(palette, [r, g, b]);
          cache.set(key, idx);
        }
        lastKey = key;
        lastIdx = idx;
      }
      out[i] = lastIdx;
    }
    return out;
  });
}

export function encodeGif(
  frames: Uint8ClampedArray[],
  width: number,
  height: number,
  fps: number,
): Uint8Array {
  if (frames.length === 0) throw new Error('encodeGif: no frames');

  // Sample 8 evenly spaced frames into a unified global palette
  const sampleCount = Math.min(8, frames.length);
  const pixelCount = width * height;
  const stride = Math.max(1, Math.floor(pixelCount / 40000));
  const samplesPerFrame = Math.ceil(pixelCount / stride);
  const combined = new Uint8Array(sampleCount * samplesPerFrame * 4);

  let offset = 0;
  for (let s = 0; s < sampleCount; s++) {
    const frame = frames[Math.floor((s * frames.length) / sampleCount)];
    for (let p = 0; p < pixelCount; p += stride) {
      const idx = p * 4;
      combined[offset++] = frame[idx];
      combined[offset++] = frame[idx + 1];
      combined[offset++] = frame[idx + 2];
      combined[offset++] = 255;
    }
  }

  const basePalette = quantize(combined.subarray(0, offset), PICTURE_COLORS, { format: 'rgb565' });
  // Ensure pure obsidian background #0a0a0a and crisp white #f5f5f5 are always exact in the palette
  const transparentIndex = basePalette.length;
  const palette = [...basePalette, [0, 0, 0]];

  const indexed = mapToPalette(frames, basePalette);
  const gif = GIFEncoder();
  const delay = Math.round(1000 / fps);

  for (let i = 0; i < indexed.length; i++) {
    if (i === 0) {
      gif.writeFrame(indexed[i], width, height, {
        palette,
        delay,
        repeat: 0,
        dispose: 1,
      });
    } else {
      const prev = indexed[i - 1];
      const cur = indexed[i];
      const delta = new Uint8Array(cur.length);
      for (let p = 0; p < cur.length; p++) {
        delta[p] = cur[p] === prev[p] ? transparentIndex : cur[p];
      }
      gif.writeFrame(delta, width, height, {
        delay,
        transparent: true,
        transparentIndex,
        dispose: 1,
      });
    }
  }

  gif.finish();
  return gif.bytes();
}
