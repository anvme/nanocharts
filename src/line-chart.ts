import {
  AxisOptions, ChartHandle, NO_CHART, PALETTE, Padding, SVG_NS, allIntegers, attachHoverListeners, dataTable, esc, labelStep, maxWidth,
  categoryCount, niceTicks, numberFormatter, observeResize, resetContainer, resolveContainer, svgOpen, svgText, svgTooltip,
  textMeasurer, toNumbers, useTable, valueDigits, writeChart
} from './shared';

/**
 * Configuration for a chart instance.
 */
export interface LineChartConfig extends AxisOptions {
  /** Array of data series. Each inner array is one series of numeric values; `null` leaves a gap in the line. */
  data: (number | null)[][];
  /** X-axis labels. Must match the length of each data series. */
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
  /** Catmull-Rom spline smoothing. Default false. */
  smooth?: boolean;
  /** Semi-transparent fill under each series. Default false. */
  areaFill?: boolean;
  /** Area fill opacity. Default 0.1. */
  areaOpacity?: number;
  /** Show X/Y tick labels. Default true. */
  showTicks?: boolean;
  /** Show grid lines. Default true. */
  showGrid?: boolean;
  /** Dashed grid lines. Default false. */
  gridDashed?: boolean;
  /** Series stroke width. Default 2.5. */
  strokeWidth?: number;
  /** Enable hover tooltip + indicator. Default true. */
  hover?: boolean;
  /** Chart padding {top, right, bottom, left}. Sides left out are sized automatically to fit the labels. */
  padding?: Partial<Padding>;
}


/**
 * Creates a high-performance SVG line chart inside the specified container (id or element).
 * Everything — lines, labels, tooltip — is SVG positioned with attributes: no inline styles.
 */
export function NanoLineChart(target: string | HTMLElement, config: LineChartConfig): ChartHandle {
  var labels = config.labels;
  var xLabel = config.xLabel || '';
  var yLabel = config.yLabel || '';
  var colors = config.colors || PALETTE;

  var smooth = config.smooth === true;
  var areaFill = config.areaFill === true;
  var areaOpacity = config.areaOpacity !== undefined ? config.areaOpacity : 0.1;
  var showTicks = config.showTicks !== false;
  var showGrid = config.showGrid !== false;
  var gridDashed = config.gridDashed === true;
  var strokeWidth = config.strokeWidth !== undefined ? config.strokeWidth : 2.5;
  var hoverEnabled = config.hover !== false;
  var fontSize = config.fontSize || 12;

  var container = resolveContainer(target);
  if (!container) return NO_CHART;
  var handle = resetContainer(container);
  var pointCount = categoryCount(config.data, labels);
  if (!pointCount) { container.innerHTML = ''; return handle; }
  var measure = textMeasurer(container, fontSize);
  var chartWidth = config.width || container.clientWidth || 600;
  var chartHeight = config.height || 350;

  var seriesCount = config.data.length;
  var seriesIndex: number, pointIndex: number, tickIndex: number;
  var data: number[][] = []; // NaN = gap
  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++) data.push(toNumbers(config.data[seriesIndex], pointCount));
  var withTable = useTable(config.table, pointCount);
  var seriesNames: string[] = [];
  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++)
    seriesNames.push((config.seriesLabels && config.seriesLabels[seriesIndex]) || (seriesCount > 1 ? 'Series ' + (seriesIndex + 1) : yLabel || 'Value'));

  // ── Phase 1: Pure math (zero DOM) ──
  var minValue = Infinity, maxValue = -Infinity; // comparisons skip NaN
  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++)
    for (pointIndex = 0; pointIndex < data[seriesIndex].length; pointIndex++) {
      if (data[seriesIndex][pointIndex] < minValue) minValue = data[seriesIndex][pointIndex];
      if (data[seriesIndex][pointIndex] > maxValue) maxValue = data[seriesIndex][pointIndex];
    }

  if (minValue > maxValue) { minValue = 0; maxValue = 1; } // nothing but gaps

  // Nice, locale-formatted value ticks
  var ticks = niceTicks(minValue, maxValue, config.tickCount || 5, allIntegers(data));
  var tickCount = ticks.length;
  var fmt = numberFormatter(config.locale, config.formatValue, valueDigits(ticks[1] - ticks[0]));
  minValue = ticks[0];
  maxValue = ticks[tickCount - 1];
  var range = maxValue - minValue || 1;
  var tickLabels: string[] = [];
  for (tickIndex = 0; tickIndex < tickCount; tickIndex++) tickLabels.push(fmt(ticks[tickIndex]));

  // Auto padding: first/last x labels are centred on the edge points, so leave half their width
  var dp = config.padding || {};
  var titleRoom = fontSize + 8;
  var firstHalf = showTicks ? Math.ceil(measure(labels[0]) / 2) : 0;
  var lastHalf = showTicks ? Math.ceil(measure(labels[pointCount - 1]) / 2) : 0;
  var auto: Padding = {
    top: Math.max(showTicks ? Math.ceil(fontSize / 2) + 2 : 0, Math.ceil(strokeWidth) + 4) + (yLabel ? titleRoom : 0),
    right: Math.max(lastHalf + 2, Math.ceil(strokeWidth) + 4),
    bottom: (showTicks ? fontSize + 12 : Math.ceil(strokeWidth) + 4) + (xLabel ? titleRoom : 0),
    left: Math.max(showTicks ? maxWidth(tickLabels, measure) + 8 : 0, firstHalf + 2, Math.ceil(strokeWidth) + 4)
  };
  var padding: Padding = {
    top: dp.top !== undefined ? +dp.top : auto.top,
    right: dp.right !== undefined ? +dp.right : auto.right,
    bottom: dp.bottom !== undefined ? +dp.bottom : auto.bottom,
    left: dp.left !== undefined ? +dp.left : auto.left
  };
  var plotWidth = chartWidth - padding.left - padding.right;
  var plotHeight = chartHeight - padding.top - padding.bottom;
  var plotBottom = padding.top + plotHeight;
  var stepX = pointCount > 1 ? plotWidth / (pointCount - 1) : 0;

  // One decimal: whole pixels make slow slopes and smooth curves look wobbly
  function round1(v: number): number { return Math.round(v * 10) / 10; }
  var totalCoords = seriesCount * pointCount;
  var coordsX = new Float64Array(totalCoords);
  var coordsY = new Float64Array(totalCoords);
  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++)
    for (pointIndex = 0; pointIndex < pointCount; pointIndex++) {
      var coordIndex = seriesIndex * pointCount + pointIndex;
      coordsX[coordIndex] = round1(padding.left + pointIndex * stepX);
      coordsY[coordIndex] = round1(padding.top + plotHeight - ((data[seriesIndex][pointIndex] - minValue) / range) * plotHeight);
    }

  var gridYPositions = new Float64Array(tickCount);
  for (tickIndex = 0; tickIndex < tickCount; tickIndex++)
    gridYPositions[tickIndex] = Math.round(padding.top + plotHeight - ((ticks[tickIndex] - minValue) / range) * plotHeight);

  // ── Phase 2: Build SVG string ──
  var svgMarkup = svgOpen(chartWidth, chartHeight, fontSize, config.ariaLabel || seriesNames.join(', '), withTable);

  if (showGrid) {
    var gridPath = '';
    for (tickIndex = 0; tickIndex < tickCount; tickIndex++)
      gridPath += 'M' + padding.left + ',' + gridYPositions[tickIndex] + 'H' + (padding.left + plotWidth);
    svgMarkup += '<path d="' + gridPath + '" class="chart-grid"' + (gridDashed ? ' stroke-dasharray="3 4"' : '') + '/>';
  }

  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++) {
    var ci = seriesIndex * pointCount;
    var linePath = '', areaPath = '';

    // One sub-path per run of points between gaps
    for (var from = 0, to: number; from < pointCount; from = to + 1) {
      to = from;
      while (to < pointCount && !isNaN(coordsY[ci + to])) to++;
      if (to === from) continue;

      var pathData = 'M' + coordsX[ci + from] + ',' + coordsY[ci + from];
      if (to - from === 1) {
        pathData += 'h0'; // a lone point: the round line cap draws a dot
      } else if (smooth) {
        // Catmull-Rom → Cubic Bezier
        for (pointIndex = from; pointIndex < to - 1; pointIndex++) {
          var prevI = Math.max(from, pointIndex - 1);
          var next2I = Math.min(to - 1, pointIndex + 2);
          var curX = coordsX[ci + pointIndex], curY = coordsY[ci + pointIndex];
          var nextX = coordsX[ci + pointIndex + 1], nextY = coordsY[ci + pointIndex + 1];
          var prevX = coordsX[ci + prevI], prevY = coordsY[ci + prevI];
          var next2X = coordsX[ci + next2I], next2Y = coordsY[ci + next2I];
          pathData += 'C' + round1(curX + (nextX - prevX) / 6) + ',' + round1(curY + (nextY - prevY) / 6)
            + ' ' + round1(nextX - (next2X - curX) / 6) + ',' + round1(nextY - (next2Y - curY) / 6)
            + ' ' + nextX + ',' + nextY;
        }
      } else {
        for (pointIndex = from + 1; pointIndex < to; pointIndex++)
          pathData += 'L' + coordsX[ci + pointIndex] + ',' + coordsY[ci + pointIndex];
      }

      linePath += pathData;
      if (areaFill && to - from > 1)
        areaPath += pathData + 'L' + coordsX[ci + to - 1] + ',' + plotBottom + 'L' + coordsX[ci + from] + ',' + plotBottom + 'Z';
    }

    var color = esc(colors[seriesIndex % colors.length]);
    if (areaPath)
      svgMarkup += '<path d="' + areaPath + '" fill="' + color + '" fill-opacity="' + esc(areaOpacity) + '" class="chart-area"/>';
    if (linePath)
      svgMarkup += '<path d="' + linePath + '" class="chart-series" stroke="' + color + '"'
        + (strokeWidth !== 2.5 ? ' stroke-width="' + esc(strokeWidth) + '"' : '') + '/>';
  }

  // ── Phase 3: Labels (SVG text) ──
  if (showTicks) {
    for (tickIndex = 0; tickIndex < tickCount; tickIndex++)
      svgMarkup += svgText(padding.left - 6, gridYPositions[tickIndex], 'chart-tick', 'end', tickLabels[tickIndex], '0.32em');
    var step = labelStep(labels, stepX || plotWidth, measure, config.labelStep);
    for (pointIndex = 0; pointIndex < pointCount; pointIndex += step)
      svgMarkup += svgText(Math.round(coordsX[pointIndex]), plotBottom + 8, 'chart-tick', 'middle', labels[pointIndex], '0.71em');
  }
  if (xLabel) svgMarkup += svgText(Math.round(padding.left + plotWidth / 2), chartHeight - 4, 'chart-title', 'middle', xLabel);
  if (yLabel) svgMarkup += svgText(0, fontSize, 'chart-title', 'start', yLabel);

  svgMarkup += '</svg>';

  // ── Phase 4: Single DOM write (+ hidden data table) ──
  writeChart(container, svgMarkup, withTable ? function () {
    var rows: string[][] = [];
    for (var p = 0; p < pointCount; p++) {
      var row = [labels[p]];
      for (var s = 0; s < seriesCount; s++) row.push(isNaN(data[s][p]) ? '–' : fmt(data[s][p]));
      rows.push(row);
    }
    return dataTable(config.ariaLabel || '', [xLabel].concat(seriesNames), rows);
  } : null);

  // ── Phase 5: Auto-resize ──
  if (!config.width) {
    observeResize(container, function () { NanoLineChart(container!, config); }, true);
  }

  // ── Phase 6: Lazy hover ──
  if (!hoverEnabled) return handle;

  var svg = container.firstChild as SVGSVGElement;
  var indicator: SVGCircleElement | null = null;
  var tip = svgTooltip(svg, chartWidth, chartHeight, fontSize, measure);
  var last = -1; // point shown now: moving within it costs nothing

  function hide() {
    last = -1;
    if (indicator) indicator.setAttribute('display', 'none');
    tip.hide();
  }

  attachHoverListeners(container, svg,
    function (mouseX, mouseY) {
      // Points can sit exactly on the edge of the plot: allow a few pixels around it
      if (mouseX < padding.left - 4 || mouseX > padding.left + plotWidth + 4 || mouseY < padding.top - 4 || mouseY > plotBottom + 4) return hide();

      var relativeX = Math.max(0, Math.min(plotWidth, mouseX - padding.left));
      var nearestIndex = stepX ? (relativeX / stepX + 0.5) | 0 : 0;
      if (nearestIndex >= pointCount) nearestIndex = pointCount - 1;

      var bestSeriesIndex = -1, bestDistance = Infinity;
      for (var searchIndex = 0; searchIndex < seriesCount; searchIndex++) {
        var distance = Math.abs(coordsY[searchIndex * pointCount + nearestIndex] - mouseY);
        if (distance < bestDistance) { bestDistance = distance; bestSeriesIndex = searchIndex; }
      }

      if (bestSeriesIndex === -1) return hide(); // a gap in every series
      var point = bestSeriesIndex * pointCount + nearestIndex;
      if (point === last) return;
      last = point;

      var pointX = coordsX[bestSeriesIndex * pointCount + nearestIndex];
      var pointY = coordsY[bestSeriesIndex * pointCount + nearestIndex];

      if (!indicator) {
        indicator = document.createElementNS(SVG_NS, 'circle') as SVGCircleElement;
        indicator.setAttribute('r', '5');
        indicator.setAttribute('class', 'chart-indicator');
        svg.appendChild(indicator);
      }
      indicator.setAttribute('transform', 'translate(' + pointX + ',' + pointY + ')');
      indicator.setAttribute('fill', colors[bestSeriesIndex % colors.length]);
      indicator.removeAttribute('display');

      var v = data[bestSeriesIndex][nearestIndex];
      var lines = config.formatTooltip
        ? config.formatTooltip(labels[nearestIndex], v, bestSeriesIndex)
        : [labels[nearestIndex], (seriesCount > 1 || config.seriesLabels ? seriesNames[bestSeriesIndex] + ': ' : '') + fmt(v)];
      tip.show(lines, pointX, pointY - 6, 'above');
    },
    hide
  );
  return handle;
}
