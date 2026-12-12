import { describe, it, expect } from 'vitest';
import { permutation } from '../src/permutation';

const SEED_A = '000102030405060708090a0b0c0d0e0f';
const SEED_B = 'ffffffffffffffffffffffffffffffff';

describe('permutation', () => {
  it('matches the golden vectors from the reference implementation', () => {
    expect(permutation(SEED_A, 10)).toEqual([3, 2, 0, 9, 1, 5, 4, 7, 6, 8]);
    expect(permutation(SEED_B, 10)).toEqual([2, 7, 1, 8, 4, 5, 0, 3, 9, 6]);
    expect(permutation(SEED_A, 1080).slice(0, 8)).toEqual([1020, 410, 908, 524, 502, 186, 658, 785]);
  });

  it.each([1, 2, 1080])('uses every index exactly once for n=%i', (n) => {
    const order = permutation(SEED_A, n);
    expect(order).toHaveLength(n);
    expect([...order].sort((a, b) => a - b)).toEqual([...Array(n).keys()]);
  });

  it('gives a different order for a different seed', () => {
    expect(permutation(SEED_A, 1080)).not.toEqual(permutation(SEED_B, 1080));
  });

  it('accepts an upper-case seed as the same seed', () => {
    expect(permutation(SEED_A.toUpperCase(), 10)).toEqual(permutation(SEED_A, 10));
  });

  it.each([
    ['too short', '0102', 4],
    ['not hex', 'zz0102030405060708090a0b0c0d0e0f', 4],
    ['negative n', SEED_A, -1],
    ['fractional n', SEED_A, 1.5],
  ])('throws on %s', (_label, seed, n) => {
    expect(() => permutation(seed as string, n as number)).toThrow();
  });
});
