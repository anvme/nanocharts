// Parts common to the line and bar charts: series, value axis, plot area, grid, titles, table, tooltip text.
import type { AxisOptions, Drawing, HoverHandlers, Padding, TooltipLines } from './shared';
import {
  allIntegers, categoryCount, dataTable, labelStep, niceTicks, num, numberFormatter, palette, readLabels, summary, svgOpen, svgText, textMeasurer, toNumbers,
  useTable, valueDigits
} from './shared';

/** Options the line and bar charts have in common. */
export interface XYConfig extends AxisOptions {
  /** Array of data series. Each inner array is one series of numeric values; `null` is a missing value. */
  data: (number | null | undefined)[][];
  /** Category labels. Must match the length of each data series. */
  labels: string[];
  /** X-axis title. */
  xLabel?: string;
  /** Y-axis title. */
  yLabel?: string;
  /** Colors for each series: any CSS colour, `currentColor` or `var(--token)`. Defaults to `--chart-1`… */
  colors?: string[];
  /** Chart width in pixels. Defaults to the container's content width or 600. */
  width?: number;
  /** Chart height in pixels. Defaults to 350. */
  height?: number;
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

/** The checked input of a chart. */
export interface Series {
  /** Categories to draw. `labels` and every series in `data` have this length. */
  count: number;
  labels: string[];
  /** Numbers to draw; NaN = missing. */
  data: number[][];
  names: string[];
  colors: string[];
  width: number;
  height: number;
  fontSize: number;
  showTicks: boolean;
  measure: (text: string, bold?: boolean) => number;
}

/** `valueTitle` is the title of the value axis, the name of a single unnamed series. */
export function readSeries(container: HTMLElement, width: number, config: XYConfig, valueTitle: string | undefined): Series | null {
  var count = categoryCount(config.data, config.labels);
  if (!count) return null;
  var fontSize = num(config.fontSize, 12, 1);
  var data: number[][] = [], names: string[] = [];
  for (var s = 0; s < config.data.length; s++) {
    data.push(toNumbers(config.data[s], count));
    names.push((config.seriesLabels && config.seriesLabels[s]) || (config.data.length > 1 ? 'Series ' + (s + 1) : valueTitle || 'Value'));
  }
  return {
    count: count, labels: readLabels(config.labels, count), data: data, names: names, colors: palette(config.colors),
    width: width, height: num(config.height, 350, 1), fontSize: fontSize, showTicks: config.showTicks !== false,
    measure: textMeasurer(container, fontSize)
  };
}

export interface ValueAxis {
  min: number;
  max: number;
  ticks: number[];
  labels: string[];
  format: (value: number) => string;
}

/** "Nice", locale-formatted ticks covering [min, max]. */
export function valueAxis(series: Series, config: XYConfig, min: number, max: number): ValueAxis {
  var ticks = niceTicks(min, max, num(config.tickCount, 5, 1), allIntegers(series.data));
  var format = numberFormatter(config.locale, config.formatValue, valueDigits(ticks[1] - ticks[0]));
  return {
    min: ticks[0], max: ticks[ticks.length - 1], ticks: ticks, format: format,
    labels: ticks.map(function (tick) { return format(tick); })
  };
}

/** The area the data is drawn in, in SVG units. */
export interface Plot { top: number; left: number; bottom: number; right: number; width: number; height: number }

/** Plot area inside the configured padding; `auto` is used for the sides left out, plus room for the axis titles. */
export function plotArea(series: Series, config: XYConfig, auto: Padding): Plot {
  var given = config.padding || {};
  var titleRoom = series.fontSize + 8;
  var top = num(given.top, auto.top + (config.yLabel ? titleRoom : 0), -Infinity);
  var left = num(given.left, auto.left, -Infinity);
  // Never negative: that would mirror the data
  var width = Math.max(1, series.width - left - num(given.right, auto.right, -Infinity));
  var height = Math.max(1, series.height - top - num(given.bottom, auto.bottom + (config.xLabel ? titleRoom : 0), -Infinity));
  return { top: top, left: left, bottom: top + height, right: left + width, width: width, height: height };
}

/** Show every n-th value label of a horizontal axis, so that they don't overlap and both ends are labelled. */
function valueStep(labels: string[], positions: number[], measure: (text: string) => number): number {
  var last = labels.length - 1;
  var every = labelStep(labels, positions[1] - positions[0], measure);
  while (every < last && last % every) every++;
  return every > last && (measure(labels[0]) + measure(labels[last])) / 2 + 4 <= positions[last] - positions[0] ? last : every;
}

/**
 * Wraps the drawn series into a complete chart: grid below, labels and titles above, hidden table after it.
 * `positions` are the pixel positions of the value ticks; `horizontal` puts the value axis at the bottom.
 */
export function finish(series: Series, config: XYConfig, axis: ValueAxis, plot: Plot, positions: number[], horizontal: boolean,
  marks: string, categoryLabels: string, hover: (svg: SVGSVGElement) => HoverHandlers): Drawing {
  var withTable = useTable(config.table, series.count);
  var grid = '', values = '';
  var every = horizontal
    ? valueStep(axis.labels, positions, series.measure)
    : Math.max(1, Math.ceil(series.fontSize / Math.abs(positions[1] - positions[0]))); // very low charts
  for (var t = 0; t < positions.length; t++) {
    var at = positions[t];
    grid += horizontal ? 'M' + at + ',' + plot.top + 'V' + plot.bottom : 'M' + plot.left + ',' + at + 'H' + plot.right;
    if (t % every) continue;
    values += horizontal
      ? svgText(at, plot.bottom + 8, 'chart-tick', 'middle', axis.labels[t], '0.71em')
      : svgText(plot.left - 6, at, 'chart-tick', 'end', axis.labels[t], '0.32em');
  }

  var svg = svgOpen(series.width, series.height, series.fontSize,
    config.ariaLabel || (withTable ? '' : summary(series.names, series.data, axis.format)), withTable);
  if (config.showGrid !== false)
    svg += '<path d="' + grid + '" class="chart-grid"' + (config.gridDashed === true ? ' stroke-dasharray="3 4"' : '') + '/>';
  svg += marks;
  if (series.showTicks) svg += values + categoryLabels;
  if (config.xLabel) svg += svgText(Math.round(plot.left + plot.width / 2), series.height - 4, 'chart-title', 'middle', config.xLabel);
  if (config.yLabel) svg += svgText(0, series.fontSize, 'chart-title', 'start', config.yLabel);

  var table = '';
  if (withTable)
    table = dataTable(config.ariaLabel || '', [(horizontal ? config.yLabel : config.xLabel) || ''].concat(series.names), series.labels.map(function (label, i) {
      return [label].concat(series.data.map(function (values) { return isNaN(values[i]) ? '–' : axis.format(values[i]); }));
    }));
  return { svg: svg + '</svg>', table: table, hover: config.hover !== false ? hover : undefined };
}

/** Tooltip text of one value: the user's, or the label and the formatted number. */
export function tooltipLines(series: Series, config: XYConfig, axis: ValueAxis, s: number, i: number): TooltipLines {
  var value = series.data[s][i];
  return config.formatTooltip
    ? config.formatTooltip(series.labels[i], value, s)
    : [series.labels[i], (series.data.length > 1 || config.seriesLabels ? series.names[s] + ': ' : '') + axis.format(value)];
}
