import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { CavImgElement } from '../src/cav-img-element';
import { permutation } from '../src/permutation';

const SEED = '000102030405060708090a0b0c0d0e0f';
const MANIFEST = {
  v: 1,
  width: 100,
  height: 60,
  tile: 46,
  gutter: 1,
  seed: SEED,
  pieces: [
    { img: 'https://origin.test/i/poster/1/0.jpg?exp=9&sig=ab', from: 0, count: 3, cols: 2 },
    { img: 'https://origin.test/i/poster/1/1.jpg?exp=9&sig=cd', from: 3, count: 3, cols: 2 },
  ],
};
const withPieces = (...pieces: object[]): object => ({ ...MANIFEST, pieces });
const [P0, P1] = MANIFEST.pieces;
const COLS = Math.ceil(100 / 46);
const TILES = COLS * Math.ceil(60 / 46);

interface TrackedImage {
  crossOrigin: string;
  src: string;
}
const created = (): TrackedImage[] =>
  (globalThis as unknown as { __cavCreatedImages: TrackedImage[] }).__cavCreatedImages;

type DrawSpy = { mock: { calls: unknown[][] }; mockClear: () => void };
function drawSpy(): DrawSpy {
  const ctx = document.createElement('canvas').getContext('2d') as unknown as { drawImage: DrawSpy };
  return ctx.drawImage;
}
const drawCalls = (): unknown[][] => drawSpy().mock.calls;
const realFetch = globalThis.fetch;

function respond(body: unknown, ok = true): void {
  globalThis.fetch = vi.fn(async () => ({
    ok,
    status: ok ? 200 : 403,
    json: async () => body,
  })) as unknown as typeof fetch;
}

function mount(manifest: string): CavImgElement {
  const el = document.createElement('cav-img') as CavImgElement;
  el.setAttribute('manifest', manifest);
  el.setAttribute('alt', 'Poster');
  document.body.append(el);
  return el;
}

function outcome(el: EventTarget): Promise<string> {
  return new Promise((resolve) => {
    el.addEventListener('cav-load', () => resolve('cav-load'), { once: true });
    el.addEventListener('cav-error', () => resolve('cav-error'), { once: true });
  });
}

beforeAll(() => {
  if (!customElements.get('cav-img')) customElements.define('cav-img', CavImgElement);
});
beforeEach(() => {
  drawSpy().mockClear();
  created().length = 0;
});
afterEach(() => {
  document.body.innerHTML = '';
  globalThis.fetch = realFetch;
});

describe('<cav-img manifest>', () => {
  it('fetches the manifest without credentials and loads every piece without CORS', async () => {
    respond(MANIFEST);
    const el = mount('https://origin.test/m/poster');
    expect(await outcome(el)).toBe('cav-load');
    expect(fetch).toHaveBeenCalledWith('https://origin.test/m/poster', { credentials: 'omit' });
    expect(created()).toHaveLength(2);
    expect(created().map((i) => i.crossOrigin)).toEqual(['', '']);
  });

  it('draws each tile from its own piece and cell, skipping the gutter', async () => {
    respond(MANIFEST);
    const el = mount('https://origin.test/m/poster');
    await outcome(el);
    const order = permutation(SEED, TILES);
    const tileDraws = drawCalls().filter((c) => c.length === 9);
    expect(tileDraws).toHaveLength(TILES);
    const [first, second, third, fourth] = tileDraws;
    expect(first.slice(1, 5)).toEqual([1, 1, 46, 46]);
    expect(first.slice(5, 9)).toEqual([(order[0] % COLS) * 46, Math.floor(order[0] / COLS) * 46, 46, 46]);
    expect(second.slice(1, 5)).toEqual([49, 1, 46, 46]);
    expect(third.slice(1, 5)).toEqual([1, 49, 46, 46]);
    expect(fourth.slice(1, 5)).toEqual([1, 1, 46, 46]);
    expect(fourth[0]).not.toBe(first[0]);
    expect(fourth.slice(5, 9)).toEqual([(order[3] % COLS) * 46, Math.floor(order[3] / COLS) * 46, 46, 46]);
  });

  it('removes the manifest attribute once drawn and keeps role and label', async () => {
    respond(MANIFEST);
    const el = mount('https://origin.test/m/poster');
    await outcome(el);
    expect(el.hasAttribute('manifest')).toBe(false);
    expect(el.getAttribute('role')).toBe('img');
    expect(el.getAttribute('aria-label')).toBe('Poster');
  });

  it('refuses a manifest version it does not know', async () => {
    respond({ ...MANIFEST, v: 2 });
    const el = mount('https://origin.test/m/poster');
    expect(await outcome(el)).toBe('cav-error');
    expect(drawCalls().filter((c) => c.length === 9)).toHaveLength(0);
  });

  it.each([
    ['a refused manifest request', MANIFEST, false],
    ['a cell that is not a multiple of 16', { ...MANIFEST, tile: 31 }, true],
    ['a fractional gutter', { ...MANIFEST, gutter: 0.5 }, true],
    ['a bad seed', { ...MANIFEST, seed: 'xyz' }, true],
    ['no pieces', withPieces(), true],
    ['a piece with no image URL', withPieces({ ...P0, img: '' }, P1), true],
    ['pieces with a gap', withPieces(P0, { ...P1, from: 4, count: 2 }), true],
    ['overlapping pieces', withPieces(P0, { ...P1, from: 2, count: 4 }), true],
    ['pieces that miss a tile', withPieces(P0, { ...P1, count: 2 }), true],
    ['pieces with one tile too many', withPieces(P0, { ...P1, count: 4 }), true],
  ])('fires cav-error for %s', async (_label, body, ok) => {
    respond(body, ok as boolean);
    const el = mount('https://origin.test/m/poster');
    expect(await outcome(el)).toBe('cav-error');
  });

  it('fires cav-error when one piece fails to load', async () => {
    respond(withPieces(P0, { ...P1, img: 'https://origin.test/i/bad.jpg' }));
    const el = mount('https://origin.test/m/poster');
    expect(await outcome(el)).toBe('cav-error');
  });
});

describe('print', () => {
  it('hides the canvas when printing', () => {
    const el = document.createElement('cav-img') as CavImgElement;
    const css = el.shadowRoot?.querySelector('style')?.textContent ?? '';
    expect(css).toMatch(/@media print\{canvas\{visibility:hidden\}\}/);
  });
});
