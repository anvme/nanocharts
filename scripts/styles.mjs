// Writes the general stylesheet and the hand-written type files into dist.
import { copyFileSync, writeFileSync } from 'node:fs';
import { minify, stylesheet } from './themes.mjs';

const css = stylesheet('general');
writeFileSync('dist/style.css', css);
writeFileSync('dist/style.min.css', minify(css));

// TypeScript 6 and later check side-effect imports, also of stylesheets
writeFileSync('dist/style.d.ts', 'export {};\n');
copyFileSync('src/script-types.d.ts', 'dist/nanocharts.global.d.ts');
