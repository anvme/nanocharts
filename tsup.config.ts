import { defineConfig } from 'tsup';

export default defineConfig([
  // Unminified + types
  {
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    dts: true,
    splitting: false,
    sourcemap: true,
    clean: true,
    minify: false,
    target: 'es2015',
    outDir: 'dist',
    onSuccess: 'cp src/style.css dist/style.css && npx esbuild src/style.css --minify --outfile=dist/style.min.css',
  },
  // Minified (no types — already generated above)
  {
    entry: { 'index.min': 'src/index.ts' },
    format: ['esm', 'cjs'],
    dts: false,
    splitting: false,
    sourcemap: true,
    clean: false,
    minify: true,
    target: 'es2015',
    outDir: 'dist',
  },
  // IIFE for <script> tag (unminified)
  {
    entry: { 'nanocharts': 'src/script.ts' },
    format: ['iife'],
    dts: false,
    splitting: false,
    sourcemap: true,
    clean: false,
    minify: false,
    target: 'es2015',
    outDir: 'dist',
  },
  // IIFE for <script> tag (minified)
  {
    entry: { 'nanocharts.min': 'src/script.ts' },
    format: ['iife'],
    dts: false,
    splitting: false,
    sourcemap: true,
    clean: false,
    minify: true,
    target: 'es2015',
    outDir: 'dist',
  },
]);
