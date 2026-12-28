import type { ChartHandle, Drawing, HoverHandlers } from './shared';
import type { XYConfig } from './axes';
import { esc, labelStep, maxWidth, mount, num, ratio, SVG_NS, svgText, svgTooltip } from './shared';
import { finish, plotArea, readSeries, tooltipLines, valueAxis } from './axes';

/** Configuration for a bar chart instance. A `null` in the data draws no bar. */
export interface BarChartConfig extends XYConfig {
  /** Stack series instead of grouping side-by-side. Default false. */
  stacked?: boolean;
  /** Horizontal bars (categories on Y-axis). Default false. */
  horizontal?: boolean;
  /** Gap between bar groups as fraction of group width (0–1). Default 0.2. */
  barGap?: number;
  /** Corner radius of the bar's outer end (the end away from the baseline), px. Default 0. */
  barRadius?: number;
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
  var series = readSeries(container, chartWidth, config, config.horizontal === true ? config.xLabel : config.yLabel);
  if (!series) return null;
  var chart = series; // not null, also inside the functions below
  var data = series.data, labels = series.labels, colors = series.colors, measure = series.measure;
  var showTicks = series.showTicks, fontSize = series.fontSize;
  var catCount = series.count, seriesCount = data.length;
  var stacked = config.stacked === true;
  var horizontal = config.horizontal === true;
  var barGap = Math.min(1, num(config.barGap, 0.2, 0));
  var radius = num(config.barRadius, 0, 0);
  var si: number, ci: number, val: number, idx: number;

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
  var axis = valueAxis(series, config, minVal, maxVal);

  // Room for the labels that are actually drawn
  var plot = plotArea(series, config, {
    top: showTicks && !horizontal ? Math.ceil(fontSize / 2) + 2 : 4,
    right: !horizontal ? 2 : showTicks ? Math.ceil(measure(axis.labels[axis.labels.length - 1]) / 2) + 2 : 4,
    bottom: showTicks ? fontSize + 12 : 4,
    left: showTicks ? (horizontal ? Math.max(maxWidth(labels, measure) + 10, Math.ceil(measure(axis.labels[0]) / 2) + 2) : maxWidth(axis.labels, measure) + 8) : horizontal ? 4 : 2
  });

  var totalBars = seriesCount * catCount;
  var barX = new Float32Array(totalBars);
  var barY = new Float32Array(totalBars);
  var barW = new Float32Array(totalBars);
  var barH = new Float32Array(totalBars);
  var groupSize = (horizontal ? plot.height : plot.width) / catCount;
  var bandStart = (groupSize * barGap) / 2;
  var bandWidth = groupSize * (1 - barGap);
  var single = stacked ? bandWidth : bandWidth / seriesCount;

  // value → pixel along the value axis
  function vpos(v: number): number {
    return horizontal
      ? (plot.left + ratio(v, axis.min, axis.max) * plot.width)
      : (plot.bottom - ratio(v, axis.min, axis.max) * plot.height);
  }
  var zero = Math.round(vpos(0));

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
      var start = Math.round((horizontal ? plot.top : plot.left) + ci * groupSize + bandStart + (stacked ? 0 : si * single));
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

  // ── Phase 2: Zero line and bars ──
  var marks = '';
  // Zero line (if bi-polar)
  if (axis.min < 0)
    marks += horizontal
      ? '<path d="M' + zero + ',' + plot.top + 'V' + plot.bottom + '" class="chart-zero"/>'
      : '<path d="M' + plot.left + ',' + zero + 'H' + plot.right + '" class="chart-zero"/>';

  // Bars (zero-length bars are not drawn; hover still reports them)
  for (si = 0; si < seriesCount; si++) {
    var color = esc(colors[si % colors.length]);
    for (ci = 0; ci < catCount; ci++) {
      idx = si * catCount + ci;
      if (!(horizontal ? barW[idx] : barH[idx])) continue;
      var r = radiusOf(idx);
      marks += r
        ? '<path d="' + barShape(barX[idx], barY[idx], barW[idx], barH[idx], r, endOf(idx)) + '" fill="' + color + '" class="chart-bar chart-bar-round"/>'
        : '<rect x="' + barX[idx] + '" y="' + barY[idx] + '" width="' + barW[idx] + '" height="' + barH[idx] + '" fill="' + color + '" class="chart-bar"/>';
    }
  }

  // ── Phase 3: Category labels ──
  var categoryLabels = '';
  if (showTicks) {
    // Horizontal: labels are stacked rows, so only their height matters
    var step = labelStep(labels, groupSize, horizontal ? function () { return fontSize; } : measure, config.labelStep);
    var labelEnd = -Infinity;
    for (ci = 0; ci < catCount; ci += step) {
      var centre = Math.round((horizontal ? plot.top : plot.left) + ci * groupSize + groupSize / 2);
      if (horizontal) {
        categoryLabels += svgText(plot.left - 6, centre, 'chart-tick', 'end', labels[ci], '0.32em');
        continue;
      }
      // Keep edge labels inside the chart; one that is pushed onto its neighbour is left out
      var size = measure(labels[ci]);
      var anchor = centre - size / 2 < 0 ? 'start' : centre + size / 2 > chartWidth ? 'end' : 'middle';
      var x = anchor === 'start' ? Math.max(0, centre - groupSize / 2) : anchor === 'end' ? chartWidth : centre;
      var labelStart = anchor === 'start' ? x : anchor === 'end' ? x - size : x - size / 2;
      if (labelStart < labelEnd && !config.labelStep) continue;
      labelEnd = labelStart + size + 2;
      categoryLabels += svgText(Math.round(x), plot.bottom + 8, 'chart-tick', anchor, labels[ci], '0.71em');
    }
  }

  // ── Phase 4: Hover (runs after the SVG is on the page) ──
  function hover(svgEl: SVGSVGElement): HoverHandlers {
    var highlight: SVGPathElement | null = null;
    var tip = svgTooltip(svgEl, chartWidth, chart.height, chart.fontSize, measure);
    var last = -1; // bar shown now: moving within it costs nothing

    function hide() {
      last = -1;
      if (highlight) highlight.setAttribute('display', 'none');
      tip.hide();
    }

    function inside(i: number, mx: number, my: number): boolean {
      return mx >= barX[i] && mx < barX[i] + barW[i] && my >= barY[i] && my < barY[i] + barH[i];
    }

    /** Whether the pointer is inside one of the category's bars or, unless `exact`, above, below or beside it. */
    function covers(category: number, mx: number, my: number, exact: boolean): boolean {
      for (var s = 0; s < seriesCount; s++) {
        var i = s * catCount + category;
        if (exact ? inside(i, mx, my) : horizontal ? my >= barY[i] && my < barY[i] + barH[i] : mx >= barX[i] && mx < barX[i] + barW[i]) return true;
      }
      return false;
    }

    /** Bars are drawn on whole pixels, so one may reach into the space of the category next to it. */
    function categoryAt(near: number, mx: number, my: number): number {
      for (var pass = 0; pass < 2; pass++) {
        if (covers(near, mx, my, !pass)) return near;
        if (near > 0 && covers(near - 1, mx, my, !pass)) return near - 1;
        if (near < catCount - 1 && covers(near + 1, mx, my, !pass)) return near + 1;
      }
      return near;
    }

    function move(mx: number, my: number) {
      if (mx < plot.left || mx > plot.right || my < plot.top || my > plot.bottom) return hide();

      // Snap to category, then to the bar under the pointer. Grouped bars sit side by side along the
      // category axis; stacked ones follow each other along the value axis, so one axis is enough.
      var nearCat = (((horizontal ? my - plot.top : mx - plot.left) / groupSize) | 0);
      if (nearCat >= catCount) nearCat = catCount - 1;
      if (nearCat < 0) nearCat = 0;
      nearCat = categoryAt(nearCat, mx, my);

      var alongY = horizontal !== stacked;
      var bestIdx = -1, bestDist = Infinity;
      for (si = 0; si < seriesCount; si++) {
        if (isNaN(data[si][nearCat])) continue;
        var i = si * catCount + nearCat;
        var pos = alongY ? my : mx, lo = alongY ? barY[i] : barX[i], hi = lo + (alongY ? barH[i] : barW[i]);
        var dist = Math.max(lo - pos, pos - hi, 0);
        // The bar the pointer is inside of always wins; of two, the one drawn on top
        if (inside(i, mx, my)) { bestDist = -1; bestIdx = i; }
        else if (dist < bestDist) { bestDist = dist; bestIdx = i; }
      }
      if (bestIdx === -1) return hide(); // no value in any series
      if (bestIdx === last) return;

      var bsi = (bestIdx / catCount) | 0;
      var bci = bestIdx % catCount;
      var v = data[bsi][bci];
      var lines = tooltipLines(chart, config, axis, bsi, bci);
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

  return finish(series, config, axis, plot, axis.ticks.map(function (tick) { return Math.round(vpos(tick)); }), horizontal, marks, categoryLabels, hover);
}
