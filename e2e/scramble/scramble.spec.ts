import { test, expect, type Response } from '@playwright/test';
import { readFileSync, statSync } from 'node:fs';
import { H, W, decodeRgb, photoRaw, psnr } from '../../packages/cavimg-origin/test/fixture.ts';

const PAGE = 'http://127.0.0.1:5180';
const MANIFEST = 'http://localhost:5181/m/photo';
const TILE = 46;
const SEED = '000102030405060708090a0b0c0d0e0f';

declare global {
  interface Window {
    __state?: 'load' | 'error';
    Cavimg: {
      permutation: (seed: string, n: number) => number[];
      unscramble: (sources: CanvasImageSource[], manifest: unknown) => HTMLCanvasElement;
    };
  }
}

async function openDemo(page: import('@playwright/test').Page): Promise<Response[]> {
  const pieces: Response[] = [];
  page.on('response', (r) => {
    if (r.url().includes('/i/photo/')) pieces.push(r);
  });
  await page.goto('/');
  await page.waitForFunction(
    () => window.__state !== undefined && (document.getElementById('plain') as HTMLImageElement).complete,
  );
  expect(await page.evaluate(() => window.__state)).toBe('load');
  return pieces;
}

function seamPsnr(a: Buffer, b: Buffer): number {
  const pick = (buf: Buffer): Buffer => {
    const out: number[] = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const nearX = x % TILE < 2 || x % TILE >= TILE - 2;
        const nearY = y % TILE < 2 || y % TILE >= TILE - 2;
        if (!nearX && !nearY) continue;
        const i = (y * W + x) * 3;
        out.push(buf[i], buf[i + 1], buf[i + 2]);
      }
    }
    return Buffer.from(out);
  };
  return psnr(pick(a), pick(b));
}

test('the network carries 8 pieces, none with CORS, none near the whole picture', async ({ page }) => {
  const pieces = await openDemo(page);
  expect(pieces).toHaveLength(8);
  for (const piece of pieces) {
    expect(piece.status()).toBe(200);
    expect(piece.headers()['access-control-allow-origin']).toBeUndefined();
    expect(piece.request().headers()['origin']).toBeUndefined();
    const wire = await decodeRgb(await piece.body());
    expect(wire.width * wire.height).toBeLessThan(0.2 * W * H);
  }
});

test('the element looks as good as a plain JPEG', async ({ page }) => {
  await openDemo(page);
  const cav = await decodeRgb(await page.locator('#cav').screenshot());
  const plain = await decodeRgb(await page.locator('#plain').screenshot());
  expect([cav.width, cav.height]).toEqual([W, H]);
  const source = photoRaw();
  const score = {
    cav: psnr(cav.data, source),
    plain: psnr(plain.data, source),
    cavSeams: seamPsnr(cav.data, source),
    plainSeams: seamPsnr(plain.data, source),
  };
  const fmt = (n: number): string => n.toFixed(1);
  test.info().annotations.push({
    type: 'psnr vs source',
    description: `cav ${fmt(score.cav)} / plain ${fmt(score.plain)} dB, seams cav ${fmt(score.cavSeams)} / plain ${fmt(score.plainSeams)} dB`,
  });
  expect(score.cav).toBeGreaterThanOrEqual(score.plain - 1);
  expect(score.cavSeams).toBeGreaterThanOrEqual(score.plainSeams - 1);
});

test('script cannot read the canvas back', async ({ page }) => {
  await openDemo(page);
  const errors = await page.evaluate(() => {
    const canvas = document.getElementById('cav')!.shadowRoot!.querySelector('canvas')!;
    const name = (fn: () => unknown): string => {
      try {
        fn();
        return 'no error';
      } catch (e) {
        return (e as Error).name;
      }
    };
    return {
      toDataURL: name(() => canvas.toDataURL()),
      getImageData: name(() => canvas.getContext('2d')!.getImageData(0, 0, 1, 1)),
    };
  });
  expect(errors).toEqual({ toDataURL: 'SecurityError', getImageData: 'SecurityError' });
});

test('the canvas does not print', async ({ page }) => {
  await openDemo(page);
  await page.emulateMedia({ media: 'print' });
  const visibility = await page.evaluate(
    () => getComputedStyle(document.getElementById('cav')!.shadowRoot!.querySelector('canvas')!).visibility,
  );
  expect(visibility).toBe('hidden');
});

test('the browser builds the same permutation as Node', async ({ page }) => {
  await openDemo(page);
  expect(await page.evaluate((seed) => window.Cavimg.permutation(seed, 10), SEED)).toEqual([3, 2, 0, 9, 1, 5, 4, 7, 6, 8]);
});

test('unscrambling takes under 50 ms', async ({ page }) => {
  await openDemo(page);
  const median = await page.evaluate(async (url) => {
    const manifest = await (await fetch(url, { credentials: 'omit' })).json();
    const images = await Promise.all(
      manifest.pieces.map((p: { img: string }) => new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = (): void => resolve(img);
        img.onerror = reject;
        img.src = p.img;
      })),
    );
    const times: number[] = [];
    for (let r = 0; r < 5; r++) {
      const t0 = performance.now();
      window.Cavimg.unscramble(images, manifest);
      times.push(performance.now() - t0);
    }
    return times.sort((a, b) => a - b)[2];
  }, MANIFEST);
  test.info().annotations.push({ type: 'unscramble', description: `${median.toFixed(1)} ms` });
  expect(median).toBeLessThan(50);
});

test('saved, tampered and foreign links are refused', async ({ request, browserName }) => {
  test.skip(browserName !== 'chromium', 'server behaviour, checked once');
  expect((await request.get(MANIFEST, { headers: { origin: 'http://evil.test' } })).status()).toBe(403);
  const manifest = await (await request.get(MANIFEST, { headers: { origin: PAGE } })).json();
  const link: string = manifest.pieces[2].img;
  expect((await request.get(link)).status()).toBe(200);
  expect((await request.get(link.replace(/sig=(.)/, (_: string, c: string) => `sig=${c === '0' ? '1' : '0'}`))).status()).toBe(403);
  await new Promise((r) => setTimeout(r, 4_500));
  expect((await request.get(link)).status()).toBe(403);
});

test('the library stays small with no runtime dependencies', async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'file check, run once');
  const dist = new URL('../../packages/cavimg/dist/index.js', import.meta.url);
  expect(statSync(dist).size).toBeLessThan(6144);
  const pkg = JSON.parse(readFileSync(new URL('../../packages/cavimg/package.json', import.meta.url), 'utf8'));
  expect(pkg.dependencies ?? {}).toEqual({});
});
