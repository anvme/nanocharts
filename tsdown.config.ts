import { defineConfig, type UserConfig } from 'tsdown';
import { embedded } from './scripts/themes.mjs';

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

/** Charts with the styles of one framework inside: for bundlers, and as a script tag. */
const framework = (name: string): UserConfig[] => {
  const define = { __STYLES__: JSON.stringify(embedded(name)) };
  return [
    { ...base, entry: { [name]: 'src/framework.ts' }, format: ['esm', 'cjs'], platform: 'neutral', sourcemap: false, define },
    { ...script(`nanocharts.${name}.min`, true), entry: { [`nanocharts.${name}.min`]: 'src/framework-script.ts' }, define },
  ];
};

export default defineConfig([
  { ...base, entry: { index: 'src/index.ts' }, format: ['esm', 'cjs'], platform: 'neutral', dts: { sourcemap: false } },
  { ...base, entry: { 'index.min': 'src/index.ts' }, format: ['esm', 'cjs'], platform: 'neutral', minify: true, sourcemap: false },
  script('nanocharts.global', false),
  script('nanocharts.min.global', true),
  ...['bootstrap5', 'bootstrap6', 'tailwind'].flatMap(framework),
]);
