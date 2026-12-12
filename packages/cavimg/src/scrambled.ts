import { permutation } from './permutation';

/** One file of the scrambled image: cells for shuffled positions from … from + count − 1, cols wide. */
export interface ScramblePiece {
  img: string;
  from: number;
  count: number;
  cols: number;
}

/** What the image origin returns for a scrambled image. */
export interface ScrambleManifest {
  v: 1;
  width: number;
  height: number;
  tile: number;
  gutter: number;
  seed: string;
  pieces: ScramblePiece[];
}

const MAX_PIECES = 256;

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
    coversEveryTile(m.pieces, Math.ceil(m.width / m.tile) * Math.ceil(m.height / m.tile))
  );
}

function coversEveryTile(pieces: unknown, tiles: number): pieces is ScramblePiece[] {
  if (!Array.isArray(pieces) || pieces.length < 1 || pieces.length > MAX_PIECES) return false;
  let next = 0;
  for (const p of pieces as Partial<ScramblePiece>[]) {
    if (typeof p?.img !== 'string' || !p.img || p.from !== next || !isCount(p.count, 1) || !isCount(p.cols, 1)) return false;
    next += p.count;
  }
  return next === tiles;
}

/**
 * Put the tiles back. The scrambled image arrives as pieces, each a grid of cells holding a tile
 * plus a gutter of repeated edge pixels. The tile at shuffled position k came from position
 * order[k] of the original, so its inside is drawn straight there and the gutter, where JPEG
 * colour bleeds between neighbouring cells, is left behind. sources[p] is the decoded file of
 * manifest.pieces[p]. Only drawImage is used: the sources are cross-origin without CORS, so the
 * returned canvas is tainted and script can't read its pixels.
 */
export function unscramble(sources: readonly CanvasImageSource[], manifest: ScrambleManifest): HTMLCanvasElement {
  const { width, height, tile, gutter, seed, pieces } = manifest;
  const cell = tile + 2 * gutter;
  const cols = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);
  const order = permutation(seed, cols * rows);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('cavimg: no 2d context');

  pieces.forEach((piece, p) => {
    for (let j = 0; j < piece.count; j++) {
      const from = order[piece.from + j];
      ctx.drawImage(
        sources[p],
        (j % piece.cols) * cell + gutter, Math.floor(j / piece.cols) * cell + gutter, tile, tile,
        (from % cols) * tile, Math.floor(from / cols) * tile, tile, tile,
      );
    }
  });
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
 * Fetch a manifest, load every piece of the scrambled image without CORS, and return a tainted
 * canvas holding the unscrambled picture. Rejects on any bad response, an unknown manifest
 * version, or pieces that don't cover every tile exactly once.
 */
export async function loadScrambled(manifestUrl: string): Promise<HTMLCanvasElement> {
  const res = await fetch(manifestUrl, { credentials: 'omit' });
  if (!res.ok) throw new Error(`cavimg: manifest request failed (${res.status})`);
  const manifest: unknown = await res.json();
  if (!isManifest(manifest)) throw new Error('cavimg: unsupported manifest');
  const images = await Promise.all(manifest.pieces.map((p) => loadNoCors(p.img)));
  const canvas = unscramble(images, manifest);
  for (const img of images) img.src = '';
  return canvas;
}
