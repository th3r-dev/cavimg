import sharp from 'sharp';

export const W = 1280;
export const H = 840;

/** A deterministic photo-like RGB image: smooth colour fields, edges and fine grain. */
export function photoRaw(width = W, height = H): Buffer {
  const out = Buffer.alloc(width * height * 3);
  let state = 0x2545f491;
  const grain = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) % 17) - 8;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      const sky = v < 0.45 + 0.08 * Math.sin(u * 9);
      const r = sky ? 90 + 120 * v : 60 + 80 * Math.sin(u * 23 + v * 7) ** 2;
      const g = sky ? 130 + 90 * v : 90 + 60 * Math.cos(u * 17 - v * 11) ** 2;
      const b = sky ? 200 - 60 * v : 50 + 40 * Math.sin(u * 5 + v * 31) ** 2;
      const i = (y * width + x) * 3;
      out[i] = Math.max(0, Math.min(255, r + grain()));
      out[i + 1] = Math.max(0, Math.min(255, g + grain()));
      out[i + 2] = Math.max(0, Math.min(255, b + grain()));
    }
  }
  return out;
}

export async function photoPng(width = W, height = H): Promise<Buffer> {
  return sharp(photoRaw(width, height), { raw: { width, height, channels: 3 } }).png().toBuffer();
}

export async function decodeRgb(input: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export function crop(data: Buffer, width: number, w: number, h: number): Buffer {
  const out = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) data.copy(out, y * w * 3, y * width * 3, (y * width + w) * 3);
  return out;
}

export function psnr(a: Buffer, b: Buffer): number {
  if (a.length !== b.length) throw new Error(`size mismatch ${a.length} vs ${b.length}`);
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  const mse = sum / a.length;
  return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
}

/** The source as a plain JPEG at the origin's settings: the reference that isolates scrambling's cost. */
export async function baselineJpeg(width = W, height = H): Promise<Buffer> {
  return sharp(await photoPng(width, height)).jpeg({ quality: 82, mozjpeg: true, chromaSubsampling: '4:2:0' }).toBuffer();
}

export async function baselineRgb(width = W, height = H): Promise<Buffer> {
  return (await decodeRgb(await baselineJpeg(width, height))).data;
}
