import {
  AxisOptions, PALETTE, Padding, SVG_NS, allIntegers, attachHoverListeners, dataTable, labelStep, maxWidth,
  niceTicks, numberFormatter, observeResize, resetContainer, resolveContainer, svgOpen, svgText, svgTooltip, textMeasurer
} from './shared';

/**
 * Configuration for a chart instance.
 */
export interface LineChartConfig extends AxisOptions {
  /** Array of data series. Each inner array is one series of numeric values. */
  data: number[][];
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
export function NanoLineChart(target: string | HTMLElement, config: LineChartConfig): void {
  var data = config.data;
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
  var withTable = config.table !== false;
  var fontSize = config.fontSize || 12;
  var fmt = numberFormatter(config.locale, config.formatValue);

  var container = resolveContainer(target);
  if (!container || !data.length || !data[0].length) return;
  resetContainer(container);
  var measure = textMeasurer(container, fontSize);
  var chartWidth = config.width || container.clientWidth || 600;
  var chartHeight = config.height || 350;

  var seriesCount = data.length;
  var pointCount = labels.length;
  var seriesIndex: number, pointIndex: number, tickIndex: number;
  var seriesNames: string[] = [];
  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++)
    seriesNames.push((config.seriesLabels && config.seriesLabels[seriesIndex]) || (seriesCount > 1 ? 'Series ' + (seriesIndex + 1) : yLabel || 'Value'));

  // ── Phase 1: Pure math (zero DOM) ──
  var minValue = data[0][0], maxValue = data[0][0];
  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++)
    for (pointIndex = 0; pointIndex < data[seriesIndex].length; pointIndex++) {
      if (data[seriesIndex][pointIndex] < minValue) minValue = data[seriesIndex][pointIndex];
      if (data[seriesIndex][pointIndex] > maxValue) maxValue = data[seriesIndex][pointIndex];
    }

  // Nice, locale-formatted value ticks
  var ticks = niceTicks(minValue, maxValue, config.tickCount || 5, allIntegers(data));
  var tickCount = ticks.length;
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
    top: dp.top !== undefined ? dp.top : auto.top,
    right: dp.right !== undefined ? dp.right : auto.right,
    bottom: dp.bottom !== undefined ? dp.bottom : auto.bottom,
    left: dp.left !== undefined ? dp.left : auto.left
  };
  var plotWidth = chartWidth - padding.left - padding.right;
  var plotHeight = chartHeight - padding.top - padding.bottom;
  var plotBottom = padding.top + plotHeight;
  var stepX = pointCount > 1 ? plotWidth / (pointCount - 1) : 0;

  // Int16Array — half memory of Float32Array, perfect for integer pixel coords
  var totalCoords = seriesCount * pointCount;
  var coordsX = new Int16Array(totalCoords);
  var coordsY = new Int16Array(totalCoords);
  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++)
    for (pointIndex = 0; pointIndex < pointCount; pointIndex++) {
      var coordIndex = seriesIndex * pointCount + pointIndex;
      coordsX[coordIndex] = (padding.left + pointIndex * stepX) | 0;
      coordsY[coordIndex] = (padding.top + plotHeight - ((data[seriesIndex][pointIndex] - minValue) / range) * plotHeight) | 0;
    }

  var gridYPositions = new Int16Array(tickCount);
  for (tickIndex = 0; tickIndex < tickCount; tickIndex++)
    gridYPositions[tickIndex] = Math.round(padding.top + plotHeight - ((ticks[tickIndex] - minValue) / range) * plotHeight);

  // ── Phase 2: Build SVG string ──
  var svgMarkup = svgOpen(chartWidth, chartHeight, fontSize, config.ariaLabel || '', withTable);

  if (showGrid) {
    var gridPath = '';
    for (tickIndex = 0; tickIndex < tickCount; tickIndex++)
      gridPath += 'M' + padding.left + ',' + gridYPositions[tickIndex] + 'H' + (padding.left + plotWidth);
    svgMarkup += '<path d="' + gridPath + '" class="chart-grid"' + (gridDashed ? ' stroke-dasharray="3 4"' : '') + '/>';
  }

  for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++) {
    var ci = seriesIndex * pointCount;
    var pathData = 'M' + coordsX[ci] + ',' + coordsY[ci];

    if (smooth) {
      // Catmull-Rom → Cubic Bezier, directly from Int16Array coords
      for (pointIndex = 0; pointIndex < pointCount - 1; pointIndex++) {
        var prevI = pointIndex ? pointIndex - 1 : 0;
        var next2I = pointIndex + 2 < pointCount ? pointIndex + 2 : pointCount - 1;
        var curX = coordsX[ci + pointIndex], curY = coordsY[ci + pointIndex];
        var nextX = coordsX[ci + pointIndex + 1], nextY = coordsY[ci + pointIndex + 1];
        var prevX = coordsX[ci + prevI], prevY = coordsY[ci + prevI];
        var next2X = coordsX[ci + next2I], next2Y = coordsY[ci + next2I];
        pathData += ' C' + ((curX + (nextX - prevX) / 6) | 0) + ',' + ((curY + (nextY - prevY) / 6) | 0)
          + ' ' + ((nextX - (next2X - curX) / 6) | 0) + ',' + ((nextY - (next2Y - curY) / 6) | 0)
          + ' ' + nextX + ',' + nextY;
      }
    } else {
      for (pointIndex = 1; pointIndex < pointCount; pointIndex++)
        pathData += 'L' + coordsX[ci + pointIndex] + ',' + coordsY[ci + pointIndex];
    }

    var color = colors[seriesIndex % colors.length];
    if (areaFill) {
      var firstX = coordsX[ci], lastX = coordsX[ci + pointCount - 1];
      svgMarkup += '<path d="' + pathData + ' L' + lastX + ',' + plotBottom + ' L' + firstX + ',' + plotBottom + ' Z"'
        + ' fill="' + color + '" fill-opacity="' + areaOpacity + '" class="chart-area"/>';
    }

    svgMarkup += '<path d="' + pathData + '" class="chart-series" stroke="' + color + '"'
      + (strokeWidth !== 2.5 ? ' stroke-width="' + strokeWidth + '"' : '') + '/>';
  }

  // ── Phase 3: Labels (SVG text) ──
  if (showTicks) {
    for (tickIndex = 0; tickIndex < tickCount; tickIndex++)
      svgMarkup += svgText(padding.left - 6, gridYPositions[tickIndex], 'chart-tick', 'end', tickLabels[tickIndex], '0.32em');
    var step = labelStep(labels, stepX || plotWidth, measure, config.labelStep);
    for (pointIndex = 0; pointIndex < pointCount; pointIndex += step)
      svgMarkup += svgText(coordsX[pointIndex], plotBottom + 8, 'chart-tick', 'middle', labels[pointIndex], '0.71em');
  }
  if (xLabel) svgMarkup += svgText(Math.round(padding.left + plotWidth / 2), chartHeight - 4, 'chart-title', 'middle', xLabel);
  if (yLabel) svgMarkup += svgText(0, fontSize, 'chart-title', 'start', yLabel);

  svgMarkup += '</svg>';

  // ── Phase 4: Single innerHTML write (+ hidden data table) ──
  var table = '';
  if (withTable) {
    var rows: string[][] = [];
    for (pointIndex = 0; pointIndex < pointCount; pointIndex++) {
      var row = [labels[pointIndex]];
      for (seriesIndex = 0; seriesIndex < seriesCount; seriesIndex++) row.push(fmt(data[seriesIndex][pointIndex]));
      rows.push(row);
    }
    table = dataTable(config.ariaLabel || '', [xLabel].concat(seriesNames), rows);
  }
  container.innerHTML = svgMarkup + table;

  // ── Phase 5: Auto-resize ──
  if (!config.width) {
    observeResize(container, function () { NanoLineChart(container!, config); });
  }

  // ── Phase 6: Lazy hover ──
  if (!hoverEnabled) return;

  var svg = container.firstChild as SVGSVGElement;
  var indicator: SVGCircleElement | null = null;
  var tip = svgTooltip(svg, chartWidth, chartHeight, fontSize, measure);

  function hide() {
    if (indicator) indicator.setAttribute('display', 'none');
    tip.hide();
  }

  attachHoverListeners(container, svg,
    function (mouseX, mouseY) {
      if (mouseX < padding.left - 4 || mouseX > padding.left + plotWidth + 4 || mouseY < padding.top || mouseY > plotBottom) return hide();

      var relativeX = Math.max(0, Math.min(plotWidth, mouseX - padding.left));
      var nearestIndex = stepX ? (relativeX / stepX + 0.5) | 0 : 0;
      if (nearestIndex >= pointCount) nearestIndex = pointCount - 1;

      var bestSeriesIndex = 0;
      var bestDistance = Math.abs(coordsY[nearestIndex] - mouseY);
      for (var searchIndex = 1; searchIndex < seriesCount; searchIndex++) {
        var distance = Math.abs(coordsY[searchIndex * pointCount + nearestIndex] - mouseY);
        if (distance < bestDistance) { bestDistance = distance; bestSeriesIndex = searchIndex; }
      }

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
}
