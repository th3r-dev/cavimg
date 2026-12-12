const SEED_PATTERN = /^[0-9a-f]{32}$/i;

/**
 * The tile order for a seed: a Fisher-Yates shuffle of 0..n-1 driven by sfc32, in integer
 * arithmetic only, so Node and every browser produce the same order. The seed is 32 hex
 * characters (128 bits); the origin derives it from its secret.
 */
export function permutation(seed: string, n: number): number[] {
  if (!SEED_PATTERN.test(seed)) throw new Error('cavimg: seed must be 32 hex characters');
  if (!Number.isInteger(n) || n < 0) throw new Error('cavimg: n must be a non-negative integer');

  let a = Number.parseInt(seed.slice(0, 8), 16) | 0;
  let b = Number.parseInt(seed.slice(8, 16), 16) | 0;
  let c = Number.parseInt(seed.slice(16, 24), 16) | 0;
  let d = Number.parseInt(seed.slice(24, 32), 16) | 0;
  const next = (): number => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 12; i++) next();

  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = next() % (i + 1);
    const swap = order[i];
    order[i] = order[j];
    order[j] = swap;
  }
  return order;
}
