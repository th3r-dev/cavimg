import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import sharp from 'sharp';
import { permutation } from 'cavimg/permutation';

export interface ScrambleOptions {
  cell: number;
  seed: string;
  pieces?: number;
  quality?: number;
}

export interface ScrambledPiece {
  jpeg: Buffer;
  from: number;
  count: number;
  cols: number;
}

export interface Scrambled {
  width: number;
  height: number;
  tile: number;
  gutter: number;
  cols: number;
  rows: number;
  tiles: number;
  pieces: ScrambledPiece[];
}

const GUTTER = 1;

/**
 * Cut the image into tiles of cell − 2 px and shuffle them with permutation(seed). Each tile goes
 * into a cell with a 1 px gutter that repeats its own edge pixels, and the shuffled cells are
 * split in order across `pieces` JPEGs (4:2:0), each laid out near-square. Cells sit on the
 * 16 px JPEG grid, so no DCT block spans two tiles; the gutter takes the colour that browsers
 * blend across cell edges when upsampling chroma. The right and bottom edges are padded by
 * repeating edge pixels so every tile is whole.
 */
export async function scramble(input: Buffer, { cell, seed, pieces = 8, quality = 82 }: ScrambleOptions): Promise<Scrambled> {
  if (!Number.isInteger(cell) || cell < 32 || cell % 16 !== 0) {
    throw new Error('cavimg-origin: cell must be a multiple of 16, at least 32');
  }
  if (!Number.isInteger(pieces) || pieces < 1) throw new Error('cavimg-origin: pieces must be a positive integer');
  const tile = cell - 2 * GUTTER;
  const { data, info } = await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const cols = Math.ceil(width / tile);
  const rows = Math.ceil(height / tile);
  const paddedWidth = cols * tile;

  const padded = await sharp(data, { raw: { width, height, channels: 3 } })
    .extend({ right: paddedWidth - width, bottom: rows * tile - height, extendWith: 'copy' })
    .raw()
    .toBuffer();

  const order = permutation(seed, cols * rows);
  const perPiece = Math.ceil(order.length / Math.min(pieces, order.length));
  const layout = Array.from({ length: Math.ceil(order.length / perPiece) }, (_, p) => {
    const from = p * perPiece;
    const count = Math.min(perPiece, order.length - from);
    const pieceCols = Math.ceil(Math.sqrt(count));
    const w = pieceCols * cell;
    return { from, count, cols: pieceCols, w, h: Math.ceil(count / pieceCols) * cell, buf: Buffer.alloc(w * Math.ceil(count / pieceCols) * cell * 3) };
  });

  const clamp = (v: number): number => Math.min(Math.max(v, 0), tile - 1);
  for (let at = 0; at < order.length; at++) {
    const piece = layout[Math.floor(at / perPiece)];
    const j = at - piece.from;
    const sx = (order[at] % cols) * tile;
    const sy = Math.floor(order[at] / cols) * tile;
    const cx = (j % piece.cols) * cell;
    const cy = Math.floor(j / piece.cols) * cell;
    for (let y = 0; y < cell; y++) {
      const srcRow = (sy + clamp(y - GUTTER)) * paddedWidth + sx;
      const dstRow = (cy + y) * piece.w + cx;
      padded.copy(piece.buf, (dstRow + GUTTER) * 3, srcRow * 3, (srcRow + tile) * 3);
      padded.copy(piece.buf, dstRow * 3, srcRow * 3, (srcRow + 1) * 3);
      padded.copy(piece.buf, (dstRow + cell - 1) * 3, (srcRow + tile - 1) * 3, (srcRow + tile) * 3);
    }
  }

  const encoded = await Promise.all(layout.map(async ({ from, count, cols: pieceCols, w, h, buf }) => ({
    jpeg: await sharp(buf, { raw: { width: w, height: h, channels: 3 } })
      .jpeg({ quality, mozjpeg: true, chromaSubsampling: '4:2:0' })
      .toBuffer(),
    from,
    count,
    cols: pieceCols,
  })));
  return { width, height, tile, gutter: GUTTER, cols, rows, tiles: order.length, pieces: encoded };
}

const hmac = (secret: string, message: string): Buffer => createHmac('sha256', secret).update(message).digest();

/** First 128 bits of HMAC-SHA256(secret, "<id>:<epoch>"), as 32 hex characters. */
export function deriveSeed(secret: string, id: string, epoch: number): string {
  return hmac(secret, `${id}:${epoch}`).subarray(0, 16).toString('hex');
}

/** The signature on a piece's URL: HMAC-SHA256(secret, "i:<id>:<epoch>:<piece>:<exp>") as hex. */
export function signImage(secret: string, id: string, epoch: number, piece: number, exp: number): string {
  return hmac(secret, `i:${id}:${epoch}:${piece}:${exp}`).toString('hex');
}

function sameSignature(expected: string, given: string): boolean {
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(given, 'hex');
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

export interface OriginOptions {
  secret: string;
  allowedOrigins: readonly string[];
  load: (id: string) => Promise<Buffer | null>;
  publicUrl: () => string;
  cell?: number;
  pieces?: number;
  quality?: number;
  epochSeconds?: number;
  ttlSeconds?: number;
  now?: () => number;
}

const ID = '[A-Za-z0-9_-]{1,64}';
const MANIFEST_PATH = new RegExp(`^/m/(${ID})$`);
const IMAGE_PATH = new RegExp(String.raw`^/i/(${ID})/(\d+)/(\d{1,3})\.jpg$`);

/**
 * An HTTP handler for the image origin.
 * - GET /m/<id>: the manifest, only for page origins in allowedOrigins (echoed in
 *   Access-Control-Allow-Origin); anything else gets 403.
 * - GET /i/<id>/<epoch>/<piece>.jpg?exp&sig: one piece of the scrambled image, with no CORS
 *   header, so a page that draws it gets a tainted canvas. A bad signature or a passed expiry
 *   gets 403.
 */
export function createOrigin(options: OriginOptions): (req: IncomingMessage, res: ServerResponse) => void {
  const {
    secret,
    allowedOrigins,
    load,
    publicUrl,
    cell = 48,
    pieces = 8,
    quality = 82,
    epochSeconds = 3600,
    ttlSeconds = 60,
    now = () => Math.floor(Date.now() / 1000),
  } = options;
  if (!secret) throw new Error('cavimg-origin: secret is required');
  // ponytail: unbounded cache, one entry per id and epoch; swap for an LRU or a CDN in front when the catalogue grows
  const cache = new Map<string, Promise<Scrambled | null>>();

  const scrambled = (id: string, epoch: number): Promise<Scrambled | null> => {
    const key = `${id}:${epoch}`;
    let hit = cache.get(key);
    if (!hit) {
      hit = load(id).then((src) => (src ? scramble(src, { cell, pieces, quality, seed: deriveSeed(secret, id, epoch) }) : null));
      hit.catch(() => cache.delete(key));
      cache.set(key, hit);
    }
    return hit;
  };

  const send = (res: ServerResponse, status: number, headers: Record<string, string> = {}, body?: Buffer | string): void => {
    res.writeHead(status, { 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(body);
  };

  return (req, res) => {
    void (async () => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405);
      const url = new URL(req.url ?? '/', 'https://origin.invalid');

      const m = MANIFEST_PATH.exec(url.pathname);
      if (m) {
        const origin = req.headers.origin;
        if (!origin || !allowedOrigins.includes(origin)) return send(res, 403, { Vary: 'Origin' });
        const t = now();
        const epoch = Math.floor(t / epochSeconds);
        const out = await scrambled(m[1], epoch);
        const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store' };
        if (!out) return send(res, 404, cors);
        const exp = t + ttlSeconds;
        const body = JSON.stringify({
          v: 1,
          width: out.width,
          height: out.height,
          tile: out.tile,
          gutter: out.gutter,
          seed: deriveSeed(secret, m[1], epoch),
          pieces: out.pieces.map(({ from, count, cols }, p) => ({
            img: `${publicUrl()}/i/${m[1]}/${epoch}/${p}.jpg?exp=${exp}&sig=${signImage(secret, m[1], epoch, p, exp)}`,
            from,
            count,
            cols,
          })),
        });
        return send(res, 200, { ...cors, 'Content-Type': 'application/json' }, body);
      }

      const i = IMAGE_PATH.exec(url.pathname);
      if (i) {
        const [, id, epochText, pieceText] = i;
        const epoch = Number(epochText);
        const piece = Number(pieceText);
        const exp = Number(url.searchParams.get('exp'));
        const sig = url.searchParams.get('sig') ?? '';
        if (!Number.isInteger(exp) || exp < now() || !sameSignature(signImage(secret, id, epoch, piece, exp), sig)) {
          return send(res, 403);
        }
        const out = await scrambled(id, epoch);
        if (!out || piece >= out.pieces.length) return send(res, 404);
        return send(res, 200, {
          'Content-Type': 'image/jpeg',
          'Cache-Control': `private, max-age=${Math.max(0, exp - now())}`,
          'Cross-Origin-Resource-Policy': 'cross-origin',
        }, out.pieces[piece].jpeg);
      }

      send(res, 404);
    })().catch(() => {
      if (!res.headersSent) send(res, 500);
      else res.destroy();
    });
  };
}
