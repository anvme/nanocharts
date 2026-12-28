# nanocharts

Lightweight SVG charts. Zero dependencies, typed. Line, bar & pie.

- **~8.5 KB** brotli, styles included
- **Fast** — a small chart takes under 0.5 ms, three lines of 10,000 points about 3–4 ms (measured on a Mac)
- **Pure SVG, no inline styles** — labels and tooltip are SVG positioned with attributes, so charts work under a strict Content-Security-Policy (with `require-trusted-types-for 'script'`, allow the policy: `trusted-types nanocharts`; add `'allow-duplicates'` if the page loads two copies)
- **Matches your framework** — one script for Bootstrap 5.3, Bootstrap 6 or Tailwind CSS that uses the framework's own colours and needs no stylesheet, and a general version for everything else
- **Readable axes** — "nice" ticks (0, 10, 20…), locale-formatted numbers, category labels thinned automatically so they never overlap, padding sized to fit the labels
- **Accessible** — screen readers get a hidden table with the numbers, or a short summary for charts with more than 50 rows, and default colours with at least 3:1 contrast in light and dark mode
- **Zero dependencies**
- **TypeScript** declarations included
- **Dark mode** — by system setting, class or attribute, also for a part of the page
- **CSS custom properties** to change any colour
- **Lazy hover** — tooltip & indicator DOM created only on first interaction

**[Live Examples](https://anvme.github.io/nanocharts/examples.html)**

## Install

```bash
npm install @anvme/nanocharts
```

### Choose a version

| Your page uses | npm | Script tag | Stylesheet |
|---|---|---|---|
| Bootstrap 5.3 | `@anvme/nanocharts/bootstrap5` | `nanocharts.bootstrap5.min.js` | – |
| Bootstrap 6 (alpha) | `@anvme/nanocharts/bootstrap6` | `nanocharts.bootstrap6.min.js` | – |
| Tailwind CSS | `@anvme/nanocharts/tailwind` | `nanocharts.tailwind.min.js` | – |
| Anything else | `@anvme/nanocharts` | `nanocharts.min.global.js` | `style.min.css` |

Use **one** of them. All have the same functions and options, and you don't need to set `colors`.

### npm

```js
// Bootstrap 5.3: nothing else to import
import { NanoLineChart, NanoBarChart, NanoPieChart } from '@anvme/nanocharts/bootstrap5';
```

```js
// Any other page
import { NanoLineChart, NanoBarChart, NanoPieChart } from '@anvme/nanocharts';
import '@anvme/nanocharts/style.css';
```

### CDN

```html
<!-- Bootstrap 5.3 -->
<script src="https://cdn.jsdelivr.net/npm/@anvme/nanocharts@1.1.0/dist/nanocharts.bootstrap5.min.js"></script>

<!-- or Bootstrap 6 -->
<script src="https://cdn.jsdelivr.net/npm/@anvme/nanocharts@1.1.0/dist/nanocharts.bootstrap6.min.js"></script>

<!-- or Tailwind CSS -->
<script src="https://cdn.jsdelivr.net/npm/@anvme/nanocharts@1.1.0/dist/nanocharts.tailwind.min.js"></script>

<!-- or any other page -->
<link href="https://cdn.jsdelivr.net/npm/@anvme/nanocharts@1.1.0/dist/style.min.css" rel="stylesheet">
<script src="https://cdn.jsdelivr.net/npm/@anvme/nanocharts@1.1.0/dist/nanocharts.min.global.js"></script>
```

## Usage

```html
<div id="chart" style="max-width: 600px"></div>

<script>
NanoLineChart('chart', {
  data: [[5, 12, 8, 20, 15, 25, 18]],
  labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  xLabel: 'Day',
  yLabel: 'Sales'
});
</script>
```

```js
NanoBarChart('chart', {
  data: [[40, 65, 30, 80, 55]],
  labels: ['Chrome', 'Firefox', 'Safari', 'Edge', 'Other'],
  xLabel: 'Browser',
  yLabel: 'Users'
});
```

```js
NanoPieChart('chart', {
  data: [40, 25, 20, 15],
  labels: ['Desktop', 'Mobile', 'Tablet', 'Other'],
  donut: true,
  donutWidth: 50
});
```

## API

`target` is a container id or an `HTMLElement`. Calling a chart again on the same container replaces it (listeners and the resize observer are not duplicated).

Every chart function returns a handle. Call `destroy()` to remove the chart with its listeners and resize observer, for example when a component unmounts:

```js
const chart = NanoLineChart('chart', config);
chart.destroy();
```

Without a `width`, the chart follows the width of its container. Line and bar charts (and pies with a `height`) far outside the viewport are redrawn when they are scrolled near.

### Long lines

When a straight line has many more points than pixels, only the first, lowest, highest and last value of every half pixel of the line are drawn (an area fill still uses them all). The picture is the same, the path is much shorter, and hover still uses every point. `smooth` has no effect where points are less than a pixel apart.

### Missing values

Use `null` for a missing value: the line gets a gap, no bar or slice is drawn, and the data table shows "–". `undefined`, `NaN` and `Infinity` are treated the same way. Negative values have no slice in a pie. If `data` and `labels` have different lengths, the extra items are ignored.

### Shared options (line & bar)

| Option | Type | Default | Description |
|---|---|---|---|
| `locale` | `string` | browser | Locale for tick, tooltip and table numbers |
| `formatValue` | `(v) => string` | `Intl.NumberFormat` | Custom number format (overrides `locale`) |
| `formatTooltip` | `(label, value, series) => string[]` | label + value | Tooltip lines; the first is bold when there are several. Lines wider than the chart are shortened. Return `[]` for no tooltip |
| `seriesLabels` | `string[]` | `Series N` | Series names (tooltip, data table) |
| `ariaLabel` | `string` | `''` | Table caption, or the SVG `aria-label` when there is no table (default: name, range and number of values of each series) |
| `table` | `boolean` | up to 50 rows | Hidden table with the numbers for screen readers. Larger charts get a short summary as `aria-label` instead. `true` forces the table, which takes about 5 KB of memory per row |
| `labelStep` | `number` | auto | Show every n-th category label |
| `tickCount` | `number` | `5` | Approximate number of value ticks |
| `fontSize` | `number` | `12` | Label and tooltip size in px (font family is inherited) |
| `padding` | `Partial<Padding>` | auto | Sides left out are sized to fit the labels |

### NanoLineChart(target, config)

| Option | Type | Default | Description |
|---|---|---|---|
| `data` | `(number \| null)[][]` | -- | Array of series |
| `labels` | `string[]` | -- | X-axis labels |
| `xLabel` | `string` | `''` | X-axis title |
| `yLabel` | `string` | `''` | Y-axis title |
| `colors` | `string[]` | `--chart-1` … `--chart-8` | Color per series |
| `width` | `number` | container width | Chart width in px |
| `height` | `number` | `350` | Chart height in px |
| `smooth` | `boolean` | `false` | Catmull-Rom spline smoothing |
| `areaFill` | `boolean` | `false` | Fill under lines |
| `areaOpacity` | `number` | `0.1` | Area fill opacity |
| `strokeWidth` | `number` | `2.5` | Line stroke width |
| `showTicks` | `boolean` | `true` | Show tick labels |
| `showGrid` | `boolean` | `true` | Show grid lines |
| `gridDashed` | `boolean` | `false` | Dashed grid lines |
| `hover` | `boolean` | `true` | Enable hover tooltip |

### NanoBarChart(target, config)

| Option | Type | Default | Description |
|---|---|---|---|
| `data` | `(number \| null)[][]` | -- | Array of series |
| `labels` | `string[]` | -- | Category labels |
| `xLabel` | `string` | `''` | X-axis title |
| `yLabel` | `string` | `''` | Y-axis title |
| `colors` | `string[]` | `--chart-1` … `--chart-8` | Color per series |
| `width` | `number` | container width | Chart width in px |
| `height` | `number` | `350` | Chart height in px |
| `stacked` | `boolean` | `false` | Stack series |
| `horizontal` | `boolean` | `false` | Horizontal bars |
| `barGap` | `number` | `0.2` | Gap between groups (0-1) |
| `barRadius` | `number` | `0` | Rounded outer end of each bar, px |
| `showTicks` | `boolean` | `true` | Show tick labels |
| `showGrid` | `boolean` | `true` | Show grid lines |
| `gridDashed` | `boolean` | `false` | Dashed grid lines |
| `hover` | `boolean` | `true` | Enable hover tooltip |

### NanoPieChart(target, config)

| Option | Type | Default | Description |
|---|---|---|---|
| `data` | `(number \| null)[]` | -- | Value per slice |
| `labels` | `string[]` | -- | Label per slice |
| `colors` | `string[]` | `--chart-1` … `--chart-8` | Color per slice |
| `width` | `number` | container width | Chart width in px |
| `height` | `number` | = width | Chart height in px |
| `donut` | `boolean` | `false` | Donut mode |
| `donutWidth` | `number` | `60` | Ring thickness in px |
| `locale`, `formatValue`, `ariaLabel`, `table`, `fontSize` | | | As for line & bar |
| `formatTooltip` | `(label, value, percent) => string[]` | label + value (%) | Tooltip lines |
| `showLabels` | `boolean` | `true` | Show labels outside slices |
| `hover` | `boolean` | `true` | Enable hover tooltip |

## Colours

Set any of these on `:root`, on a container or on the chart. They work with every version.

| Property | Used for |
|---|---|
| `--chart-1` … `--chart-8` | Default series colours |
| `--chart-grid`, `--chart-zero-line` | Grid and zero line |
| `--chart-text`, `--chart-title` | Tick labels, axis titles |
| `--chart-tooltip-bg`, `--chart-tooltip-color` | Tooltip |
| `--chart-indicator-stroke` | Outline of the hovered point or slice |
| `--chart-indicator-bar-fill` | Overlay on the hovered bar |

### Framework colours

The Bootstrap and Tailwind versions read the framework's CSS variables, so charts follow your changes to them. The shades are chosen to stay readable (at least 3:1 contrast with the framework's default colours):

| Version | Series colours, in order | Shade |
|---|---|---|
| Bootstrap 5.3 | blue, green, red, cyan, orange, purple, teal, pink | Bootstrap 5 has one per colour. It is mixed with a quarter of black in light mode and of white in dark mode, so the blue is a little darker than `--bs-blue` |
| Bootstrap 6 | blue, green, red, cyan, orange, violet, lime, pink | 600 or 700 in light mode, 400 in dark mode |
| Tailwind | blue, emerald, red, cyan, orange, violet, lime, pink | 600 in light mode, 400 in dark mode |

After the 8th series the colours start again. In browsers without `color-mix()` (before Chrome 111, Firefox 113 and Safari 16.2) the Bootstrap 5.3 version shows our own palette.

For the exact colours, or others, set `--chart-1` … `--chart-8`:

```css
/* Bootstrap 5.3, unchanged */
:root { --chart-1: var(--bs-blue); --chart-2: var(--bs-green); }

/* Bootstrap 6, theme colours */
:root { --chart-1: var(--bs-primary-base); --chart-2: var(--bs-success-base); }
```

Or give one chart the text colour of its container: `colors: ['currentColor']` with `class="text-primary"` (Bootstrap 5.3), `fg-primary` (Bootstrap 6) or `text-blue-600` (Tailwind).

shadcn/ui also uses `--chart-1` … `--chart-5`, so charts pick those up. If yours hold bare HSL numbers (Tailwind 3 setups), pass `colors: ['hsl(var(--chart-1))', …]`.

### Removing unused CSS

Tools like PurgeCSS can't break the charts: the Bootstrap and Tailwind versions need **no classes** of the framework, so there is nothing to put on a safelist. They only read colour variables.

PurgeCSS keeps variables unless you set `variables: true`. If you do, keep these for Bootstrap:

```js
safelist: { variables: [
  // Bootstrap 5.3
  /^--bs-(blue|green|red|cyan|orange|purple|teal|pink)$/,
  /^--bs-(border|secondary|tertiary|emphasis)-color$/, '--bs-body-bg',
  // Bootstrap 6
  /^--bs-(blue|green|red|cyan|orange|violet|lime|pink|gray|white|black)(-\d+)?$/,
  /^--bs-(border-color|fg-1|fg-3|fg-4|fg-body|bg-body)$/,
] }
```

Without them charts still work, but with our colours, and the Bootstrap 5.3 version keeps light-mode text in dark mode.

Tailwind only outputs the colours your page uses. The charts have Tailwind's default colours built in, so that is fine. If you changed a colour, put it in `@theme static { … }` so that charts see it.

If you use the general version and run `style.css` through such a tool, keep everything that starts with `chart`: `safelist: [/^chart/, 'dark', 'light']`. The charts add those classes later, so the tool can't find them in your HTML.

### Custom Bootstrap builds

A Bootstrap you compile yourself may not have every colour:

| Your build | What charts show |
|---|---|
| A colour is changed (`$green: …`) | Your colour |
| A colour is removed from `$colors` | Our own colour for that series, Bootstrap's for the others |
| Bootstrap 6 from source, without the `bs-` prefix | Works, the names are read with and without it |
| Bootstrap 5 with another `$prefix` | Nothing is found: series use our palette, and text and grid stay in light colours even in dark mode. Use the general version instead, it follows `data-bs-theme` too |

To see what your build has, look for `--bs-blue` (Bootstrap 5) or `--bs-blue-600` (Bootstrap 6) in its CSS.

## Dark mode

| Version | Dark when | Force a mode, on the page or any part of it |
|---|---|---|
| Bootstrap 5.3 | Bootstrap is dark | `data-bs-theme="dark"` / `"light"` |
| Bootstrap 6 | Bootstrap is dark (by default the system setting) | `data-bs-theme="dark"` / `"light"` |
| Tailwind, general | The system is dark | class `dark` / `light` or `chart-dark` / `chart-light`, or `data-theme` / `data-bs-theme` = `"dark"` / `"light"` |

If your Tailwind site switches with a `dark` class, set `light` on `<html>` in light mode. Otherwise charts are dark for visitors whose system is dark.

## Many charts on a page

The hidden table takes about 5 KB of memory per row, in every visitor's browser. That is why charts with more than 50 rows get a summary instead. On dashboards with many small charts that also show the numbers elsewhere, use `table: false` and give each chart an `ariaLabel`.

## Browser support

Tested in current Chrome, Firefox and Safari, and on iPhone and iPad. The Bootstrap 6 version needs `light-dark()` (Chrome 123, Firefox 120, Safari 17.5), like Bootstrap 6 itself. No Internet Explorer.

## Upgrading from 1.0

- `import` no longer sets `window.NanoLineChart`, `window.NanoBarChart` and `window.NanoPieChart`. Use the named imports, or `import '@anvme/nanocharts/iife'` if you need the globals. The CDN script still sets them.
- The default colours changed, and depend on the version you use. Set `--chart-1` … `--chart-8` or `colors` to keep your own.
- `strokeWidth` now works together with the stylesheet, so charts that already set it may look different.
- Drawing with empty data now clears the container. Before, it did nothing.
- Labels and the tooltip are SVG now, and the hidden data table is on by default (up to 50 rows).
- There are separate versions for Bootstrap and Tailwind that need no stylesheet of ours. `style.css` with the general script still works on any page.

## License

MIT
