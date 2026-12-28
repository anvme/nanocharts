// Builds the stylesheets: the shared rules (src/style.css) plus the colours of one theme.
//   style.css             general, for any page
//   style.bootstrap5.css  follows Bootstrap 5.3
//   style.bootstrap6.css  follows Bootstrap 6
//   style.tailwind.css    follows Tailwind CSS
// The charts themselves are the same everywhere: the JavaScript knows nothing about frameworks.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';

const TOKENS = ['surface', 'grid', 'text', 'title', 'zero', 'tooltip', 'hover'];
const declare = values => TOKENS.map((name, i) => `  --nc-${name}: ${values[i]};`).concat(series(values[TOKENS.length] || [])).join('\n');
const series = colours => colours.map((colour, i) => `  --nc-${i + 1}: ${colour};`);

/** Two fixed sets of colours, chosen by the system setting or by a class or attribute on any ancestor. */
const lightAndDark = (light, dark) => `
/* Light: the default, or forced on any part of the page */
:root, :host, .light, .chart-light, [data-theme="light"], [data-bs-theme="light"] {
${declare(light)}
}

/* Dark: the system setting, unless the page says light */
@media (prefers-color-scheme: dark) {
  :root:not(.light, .chart-light, [data-theme="light"], [data-bs-theme="light"]), :host {
${declare(dark).replace(/^/gm, '  ')}
  }
}

/* Dark: forced on any part of the page */
.dark, .chart-dark, [data-theme="dark"], [data-bs-theme="dark"] {
${declare(dark)}
}
`;

/** Colours of a framework that switches its own variables: read where the chart is, so nested themes work. */
const variables = values => `
.chart {
${declare(values)}
}
`;

/** Bootstrap 5.3 has one shade per colour: mixed with black in light mode and white in dark mode to stay readable. */
const mixed = `
/* Series: Bootstrap's colours, readable on its light and dark background */
@supports (color: color-mix(in srgb, red, red)) {
  .chart {
${series(['blue', 'green', 'red', 'cyan', 'orange', 'purple', 'teal', 'pink'].map(c => `color-mix(in srgb, var(--bs-${c}) 75%, var(--bs-emphasis-color))`)).join('\n').replace(/^/gm, '  ')}
  }
}
`;

/** Bootstrap 6 has shades: a darker one in light mode, a lighter one in dark mode. */
const shade = (colour, step) => `var(--bs-${colour}-${step}, var(--${colour}-${step}))`;
const shades = [['blue', 600], ['green', 700], ['red', 600], ['cyan', 700], ['orange', 700], ['violet', 600], ['lime', 700], ['pink', 600]]
  .map(([colour, dark]) => `light-dark(${shade(colour, dark)}, ${shade(colour, 400)})`);

/** Tailwind: shade 600 in light mode, 400 in dark mode. */
const tailwind = [
  ['blue', '#155dfc', '#51a2ff'], ['emerald', '#009966', '#00d492'], ['red', '#e7000b', '#ff6467'], ['cyan', '#0092b8', '#00d3f2'],
  ['orange', '#f54900', '#ff8904'], ['violet', '#7f22fe', '#a684ff'], ['lime', '#5ea500', '#9ae600'], ['pink', '#e60076', '#fb64b6']];
const tailwindSeries = (step, index) => tailwind.map(colour => `var(--color-${colour[0]}-${step}, ${colour[index]})`);

const gray = (step, hex) => `var(--color-gray-${step}, ${hex})`;

const themes = {
  '': ['General: works on any page', lightAndDark(
    ['#fff', '#e0e0e0', '#666', '#333', '#999', 'rgb(0 0 0 / .85)', 'rgb(255 255 255 / .25)'],
    ['#1a1d20', '#2d333b', '#8b949e', '#c9d1d9', '#555d66', '#f0f6fc', 'rgb(255 255 255 / .15)'])],

  '.bootstrap5': ['Bootstrap 5.3', variables([
    'var(--bs-body-bg, #fff)', 'var(--bs-border-color, #dee2e6)', 'var(--bs-secondary-color, #6c757d)',
    'var(--bs-emphasis-color, #000)', 'var(--bs-tertiary-color, #adb5bd)', 'var(--bs-emphasis-color, #000)', 'rgb(255 255 255 / .2)']) + mixed],

  // The names without `bs-` are for Bootstrap 6 compiled from source
  '.bootstrap6': ['Bootstrap 6', variables([
    'var(--bs-bg-body, var(--bg-body, #fff))', 'var(--bs-border-color, var(--border-color, #e5e5e5))', 'var(--bs-fg-3, var(--fg-3, #666))',
    'var(--bs-fg-1, var(--fg-1, #333))', 'var(--bs-fg-4, var(--fg-4, #888))', 'var(--bs-fg-1, var(--fg-1, #333))', 'rgb(255 255 255 / .2)', shades])],

  // Tailwind 4 only outputs the variables a site uses, and Tailwind 3 has none: the fallbacks are its own colours
  '.tailwind': ['Tailwind CSS', lightAndDark(
    ['var(--color-white, #fff)', gray(200, '#e5e7eb'), gray(500, '#6a7282'), gray(900, '#101828'), gray(400, '#99a1af'), gray(900, '#101828'), 'rgb(255 255 255 / .25)', tailwindSeries(600, 1)],
    [gray(900, '#101828'), gray(700, '#364153'), gray(400, '#99a1af'), gray(100, '#f3f4f6'), gray(500, '#6a7282'), gray(100, '#f3f4f6'), 'rgb(255 255 255 / .15)', tailwindSeries(400, 2)])],
};

// Enough for these stylesheets: no strings or data URLs whose spaces matter
const minify = css => css
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ')
  .replace(/ ?([{};,]) ?/g, '$1')
  .replace(/: /g, ':')
  .replace(/;}/g, '}')
  .trim() + '\n';

const base = readFileSync('src/style.css', 'utf8');
for (const [suffix, [title, colours]] of Object.entries(themes)) {
  const css = `/* nanocharts, colours for: ${title} */\n${colours}\n${base}`;
  writeFileSync(`dist/style${suffix}.css`, css);
  writeFileSync(`dist/style${suffix}.min.css`, minify(css));
}

// TypeScript 6 and later check side-effect imports, also of stylesheets
writeFileSync('dist/style.d.ts', 'export {};\n');
copyFileSync('src/script-types.d.ts', 'dist/nanocharts.global.d.ts');
