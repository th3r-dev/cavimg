import { defineConfig } from 'tsup';

const shared = { dts: true, minify: true, sourcemap: true, target: 'es2022' } as const;

export default defineConfig([
  { ...shared, entry: { index: 'src/index.ts' }, format: ['esm', 'iife'], globalName: 'Cavimg' },
  { ...shared, entry: { permutation: 'src/permutation.ts' }, format: ['esm'] },
]);
