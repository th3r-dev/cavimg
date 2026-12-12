import { describe, it, expect } from 'vitest';
import { VERSION } from '../src/index';
import pkg from '../package.json' with { type: 'json' };

describe('smoke', () => {
  it('runs in a happy-dom environment', () => {
    expect(typeof document).toBe('object');
    expect(typeof HTMLCanvasElement).toBe('function');
  });

  it('exports the package.json version', () => {
    expect(VERSION).toBe(pkg.version);
  });
});
