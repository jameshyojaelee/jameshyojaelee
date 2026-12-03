import gifenc from 'gifenc';

const { GIFEncoder, applyPalette, quantize } = gifenc;

export function encodeGif(
  frames: Uint8ClampedArray[],
  width: number,
  height: number,
  fps: number,
): Uint8Array {
  if (frames.length === 0) throw new Error('encodeGif: no frames');

  // Build a shared 255-color global palette (reserving index 255 for delta transparency)
  const sampleCount = Math.min(12, frames.length);
  const pixelCount = width * height;
  const stride = Math.max(1, Math.floor(pixelCount / 16000));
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

  const basePalette = quantize(combined.subarray(0, offset), 255, { format: 'rgb565' });
  const transparentIndex = basePalette.length;
  const palette = [...basePalette, [0, 0, 0]];

  const gif = GIFEncoder();
  const delay = Math.round(1000 / fps);

  let prevIndexed: Uint8Array | null = null;
  for (let i = 0; i < frames.length; i++) {
    const indexed = applyPalette(frames[i], basePalette, 'rgb565');
    if (i === 0 || !prevIndexed) {
      gif.writeFrame(indexed, width, height, {
        palette,
        delay,
        repeat: 0,
        dispose: 1,
      });
    } else {
      // Lossless delta compression: unchanged pixels become transparent
      const delta = new Uint8Array(indexed.length);
      for (let p = 0; p < indexed.length; p++) {
        delta[p] = indexed[p] === prevIndexed[p] ? transparentIndex : indexed[p];
      }
      gif.writeFrame(delta, width, height, {
        delay,
        transparent: true,
        transparentIndex,
        dispose: 1,
      });
    }
    prevIndexed = indexed;
  }

  gif.finish();
  return gif.bytes();
}
