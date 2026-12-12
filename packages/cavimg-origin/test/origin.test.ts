import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { permutation } from 'cavimg/permutation';
import { createOrigin, deriveSeed, scramble, signImage } from '../src/index.ts';
import { H, W, baselineRgb, crop, decodeRgb, photoPng, photoRaw, psnr } from './fixture.ts';

const SECRET = 'test-secret-0123456789';
const SEED = '000102030405060708090a0b0c0d0e0f';
const PAGE = 'http://127.0.0.1:5180';

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

interface Layout {
  width: number;
  height: number;
  tile: number;
  gutter: number;
  seed: string;
}

function unshuffle(data: Buffer, wireWidth: number, m: Layout): Buffer {
  const cell = m.tile + 2 * m.gutter;
  const cols = Math.ceil(m.width / m.tile);
  const rows = Math.ceil(m.height / m.tile);
  const out = Buffer.alloc(m.width * m.height * 3);
  permutation(m.seed, cols * rows).forEach((from, at) => {
    const sx = (at % cols) * cell + m.gutter;
    const sy = Math.floor(at / cols) * cell + m.gutter;
    const dx = (from % cols) * m.tile;
    const dy = Math.floor(from / cols) * m.tile;
    const w = Math.min(m.tile, m.width - dx);
    for (let y = 0; y < m.tile && dy + y < m.height; y++) {
      const src = ((sy + y) * wireWidth + sx) * 3;
      data.copy(out, ((dy + y) * m.width + dx) * 3, src, src + w * 3);
    }
  });
  return out;
}

describe('scramble', () => {
  it('moves each tile to where the permutation says', async () => {
    const tile = 46;
    const cell = 48;
    const cols = 6;
    const rows = 4;
    const colour = (k: number): number[] => [(k * 37) % 256, (k * 91) % 256, (k * 53 + 40) % 256];
    const raw = Buffer.alloc(cols * tile * rows * tile * 3);
    for (let y = 0; y < rows * tile; y++) {
      for (let x = 0; x < cols * tile; x++) {
        const k = Math.floor(y / tile) * cols + Math.floor(x / tile);
        raw.set(colour(k), (y * cols * tile + x) * 3);
      }
    }
    const input = await sharp(raw, { raw: { width: cols * tile, height: rows * tile, channels: 3 } }).png().toBuffer();
    const out = await scramble(input, { cell, seed: SEED, quality: 95 });
    const wire = await decodeRgb(out.jpeg);
    expect([wire.width, wire.height]).toEqual([cols * cell, rows * cell]);
    const order = permutation(SEED, cols * rows);
    for (let at = 0; at < cols * rows; at++) {
      const want = colour(order[at]);
      for (const [ox, oy] of [[cell / 2, cell / 2], [1, 1], [cell - 2, cell - 2]]) {
        const x = (at % cols) * cell + ox;
        const y = Math.floor(at / cols) * cell + oy;
        const i = (y * wire.width + x) * 3;
        for (let c = 0; c < 3; c++) expect(Math.abs(wire.data[i + c] - want[c])).toBeLessThan(14);
      }
    }
  });

  it('pads to whole tiles and reports the real size', async () => {
    const out = await scramble(await photoPng(), { cell: 48, seed: SEED });
    expect(out).toMatchObject({ width: W, height: H, tile: 46, gutter: 1, cols: 28, rows: 19, tiles: 532 });
    const meta = await sharp(out.jpeg).metadata();
    expect([meta.format, meta.width, meta.height, meta.chromaSubsampling]).toEqual(['jpeg', 1344, 912, '4:2:0']);
  });

  it.each([0, -16, 30, 16])('rejects cell %i', async (cell) => {
    await expect(scramble(await photoPng(64, 64), { cell, seed: SEED })).rejects.toThrow();
  });

  it('stays within 30% of a plain JPEG at the same settings', async () => {
    const png = await photoPng();
    const plain = await sharp(png).jpeg({ quality: 82, mozjpeg: true, chromaSubsampling: '4:2:0' }).toBuffer();
    const out = await scramble(png, { cell: 48, seed: SEED, quality: 82 });
    expect(out.jpeg.length / plain.length).toBeLessThanOrEqual(1.3);
  });

  it('scrambles 1280x840 in under 250 ms (median of 3)', async () => {
    const png = await photoPng();
    await scramble(png, { cell: 48, seed: SEED });
    const times: number[] = [];
    for (let r = 0; r < 3; r++) {
      const t0 = performance.now();
      await scramble(png, { cell: 48, seed: SEED });
      times.push(performance.now() - t0);
    }
    expect(median(times)).toBeLessThan(250);
  });

  it('puts a different picture on the wire', async () => {
    const out = await scramble(await photoPng(), { cell: 48, seed: SEED });
    const wire = await decodeRgb(out.jpeg);
    expect(psnr(crop(wire.data, wire.width, W, H), photoRaw())).toBeLessThan(15);
  });
});

describe('deriveSeed', () => {
  it('is stable for the same inputs and 32 hex characters long', () => {
    const a = deriveSeed(SECRET, 'poster', 100);
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(deriveSeed(SECRET, 'poster', 100)).toBe(a);
  });

  it('changes with the epoch, the secret and the id', () => {
    const a = deriveSeed(SECRET, 'poster', 100);
    expect(deriveSeed(SECRET, 'poster', 101)).not.toBe(a);
    expect(deriveSeed('other-secret', 'poster', 100)).not.toBe(a);
    expect(deriveSeed(SECRET, 'photo', 100)).not.toBe(a);
  });
});

describe('origin handler', () => {
  let server: Server;
  let base: string;
  let clock = 1_000_000;
  const images = new Map<string, Buffer>();

  beforeAll(async () => {
    images.set('poster', await photoPng());
    const handler = createOrigin({
      secret: SECRET,
      allowedOrigins: [PAGE],
      load: async (id) => images.get(id) ?? null,
      publicUrl: () => base,
      now: () => clock,
      ttlSeconds: 60,
    });
    server = createServer(handler);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  function get(path: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }> {
    return new Promise((resolve, reject) => {
      const req = request(new URL(path, base), { headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      req.end();
    });
  }

  async function manifest(): Promise<Layout & { v: number; img: string }> {
    const res = await get('/m/poster', { origin: PAGE });
    return JSON.parse(res.body.toString());
  }

  it('serves a manifest to an allowed origin', async () => {
    const res = await get('/m/poster', { origin: PAGE });
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(PAGE);
    expect(res.headers['cache-control']).toBe('no-store');
    const m = JSON.parse(res.body.toString());
    expect(m).toMatchObject({ v: 1, width: W, height: H, tile: 46, gutter: 1 });
    expect(m.seed).toBe(deriveSeed(SECRET, 'poster', Math.floor(clock / 3600)));
    expect(m.img).toMatch(new RegExp(`^${base}/i/poster/\\d+\\.jpg\\?exp=\\d+&sig=[0-9a-f]{64}$`));
  });

  it.each([['another origin', { origin: 'http://evil.test' }], ['no origin', {}]])('refuses a manifest to %s', async (_l, headers) => {
    const res = await get('/m/poster', headers as Record<string, string>);
    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('serves the signed image without CORS headers', async () => {
    const m = await manifest();
    const res = await get(m.img);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    const wire = await decodeRgb(res.body);
    expect(psnr(crop(wire.data, wire.width, W, H), photoRaw())).toBeLessThan(15);
  });

  it('refuses a tampered signature, a changed expiry and an expired link', async () => {
    const m = await manifest();
    const url = new URL(m.img);
    const sig = url.searchParams.get('sig') ?? '';
    const tampered = new URL(url);
    tampered.searchParams.set('sig', (sig[0] === 'a' ? 'b' : 'a') + sig.slice(1));
    expect((await get(tampered.toString())).status).toBe(403);
    const later = new URL(url);
    later.searchParams.set('exp', String(Number(url.searchParams.get('exp')) + 3600));
    expect((await get(later.toString())).status).toBe(403);
    clock += 61;
    expect((await get(m.img)).status).toBe(403);
    clock -= 61;
  });

  it('answers 404 for an unknown image', async () => {
    expect((await get('/m/nope', { origin: PAGE })).status).toBe(404);
    const exp = clock + 60;
    const epoch = Math.floor(clock / 3600);
    const sig = signImage(SECRET, 'nope', epoch, exp);
    expect((await get(`/i/nope/${epoch}.jpg?exp=${exp}&sig=${sig}`)).status).toBe(404);
  });

  it('lets a determined developer rebuild the image from the manifest (documented ceiling)', async () => {
    const m = await manifest();
    const wire = await decodeRgb((await get(m.img)).body);
    const rebuilt = unshuffle(wire.data, wire.width, m);
    const plain = psnr(await baselineRgb(), photoRaw());
    expect(psnr(rebuilt, photoRaw())).toBeGreaterThanOrEqual(plain - 1);
  });
});
