import { defineConfig } from 'tsup';
import pkg from './package.json' with { type: 'json' };

const shared = {
  dts: true,
  minify: false,
  sourcemap: false,
  target: 'es2022',
  define: { __CAVIMG_VERSION__: JSON.stringify(pkg.version) },
} as const;

export default defineConfig([
  { ...shared, entry: { index: 'src/index.ts' }, format: ['esm', 'iife'], globalName: 'Cavimg' },
  { ...shared, entry: { permutation: 'src/permutation.ts' }, format: ['esm'] },
]);
