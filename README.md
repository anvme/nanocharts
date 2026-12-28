# nanocharts

Lightweight SVG charts. Zero dependencies, typed. Line, bar & pie.

- **~8.4 KB** brotli (JS ~7.8 KB + CSS ~0.6 KB), ~20 KB minified
- **< 0.5 ms** render time for a typical small chart (one series, 7 points), about 3–4 ms for 3 lines with 10,000 points each (without the hidden table) — `innerHTML` single-write
- **Pure SVG, no inline styles** — labels and tooltip are SVG positioned with attributes, so charts work under a strict Content-Security-Policy (with `require-trusted-types-for 'script'`, allow the policy: `trusted-types nanocharts`; add `'allow-duplicates'` if the page loads two copies)
- **Bootstrap-aware colours** — grid, labels and tooltip follow Bootstrap 6 / 5.3 tokens when present; series colours accept any CSS colour, `currentColor` or `var(--token)`
- **Readable axes** — "nice" ticks (0, 10, 20…), locale-formatted numbers, category labels thinned automatically so they never overlap, padding sized to fit the labels
- **Accessible** — a visually hidden data table with the numbers (or an `aria-label` when it is off), and default colours with at least 3:1 contrast in light and dark mode
- **Zero dependencies**
- **TypeScript** declarations included
- **Dark mode** via Bootstrap tokens, `prefers-color-scheme`, Tailwind `.dark`, or standalone
- **CSS custom properties** for full theming control
- **Lazy hover** — tooltip & indicator DOM created only on first interaction

**[Live Examples](https://anvme.github.io/nanocharts/examples.html)**

## Install

```bash
npm install @anvme/nanocharts
```

```js
import { NanoLineChart, NanoBarChart, NanoPieChart } from '@anvme/nanocharts';
import '@anvme/nanocharts/style.css';
```

### CDN

```html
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
| `table` | `boolean` | up to 500 rows | Visually hidden data table. `true` forces it for larger data, which makes rendering much slower |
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
| `colors` | `string[]` | brand palette | Color per series |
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
| `colors` | `string[]` | brand palette | Color per series |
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
| `colors` | `string[]` | brand palette | Color per slice |
| `width` | `number` | container width | Chart width in px |
| `height` | `number` | = width | Chart height in px |
| `donut` | `boolean` | `false` | Donut mode |
| `donutWidth` | `number` | `60` | Ring thickness in px |
| `locale`, `formatValue`, `ariaLabel`, `table`, `fontSize` | | | As for line & bar |
| `formatTooltip` | `(label, value, percent) => string[]` | label + value (%) | Tooltip lines |
| `showLabels` | `boolean` | `true` | Show labels outside slices |
| `hover` | `boolean` | `true` | Enable hover tooltip |

## Theming

Charts read CSS custom properties, which default to Bootstrap tokens when the page has them:

| Property | Used for |
|---|---|
| `--chart-1` … `--chart-8` | Default series colours |
| `--chart-grid`, `--chart-zero-line` | Grid and zero line |
| `--chart-text`, `--chart-title` | Tick labels, axis titles |
| `--chart-tooltip-bg`, `--chart-tooltip-color` | Tooltip |
| `--chart-indicator-bar-fill` | Hovered bar overlay |

To colour a single-series chart with a Bootstrap utility, pass `colors: ['currentColor']` and put e.g. `class="fg-primary"` (Bootstrap 6) or `text-primary` (5.3) on the container.

## Dark Mode

Charts auto-adapt via `prefers-color-scheme`. Force dark mode with:

```html
<html data-bs-theme="dark">   <!-- Bootstrap 5.3 -->
<html class="dark">            <!-- Tailwind -->
<div class="chart-dark">       <!-- Standalone -->
```

## Upgrading from 1.0

- `import` no longer sets `window.NanoLineChart`, `window.NanoBarChart` and `window.NanoPieChart`. Use the named imports, or `import '@anvme/nanocharts/iife'` if you need the globals. The CDN script still sets them.
- The default colours changed. Set `--chart-1` … `--chart-8` or `colors` to keep your own.
- `strokeWidth` now works together with the stylesheet, so charts that already set it may look different.
- Drawing with empty data now clears the container. Before, it did nothing.
- Labels and the tooltip are SVG now, and the hidden data table is on by default (up to 500 rows).

## License

MIT
