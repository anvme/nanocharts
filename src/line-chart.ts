import type { ChartHandle, Drawing, HoverHandlers } from './shared';
import type { XYConfig } from './axes';
import { esc, labelStep, maxWidth, mount, num, ratio, SVG_NS, svgText, svgTooltip } from './shared';
import { finish, plotArea, readSeries, tooltipLines, valueAxis } from './axes';
import { allTooltip } from './tooltip-all';

/** Configuration for a line chart instance. A `null` in the data leaves a gap in the line. */
export interface LineChartConfig extends XYConfig {
  /** Catmull-Rom spline smoothing, where points are at least a pixel apart. Default false. */
  smooth?: boolean;
  /** Semi-transparent fill under each series. Default false. */
  areaFill?: boolean;
  /** Area fill opacity. Default 0.1. */
  areaOpacity?: number;
  /** Series stroke width. Default 2.5. */
  strokeWidth?: number;
}

/**
 * Creates a high-performance SVG line chart inside the specified container (id or element).
 * Everything — lines, labels, tooltip — is SVG positioned with attributes: no inline styles.
 */
export function NanoLineChart(target: string | HTMLElement, config: LineChartConfig): ChartHandle {
  return mount(target, config.width, 600, true, function (container, width) { return draw(container, width, config); });
}

/** One decimal: whole pixels make slow slopes and smooth curves look wobbly. */
function round1(v: number): number { return Math.round(v * 10) / 10; }

/**
 * Path through many more points than pixels. Everything inside half a pixel is drawn on top of each other
 * anyway, so the first, lowest, highest and last value of each such column give the same picture.
 */
function densePath(xs: Float64Array, ys: Float64Array, offset: number, from: number, to: number): string {
  var path = '';
  for (var i = from; i < to;) {
    var column = Math.round(xs[i] * 2) / 2;
    var first = ys[offset + i], low = first, high = first, last = first;
    for (; i < to && Math.round(xs[i] * 2) / 2 === column; i++) {
      last = ys[offset + i];
      if (last < low) low = last;
      if (last > high) high = last;
    }
    path += 'L' + column + ',' + first;
    if (low < first && low < last) path += 'V' + low;
    if (high > first && high > last) path += 'V' + high;
    if (low < high) path += 'V' + last;
  }
  return path;
}

function draw(container: HTMLElement, chartWidth: number, config: LineChartConfig): Drawing | null {
  var series = readSeries(container, chartWidth, config, config.yLabel, function () { return 'line'; });
  if (!series) return null;
  var chart = series; // not null, also inside the functions below
  var data = series.data, labels = series.labels, colors = series.colors, measure = series.measure, showTicks = series.showTicks;
  var pointCount = series.count, seriesCount = data.length;
  var areaFill = config.areaFill === true;
  var areaOpacity = num(config.areaOpacity, 0.1, 0);
  var strokeWidth = num(config.strokeWidth, 2.5, 0);
  var seriesIndex: number, pointIndex: number;

  // ── Phase 1: Pure math (zero DOM) ──
  var minValue = Infinity, maxValue = -Infinity; // comparisons skip NaN
  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++)
    for (pointIndex = 0; pointIndex < pointCount; pointIndex++) {
      if (data[seriesIndex][pointIndex] < minValue) minValue = data[seriesIndex][pointIndex];
      if (data[seriesIndex][pointIndex] > maxValue) maxValue = data[seriesIndex][pointIndex];
    }
  if (minValue > maxValue) { minValue = 0; maxValue = 1; } // nothing but gaps
  var axis = valueAxis(series, config, minValue, maxValue);

  // First/last x labels are centred on the edge points, so leave half their width
  var strokeRoom = Math.ceil(strokeWidth) + 4;
  function half(label: string): number { return showTicks ? Math.ceil(measure(label) / 2) : 0; }
  var plot = plotArea(series, config, {
    top: Math.max(showTicks ? Math.ceil(series.fontSize / 2) + 2 : 0, strokeRoom),
    right: Math.max(half(labels[pointCount - 1]) + 2, strokeRoom),
    bottom: showTicks ? series.fontSize + 12 : strokeRoom,
    left: Math.max(showTicks ? maxWidth(axis.labels, measure) + 8 : 0, half(labels[0]) + 2, strokeRoom)
  });
  var stepX = pointCount > 1 ? plot.width / (pointCount - 1) : 0;
  var smooth = config.smooth === true && stepX >= 1; // a curve between points of the same pixel means nothing

  // Keeps the bends of a smooth line from leaving the plot
  function inPlot(y: number): number { return round1(Math.max(plot.top, Math.min(plot.bottom, y))); }
  function yOf(value: number): number { return plot.bottom - ratio(value, axis.min, axis.max) * plot.height; }
  var coordsX = new Float64Array(pointCount); // the same for every series
  // One decimal; more where points are closer than a pixel, or they would fall together and areas lose their size
  var precision = stepX > 0 && stepX < 1 ? Math.pow(10, 2 + Math.ceil(-Math.log10(stepX))) : 10;
  var coordsY = new Float64Array(seriesCount * pointCount);
  for (pointIndex = 0; pointIndex < pointCount; pointIndex++) {
    coordsX[pointIndex] = Math.round((plot.left + pointIndex * stepX) * precision) / precision;
    for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++)
      coordsY[seriesIndex * pointCount + pointIndex] = round1(yOf(data[seriesIndex][pointIndex]));
  }

  // ── Phase 2: Lines and areas ──
  var marks = '';
  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++) {
    var ci = seriesIndex * pointCount;
    var linePath = '', areaPath = '';

    // One sub-path per run of points between gaps
    for (var from = 0, to: number; from < pointCount; from = to + 1) {
      to = from;
      while (to < pointCount && !isNaN(coordsY[ci + to])) to++;
      if (to === from) continue;

      var pathData = 'M' + coordsX[from] + ',' + coordsY[ci + from];
      var dense = !smooth && to - from > 8 * (coordsX[to - 1] - coordsX[from]) + 8; // at least 4 points per half pixel
      if (to - from === 1) {
        pathData += 'h0'; // a lone point: the round line cap draws a dot
      } else if (smooth) {
        // Catmull-Rom → Cubic Bezier
        for (pointIndex = from; pointIndex < to - 1; pointIndex++) {
          var prevI = Math.max(from, pointIndex - 1);
          var next2I = Math.min(to - 1, pointIndex + 2);
          var curX = coordsX[pointIndex], curY = coordsY[ci + pointIndex];
          var nextX = coordsX[pointIndex + 1], nextY = coordsY[ci + pointIndex + 1];
          var prevX = coordsX[prevI], prevY = coordsY[ci + prevI];
          var next2X = coordsX[next2I], next2Y = coordsY[ci + next2I];
          pathData += 'C' + round1(curX + (nextX - prevX) / 6) + ',' + inPlot(curY + (nextY - prevY) / 6)
            + ' ' + round1(nextX - (next2X - curX) / 6) + ',' + inPlot(nextY - (next2Y - curY) / 6)
            + ' ' + nextX + ',' + nextY;
        }
      } else if (!dense || areaFill) { // the area needs every point: its size depends on them all
        for (pointIndex = from + 1; pointIndex < to; pointIndex++)
          pathData += 'L' + coordsX[pointIndex] + ',' + coordsY[ci + pointIndex];
      }

      linePath += dense ? 'M' + coordsX[from] + ',' + coordsY[ci + from] + densePath(coordsX, coordsY, ci, from, to) : pathData;
      if (areaFill && to - from > 1)
        areaPath += pathData + 'L' + coordsX[to - 1] + ',' + plot.bottom + 'L' + coordsX[from] + ',' + plot.bottom + 'Z';
    }

    var color = esc(colors[seriesIndex % colors.length]);
    if (areaPath)
      marks += '<path d="' + areaPath + '" fill="' + color + '" fill-opacity="' + areaOpacity + '" class="chart-area"/>';
    if (linePath)
      marks += '<path d="' + linePath + '" class="chart-series" stroke="' + color + '" stroke-width="' + strokeWidth + '"/>';
  }

  // ── Phase 3: Category labels ──
  var categoryLabels = '', every: number;
  if (showTicks)
    for (pointIndex = 0, every = labelStep(labels, stepX || plot.width, measure, config.labelStep); pointIndex < pointCount; pointIndex += every)
      categoryLabels += svgText(Math.round(coordsX[pointIndex]), plot.bottom + 8, 'chart-tick', 'middle', labels[pointIndex], '0.71em');

  // ── Phase 4: Hover (runs after the SVG is on the page) ──
  function hover(svg: SVGSVGElement): HoverHandlers {
    var indicator: SVGCircleElement | null = null;
    var tip = svgTooltip(svg, chartWidth, chart.height, chart.fontSize, measure);
    var all = config.tooltip === 'all' ? allTooltip(svg, chart, axis, plot, false) : null;
    var last = -1; // point shown now: moving within it costs nothing

    function hide() {
      last = -1;
      if (indicator) indicator.setAttribute('display', 'none');
      tip.hide();
      if (all) all.hide();
    }

    function move(mouseX: number, mouseY: number) {
      // Points can sit exactly on the edge of the plot: allow a few pixels around it
      if (mouseX < plot.left - 4 || mouseX > plot.right + 4 || mouseY < plot.top - 4 || mouseY > plot.bottom + 4) return hide();

      var relativeX = Math.max(0, Math.min(plot.width, mouseX - plot.left));
      var nearestIndex = stepX ? (relativeX / stepX + 0.5) | 0 : 0;
      if (nearestIndex >= pointCount) nearestIndex = pointCount - 1;

      var bestSeriesIndex = -1, bestDistance = Infinity;
      for (var searchIndex = 0; searchIndex < seriesCount; searchIndex++) {
        var distance = Math.abs(coordsY[searchIndex * pointCount + nearestIndex] - mouseY);
        if (distance < bestDistance) { bestDistance = distance; bestSeriesIndex = searchIndex; }
      }

      if (bestSeriesIndex === -1) return hide(); // a gap in every series
      var point = bestSeriesIndex * pointCount + nearestIndex;
      if (point === last) { if (all) all.move(mouseX, mouseY); return; }
      var lines = all ? [] : tooltipLines(chart, config, axis, bestSeriesIndex, nearestIndex);
      var pointX = coordsX[nearestIndex], pointY = coordsY[point];
      if (all) {
        var dots: [number, number, string][] = [];
        for (var s = 0; s < seriesCount; s++) {
          var y = coordsY[s * pointCount + nearestIndex];
          if (s !== bestSeriesIndex && !isNaN(y)) dots.push([pointX, y, colors[s % colors.length]]);
        }
        all.show(bestSeriesIndex, nearestIndex, { from: pointX, to: pointX, away: 12, dots: dots }, mouseX, mouseY);
      }
      last = point; // after the user's formatter: if it throws, the next move tries again

      if (!indicator) {
        indicator = document.createElementNS(SVG_NS, 'circle') as SVGCircleElement;
        indicator.setAttribute('r', '5');
        indicator.setAttribute('class', 'chart-indicator');
        svg.insertBefore(indicator, svg.querySelector('.chart-tooltip'));
      }
      indicator.setAttribute('transform', 'translate(' + pointX + ',' + pointY + ')');
      indicator.setAttribute('fill', colors[bestSeriesIndex % colors.length]);
      indicator.removeAttribute('display');

      if (!all) tip.show(lines, pointX, pointY - 6, 'above');
    }

    return { move: move, leave: hide };
  }

  return finish(series, config, axis, plot, axis.ticks.map(function (tick) { return Math.round(yOf(tick)); }), false, marks, categoryLabels, hover);
}
