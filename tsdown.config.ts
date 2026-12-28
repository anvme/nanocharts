import { defineConfig, type UserConfig } from 'tsdown';

const base: UserConfig = {
  platform: 'browser',
  target: 'es2015',
  sourcemap: true,
  clean: false, // `npm run build` cleans once, before all builds start
  dts: false,
  report: false,
};

/** Script-tag builds. The names are public: CDN links point at them. */
const script = (name: string, minify: boolean): UserConfig => ({
  ...base,
  entry: { [name]: 'src/script.ts' },
  format: 'iife',
  minify,
  sourcemap: !minify,
  outputOptions: { entryFileNames: '[name].js' },
});

export default defineConfig([
  { ...base, entry: { index: 'src/index.ts' }, format: ['esm', 'cjs'], platform: 'neutral', dts: { sourcemap: false } },
  { ...base, entry: { 'index.min': 'src/index.ts' }, format: ['esm', 'cjs'], platform: 'neutral', minify: true, sourcemap: false },
  script('nanocharts.global', false),
  script('nanocharts.min.global', true),
]);
