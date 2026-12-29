// Parts common to the line and bar charts: series, value axis, plot area, grid, titles, table, tooltip text.
import type { AxisOptions, Drawing, HoverHandlers, Padding, TooltipLines } from './shared';
import {
  allIntegers, categoryCount, dataTable, decimalsOf, esc, exactSum, labelStep, niceTicks, num, numberFormatter, palette, percentFormatter, ratio, readLabels, real, sum, summary, svgOpen, svgText, textMeasurer, toNumbers,
  useTable, valueDigits
} from './shared';
import type { Key } from './key';
import { drawKeys, placeKeys } from './key';

/** A dashed line across the chart at one value: an average, a target, a limit. */
export interface ReferenceLine {
  /** Where the line is. The words are calculated from the data, without the missing values. */
  value: number | 'average' | 'median' | 'min' | 'max';
  /** Name shown with the value above the chart. Default: "Average", "Median"…, or the value alone. `''` shows no text. */
  label?: string;
  /** For a calculated line: index of the series. Default: the first one; in a stacked bar chart the total of each stack. */
  series?: number;
  /** Any CSS colour. Defaults to `--chart-reference`, or the colour of the axis titles. */
  color?: string;
}

/** A coloured band across the chart between two values, for example the normal range. */
export interface ReferenceZone {
  /** Lower end. Left out: the zone starts at the lower end of the axis. */
  from?: number;
  /** Upper end. Left out: the zone goes on to the upper end of the axis. */
  to?: number;
  /** Name shown with the values above the chart. Default: the values alone. `''` shows no text. */
  label?: string;
  /** Any CSS colour, drawn at 15% opacity. Defaults to `--chart-zone`, or the colour of the axis titles. */
  color?: string;
}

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
  /** Show the names of the series above the chart; with `value`, also their last value or their sum. Default false. */
  legend?: boolean | { value?: 'last' | 'total' };
  /** What hover shows: the nearest value, or all series of the category with a line that marks it. Default 'one'. */
  tooltip?: 'one' | 'all';
  /** One or more coloured bands between two values. The value axis grows to include them. */
  referenceZone?: ReferenceZone | ReferenceZone[];
  /** One or more dashed lines at a value, or at the average, median, minimum or maximum of the data. The value axis grows to include them. */
  referenceLine?: ReferenceLine | ReferenceLine[];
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
  /** Title of the value axis where it is not the name of the series: what is measured, for the table and the summary. */
  title: string;
  colors: string[];
  width: number;
  height: number;
  fontSize: number;
  showTicks: boolean;
  measure: (text: string, bold?: boolean) => number;
  lines: Line[];
  zones: Zone[];
  /** Names above the plot, and the rows they take together with the title of the vertical axis. */
  keys: Key[];
  rows: number;
  /** Whether a series is part of the stack. */
  stacked: (s: number) => boolean;
  /** Bars stacked to 100%: the values as percentages of their category; lines unchanged. */
  shares: number[][] | null;
  /** Formats the percentages of `tooltip: 'all'`; not set where there are none. */
  percent?: (share: number) => string;
  /** Extra space between the plot and its tick labels, px. */
  clear?: number;
  /** Heading and rows of the hidden table, for charts whose series don't share their categories. */
  tableRows?: () => string[][];
  /** For the accessible name of a chart without a table. */
  about?: string;
}

/** A reference line that can be drawn. */
interface Line {
  value: number;
  /** Calculated: always inside the range of the data. */
  calculated: boolean;
  /** Has many decimals. */
  mean: boolean;
  name: string;
  /** From the config: '' = no text above the chart. */
  label: string | undefined;
  color: string;
  /** The value as text. */
  shown: string;
}

/** A zone that can be drawn; open ends are infinite. */
interface Zone { from: number; to: number; name: string; label: string | undefined; color: string; shown: string }

/** Average of the numbers, NaN if there are none. */
function average(values: number[], parts?: number): number {
  var total = exactSum(values), n = parts === undefined ? values.length : parts;
  return isFinite(total) ? total / n : sum(values, n);
}

/** Sorts the list it gets. */
function median(values: number[]): number {
  values.sort(function (a, b) { return a - b; });
  var high = values[values.length >> 1], low = values[(values.length - 1) >> 1];
  return isFinite(low + high) ? (low + high) / 2 : low / 2 + high / 2;
}

/** What a reference line can calculate: its default name, and how. The values have no gaps. */
var CALCULATE: [string, string, (values: number[]) => number][] = [
  ['average', 'Average', average],
  ['median', 'Median', median],
  ['min', 'Minimum', function (values) { return values.reduce(function (a, b) { return Math.min(a, b); }, Infinity); }],
  ['max', 'Maximum', function (values) { return values.reduce(function (a, b) { return Math.max(a, b); }, -Infinity); }]
];

/** Total of each category, NaN where every series has a gap. */
function totals(data: number[][]): number[] {
  return data[0].map(function (_, i) {
    var values = data.map(function (series) { return series[i]; }).filter(function (value) { return !isNaN(value); });
    return values.length ? exactSum(values) : NaN;
  });
}

/** The part of a value in the sum of these sizes (none is negative), also when the sum is too large for a number. */
export function sharesOf(sizes: number[]): (value: number) => number {
  var total = exactSum(sizes);
  if (isFinite(total)) return function (value) { return total ? value / total : value; };
  var largest = CALCULATE[3][2](sizes), parts = sum(sizes.map(function (size) { return size / largest; }));
  return function (value) { return value / largest / parts; };
}

/** Each stacked value as a percentage of its category, by size: negative values stay negative. */
function percentages(data: number[][], stacked: (s: number) => boolean): number[][] {
  var out = data.map(function (values) { return values.slice(); });
  data[0].forEach(function (_, i) {
    var sizes = data.filter(function (values, s) { return stacked(s) && values[i]; }).map(function (values) { return Math.abs(values[i]); });
    var share = sharesOf(sizes);
    data.forEach(function (values, s) { if (stacked(s)) out[s][i] = share(values[i]) * 100; });
  });
  return out;
}

/** One object or a list of them, without anything else. */
function list<T>(value: T | T[] | null | undefined): T[] {
  return ([] as T[]).concat(value || []).filter(function (item) { return !!item && typeof item === 'object'; });
}

/** `legend` as an object, or null if it is off. */
export function legendOf<T>(legend: boolean | T | undefined): Partial<T> | null {
  return legend === true ? {} : legend && typeof legend === 'object' && !Array.isArray(legend) ? legend : null;
}

function text(label: unknown): string | undefined { return label === undefined || label === null ? undefined : String(label); }

/** The reference lines of the config; those without a usable value are left out. `stack`: the series that are stacked. */
function readLines(config: XYConfig, data: number[][], stack: number[][] | null): Line[] {
  var lines: Line[] = [], stackTotals: number[] | undefined;
  function known(v: number): boolean { return !isNaN(v); }
  /** Of the totals of each stack. The average is calculated from the parts: the totals may be too large for a number. */
  function ofStack(how: (values: number[]) => number, stack: number[][]): number {
    stackTotals = stackTotals || totals(stack).filter(known);
    return how === average ? average(stack.reduce(function (all, values) { values.forEach(function (v) { if (known(v)) all.push(v); }); return all; }, [] as number[]), stackTotals.length) : how(stackTotals.slice());
  }
  list(config.referenceLine).forEach(function (line) {
    var how = CALCULATE.find(function (c) { return c[0] === line.value; });
    var value = how
      ? line.series !== undefined && line.series !== null ? how[2]((data[num(line.series, -1, 0)] || []).filter(known))
      : stack ? ofStack(how[2], stack) : how[2](data[0].filter(known))
      : real(line.value);
    if (!isFinite(value)) return;
    var label = text(line.label);
    lines.push({
      value: value, calculated: !!how, mean: line.value === 'average' || line.value === 'median',
      name: label || (how ? how[1] : 'Reference line'), label: label === undefined && how ? how[1] : label,
      color: line.color || 'var(--chart-reference, var(--chart-title, var(--nc-title)))', shown: ''
    });
  });
  return lines;
}

/** The zones of the config; those without any end are left out. */
function readZones(config: XYConfig): Zone[] {
  var zones: Zone[] = [];
  list(config.referenceZone).forEach(function (zone) {
    var from = real(zone.from), to = real(zone.to);
    if (isNaN(from)) from = -Infinity;
    if (isNaN(to)) to = Infinity;
    if (from === -Infinity && to === Infinity) return;
    var label = text(zone.label);
    zones.push({
      from: Math.min(from, to), to: Math.max(from, to), name: label || 'Zone', label: label,
      color: zone.color || 'var(--chart-zone, var(--chart-title, var(--nc-title)))', shown: ''
    });
  });
  return zones;
}

/** How to write a value of series `s`: with bars stacked to 100%, lines are percentages. */
export function formatOf(series: Series, axis: ValueAxis, s: number): (value: number) => string {
  return series.shares && !series.stacked(s) ? axis.formatTick : axis.format;
}

/** For the user's formatter: an average without its endless decimals, but with three more than the data has. */
function shorter(value: number, data: number[][]): number {
  var decimals = 0;
  for (var s = 0; s < data.length; s++) {
    var own = decimalsOf(data[s].filter(function (v) { return !isNaN(v); }));
    if (own < 0) return value;
    decimals = Math.max(decimals, own);
  }
  var short = +value.toFixed(Math.min(100, decimals + 3));
  return Math.abs(short - value) <= Math.abs(value) / 1000 ? short : value;
}

/** Writes the values of zones and reference lines, and places all names above the plot. */
function placeNames(series: Series, config: XYConfig, axis: ValueAxis): void {
  var legend = legendOf(config.legend), numbers = legend && legend.value;
  if (numbers === 'last' || numbers === 'total')
    series.data.forEach(function (values, s) {
      values = values.filter(function (value) { return !isNaN(value); });
      if (!values.length) return;
      series.keys[s].value = formatOf(series, axis, s)(numbers === 'last' ? values[values.length - 1] : exactSum(values));
    });
  function add(mark: 'dash' | 'zone', item: Line | Zone) {
    if (item.label !== '') series.keys.push({ mark: mark, text: (item.label ? item.label + ': ' : '') + item.shown, color: item.color });
  }
  series.zones.forEach(function (zone) {
    zone.shown = zone.from === -Infinity ? '≤ ' + axis.formatTick(zone.to) : zone.to === Infinity ? '≥ ' + axis.formatTick(zone.from)
      : axis.formatTick(zone.from) + ' – ' + axis.formatTick(zone.to);
    add('zone', zone);
  });
  series.lines.forEach(function (line) {
    line.shown = axis.formatTick(line.mean && config.formatValue && !series.shares ? shorter(line.value, series.data) : line.value);
    add('dash', line);
  });
  series.rows = Math.max(config.yLabel ? 1 : 0,
    placeKeys(series.keys, series.width, config.yLabel ? series.measure(config.yLabel, true) + 16 : 0, 1,
      Math.floor(series.height / 2 / (series.fontSize + 8)), series.measure)); // at least half of the height is for the data
}

/**
 * `valueTitle` is the title of the value axis, the name of a single unnamed series. `markOf`: how a series looks in the
 * legend. `stack`: series marked with a square are stacked.
 */
export function readSeries(container: HTMLElement, width: number, config: XYConfig, valueTitle: string | undefined,
  markOf: (s: number) => Key['mark'], stack?: boolean | 'percent'): Series | null {
  var count = categoryCount(config.data, config.labels);
  if (!count) return null;
  return makeSeries(container, width, config, valueTitle, count, readLabels(config.labels, count),
    config.data.map(function (values) { return toNumbers(values, count); }), markOf, stack);
}

/** The same from checked data. */
export function makeSeries(container: HTMLElement, width: number, config: XYConfig, valueTitle: string | undefined, count: number, labels: string[],
  data: number[][], markOf: (s: number) => Key['mark'], stack?: boolean | 'percent'): Series {
  var fontSize = num(config.fontSize, 12, 1), colors = palette(config.colors);
  var names = data.map(function (_, s) {
    return text((config.seriesLabels && config.seriesLabels[s])) || (data.length > 1 ? 'Series ' + (s + 1) : valueTitle || 'Value');
  });
  function stacked(s: number): boolean { return !!stack && markOf(s) === 'square'; }
  var title = valueTitle && names.some(function (name) { return name !== valueTitle; }) ? valueTitle : '';
  var hasStack = data.some(function (_, s) { return stacked(s); });
  var shares = stack === 'percent' ? percentages(data, stacked) : null;
  return {
    count: count, labels: labels, data: data, names: names, colors: colors, title: title,
    width: width, height: num(config.height, 350, 1), fontSize: fontSize, showTicks: config.showTicks !== false,
    measure: textMeasurer(container, fontSize), rows: 0, zones: readZones(config), stacked: stacked, shares: shares,
    percent: hasStack && config.tooltip === 'all' ? percentFormatter(config.locale) : undefined,
    lines: readLines(config, shares || data, hasStack ? (shares || data).filter(function (_, i) { return stacked(i); }) : null),
    keys: legendOf(config.legend) ? names.map(function (name, i) { return { mark: markOf(i), text: name, color: colors[i % colors.length] }; }) : []
  };
}

export interface ValueAxis {
  min: number;
  max: number;
  ticks: number[];
  labels: string[];
  /** Formats a value of the data. */
  format: (value: number) => string;
  /** Formats a position on the axis: the same, except for bars stacked to 100%. */
  formatTick: (value: number) => string;
}

/** "Nice", locale-formatted ticks covering [min, max]. */
export function scale(min: number, max: number, config: AxisOptions, integers: boolean): ValueAxis {
  var ticks = niceTicks(min, max, num(config.tickCount, 5, 1), integers);
  var format = numberFormatter(config.locale, config.formatValue, valueDigits(ticks[1] - ticks[0]), ticks[1] - ticks[0]);
  return {
    min: ticks[0], max: ticks[ticks.length - 1], ticks: ticks, format: format, formatTick: format,
    labels: ticks.map(function (tick) { return format(tick); })
  };
}

/** The axis of the values: also covers the reference lines and zones, and places their names. */
export function valueAxis(series: Series, config: XYConfig, min: number, max: number): ValueAxis {
  function include(value: number) {
    if (!isFinite(value)) return;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  series.lines.forEach(function (line) { if (!line.calculated) include(line.value); }); // a rounding error must not add a tick
  series.zones.forEach(function (zone) { include(zone.from); include(zone.to); });
  var axis: ValueAxis;
  if (series.shares) {
    var percent = percentFormatter(config.locale);
    axis = scale(min, max, { tickCount: config.tickCount, formatValue: function (value) { return percent(value / 100); } }, false);
    axis.format = numberFormatter(config.locale, config.formatValue);
  } else {
    axis = scale(min, max, config, allIntegers(series.data));
  }
  placeNames(series, config, axis);
  return axis;
}

/** The area the data is drawn in, in SVG units. */
export interface Plot { top: number; left: number; bottom: number; right: number; width: number; height: number }

/** Plot area inside the configured padding; `auto` is used for the sides left out, plus room for the axis titles and the names. */
export function plotArea(series: Series, config: XYConfig, auto: Padding): Plot {
  var given = config.padding || {};
  var titleRoom = series.fontSize + 8;
  var top = num(given.top, auto.top + series.rows * titleRoom, -Infinity);
  var left = num(given.left, auto.left, -Infinity);
  // Never negative: that would mirror the data
  var width = Math.max(1, series.width - left - num(given.right, auto.right, -Infinity));
  var height = Math.max(1, series.height - top - num(given.bottom, auto.bottom + (config.xLabel ? titleRoom : 0), -Infinity));
  return { top: top, left: left, bottom: top + height, right: left + width, width: width, height: height };
}

/** Show every n-th value label of a horizontal axis, so that they don't overlap and both ends are labelled. */
export function valueStep(labels: string[], positions: number[], measure: (text: string) => number): number {
  var last = labels.length - 1;
  function overlaps(every: number): boolean {
    for (var i = every; i <= last; i += every)
      if ((measure(labels[i - every]) + measure(labels[i])) / 2 + 4 > positions[i] - positions[i - every]) return true;
    return false;
  }
  var every = labelStep(labels, positions[1] - positions[0] || (positions[last] - positions[0]) / last, measure); // rounded positions can coincide
  while (every < last && (last % every || overlaps(every))) every++;
  return every > last && (measure(labels[0]) + measure(labels[last])) / 2 + 4 <= positions[last] - positions[0] ? last : every;
}

/**
 * Wraps the drawn series into a complete chart: grid below, labels and titles above, hidden table after it.
 * `positions` are the pixel positions of the value ticks; `horizontal` puts the value axis at the bottom.
 * `cross`: grid lines of the other axis.
 */
export function finish(series: Series, config: XYConfig, axis: ValueAxis, plot: Plot, positions: number[], horizontal: boolean,
  marks: string, categoryLabels: string, hover: (svg: SVGSVGElement) => HoverHandlers, cross?: string): Drawing {
  var withTable = useTable(config.table, series.count);
  var clear = series.clear || 0;
  var grid = cross || '', values = '';
  var every = horizontal
    ? valueStep(axis.labels, positions, series.measure)
    : Math.max(1, Math.ceil(series.fontSize / Math.abs(positions[1] - positions[0]))); // very low charts
  for (var t = 0; t < positions.length; t++) {
    var at = positions[t];
    grid += horizontal ? 'M' + at + ',' + plot.top + 'V' + plot.bottom : 'M' + plot.left + ',' + at + 'H' + plot.right;
    if (t % every) continue;
    values += horizontal
      ? svgText(at, plot.bottom + 8 + clear, 'chart-tick', 'middle', axis.labels[t], '0.71em')
      : svgText(plot.left - 6 - clear, at, 'chart-tick', 'end', axis.labels[t], '0.32em');
  }

  var extras = (series.zones as (Zone | Line)[]).concat(series.lines).map(function (item) { return [item.name, item.shown]; });
  /** Name with the range of the percentages, for bars stacked to 100%. */
  function withShares(name: string, s: number): string {
    var shares = series.shares![s].filter(function (share) { return !isNaN(share); });
    if (!series.stacked(s) || !shares.length) return name;
    var low = axis.formatTick(CALCULATE[2][2](shares)), high = axis.formatTick(CALCULATE[3][2](shares));
    return name + ' (' + (low === high ? low : low + ' – ' + high) + ')';
  }
  function place(value: number): number {
    value = Math.max(axis.min, Math.min(axis.max, value));
    return Math.round(positions[0] + ratio(value, axis.min, axis.max) * (positions[positions.length - 1] - positions[0]));
  }

  var svg = svgOpen(series.width, series.height, series.fontSize,
    config.ariaLabel || (withTable ? '' : (series.about || '') + (series.title ? series.title + ' – ' : '') + [summary(series.shares ? series.names.map(withShares) : series.names, series.data, function (value, s) { return formatOf(series, axis, s)(value); })].concat(extras.map(function (extra) { return extra.join(': '); })).join(', ')), withTable);
  series.zones.forEach(function (zone) {
    var from = place(zone.from), to = place(zone.to);
    svg += '<path d="' + (horizontal ? 'M' + from + ',' + plot.top + 'H' + to + 'V' + plot.bottom + 'H' + from : 'M' + plot.left + ',' + to + 'H' + plot.right + 'V' + from + 'H' + plot.left) +
      'Z" class="chart-zone" fill="' + esc(zone.color) + '" fill-opacity="0.15"/>';
  });
  if (config.showGrid !== false)
    svg += '<path d="' + grid + '" class="chart-grid"' + (config.gridDashed === true ? ' stroke-dasharray="3 4"' : '') + '/>';
  svg += marks;
  series.lines.forEach(function (line) {
    var at = place(line.value);
    svg += '<path d="' + (horizontal ? 'M' + at + ',' + plot.top + 'V' + plot.bottom : 'M' + plot.left + ',' + at + 'H' + plot.right) +
      '" class="chart-reference" fill="none" stroke="' + esc(line.color) + '" stroke-width="2" stroke-dasharray="5 3" shape-rendering="crispEdges"/>';
  });
  svg += drawKeys(series.keys, series.fontSize);
  if (series.showTicks) svg += values + categoryLabels;
  if (config.xLabel) svg += svgText(Math.round(plot.left + plot.width / 2), series.height - 4, 'chart-title', 'middle', config.xLabel);
  if (config.yLabel) svg += svgText(0, series.fontSize, 'chart-title', 'start', config.yLabel);

  var table = '';
  if (withTable) {
    var rows = series.tableRows ? series.tableRows() : [[(horizontal ? config.yLabel : config.xLabel) || ''].concat(series.names)].concat(series.labels.map(function (label, i) {
      return [label].concat(series.data.map(function (values, s) { return isNaN(values[i]) ? '–' : withShare(series, axis, s, i); }));
    }));
    table = dataTable(config.ariaLabel || series.title, rows[0], rows.slice(1), extras);
  }
  return { svg: svg + '</svg>', table: table, hover: config.hover !== false ? hover : undefined };
}

/** A value as text; with bars stacked to 100% followed by its percentage. */
function withShare(series: Series, axis: ValueAxis, s: number, i: number): string {
  return formatOf(series, axis, s)(series.data[s][i]) + (series.shares && series.stacked(s) ? ' (' + axis.formatTick(series.shares[s][i]) + ')' : '');
}

/** Tooltip text of one value: the user's, or the label and the formatted number. */
export function tooltipLines(series: Series, config: XYConfig, axis: ValueAxis, s: number, i: number): TooltipLines {
  var value = series.data[s][i];
  return config.formatTooltip
    ? config.formatTooltip(series.labels[i], value, s)
    : [series.labels[i], (series.data.length > 1 || config.seriesLabels ? series.names[s] + ': ' : '') + withShare(series, axis, s, i)];
}
