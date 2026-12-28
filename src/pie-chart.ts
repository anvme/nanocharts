import {
  ChartHandle, NO_CHART, PALETTE, SVG_NS, TooltipLines, attachHoverListeners, dataTable, esc, maxWidth, numberFormatter, observeResize,
  resetContainer, resolveContainer, svgOpen, svgTooltip, textMeasurer, toNumbers, useTable, valueDigits, writeChart
} from './shared';

/**
 * Configuration for a pie chart instance.
 */
export interface PieChartConfig {
  /** One numeric value per slice. Missing (`null`) and negative values get no slice. */
  data: (number | null)[];
  /** Label per slice. Must match data length. */
  labels: string[];
  /** Color per slice: any CSS colour or `var(--token)`. Defaults to `--chart-1`… */
  colors?: string[];
  /** Chart width in pixels. Defaults to container's clientWidth or 350. */
  width?: number;
  /** Chart height in pixels. Defaults to width (square). */
  height?: number;
  /** Donut mode (hollow center). Default false. */
  donut?: boolean;
  /** Donut ring thickness in pixels. Default 60. */
  donutWidth?: number;
  /** Show labels outside slices. Default true. */
  showLabels?: boolean;
  /** Enable hover tooltip. Default true. */
  hover?: boolean;
  /** BCP 47 locale for numbers and percentages. Defaults to the browser's. */
  locale?: string;
  /** Formats a slice value for the tooltip and table. Overrides `locale`. */
  formatValue?: (value: number) => string;
  /** Custom tooltip text: return one string per line. */
  formatTooltip?: (label: string, value: number, percent: number) => TooltipLines;
  /** Accessible name: caption of the hidden data table, or the SVG's aria-label when `table` is false. */
  ariaLabel?: string;
  /** Render a visually hidden data table with the numbers. Default: up to 500 rows; `true` forces it. */
  table?: boolean;
  /** Font size of labels and tooltip in px. Default 12. */
  fontSize?: number;
}

var TWO_PI = Math.PI * 2;

/**
 * Creates a high-performance SVG pie/donut chart inside the specified container (id or element).
 */
export function NanoPieChart(target: string | HTMLElement, config: PieChartConfig): ChartHandle {
  var labels = config.labels;
  var colors = config.colors || PALETTE;
  var isDonut = config.donut === true;
  var donutWidth = config.donutWidth !== undefined ? config.donutWidth : 60;
  var showLabels = config.showLabels !== false;
  var hoverEnabled = config.hover !== false;
  var fontSize = config.fontSize || 12;
  var pct = new Intl.NumberFormat(config.locale, { style: 'percent', maximumFractionDigits: 0 });
  var pct1 = new Intl.NumberFormat(config.locale, { style: 'percent', maximumFractionDigits: 1 });

  var container = resolveContainer(target);
  if (!container) return NO_CHART;
  var handle = resetContainer(container);
  var measure = textMeasurer(container, fontSize);
  var chartWidth = config.width || container.clientWidth || 350;
  var chartHeight = config.height || chartWidth;
  var sliceCount = Math.min(config.data.length, labels.length);
  if (!sliceCount) { container.innerHTML = ''; return handle; }
  var data = toNumbers(config.data, sliceCount); // NaN = missing
  var withTable = useTable(config.table, sliceCount);
  var i: number;

  // ── Phase 1: Pure math (zero DOM) ──
  // Missing and negative values have no slice
  function amount(s: number): number { return data[s] > 0 ? data[s] : 0; }
  var total = 0, largest = 0;
  for (i = 0; i < sliceCount; i++) { total += amount(i); largest = Math.max(largest, amount(i)); }
  var fmt = numberFormatter(config.locale, config.formatValue, largest > 0 ? valueDigits(largest) : 2);

  var startAngles = new Float64Array(sliceCount);
  var endAngles = new Float64Array(sliceCount);
  var shares = new Float64Array(sliceCount); // 0–1
  var angle = -Math.PI / 2; // start at 12 o'clock
  var labelTexts: string[] = [];

  for (i = 0; i < sliceCount; i++) {
    startAngles[i] = angle;
    shares[i] = total > 0 ? amount(i) / total : 0;
    angle += shares[i] * TWO_PI;
    endAngles[i] = angle;
    labelTexts.push(labels[i] + ' ' + pct.format(shares[i]));
  }

  // Radius leaves room for the outside labels that are drawn (measured, not guessed)
  function hasLabel(s: number): boolean { return shares[s] >= 0.05; } // no labels for tiny slices
  var centerX = chartWidth / 2;
  var centerY = chartHeight / 2;
  var labelGap = 10;
  var outerR = showLabels
    ? Math.min(centerX - maxWidth(labelTexts.filter(function (_, s) { return hasLabel(s); }), measure) - labelGap - 4, centerY - fontSize - labelGap - 4)
    : Math.min(centerX, centerY) - 10;
  outerR = Math.max(outerR, 20);
  var innerR = isDonut ? Math.max(outerR - donutWidth, 0) : 0;

  function slicePath(s: number): string {
    var cos1 = Math.cos(startAngles[s]), sin1 = Math.sin(startAngles[s]);
    var cos2 = Math.cos(endAngles[s]), sin2 = Math.sin(endAngles[s]);
    var largeArc = endAngles[s] - startAngles[s] > Math.PI ? 1 : 0;
    var ox1 = centerX + outerR * cos1, oy1 = centerY + outerR * sin1;
    var ox2 = centerX + outerR * cos2, oy2 = centerY + outerR * sin2;
    // A full circle can't be one arc: split it
    if (endAngles[s] - startAngles[s] >= TWO_PI - 0.0001) {
      var outer = 'M' + (centerX - outerR) + ',' + centerY + 'a' + outerR + ',' + outerR + ' 0 1 1 ' + (2 * outerR) + ',0a' + outerR + ',' + outerR + ' 0 1 1 ' + (-2 * outerR) + ',0Z';
      return innerR
        ? outer + 'M' + (centerX - innerR) + ',' + centerY + 'a' + innerR + ',' + innerR + ' 0 1 0 ' + (2 * innerR) + ',0a' + innerR + ',' + innerR + ' 0 1 0 ' + (-2 * innerR) + ',0Z'
        : outer;
    }
    if (isDonut) {
      var ix1 = centerX + innerR * cos1, iy1 = centerY + innerR * sin1;
      var ix2 = centerX + innerR * cos2, iy2 = centerY + innerR * sin2;
      return 'M' + ox1.toFixed(2) + ',' + oy1.toFixed(2)
        + 'A' + outerR + ',' + outerR + ' 0 ' + largeArc + ' 1 ' + ox2.toFixed(2) + ',' + oy2.toFixed(2)
        + 'L' + ix2.toFixed(2) + ',' + iy2.toFixed(2)
        + 'A' + innerR + ',' + innerR + ' 0 ' + largeArc + ' 0 ' + ix1.toFixed(2) + ',' + iy1.toFixed(2)
        + 'Z';
    }
    return 'M' + centerX.toFixed(2) + ',' + centerY.toFixed(2)
      + 'L' + ox1.toFixed(2) + ',' + oy1.toFixed(2)
      + 'A' + outerR + ',' + outerR + ' 0 ' + largeArc + ' 1 ' + ox2.toFixed(2) + ',' + oy2.toFixed(2)
      + 'Z';
  }

  // ── Phase 2: Build SVG string ──
  var svgMarkup = svgOpen(chartWidth, chartHeight, fontSize, config.ariaLabel || labelTexts.join(', '), withTable);

  for (i = 0; i < sliceCount; i++) {
    // Skip tiny slices (<0.5°) to avoid rendering artifacts
    if (endAngles[i] - startAngles[i] < 0.009) continue;
    svgMarkup += '<path d="' + slicePath(i) + '" fill="' + esc(colors[i % colors.length]) + '" class="chart-slice"' + (isDonut ? ' fill-rule="evenodd"' : '') + '/>';
  }

  // ── Phase 3: Labels (SVG text, anchored away from the pie) ──
  if (showLabels) {
    var labelR = outerR + labelGap;
    for (i = 0; i < sliceCount; i++) {
      if (!hasLabel(i)) continue;
      var midAngle = (startAngles[i] + endAngles[i]) / 2;
      var cos = Math.cos(midAngle), sin = Math.sin(midAngle);
      var lx = centerX + labelR * cos;
      var ly = centerY + labelR * sin + sin * fontSize * 0.4;
      var anchor = cos > 0.15 ? 'start' : cos < -0.15 ? 'end' : 'middle';
      svgMarkup += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" dy="0.32em" class="chart-tick"' +
        (anchor !== 'start' ? ' text-anchor="' + anchor + '"' : '') + '>' + esc(labelTexts[i]) + '</text>';
    }
  }

  svgMarkup += '</svg>';

  // ── Phase 4: Single DOM write (+ hidden data table) ──
  writeChart(container, svgMarkup, withTable ? function () {
    var rows: string[][] = [];
    for (var s = 0; s < sliceCount; s++)
      rows.push([labels[s], isNaN(data[s]) ? '–' : fmt(data[s]), isNaN(data[s]) ? '–' : pct1.format(shares[s])]);
    return dataTable(config.ariaLabel || '', ['', 'Value', '%'], rows);
  } : null);

  // ── Phase 5: Auto-resize ──
  if (!config.width) {
    observeResize(container, function () { NanoPieChart(container!, config); }, !!config.height);
  }

  // ── Phase 6: Lazy hover ──
  if (!hoverEnabled) return handle;

  var svgEl = container.firstChild as SVGSVGElement;
  var highlight: SVGPathElement | null = null;
  var tip = svgTooltip(svgEl, chartWidth, chartHeight, fontSize, measure);
  var lastSlice = -1;
  var lines: TooltipLines = [];

  function hide() {
    if (highlight) highlight.setAttribute('display', 'none');
    tip.hide();
    lastSlice = -1;
  }

  attachHoverListeners(container, svgEl,
    function (mx, my) {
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

      if (!highlight) {
        highlight = document.createElementNS(SVG_NS, 'path') as SVGPathElement;
        highlight.setAttribute('class', 'chart-indicator');
        if (isDonut) highlight.setAttribute('fill-rule', 'evenodd');
        svgEl.appendChild(highlight);
      }
      if (hitSlice !== lastSlice) {
        lastSlice = hitSlice;
        highlight.setAttribute('d', slicePath(hitSlice));
        lines = config.formatTooltip
          ? config.formatTooltip(labels[hitSlice], data[hitSlice], shares[hitSlice] * 100)
          : [labels[hitSlice], fmt(data[hitSlice]) + ' (' + pct1.format(shares[hitSlice]) + ')'];
      }
      highlight.removeAttribute('display');

      tip.show(lines, mx, my - 6, 'above');
    },
    hide
  );
  return handle;
}
