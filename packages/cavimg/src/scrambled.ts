import { permutation } from './permutation';

/** What the image origin returns for a scrambled image. */
export interface ScrambleManifest {
  v: 1;
  width: number;
  height: number;
  tile: number;
  gutter: number;
  seed: string;
  img: string;
}

const isCount = (n: unknown, min: number): n is number => Number.isInteger(n) && (n as number) >= min;

function isManifest(value: unknown): value is ScrambleManifest {
  const m = value as Partial<ScrambleManifest> | null;
  return (
    !!m &&
    m.v === 1 &&
    isCount(m.width, 1) &&
    isCount(m.height, 1) &&
    isCount(m.tile, 1) &&
    isCount(m.gutter, 0) &&
    (m.tile + 2 * m.gutter) % 16 === 0 &&
    typeof m.seed === 'string' && /^[0-9a-f]{32}$/i.test(m.seed) &&
    typeof m.img === 'string' && m.img.length > 0
  );
}

/**
 * Put the tiles back. The scrambled image is a grid of cells, each a tile plus a gutter of
 * repeated edge pixels; the tile in cell k came from position order[k] of the original, so
 * its inside is drawn straight there and the gutter, where JPEG colour bleeds between
 * neighbouring cells, is left behind. Only drawImage is used: the source is cross-origin
 * without CORS, so the returned canvas is tainted and script can't read its pixels.
 */
export function unscramble(source: CanvasImageSource, manifest: ScrambleManifest): HTMLCanvasElement {
  const { width, height, tile, gutter, seed } = manifest;
  const cell = tile + 2 * gutter;
  const cols = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);
  const order = permutation(seed, cols * rows);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('cavimg: no 2d context');

  for (let at = 0; at < order.length; at++) {
    const from = order[at];
    ctx.drawImage(
      source,
      (at % cols) * cell + gutter, Math.floor(at / cols) * cell + gutter, tile, tile,
      (from % cols) * tile, Math.floor(from / cols) * tile, tile, tile,
    );
  }
  return canvas;
}

function loadNoCors(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = (): void => {
      img.onload = null;
      img.onerror = null;
      resolve(img);
    };
    img.onerror = (): void => {
      img.onload = null;
      img.onerror = null;
      reject(new Error('cavimg: failed to load scrambled image'));
    };
    img.src = url;
  });
}

/**
 * Fetch a manifest, load its scrambled image without CORS, and return a tainted canvas
 * holding the unscrambled picture. Rejects on any bad response or unknown manifest version.
 */
export async function loadScrambled(manifestUrl: string): Promise<HTMLCanvasElement> {
  const res = await fetch(manifestUrl, { credentials: 'omit' });
  if (!res.ok) throw new Error(`cavimg: manifest request failed (${res.status})`);
  const manifest: unknown = await res.json();
  if (!isManifest(manifest)) throw new Error('cavimg: unsupported manifest');
  const img = await loadNoCors(manifest.img);
  const canvas = unscramble(img, manifest);
  img.src = '';
  return canvas;
}
