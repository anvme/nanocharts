import type { ChartHandle, Drawing, HoverHandlers, TooltipLines } from './shared';
import {
  dataTable, esc, maxWidth, mount, num, numberFormatter, palette, readLabels, SVG_NS, svgOpen, svgTooltip, textMeasurer,
  toNumbers, useTable
} from './shared';
import { drawKeys, placeKeys } from './key';
import type { Key } from './key';
import { legendOf } from './axes';

/**
 * Configuration for a pie chart instance.
 */
export interface PieChartConfig {
  /** One numeric value per slice. Missing (`null`) and negative values get no slice. */
  data: (number | null | undefined)[];
  /** Label per slice. Must match data length. */
  labels: string[];
  /** Color per slice: any CSS colour or `var(--token)`. Defaults to `--chart-1`… */
  colors?: string[];
  /** Chart width in pixels. Defaults to container's clientWidth or 350. */
  width?: number;
  /** Chart height in pixels. Defaults to the width (square), plus the legend. */
  height?: number;
  /** Donut mode (hollow center). Default false. */
  donut?: boolean;
  /** Donut ring thickness in pixels. Default 60. */
  donutWidth?: number;
  /** Show labels outside slices. Default true. */
  showLabels?: boolean;
  /** Show the names of the slices above the pie; with `value`, also their number or percentage. Default false. */
  legend?: boolean | { value?: 'value' | 'percent' };
  /** Enable hover tooltip. Default true. */
  hover?: boolean;
  /** BCP 47 locale for numbers and percentages. Defaults to the browser's. */
  locale?: string;
  /** Formats a slice value for the tooltip and table. Overrides `locale`. */
  formatValue?: (value: number) => string;
  /** Custom tooltip text: return one string per line, or an empty array for no tooltip. */
  formatTooltip?: (label: string, value: number, percent: number) => TooltipLines;
  /** Accessible name: caption of the hidden data table, or the SVG's aria-label when `table` is false. */
  ariaLabel?: string;
  /** Render a visually hidden data table with the numbers. Default: up to 50 rows; `true` forces it. */
  table?: boolean;
  /** Font size of labels and tooltip in px. Default 12. */
  fontSize?: number;
}

var TWO_PI = Math.PI * 2;

/**
 * Creates a high-performance SVG pie/donut chart inside the specified container (id or element).
 */
export function NanoPieChart(target: string | HTMLElement, config: PieChartConfig): ChartHandle {
  return mount(target, config.width, 350, num(config.height, 0, 1) > 0, function (container, width) { return draw(container, width, config); });
}

function draw(container: HTMLElement, chartWidth: number, config: PieChartConfig): Drawing | null {
  var colors = palette(config.colors);
  var isDonut = config.donut === true;
  var donutWidth = num(config.donutWidth, 60, 0);
  var showLabels = config.showLabels !== false;
  var hoverEnabled = config.hover !== false;
  var fontSize = num(config.fontSize, 12, 1);
  var pct = new Intl.NumberFormat(config.locale, { style: 'percent', maximumFractionDigits: 0 });
  var pct1 = new Intl.NumberFormat(config.locale, { style: 'percent', maximumFractionDigits: 1 });

  var measure = textMeasurer(container, fontSize);
  var sliceCount = Math.min(config.data.length, config.labels.length);
  if (!sliceCount) return null;
  var labels = readLabels(config.labels, sliceCount);
  var data = toNumbers(config.data, sliceCount); // NaN = missing
  var withTable = useTable(config.table, sliceCount);
  var i: number;

  // ── Phase 1: Pure math (zero DOM) ──
  // Missing and negative values have no slice
  function amount(s: number): number { return data[s] > 0 ? data[s] : 0; }
  var total = 0, largest = 0;
  for (i = 0; i < sliceCount; i++) { total += amount(i); largest = Math.max(largest, amount(i)); }
  var unit = 1;
  if (total === Infinity) { // too large to add up: count in parts of the largest
    unit = largest;
    for (total = 0, i = 0; i < sliceCount; i++) total += amount(i) / unit;
  }
  var fmt = numberFormatter(config.locale, config.formatValue);

  var startAngles = new Float64Array(sliceCount);
  var endAngles = new Float64Array(sliceCount);
  var shares = new Float64Array(sliceCount); // 0–1
  var angle = -Math.PI / 2; // start at 12 o'clock
  var labelTexts: string[] = [];

  for (i = 0; i < sliceCount; i++) {
    startAngles[i] = angle;
    shares[i] = total > 0 ? amount(i) / unit / total : 0;
    angle += shares[i] * TWO_PI;
    endAngles[i] = angle;
    labelTexts.push(labels[i] + ' ' + pct.format(shares[i]));
  }

  var keys: Key[] = [];
  var legend = legendOf(config.legend), numbers = legend && legend.value;
  if (legend)
    for (i = 0; i < sliceCount; i++) if (amount(i)) keys.push({
      mark: 'square', text: labels[i], color: colors[i % colors.length],
      value: numbers === 'value' ? fmt(data[i]) : numbers === 'percent' ? pct1.format(shares[i]) : undefined
    });
  var top = placeKeys(keys, chartWidth, 0, 0.5, Math.floor(num(config.height, chartWidth, 1) / 2 / (fontSize + 8)), measure) * (fontSize + 8); // the pie is below the legend
  var chartHeight = num(config.height, chartWidth + top, 1);

  // Radius leaves room for the outside labels that are drawn (measured, not guessed)
  function hasLabel(s: number): boolean { return shares[s] > 0.0499999; } // no labels for tiny slices
  var centerX = chartWidth / 2;
  var halfHeight = Math.max(0, chartHeight - top) / 2;
  var centerY = top + halfHeight;
  var labelGap = 10;
  var outside = showLabels ? Math.min(centerX - maxWidth(labelTexts.filter(function (_, s) { return hasLabel(s); }), measure) - labelGap - 4, halfHeight - fontSize - labelGap - 4) : 0;
  if (outside < Math.max(20, Math.min(centerX, halfHeight) / 4)) showLabels = false; // too small for labels: a larger pie without them
  var outerR = Math.max(showLabels ? outside : Math.min(centerX, halfHeight) - 10, 20);
  var innerR = !isDonut ? 0 : outerR > donutWidth ? outerR - donutWidth : outerR / 3; // small donuts keep their hole

  function point(r: number, a: number): string {
    return (centerX + r * Math.cos(a)).toFixed(2) + ',' + (centerY + r * Math.sin(a)).toFixed(2);
  }
  // In two halves: one arc can't go (almost) all the way round, as its ends would meet
  function arc(r: number, from: number, to: number): string {
    var flags = 'A' + r + ',' + r + ' 0 0 ' + (to > from ? 1 : 0) + ' ';
    return flags + point(r, (from + to) / 2) + flags + point(r, to);
  }
  function slicePath(s: number): string {
    var from = startAngles[s], to = endAngles[s];
    var outer = point(outerR, from) + arc(outerR, from, to);
    if (to - from > TWO_PI - 1e-9) // the only slice: no edges
      return 'M' + outer + 'Z' + (innerR ? 'M' + point(innerR, to) + arc(innerR, to, from) + 'Z' : '');
    return innerR
      ? 'M' + outer + 'L' + point(innerR, to) + arc(innerR, to, from) + 'Z'
      : 'M' + centerX.toFixed(2) + ',' + centerY.toFixed(2) + 'L' + outer + 'Z';
  }

  // Accessible name without a table: the largest slices first
  function describe(): string {
    var drawn: number[] = [];
    for (var s = 0; s < sliceCount; s++) if (shares[s]) drawn.push(s);
    drawn.sort(function (a, b) { return shares[b] - shares[a]; });
    return drawn.slice(0, 10).map(function (s) { return labels[s] + ' ' + pct1.format(shares[s]); }).join(', ')
      + (drawn.length > 10 ? '… (' + drawn.length + ')' : '') || '–';
  }

  // ── Phase 2: Build SVG string ──
  var svgMarkup = svgOpen(chartWidth, chartHeight, fontSize, config.ariaLabel || (withTable ? '' : describe()), withTable);

  for (i = 0; i < sliceCount; i++) {
    if (!shares[i]) continue;
    svgMarkup += '<path d="' + slicePath(i) + '" fill="' + esc(colors[i % colors.length]) + '" class="chart-slice"' + (isDonut ? ' fill-rule="evenodd"' : '') + '/>';
  }

  // ── Phase 3: Labels (SVG text, anchored away from the pie) ──
  if (showLabels) {
    var labelR = outerR + labelGap;
    var placed: number[][] = []; // left, right and middle of the labels so far
    var lineHeight = fontSize * 1.2;
    for (i = 0; i < sliceCount; i++) {
      if (!hasLabel(i)) continue;
      var midAngle = (startAngles[i] + endAngles[i]) / 2;
      var cos = Math.cos(midAngle), sin = Math.sin(midAngle);
      var lx = centerX + labelR * cos;
      var ly = centerY + labelR * sin + sin * fontSize * 0.4;
      var anchor = cos > 0.15 ? 'start' : cos < -0.15 ? 'end' : 'middle';
      var size = measure(labelTexts[i]);
      var left = anchor === 'start' ? lx : anchor === 'end' ? lx - size : lx - size / 2;
      var collides = function (other: number[]) { return left < other[1] + 4 && left + size + 4 > other[0] && Math.abs(ly - other[2]) < lineHeight; };
      // Two small slices next to each other: move the second label away from the pie, or leave it out
      if (placed.some(collides)) {
        ly += sin < 0 ? -lineHeight : lineHeight;
        if (placed.some(collides) || ly < top + fontSize / 2 || ly > chartHeight - fontSize / 2) continue;
      }
      placed.push([left, left + size, ly]);
      svgMarkup += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" dy="0.32em" class="chart-tick"' +
        (anchor !== 'start' ? ' text-anchor="' + anchor + '"' : '') + '>' + esc(labelTexts[i]) + '</text>';
    }
  }

  svgMarkup += drawKeys(keys, fontSize) + '</svg>';

  // ── Phase 4: Hidden data table ──
  var table = '';
  if (withTable) {
    var rows: string[][] = [];
    for (var s = 0; s < sliceCount; s++)
      rows.push([labels[s], isNaN(data[s]) ? '–' : fmt(data[s]), isNaN(data[s]) ? '–' : pct1.format(shares[s])]);
    table = dataTable(config.ariaLabel || '', ['', 'Value', '%'], rows);
  }

  // ── Phase 5: Hover (runs after the SVG is on the page) ──
  function hover(svgEl: SVGSVGElement): HoverHandlers {
    var highlight: SVGPathElement | null = null;
    var tip = svgTooltip(svgEl, chartWidth, chartHeight, fontSize, measure);
    var lastSlice = -1;
    var lines: TooltipLines = [];

    function hide() {
      if (highlight) highlight.setAttribute('display', 'none');
      tip.hide();
      lastSlice = -1;
    }

    function move(mx: number, my: number) {
      var dx = mx - centerX, dy = my - centerY;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > outerR || dist < innerR) return hide();

      var hoverAngle = Math.atan2(dy, dx);
      if (hoverAngle < -Math.PI / 2) hoverAngle += TWO_PI; // match the [-π/2, 3π/2) range

      var hitSlice = -1;
      for (var s = 0; s < sliceCount; s++) {
        if (hoverAngle >= startAngles[s] && hoverAngle < endAngles[s]) { hitSlice = s; break; }
      }
      if (hitSlice === -1) return hide();

      var changed = hitSlice !== lastSlice;
      if (changed) {
        lines = config.formatTooltip
          ? config.formatTooltip(labels[hitSlice], data[hitSlice], shares[hitSlice] * 100)
          : [labels[hitSlice], fmt(data[hitSlice]) + ' (' + pct1.format(shares[hitSlice]) + ')'];
        lastSlice = hitSlice; // after the user's formatter: if it throws, the next move tries again
      }
      if (!highlight) {
        highlight = document.createElementNS(SVG_NS, 'path') as SVGPathElement;
        highlight.setAttribute('class', 'chart-indicator');
        if (isDonut) highlight.setAttribute('fill-rule', 'evenodd');
        svgEl.appendChild(highlight);
      }
      if (changed) highlight.setAttribute('d', slicePath(hitSlice));
      highlight.removeAttribute('display');

      tip.show(lines, mx, my - 6, 'above');
    }

    return { move: move, leave: hide };
  }

  return { svg: svgMarkup, table: table, hover: hoverEnabled ? hover : undefined };
}
