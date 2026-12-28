import type { AxisOptions, ChartHandle, Drawing, HoverHandlers, Padding } from './shared';
import {
  allIntegers, categoryCount, dataTable, esc, labelStep, maxWidth, mount, niceTicks, num, numberFormatter,
  palette, ratio, summary, SVG_NS, svgOpen, svgText, svgTooltip, textMeasurer, toNumbers, useTable,
  valueDigits
} from './shared';

/**
 * Configuration for a bar chart instance.
 */
export interface BarChartConfig extends AxisOptions {
  /** Array of data series. Each inner array is one series of numeric values; `null` draws no bar. */
  data: (number | null | undefined)[][];
  /** Category labels. Must match the length of each data series. */
  labels: string[];
  /** X-axis title. */
  xLabel?: string;
  /** Y-axis title. */
  yLabel?: string;
  /** Colors for each series: any CSS colour, `currentColor` or `var(--token)`. Defaults to `--chart-1`… */
  colors?: string[];
  /** Chart width in pixels. Defaults to container's clientWidth or 600. */
  width?: number;
  /** Chart height in pixels. Defaults to 350. */
  height?: number;
  /** Stack series instead of grouping side-by-side. Default false. */
  stacked?: boolean;
  /** Horizontal bars (categories on Y-axis). Default false. */
  horizontal?: boolean;
  /** Gap between bar groups as fraction of group width (0–1). Default 0.2. */
  barGap?: number;
  /** Corner radius of the bar's outer end (the end away from the baseline), px. Default 0. */
  barRadius?: number;
  /** Show tick labels. Default true. */
  showTicks?: boolean;
  /** Show grid lines. Default true. */
  showGrid?: boolean;
  /** Dashed grid lines. Default false. */
  gridDashed?: boolean;
  /** Enable hover tooltip + indicator. Default true. */
  hover?: boolean;
  /** Chart padding {top, right, bottom, left}. Sides left out are sized automatically to fit the labels. */
  padding?: Partial<Padding>;
}

/** Bar outline: a rect, or a path with the outer end rounded. */
function barShape(x: number, y: number, w: number, h: number, r: number, end: 'top' | 'bottom' | 'left' | 'right'): string {
  var vertical = end === 'top' || end === 'bottom';
  r = Math.min(r, vertical ? w / 2 : h / 2, vertical ? h : w);
  if (r <= 0) return 'M' + x + ',' + y + 'h' + w + 'v' + h + 'h' + (-w) + 'Z';
  if (end === 'top')
    return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'a' + r + ',' + r + ' 0 0 1 ' + r + ',' + (-r) + 'h' + (w - 2 * r) +
      'a' + r + ',' + r + ' 0 0 1 ' + r + ',' + r + 'V' + (y + h) + 'Z';
  if (end === 'bottom')
    return 'M' + x + ',' + y + 'V' + (y + h - r) + 'a' + r + ',' + r + ' 0 0 0 ' + r + ',' + r + 'h' + (w - 2 * r) +
      'a' + r + ',' + r + ' 0 0 0 ' + r + ',' + (-r) + 'V' + y + 'Z';
  if (end === 'right')
    return 'M' + x + ',' + y + 'H' + (x + w - r) + 'a' + r + ',' + r + ' 0 0 1 ' + r + ',' + r + 'V' + (y + h - r) +
      'a' + r + ',' + r + ' 0 0 1 ' + (-r) + ',' + r + 'H' + x + 'Z';
  return 'M' + (x + w) + ',' + y + 'H' + (x + r) + 'a' + r + ',' + r + ' 0 0 0 ' + (-r) + ',' + r + 'V' + (y + h - r) +
    'a' + r + ',' + r + ' 0 0 0 ' + r + ',' + r + 'H' + (x + w) + 'Z';
}

/**
 * Creates a high-performance SVG bar chart inside the specified container (id or element).
 * Everything — bars, labels, tooltip — is SVG positioned with attributes: no inline styles.
 */
export function NanoBarChart(target: string | HTMLElement, config: BarChartConfig): ChartHandle {
  return mount(target, config.width, 600, true, function (container, width) { return draw(container, width, config); });
}

/** Sum that stops at the largest number instead of becoming Infinity. */
function add(a: number, b: number): number { return Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, a + b)); }

function draw(container: HTMLElement, chartWidth: number, config: BarChartConfig): Drawing | null {
  var catCount = categoryCount(config.data, config.labels);
  if (!catCount) return null;
  var labels = config.labels.slice(0, catCount);
  var xLabel = config.xLabel || '';
  var yLabel = config.yLabel || '';
  var colors = palette(config.colors);
  var stacked = config.stacked === true;
  var horizontal = config.horizontal === true;
  var showTicks = config.showTicks !== false;
  var showGrid = config.showGrid !== false;
  var gridDashed = config.gridDashed === true;
  var hoverEnabled = config.hover !== false;
  var barGap = Math.min(1, num(config.barGap, 0.2, 0));
  var radius = num(config.barRadius, 0, 0);
  var fontSize = num(config.fontSize, 12, 1);

  var measure = textMeasurer(container, fontSize);
  var chartHeight = num(config.height, 350, 1);

  var seriesCount = config.data.length;
  var si: number, ci: number, val: number, ti: number, idx: number;
  var data: number[][] = []; // NaN = missing
  for (si = 0; si < seriesCount; si++) data.push(toNumbers(config.data[si], catCount));
  var withTable = useTable(config.table, catCount);
  var seriesNames: string[] = [];
  for (si = 0; si < seriesCount; si++)
    seriesNames.push((config.seriesLabels && config.seriesLabels[si]) || (seriesCount > 1 ? 'Series ' + (si + 1) : yLabel || 'Value'));

  // ── Phase 1: Pure math (zero DOM) ──

  var minVal = 0, maxVal = 0;
  for (ci = 0; ci < catCount; ci++) {
    var posSum = 0, negSum = 0;
    for (si = 0; si < seriesCount; si++) {
      val = data[si][ci] || 0;
      if (stacked) { if (val >= 0) posSum = add(posSum, val); else negSum = add(negSum, val); }
      else { if (val > maxVal) maxVal = val; if (val < minVal) minVal = val; }
    }
    if (stacked) { if (posSum > maxVal) maxVal = posSum; if (negSum < minVal) minVal = negSum; }
  }

  // Nice, locale-formatted value ticks
  var ticks = niceTicks(minVal, maxVal, num(config.tickCount, 5, 1), allIntegers(data));
  var tickCount = ticks.length;
  var fmt = numberFormatter(config.locale, config.formatValue, valueDigits(ticks[1] - ticks[0]));
  minVal = ticks[0];
  maxVal = ticks[tickCount - 1];
  var tickLabels: string[] = [];
  for (ti = 0; ti < tickCount; ti++) tickLabels.push(fmt(ticks[ti]));

  // Auto padding: room for the labels that are actually drawn
  var dp = config.padding || {};
  var titleRoom = fontSize + 8;
  var auto: Padding = horizontal
    ? {
      top: 4 + (yLabel ? titleRoom : 0),
      right: showTicks ? Math.ceil(measure(tickLabels[tickCount - 1]) / 2) + 2 : 4,
      bottom: (showTicks ? fontSize + 12 : 4) + (xLabel ? titleRoom : 0),
      left: showTicks ? maxWidth(labels, measure) + 10 : 4
    }
    : {
      top: (showTicks ? Math.ceil(fontSize / 2) + 2 : 4) + (yLabel ? titleRoom : 0),
      right: 2,
      bottom: (showTicks ? fontSize + 12 : 4) + (xLabel ? titleRoom : 0),
      left: showTicks ? maxWidth(tickLabels, measure) + 8 : 2
    };
  var padding: Padding = {
    top: num(dp.top, auto.top, -Infinity),
    right: num(dp.right, auto.right, -Infinity),
    bottom: num(dp.bottom, auto.bottom, -Infinity),
    left: num(dp.left, auto.left, -Infinity)
  };
  var plotWidth = Math.max(1, chartWidth - padding.left - padding.right); // never negative: that would mirror the data
  var plotHeight = Math.max(1, chartHeight - padding.top - padding.bottom);
  var plotBottom = padding.top + plotHeight;

  var gridPositions = new Float32Array(tickCount);
  var totalBars = seriesCount * catCount;
  var barX = new Float32Array(totalBars);
  var barY = new Float32Array(totalBars);
  var barW = new Float32Array(totalBars);
  var barH = new Float32Array(totalBars);
  var groupSize = (horizontal ? plotHeight : plotWidth) / catCount;
  var bandStart = (groupSize * barGap) / 2;
  var bandWidth = groupSize * (1 - barGap);
  var single = stacked ? bandWidth : bandWidth / seriesCount;

  // value → pixel along the value axis
  function vpos(v: number): number {
    return horizontal
      ? (padding.left + ratio(v, minVal, maxVal) * plotWidth)
      : (padding.top + plotHeight - ratio(v, minVal, maxVal) * plotHeight);
  }
  var zero = Math.round(vpos(0));
  for (ti = 0; ti < tickCount; ti++) gridPositions[ti] = Math.round(vpos(ticks[ti]));

  for (ci = 0; ci < catCount; ci++) {
    var posCum = 0, negCum = 0;
    for (si = 0; si < seriesCount; si++) {
      idx = si * catCount + ci;
      val = data[si][ci] || 0;
      var from = 0, to = val;
      if (stacked) {
        if (val >= 0) { from = posCum; posCum = add(posCum, val); to = posCum; }
        else { from = negCum; negCum = add(negCum, val); to = negCum; }
      }
      var p1 = Math.round(vpos(from)), p2 = Math.round(vpos(to));
      // Band position: categories run along the other axis; 1px surface gap between grouped bars
      var start = Math.round((horizontal ? padding.top : padding.left) + ci * groupSize + bandStart + (stacked ? 0 : si * single));
      var thick = Math.max(1, Math.round(single) - (stacked || seriesCount === 1 ? 0 : 1));
      if (horizontal) {
        barY[idx] = start; barH[idx] = thick;
        barX[idx] = Math.min(p1, p2); barW[idx] = Math.abs(p2 - p1);
      } else {
        barX[idx] = start; barW[idx] = thick;
        barY[idx] = Math.min(p1, p2); barH[idx] = Math.abs(p2 - p1);
      }
    }
  }

  // Outer end of a bar (the end that gets the radius)
  function endOf(i: number): 'top' | 'bottom' | 'left' | 'right' {
    var v = data[(i / catCount) | 0][i % catCount];
    return horizontal ? (v < 0 ? 'left' : 'right') : (v < 0 ? 'bottom' : 'top');
  }
  // In a stack only the outermost visible segment gets rounded, on each side of zero
  var outermost = new Uint8Array(totalBars);
  if (stacked && radius)
    for (ci = 0; ci < catCount; ci++) {
      var topIdx = -1, bottomIdx = -1;
      for (si = 0; si < seriesCount; si++) {
        idx = si * catCount + ci;
        if (!(horizontal ? barW[idx] : barH[idx])) continue;
        if (data[si][ci] < 0) bottomIdx = idx; else topIdx = idx;
      }
      if (topIdx >= 0) outermost[topIdx] = 1;
      if (bottomIdx >= 0) outermost[bottomIdx] = 1;
    }
  function radiusOf(i: number): number {
    return stacked && !outermost[i] ? 0 : radius;
  }

  // ── Phase 2: Build SVG string ──
  var svgMarkup = svgOpen(chartWidth, chartHeight, fontSize, config.ariaLabel || (withTable ? '' : summary(seriesNames, data, fmt)), withTable);

  if (showGrid) {
    var gridPath = '';
    for (ti = 0; ti < tickCount; ti++)
      gridPath += horizontal
        ? 'M' + gridPositions[ti] + ',' + padding.top + 'V' + plotBottom
        : 'M' + padding.left + ',' + gridPositions[ti] + 'H' + (padding.left + plotWidth);
    svgMarkup += '<path d="' + gridPath + '" class="chart-grid"' + (gridDashed ? ' stroke-dasharray="3 4"' : '') + '/>';
  }

  // Zero line (if bi-polar)
  if (minVal < 0)
    svgMarkup += horizontal
      ? '<path d="M' + zero + ',' + padding.top + 'V' + plotBottom + '" class="chart-zero"/>'
      : '<path d="M' + padding.left + ',' + zero + 'H' + (padding.left + plotWidth) + '" class="chart-zero"/>';

  // Bars (zero-length bars are not drawn; hover still reports them)
  for (si = 0; si < seriesCount; si++) {
    var color = esc(colors[si % colors.length]);
    for (ci = 0; ci < catCount; ci++) {
      idx = si * catCount + ci;
      if (!(horizontal ? barW[idx] : barH[idx])) continue;
      var r = radiusOf(idx);
      svgMarkup += r
        ? '<path d="' + barShape(barX[idx], barY[idx], barW[idx], barH[idx], r, endOf(idx)) + '" fill="' + color + '" class="chart-bar chart-bar-round"/>'
        : '<rect x="' + barX[idx] + '" y="' + barY[idx] + '" width="' + barW[idx] + '" height="' + barH[idx] + '" fill="' + color + '" class="chart-bar"/>';
    }
  }

  // ── Phase 3: Labels (SVG text) ──
  if (showTicks) {
    // Horizontal: labels are stacked rows, so only their height matters
    var step = labelStep(labels, groupSize, horizontal ? function () { return fontSize; } : measure, config.labelStep);
    if (horizontal) {
      for (ti = 0; ti < tickCount; ti++)
        svgMarkup += svgText(gridPositions[ti], plotBottom + 8, 'chart-tick', 'middle', tickLabels[ti], '0.71em');
      for (ci = 0; ci < catCount; ci += step)
        svgMarkup += svgText(padding.left - 6, Math.round(padding.top + ci * groupSize + groupSize / 2), 'chart-tick', 'end', labels[ci], '0.32em');
    } else {
      for (ti = 0; ti < tickCount; ti++)
        svgMarkup += svgText(padding.left - 6, gridPositions[ti], 'chart-tick', 'end', tickLabels[ti], '0.32em');
      for (ci = 0; ci < catCount; ci += step) {
        var cx = Math.round(padding.left + ci * groupSize + groupSize / 2);
        var half = measure(labels[ci]) / 2;
        // keep edge labels inside the chart
        var anchor = cx - half < 0 ? 'start' : cx + half > chartWidth ? 'end' : 'middle';
        var lx = anchor === 'start' ? Math.max(0, cx - groupSize / 2) : anchor === 'end' ? chartWidth : cx;
        svgMarkup += svgText(Math.round(lx), plotBottom + 8, 'chart-tick', anchor, labels[ci], '0.71em');
      }
    }
  }
  if (xLabel) svgMarkup += svgText(Math.round(padding.left + plotWidth / 2), chartHeight - 4, 'chart-title', 'middle', xLabel);
  if (yLabel) svgMarkup += svgText(0, fontSize, 'chart-title', 'start', yLabel);

  svgMarkup += '</svg>';

  // ── Phase 4: Hidden data table ──
  var table = '';
  if (withTable) {
    var rows: string[][] = [];
    for (var c = 0; c < catCount; c++) {
      var row = [labels[c]];
      for (var s = 0; s < seriesCount; s++) row.push(isNaN(data[s][c]) ? '–' : fmt(data[s][c]));
      rows.push(row);
    }
    table = dataTable(config.ariaLabel || '', [xLabel].concat(seriesNames), rows);
  }

  // ── Phase 5: Hover (runs after the SVG is on the page) ──
  function hover(svgEl: SVGSVGElement): HoverHandlers {
    var highlight: SVGPathElement | null = null;
    var tip = svgTooltip(svgEl, chartWidth, chartHeight, fontSize, measure);
    var last = -1; // bar shown now: moving within it costs nothing

    function hide() {
      last = -1;
      if (highlight) highlight.setAttribute('display', 'none');
      tip.hide();
    }

    function move(mx: number, my: number) {
      if (mx < padding.left || mx > padding.left + plotWidth || my < padding.top || my > plotBottom) return hide();

      // Snap to category, then to the bar under the pointer. Grouped bars sit side by side along the
      // category axis; stacked ones follow each other along the value axis, so one axis is enough.
      var nearCat = (((horizontal ? my - padding.top : mx - padding.left) / groupSize) | 0);
      if (nearCat >= catCount) nearCat = catCount - 1;
      if (nearCat < 0) nearCat = 0;

      var alongY = horizontal !== stacked;
      var bestIdx = -1, bestDist = Infinity;
      for (si = 0; si < seriesCount; si++) {
        if (isNaN(data[si][nearCat])) continue;
        var i = si * catCount + nearCat;
        var pos = alongY ? my : mx, lo = alongY ? barY[i] : barX[i], hi = lo + (alongY ? barH[i] : barW[i]);
        var dist = Math.max(lo - pos, pos - hi, 0);
        if (dist < bestDist) { bestDist = dist; bestIdx = i; }
      }
      if (bestIdx === -1) return hide(); // no value in any series
      if (bestIdx === last) return;

      var bsi = (bestIdx / catCount) | 0;
      var bci = bestIdx % catCount;
      var v = data[bsi][bci];
      var lines = config.formatTooltip
        ? config.formatTooltip(labels[bci], v, bsi)
        : [labels[bci], (seriesCount > 1 || config.seriesLabels ? seriesNames[bsi] + ': ' : '') + fmt(v)];
      last = bestIdx; // after the user's formatter: if it throws, the next move tries again
      var hasBar = horizontal ? barW[bestIdx] > 0 : barH[bestIdx] > 0;

      if (!highlight) {
        highlight = document.createElementNS(SVG_NS, 'path') as SVGPathElement;
        highlight.setAttribute('class', 'chart-indicator');
        svgEl.appendChild(highlight);
      }
      if (hasBar) {
        highlight.setAttribute('d', barShape(barX[bestIdx], barY[bestIdx], barW[bestIdx], barH[bestIdx], radiusOf(bestIdx), endOf(bestIdx)));
        highlight.removeAttribute('display');
      } else {
        highlight.setAttribute('display', 'none');
      }


      if (horizontal) {
        tip.show(lines, v < 0 ? barX[bestIdx] : barX[bestIdx] + barW[bestIdx], barY[bestIdx] + (barH[bestIdx] >> 1), 'right');
      } else {
        tip.show(lines, barX[bestIdx] + (barW[bestIdx] >> 1), barY[bestIdx], 'above');
      }
    }

    return { move: move, leave: hide };
  }

  return { svg: svgMarkup, table: table, hover: hoverEnabled ? hover : undefined };
}
