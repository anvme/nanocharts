import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { compile } from 'tailwindcss';
import { test, expect, type Page } from '@playwright/test';

// Each stylesheet together with the real framework it is made for.
const require = createRequire(join(process.cwd(), 'package.json'));
const bootstrap = (name: string) => readFileSync(`node_modules/${name}/dist/css/bootstrap.css`, 'utf8');

/** What Tailwind outputs for a page that uses `classes` and imports our stylesheet if `ours`. */
const tailwind = async (options: { dark?: string; ours?: boolean; theme?: string } = {}) => {
  const root = dirname(require.resolve('tailwindcss/package.json'));
  const source = '@import "tailwindcss";\n' + (options.ours ? '@import "nanocharts";\n' : '')
    + (options.dark ? `@custom-variant dark (&:where(${options.dark}, ${options.dark} *));\n` : '') + (options.theme || '');
  const compiler = await compile(source, {
    base: root,
    loadStylesheet: async id => {
      const path = id === 'nanocharts' ? 'dist/style.tailwind.css' : join(root, 'index.css');
      return { path, base: root, content: readFileSync(path, 'utf8') };
    },
  });
  return compiler.build(['bg-white', 'dark:bg-gray-900', 'p-4']);
};

const open = async (page: Page, body: string, styles: string[]) => {
  await page.setContent(`<!DOCTYPE html><html><body>${body}</body></html>`);
  for (const content of styles) await page.addStyleTag({ content });
  await page.addScriptTag({ path: 'dist/nanocharts.global.js' });
};
const ours = (name: string) => readFileSync(`dist/style${name}.css`, 'utf8');

/** Draws a chart in `selector` and returns its colours as [r, g, b], next to those of the given CSS colours there. */
const colours = (page: Page, selector: string, expected: Record<string, string>) => page.evaluate(async ({ selector, expected }) => {
  const el = document.querySelector<HTMLElement>(selector)!;
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgb = (colour: string) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1, 1); ctx.fillStyle = colour; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).join(); };
  window.NanoBarChart(el, { data: [[-1, 2, 3]], labels: ['a', 'b', 'c'], yLabel: 'Title', width: 300, height: 200 });
  el.dispatchEvent(new MouseEvent('mousemove', { clientX: el.getBoundingClientRect().left + 200, clientY: el.getBoundingClientRect().top + 120 }));
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const read = (q: string, k: 'fill' | 'stroke') => rgb(getComputedStyle(el.querySelector(q)!)[k]);
  const drawn: Record<string, string> = {
    grid: read('.chart-grid', 'stroke'), text: read('.chart-tick', 'fill'), title: read('.chart-title', 'fill'), zero: read('.chart-zero', 'stroke'),
    tooltip: read('.chart-tooltip-bg', 'fill'), surface: read('.chart-tooltip-text', 'fill'),
  };
  const wanted: Record<string, string> = {};
  const probe = el.appendChild(document.createElement('i'));
  for (const k in expected) { probe.style.color = ''; probe.style.color = expected[k]; wanted[k] = rgb(getComputedStyle(probe).color); }
  return { drawn, wanted };
}, { selector, expected });

const nested = '<div id="auto"></div><div data-bs-theme="dark"><div id="dark"></div><div data-bs-theme="light"><div id="light"></div></div></div>';

for (const [name, file, tokens] of [
  ['bootstrap', '.bootstrap5', { grid: '--bs-border-color', text: '--bs-secondary-color', title: '--bs-emphasis-color', zero: '--bs-tertiary-color', tooltip: '--bs-emphasis-color', surface: '--bs-body-bg' }],
  ['bootstrap-6', '.bootstrap6', { grid: '--bs-border-color', text: '--bs-fg-3', title: '--bs-fg-1', zero: '--bs-fg-4', tooltip: '--bs-fg-1', surface: '--bs-bg-body' }],
] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`${name}: every colour is Bootstrap's own, also in nested themes (system ${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, nested, [bootstrap(name), ours(file)]);
      const expected = Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, `var(${v})`]));
      const seen: string[] = [];
      for (const id of ['#auto', '#dark', '#light']) {
        const { drawn, wanted } = await colours(page, id, expected);
        expect(drawn, id).toEqual(wanted);
        seen.push(drawn.surface);
      }
      expect(seen[1]).not.toBe('255,255,255');
    });
  }
}

const TW = {
  light: { grid: '#e5e7eb', text: '#6a7282', title: '#101828', zero: '#99a1af', tooltip: '#101828', surface: '#fff' },
  dark: { grid: '#364153', text: '#99a1af', title: '#f3f4f6', zero: '#6a7282', tooltip: '#f3f4f6', surface: '#101828' },
};
/** Tailwind's colours are oklch: allow for rounding. */
const close = (a: Record<string, string>, b: Record<string, string>) => {
  for (const k in b) a[k].split(',').forEach((v, i) => expect(Math.abs(Number(v) - Number(b[k].split(',')[i])), `${k}: ${a[k]} / ${b[k]}`).toBeLessThanOrEqual(3));
};

for (const imported of [false, true]) {
  test(`tailwind: its own grays, dark by system, class or attribute (${imported ? 'imported into the Tailwind file' : 'as a separate file'})`, async ({ page }) => {
    const css = await tailwind({ ours: imported });
    await open(page, '<div id="auto"></div><div class="dark"><div id="class"></div><div class="light"><div id="back"></div></div></div><div data-theme="dark"><div id="attr"></div></div>', imported ? [css] : [css, ours('.tailwind')]);
    for (const [scheme, id, mode] of [['light', '#auto', 'light'], ['dark', '#auto', 'dark'], ['light', '#class', 'dark'], ['light', '#attr', 'dark'], ['dark', '#back', 'light']] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const { drawn, wanted } = await colours(page, id, TW[mode]);
      close(drawn, wanted);
    }
  });
}

test('tailwind: a changed gray scale is followed', async ({ page }) => {
  await open(page, '<div id="c"></div>', [await tailwind({ ours: true, theme: '@theme { --color-gray-500: #123456; }' })]);
  expect((await colours(page, '#c', {})).drawn.text).toBe('18,52,86');
});

test('general: dark by system, class or attribute, and forced light on a dark system', async ({ page }) => {
  await open(page, '<div id="auto"></div><div class="chart-dark"><div id="dark"></div><div class="chart-light"><div id="light"></div></div></div><div data-bs-theme="dark"><div id="bs"></div></div>', [ours('')]);
  const text = async (id: string) => (await colours(page, id, {})).drawn.text;
  const light = '102,102,102', dark = '139,148,158';
  expect([await text('#auto'), await text('#dark'), await text('#light'), await text('#bs')]).toEqual([light, dark, light, dark]);
  await page.emulateMedia({ colorScheme: 'dark' });
  expect([await text('#auto'), await text('#light')]).toEqual([dark, light]);
  await page.evaluate(() => { document.documentElement.className = 'light'; });
  expect(await text('#auto')).toBe(light);
});

for (const file of ['', '.bootstrap5', '.bootstrap6', '.tailwind']) {
  test(`style${file}.css: --chart-* can be set on the page, a container or the chart`, async ({ page }) => {
    await open(page, '<div id="a"></div><div id="b"></div><div id="d"></div>', [ours(file), ':root { --chart-text: rgb(1, 2, 3) } #b { --chart-text: rgb(4, 5, 6) } #d .chart { --chart-text: rgb(7, 8, 9) }']);
    const text = async (id: string) => (await colours(page, id, {})).drawn.text;
    expect([await text('#a'), await text('#b'), await text('#d')]).toEqual(['1,2,3', '4,5,6', '7,8,9']);
  });

  test(`style${file}.min.css has the same rules`, async ({ page }) => {
    const rules = async (path: string) => {
      await page.setContent('<!DOCTYPE html>');
      await page.addStyleTag({ path });
      return page.evaluate(() => [...document.styleSheets[0].cssRules].map(r => r.cssText.replace(/\s+/g, '')));
    };
    const full = await rules(`dist/style${file}.css`);
    expect(full.length).toBeGreaterThan(15);
    expect(await rules(`dist/style${file}.min.css`)).toEqual(full);
  });
}

/** Draws 8 lines without `colors`; returns each colour and its contrast to the background of the element's parent. */
const lines = (page: Page, selector: string, expected: string[] = []) => page.evaluate(({ selector, expected }) => {
  const el = document.querySelector<HTMLElement>(selector)!;
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgb = (colour: string) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 1, 1); ctx.fillStyle = colour; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const light = (c: number[]) => { const [r, g, b] = c.map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  window.NanoLineChart(el, { data: Array.from({ length: 8 }, (_, i) => [i, i + 1]), labels: ['a', 'b'], width: 300 });
  const drawn = [...el.querySelectorAll('.chart-series')].map(e => rgb(getComputedStyle(e).stroke));
  const back = light(rgb(getComputedStyle(el.parentElement!).backgroundColor));
  const contrast = drawn.map(c => (Math.max(light(c), back) + 0.05) / (Math.min(light(c), back) + 0.05));
  const probe = el.appendChild(document.createElement('i'));
  const wanted = expected.map(c => { probe.style.color = ''; probe.style.color = c; return rgb(getComputedStyle(probe).color).join(); });
  return { drawn: drawn.map(c => c.join()), wanted, lowest: Math.min(...contrast) };
}, { selector, expected });

const both = (background: string) => ['light', 'dark'].map(m => `<div class="${m}" data-bs-theme="${m}" style="background:${background}"><div id="${m}"></div></div>`).join('');
const OURS = ['50,115,214', '0,145,122', '222,68,55', '0,134,168', '194,106,0', '138,95,214', '95,138,0', '201,71,143'];

test.describe("series use the framework's own colours", () => {
  test('bootstrap 5', async ({ page }) => {
    await open(page, both('var(--bs-body-bg)'), [bootstrap('bootstrap'), ours('.bootstrap5')]);
    const native = ['blue', 'green', 'red', 'cyan', 'orange', 'purple', 'teal', 'pink'].map(c => `color-mix(in srgb, var(--bs-${c}) 75%, var(--bs-emphasis-color))`);
    for (const id of ['#light', '#dark']) {
      const r = await lines(page, id, native);
      expect(r.drawn).toEqual(r.wanted);
      expect(new Set(r.drawn).size).toBe(8);
      expect(r.lowest, id).toBeGreaterThanOrEqual(3);
    }
  });

  test('bootstrap 6', async ({ page }) => {
    await open(page, both('var(--bs-bg-body)'), [bootstrap('bootstrap-6'), ours('.bootstrap6')]);
    const names = ['blue', 'green', 'red', 'cyan', 'orange', 'violet', 'lime', 'pink'];
    for (const [id, steps] of [['#light', [600, 700, 600, 700, 700, 600, 700, 600]], ['#dark', Array(8).fill(400)]] as const) {
      const r = await lines(page, id, names.map((c, i) => `var(--bs-${c}-${steps[i]})`));
      expect(r.drawn).toEqual(r.wanted);
      expect(new Set(r.drawn).size).toBe(8);
      expect(r.lowest, id).toBeGreaterThanOrEqual(3);
    }
  });

  test('tailwind', async ({ page }) => {
    await open(page, both('var(--back)'), [await tailwind({ ours: true, theme: '@theme { --color-blue-600: #0000fe; }' }), '.light { --back: #fff } .dark { --back: #101828 }']);
    const light = await lines(page, '#light'), dark = await lines(page, '#dark');
    expect(light.drawn[0]).toBe('0,0,254');
    for (const r of [light, dark]) { expect(new Set(r.drawn).size).toBe(8); expect(r.lowest).toBeGreaterThanOrEqual(3); }
    expect(dark.drawn).not.toEqual(light.drawn);
  });

  test('general: our own', async ({ page }) => {
    await open(page, both('#fff'), [ours('')]);
    expect((await lines(page, '#light')).drawn).toEqual(OURS);
  });
});

test.describe('custom Bootstrap builds', () => {
  for (const [name, file, vars] of [
    ['bootstrap', '.bootstrap5', ['--bs-blue']],
    ['bootstrap-6', '.bootstrap6', ['--bs-blue-400', '--bs-blue-600']],
  ] as const) {
    const without = (css: string, replacement: (v: string) => string) => vars.reduce((all, v) => all.replace(new RegExp(`(^|[\\s{;])${v}:[^;}]*;`, 'g'), `$1${replacement(v)}`), css);

    test(`${name}: a missing colour is replaced by ours, the others stay`, async ({ page }) => {
      await open(page, both('#fff'), [bootstrap(name), ours(file)]);
      const full = (await lines(page, '#light')).drawn;
      await open(page, both('#fff'), [without(bootstrap(name), () => ''), ours(file)]);
      const { drawn } = await lines(page, '#light');
      expect(drawn[0]).toBe(OURS[0]);
      expect(drawn.slice(1)).toEqual(full.slice(1));
    });

    test(`${name}: a changed colour is followed`, async ({ page }) => {
      await open(page, both('#fff'), [without(bootstrap(name), v => `${v}: #800080;`), ours(file)]);
      const { drawn, wanted } = await lines(page, '#light', [name === 'bootstrap' ? 'color-mix(in srgb, #800080 75%, #000)' : '#800080']);
      expect(drawn[0]).toBe(wanted[0]);
    });

    test(`${name}: colors and --chart-1 still win`, async ({ page }) => {
      await open(page, '<div id="c"></div>', [bootstrap(name), ours(file), ':root { --chart-1: rgb(1, 2, 3) }']);
      const { drawn } = await lines(page, '#c');
      expect(drawn[0]).toBe('1,2,3');
      expect(drawn[1]).not.toBe(OURS[1]);
      const own = await page.evaluate(() => { window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'], colors: ['rgb(9, 8, 7)'] }); return getComputedStyle(document.querySelector('.chart-series')!).stroke; });
      expect(own).toBe('rgb(9, 8, 7)');
    });
  }
});
