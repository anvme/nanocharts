// Copies the hand-written files into dist and minifies the stylesheet.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

copyFileSync('src/style.css', 'dist/style.css');
copyFileSync('src/script-types.d.ts', 'dist/nanocharts.global.d.ts');
// TypeScript 6 and later check side-effect imports, also of stylesheets
writeFileSync('dist/style.d.ts', 'export {};\n');

// Enough for this stylesheet: no strings or data URLs whose spaces matter
const min = readFileSync('src/style.css', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ')
  .replace(/ ?([{};,]) ?/g, '$1')
  .replace(/: /g, ':')
  .replace(/;}/g, '}')
  .trim();
writeFileSync('dist/style.min.css', min + '\n');
