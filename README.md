# nanocharts

Lightweight SVG charts. Zero dependencies, typed. Line, bar & pie.

- **~8.3 KB** brotli (JS ~7.7 KB + CSS ~0.6–0.7 KB), ~20 KB + 2–3.5 KB minified
- **Fast** — a small chart takes under 0.5 ms, three lines of 10,000 points about 3–4 ms (measured on a Mac, without the hidden table)
- **Pure SVG, no inline styles** — labels and tooltip are SVG positioned with attributes, so charts work under a strict Content-Security-Policy (with `require-trusted-types-for 'script'`, allow the policy: `trusted-types nanocharts`; add `'allow-duplicates'` if the page loads two copies)
- **Matches your framework** — stylesheets for Bootstrap 5.3, Bootstrap 6 and Tailwind CSS that use the framework's own colours, and a general one for everything else
- **Readable axes** — "nice" ticks (0, 10, 20…), locale-formatted numbers, category labels thinned automatically so they never overlap, padding sized to fit the labels
- **Accessible** — a visually hidden data table with the numbers (or an `aria-label` when it is off), and default colours with at least 3:1 contrast in light and dark mode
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

```js
import { NanoLineChart, NanoBarChart, NanoPieChart } from '@anvme/nanocharts';
import '@anvme/nanocharts/style.css'; // or the one for your framework, see below
```

### Choose a stylesheet

Use **one** of them. The script is the same for all.

| Your page uses | Stylesheet | Lines, bars and slices | Grid, text and tooltip |
|---|---|---|---|
| Bootstrap 5.3 | `style.bootstrap5.css` | Bootstrap's blue, green, red, cyan, orange, purple, teal, pink | Bootstrap's |
| Bootstrap 6 (alpha) | `style.bootstrap6.css` | Bootstrap's blue, green, red, cyan, orange, violet, lime, pink | Bootstrap's |
| Tailwind CSS | `style.tailwind.css` | Tailwind's blue, emerald, red, cyan, orange, violet, lime, pink | Tailwind's grays |
| Anything else | `style.css` | Our own palette | Neutral grays |

You don't need to set `colors`. After the 8th series the colours start again.

Each one also exists minified, for example `style.bootstrap5.min.css`.

### CDN

```html
<!-- one of these -->
<link href="https://cdn.jsdelivr.net/npm/@anvme/nanocharts@1.1.0/dist/style.min.css" rel="stylesheet">
<link href="https://cdn.jsdelivr.net/npm/@anvme/nanocharts@1.1.0/dist/style.bootstrap5.min.css" rel="stylesheet">
<link href="https://cdn.jsdelivr.net/npm/@anvme/nanocharts@1.1.0/dist/style.bootstrap6.min.css" rel="stylesheet">
<link href="https://cdn.jsdelivr.net/npm/@anvme/nanocharts@1.1.0/dist/style.tailwind.min.css" rel="stylesheet">

<script src="https://cdn.jsdelivr.net/npm/@anvme/nanocharts@1.1.0/dist/nanocharts.min.global.js"></script>
```

With Tailwind 4 you can also import it in your CSS file:

```css
@import "tailwindcss";
@import "@anvme/nanocharts/style.tailwind.css";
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

Set any of these on `:root`, on a container or on the chart. They work with every stylesheet.

| Property | Used for |
|---|---|
| `--chart-1` … `--chart-8` | Default series colours |
| `--chart-grid`, `--chart-zero-line` | Grid and zero line |
| `--chart-text`, `--chart-title` | Tick labels, axis titles |
| `--chart-tooltip-bg`, `--chart-tooltip-color` | Tooltip |
| `--chart-indicator-stroke` | Outline of the hovered point or slice |
| `--chart-indicator-bar-fill` | Overlay on the hovered bar |

### Framework colours

The Bootstrap and Tailwind stylesheets read the framework's CSS variables, so charts follow your changes to them. The shades are chosen to stay readable (at least 3:1 contrast with the framework's default colours):

- **Bootstrap 5.3** has one shade per colour. It is mixed with a quarter of black in light mode and of white in dark mode, so the blue is a little darker than `--bs-blue`. Browsers without `color-mix()` (before Chrome 111, Firefox 113 and Safari 16.2) show our own palette.
- **Bootstrap 6** has 13 shades: 600 or 700 in light mode, 400 in dark mode.
- **Tailwind**: 600 in light mode, 400 in dark mode.

For the exact colours, or others, set `--chart-1` … `--chart-8`:

```css
/* Bootstrap 5.3, unchanged */
:root { --chart-1: var(--bs-blue); --chart-2: var(--bs-green); }

/* Bootstrap 6, theme colours */
:root { --chart-1: var(--bs-primary-base); --chart-2: var(--bs-success-base); }
```

Or give one chart the text colour of its container: `colors: ['currentColor']` with `class="text-primary"` (Bootstrap 5.3), `fg-primary` (Bootstrap 6) or `text-blue-600` (Tailwind).

shadcn/ui also uses `--chart-1` … `--chart-5`, so charts pick those up. If yours hold bare HSL numbers (Tailwind 3 setups), pass `colors: ['hsl(var(--chart-1))', …]`.

### Custom Bootstrap builds

A Bootstrap you compile yourself may not have every colour:

| Your build | What charts show |
|---|---|
| A colour is changed (`$green: …`) | Your colour |
| A colour is removed from `$colors` | Our own colour for that series, Bootstrap's for the others |
| Bootstrap 6 from source, without the `bs-` prefix | Works, the names are read with and without it |
| Bootstrap 5 with another `$prefix` | Nothing is found: series use our palette, and text and grid stay in light colours even in dark mode. Use `style.css` instead, it follows `data-bs-theme` too |

To see what your build has, look for `--bs-blue` (Bootstrap 5) or `--bs-blue-600` (Bootstrap 6) in its CSS.

## Dark mode

| Stylesheet | Dark when | Force a mode, on the page or any part of it |
|---|---|---|
| `style.bootstrap5.css` | Bootstrap is dark | `data-bs-theme="dark"` / `"light"` |
| `style.bootstrap6.css` | Bootstrap is dark (by default the system setting) | `data-bs-theme="dark"` / `"light"` |
| `style.tailwind.css`, `style.css` | The system is dark | class `dark` / `light` or `chart-dark` / `chart-light`, or `data-theme` / `data-bs-theme` = `"dark"` / `"light"` |

If your Tailwind site switches with a `dark` class, set `light` on `<html>` in light mode. Otherwise charts are dark for visitors whose system is dark.

## Many charts on a page

The hidden data table is most of a chart's memory: 30 charts of 2 × 100 points keep about 17 MB with it and 3 MB without (measured in Chrome). On dashboards that show the numbers elsewhere, use `table: false` and give each chart an `ariaLabel`.

## Browser support

Tested in current Chrome, Firefox and Safari, and on iPhone and iPad. `style.bootstrap6.css` needs `light-dark()` (Chrome 123, Firefox 120, Safari 17.5), like Bootstrap 6 itself. No Internet Explorer.

## Upgrading from 1.0

- `import` no longer sets `window.NanoLineChart`, `window.NanoBarChart` and `window.NanoPieChart`. Use the named imports, or `import '@anvme/nanocharts/iife'` if you need the globals. The CDN script still sets them.
- The default colours changed, and depend on the stylesheet. Set `--chart-1` … `--chart-8` or `colors` to keep your own.
- `strokeWidth` now works together with the stylesheet, so charts that already set it may look different.
- Drawing with empty data now clears the container. Before, it did nothing.
- Labels and the tooltip are SVG now, and the hidden data table is on by default (up to 500 rows).
- There are separate stylesheets for Bootstrap and Tailwind. `style.css` still works on any page.

## License

MIT
