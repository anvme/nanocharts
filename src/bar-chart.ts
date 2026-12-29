import type { ChartHandle, Drawing, HoverHandlers } from './shared';
import type { XYConfig } from './axes';
import { esc, fit, labelStep, maxWidth, mount, num, ratio, SVG_NS, svgText, svgTooltip } from './shared';
import { finish, plotArea, readSeries, tooltipLines, valueAxis } from './axes';
import { allTooltip } from './tooltip-all';

/** Configuration for a bar chart instance. A `null` in the data draws no bar. */
export interface BarChartConfig extends XYConfig {
  /** How each series is drawn; default 'bar'. Lines share the value axis with the bars, and are not stacked. */
  seriesTypes?: ('bar' | 'line')[];
  /** Stack series instead of grouping side-by-side; 'percent' makes every stack 100% high. Default false. */
  stacked?: boolean | 'percent';
  /** Gap between the parts of a stack, px. Default 0. */
  stackGap?: number;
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
  var types = Array.isArray(config.seriesTypes) ? config.seriesTypes : [];
  function isLine(s: number): boolean { return types[s] === 'line'; }
  var series = readSeries(container, chartWidth, config, config.horizontal === true ? config.xLabel : config.yLabel,
    function (s) { return isLine(s) ? 'line' : 'square'; }, config.stacked === 'percent' ? 'percent' : config.stacked === true);
  if (!series) return null;
  var chart = series; // not null, also inside the functions below
  var data = series.data, labels = series.labels, colors = series.colors, measure = series.measure;
  var showTicks = series.showTicks, fontSize = series.fontSize;
  var catCount = series.count, seriesCount = data.length, hasLines = types.indexOf('line') >= 0;
  var barCount = data.filter(function (_, s) { return !isLine(s); }).length;
  var stacked = config.stacked === true || config.stacked === 'percent';
  var stackGap = num(config.stackGap, 0, 0);
  var plotted = series.shares || data; // what the bars show: values, or percentages
  var horizontal = config.horizontal === true;
  var barGap = Math.min(1, num(config.barGap, 0.2, 0));
  var radius = num(config.barRadius, 0, 0);
  var si: number, ci: number, val: number, idx: number;

  // ── Phase 1: Pure math (zero DOM) ──
  var minVal = 0, maxVal = 0;
  for (ci = 0; ci < catCount; ci++) {
    var posSum = 0, negSum = 0;
    for (si = 0; si < seriesCount; si++) {
      val = plotted[si][ci] || 0;
      if (stacked && !isLine(si)) { if (val >= 0) posSum = add(posSum, val); else negSum = add(negSum, val); }
      else { if (val > maxVal) maxVal = val; if (val < minVal) minVal = val; }
    }
    if (series.shares) { posSum = Math.min(100, posSum); negSum = Math.max(-100, negSum); } // rounding errors
    if (stacked) { if (posSum > maxVal) maxVal = posSum; if (negSum < minVal) minVal = negSum; }
  }
  if (series.shares) { // the full 0–100%, also without any values
    if (minVal >= 0) maxVal = Math.max(100, maxVal);
    else if (maxVal <= 0) minVal = Math.min(-100, minVal);
  }
  var axis = valueAxis(series, config, minVal, maxVal);

  // Long names of horizontal bars take up to two thirds of the width; tooltip and table have the full ones
  var labelRoom = Math.floor(chartWidth * 2 / 3) - 10;
  if (horizontal && showTicks && !(config.padding && config.padding.left !== undefined) && maxWidth(labels, measure) > labelRoom)
    labels = labels.map(function (label) { return fit(label, labelRoom, measure); });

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
  var single = stacked ? bandWidth : bandWidth / Math.max(1, barCount);

  // value → pixel along the value axis
  function vpos(v: number): number {
    return horizontal
      ? (plot.left + ratio(v, axis.min, axis.max) * plot.width)
      : (plot.bottom - ratio(v, axis.min, axis.max) * plot.height);
  }
  var zero = Math.round(vpos(0));

  for (ci = 0; ci < catCount; ci++) {
    var posCum = 0, negCum = 0, slot = 0;
    for (si = 0; si < seriesCount; si++) {
      idx = si * catCount + ci;
      val = plotted[si][ci] || 0;
      if (isLine(si)) { // a point: no width and no height
        var middle = Math.round((horizontal ? plot.top : plot.left) + (ci + 0.5) * groupSize), end = Math.round(vpos(val));
        barX[idx] = horizontal ? end : middle;
        barY[idx] = horizontal ? middle : end;
        continue;
      }
      var from = 0, to = val;
      if (stacked) {
        if (val >= 0) { from = posCum; posCum = add(posCum, val); to = posCum; }
        else { from = negCum; negCum = add(negCum, val); to = negCum; }
      }
      var p1 = Math.round(vpos(from)), p2 = Math.round(vpos(to));
      // The gap is taken from the inner end; a part never disappears because of it
      if (stackGap && p1 !== zero && p1 !== p2) p1 = p2 + (p1 > p2 ? 1 : -1) * Math.max(1, Math.abs(p2 - p1) - stackGap);
      // Band position: categories run along the other axis; 1px surface gap between grouped bars
      var start = Math.round((horizontal ? plot.top : plot.left) + ci * groupSize + bandStart + (stacked ? 0 : slot++ * single));
      var thick = Math.max(1, Math.round(single) - (stacked || barCount === 1 ? 0 : 1));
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

  // Lines, on top of the bars; a missing value leaves a gap
  for (si = hasLines ? 0 : seriesCount; si < seriesCount; si++) {
    if (!isLine(si)) continue;
    var path = '', pen = false;
    for (ci = 0; ci < catCount; ci++) {
      idx = si * catCount + ci;
      if (isNaN(data[si][ci])) { pen = false; continue; }
      path += (pen ? 'L' : 'M') + barX[idx] + ',' + barY[idx] + (pen ? '' : 'h0'); // h0: a lone point is a dot
      pen = true;
    }
    if (path) marks += '<path d="' + path + '" class="chart-series" stroke="' + esc(colors[si % colors.length]) + '" stroke-width="2.5"/>';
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
    var dot: SVGCircleElement | null = null; // on the point of a line
    var tip = svgTooltip(svgEl, chartWidth, chart.height, chart.fontSize, measure);
    var all = config.tooltip === 'all' ? allTooltip(svgEl, chart, axis, plot, horizontal) : null;
    var last = -1; // bar shown now: moving within it costs nothing

    function hide() {
      last = -1;
      if (highlight) highlight.setAttribute('display', 'none');
      if (dot) dot.setAttribute('display', 'none');
      tip.hide();
      if (all) all.hide();
    }

    /** The top-most bar the pointer is inside of, or -1. Bars are drawn in index order, on whole pixels: narrow ones overlap. */
    function barAt(near: number, mx: number, my: number): number {
      var reach = 1 + Math.ceil(1 / groupSize), top = -1;
      for (var s = 0; s < seriesCount; s++)
        for (var c = Math.max(0, near - reach); c <= Math.min(catCount - 1, near + reach); c++) {
          var i = s * catCount + c;
          if (mx >= barX[i] && mx < barX[i] + barW[i] && my >= barY[i] && my < barY[i] + barH[i]) top = i;
        }
      return top;
    }

    /** Distance from the pointer to the part of a line between two of its points. */
    function distance(a: number, b: number, mx: number, my: number): number {
      var dx = barX[b] - barX[a], dy = barY[b] - barY[a], length = dx * dx + dy * dy;
      var at = length ? Math.max(0, Math.min(1, ((mx - barX[a]) * dx + (my - barY[a]) * dy) / length)) : 0;
      return Math.hypot(barX[a] + at * dx - mx, barY[a] + at * dy - my);
    }

    /** The line within 8 pixels of the pointer; with `any`, the nearest one with a point in this category. A point, or -1. */
    function pointAt(cat: number, mx: number, my: number, any: boolean): number {
      var best = -1, reach = any ? Infinity : 8;
      /** Points of the categories around: rounding can put one into the next category, where these are narrow. */
      function points(limit: number) {
        var near = Math.ceil(1 / groupSize);
        for (var c = Math.max(0, cat - near); c <= Math.min(catCount - 1, cat + near); c++)
          for (var s = 0; s < seriesCount; s++) {
            var i = s * catCount + c;
            if (!isLine(s) || isNaN(data[s][c])) continue;
            var away = distance(i, i, mx, my);
            if (away <= limit && away < reach) { reach = away; best = i; }
          }
      }
      if (!hasLines) return -1;
      if (!any) points(1);
      if (best >= 0) return best; // exactly on a point
      for (var s = 0; s < seriesCount; s++) {
        var i = s * catCount + cat;
        if (!isLine(s) || isNaN(data[s][cat])) continue;
        var away = distance(i, i, mx, my);
        if (cat && !isNaN(data[s][cat - 1])) away = Math.min(away, distance(i - 1, i, mx, my));
        if (cat < catCount - 1 && !isNaN(data[s][cat + 1])) away = Math.min(away, distance(i, i + 1, mx, my));
        if (away <= reach) { reach = away; best = i; }
      }
      if (!any) points(8);
      return best;
    }

    function move(mx: number, my: number) {
      if (mx < plot.left || mx > plot.right || my < plot.top || my > plot.bottom) return hide();

      var nearCat = (((horizontal ? my - plot.top : mx - plot.left) / groupSize) | 0);
      if (nearCat >= catCount) nearCat = catCount - 1;
      if (nearCat < 0) nearCat = 0;

      var alongY = horizontal !== stacked;
      var bestIdx = pointAt(nearCat, mx, my, false), bestDist = Infinity; // a line lies on top of the bars
      if (bestIdx < 0) bestIdx = barAt(nearCat, mx, my);
      // Not on a bar: the nearest one of the category. Grouped bars sit side by side along the category
      // axis, stacked ones follow each other along the value axis, so one axis is enough.
      for (si = bestIdx < 0 ? 0 : seriesCount; si < seriesCount; si++) {
        if (isLine(si) || isNaN(data[si][nearCat])) continue;
        var i = si * catCount + nearCat;
        var pos = alongY ? my : mx, lo = alongY ? barY[i] : barX[i], hi = lo + (alongY ? barH[i] : barW[i]);
        var dist = Math.max(lo - pos, pos - hi, 0);
        if (dist < bestDist) { bestDist = dist; bestIdx = i; }
      }
      if (bestIdx === -1) bestIdx = pointAt(nearCat, mx, my, true);
      if (bestIdx === -1) return hide(); // no value in any series
      if (bestIdx === last) { if (all) all.move(mx, my); return; }

      var bsi = (bestIdx / catCount) | 0;
      var bci = bestIdx % catCount;
      var v = data[bsi][bci];
      var lines = all ? [] : tooltipLines(chart, config, axis, bsi, bci);
      if (all) {
        var from = (horizontal ? plot.top : plot.left) + bci * groupSize;
        all.show(bsi, bci, { from: from, to: from + groupSize, away: Math.max(12, bandWidth / 2 + 6) }, mx, my); // beside the bars, not on them
      }
      last = bestIdx; // after the user's formatter: if it throws, the next move tries again
      var hasBar = horizontal ? barW[bestIdx] > 0 : barH[bestIdx] > 0;

      if (!highlight) {
        highlight = document.createElementNS(SVG_NS, 'path') as SVGPathElement;
        highlight.setAttribute('class', 'chart-indicator');
        svgEl.insertBefore(highlight, svgEl.querySelector('.chart-tooltip'));
      }
      if (hasBar) {
        highlight.setAttribute('d', barShape(barX[bestIdx], barY[bestIdx], barW[bestIdx], barH[bestIdx], radiusOf(bestIdx), endOf(bestIdx)));
        highlight.removeAttribute('display');
      } else {
        highlight.setAttribute('display', 'none');
      }

      if (isLine(bsi)) {
        if (!dot) {
          dot = document.createElementNS(SVG_NS, 'circle') as SVGCircleElement;
          dot.setAttribute('r', '5');
          dot.setAttribute('class', 'chart-indicator');
          svgEl.insertBefore(dot, svgEl.querySelector('.chart-tooltip'));
        }
        dot.setAttribute('transform', 'translate(' + barX[bestIdx] + ',' + barY[bestIdx] + ')');
        dot.setAttribute('fill', colors[bsi % colors.length]);
        dot.removeAttribute('display');
      } else if (dot) {
        dot.setAttribute('display', 'none');
      }

      if (all) return;
      if (isLine(bsi)) {
        tip.show(lines, barX[bestIdx], barY[bestIdx] - 6, 'above');
      } else if (horizontal) {
        tip.show(lines, v < 0 ? barX[bestIdx] : barX[bestIdx] + barW[bestIdx], barY[bestIdx] + (barH[bestIdx] >> 1), 'right');
      } else {
        tip.show(lines, barX[bestIdx] + (barW[bestIdx] >> 1), barY[bestIdx], 'above');
      }
    }

    return { move: move, leave: hide };
  }

  return finish(series, config, axis, plot, axis.ticks.map(function (tick) { return Math.round(vpos(tick)); }), horizontal, marks, categoryLabels, hover);
}
