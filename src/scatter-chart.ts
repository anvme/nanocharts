import type { ChartHandle, Drawing, HoverHandlers, TooltipLines } from './shared';
import type { XYConfig } from './axes';
import { allIntegers, esc, maxWidth, mount, num, ratio, SVG_NS, svgText, svgTooltip, toNumbers } from './shared';
import { finish, legendOf, makeSeries, plotArea, scale, valueAxis, valueStep } from './axes';

/** Configuration for a scatter chart instance. */
export interface ScatterChartConfig extends Omit<XYConfig, 'data' | 'labels' | 'labelStep' | 'formatTooltip' | 'tooltip' | 'legend'> {
  /** Array of series. Each one is a list of `[x, y]` points; a point with a missing number is left out. */
  data: (number | null | undefined)[][][];
  /** Show the names of the series above the chart. Default false. */
  legend?: boolean;
  /** Radius of the points in px. Default 4. */
  pointRadius?: number;
  /** Formats the x values for ticks, tooltip and table. `formatValue` does the same for the y values. */
  formatX?: (value: number) => string;
  /** Custom tooltip text: return one string per line, or an empty array for no tooltip. */
  formatTooltip?: (x: number, y: number, seriesIndex: number) => TooltipLines;
}

/**
 * Creates an SVG scatter chart inside the specified container (id or element).
 * All points of a series are one path, so thousands of points are a handful of DOM nodes.
 */
export function NanoScatterChart(target: string | HTMLElement, config: ScatterChartConfig): ChartHandle {
  return mount(target, config.width, 600, true, function (container, width) { return draw(container, width, config); });
}

function round1(v: number): number { return Math.round(v * 10) / 10; }

function draw(container: HTMLElement, chartWidth: number, config: ScatterChartConfig): Drawing | null {
  // ── Phase 1: Pure math (zero DOM) ──
  // All points in one list
  var xs: number[] = [], ys: number[] = [], owner: number[] = [];
  var data: number[][] = config.data.map(function () { return []; }); // the y values of each series
  var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  config.data.forEach(function (points, s) {
    points.forEach(function (point) {
      var p = toNumbers(point || [], 2);
      if (isNaN(p[0]) || isNaN(p[1])) return;
      xs.push(p[0]); ys.push(p[1]); owner.push(s); data[s].push(p[1]);
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
    });
  });
  var count = xs.length;
  if (!count) return null;
  var xAxis = scale(minX, maxX, { locale: config.locale, formatValue: config.formatX, tickCount: config.tickCount }, allIntegers([xs]));
  var xy = Object.assign({}, config, { legend: !!legendOf(config.legend), tooltip: 'one' }) as unknown as XYConfig;
  var series = makeSeries(container, chartWidth, xy, config.yLabel, count, [], data, function () { return 'dot'; });
  series.tableRows = function () {
    var several = data.length > 1, title = config.xLabel || 'X';
    return [several ? ['', title, config.yLabel || 'Y'] : [title, chart.names[0]]].concat(xs.map(function (x, i) {
      return (several ? [chart.names[owner[i]]] : []).concat(xAxis.format(x), axis.format(ys[i]));
    }));
  };
  series.about = (config.xLabel || 'X') + ': ' + xAxis.format(minX) + ' – ' + xAxis.format(maxX) + ', ';
  var chart = series, measure = series.measure, showTicks = series.showTicks, colors = series.colors;
  var axis = valueAxis(series, xy, minY, maxY);

  var radius = num(config.pointRadius, 4, 0);
  var room = Math.ceil(radius) + 2; // points can sit on the edge of the plot
  var clear = series.clear = showTicks ? Math.max(0, Math.ceil(radius) - 4) : 0; // large points: tick labels further away
  function half(label: string): number { return showTicks ? Math.ceil(measure(label) / 2) + 2 : 0; }
  var plot = plotArea(series, xy, {
    top: Math.max(showTicks ? Math.ceil(series.fontSize / 2) + 2 : 0, room),
    right: Math.max(half(xAxis.labels[xAxis.labels.length - 1]), room),
    bottom: showTicks ? series.fontSize + 12 + clear : room,
    left: Math.max(showTicks ? maxWidth(axis.labels, measure) + 8 + clear : 0, half(xAxis.labels[0]), room)
  });
  function xOf(value: number): number { return plot.left + ratio(value, xAxis.min, xAxis.max) * plot.width; }
  function yOf(value: number): number { return plot.bottom - ratio(value, axis.min, axis.max) * plot.height; }

  // ── Phase 2: Points: lines without length, whose round ends make a dot ──
  var px = new Float64Array(count), py = new Float64Array(count);
  var paths = config.data.map(function () { return ''; });
  for (var i = 0; i < count; i++) {
    px[i] = round1(xOf(xs[i]));
    py[i] = round1(yOf(ys[i]));
    paths[owner[i]] += 'M' + px[i] + ',' + py[i] + 'h0';
  }
  var marks = paths.map(function (path, s) {
    return path && '<path d="' + path + '" class="chart-series chart-points" stroke="' + esc(colors[s % colors.length]) + '" stroke-width="' + radius * 2 + '"/>';
  }).join('');

  // ── Phase 3: The x axis ──
  var at = xAxis.ticks.map(function (tick) { return Math.round(xOf(tick)); });
  var every = valueStep(xAxis.labels, at, measure);
  var cross = '', labels = '';
  at.forEach(function (x, t) {
    cross += 'M' + x + ',' + plot.top + 'V' + plot.bottom;
    if (t % every === 0) labels += svgText(x, plot.bottom + 8 + clear, 'chart-tick', 'middle', xAxis.labels[t], '0.71em');
  });

  // ── Phase 4: Hover (runs after the SVG is on the page) ──
  function lines(i: number): TooltipLines {
    if (config.formatTooltip) return config.formatTooltip(xs[i], ys[i], owner[i]);
    var values = [(config.xLabel || 'X') + ': ' + xAxis.format(xs[i]), (config.yLabel || 'Y') + ': ' + axis.format(ys[i])];
    return config.data.length > 1 || config.seriesLabels ? [chart.names[owner[i]]].concat(values) : values;
  }
  function hover(svg: SVGSVGElement): HoverHandlers {
    var indicator: SVGCircleElement | null = null;
    var tip = svgTooltip(svg, chartWidth, chart.height, chart.fontSize, measure);
    var last = -1; // point shown now: moving near it costs nothing

    function hide() {
      last = -1;
      if (indicator) indicator.setAttribute('display', 'none');
      tip.hide();
    }

    function move(x: number, y: number) {
      var best = -1, reach = Math.max(20, radius + 4);
      for (var i = 0, nearest = reach * reach; i < count; i++) {
        var dx = px[i] - x, dy = py[i] - y, away = dx * dx + dy * dy;
        if (away <= nearest) { nearest = away; best = i; } // of points at the same place, the one on top
      }
      if (best < 0) return hide();
      if (best === last) return;
      var shown = lines(best);
      last = best; // after the user's formatter: if it throws, the next move tries again

      if (!indicator) {
        indicator = document.createElementNS(SVG_NS, 'circle') as SVGCircleElement;
        indicator.setAttribute('r', '' + (radius + 1.5));
        indicator.setAttribute('class', 'chart-indicator');
        svg.appendChild(indicator);
      }
      indicator.setAttribute('transform', 'translate(' + px[best] + ',' + py[best] + ')');
      indicator.setAttribute('fill', colors[owner[best] % colors.length]);
      indicator.removeAttribute('display');
      tip.show(shown, px[best], py[best] - radius - 2, 'above');
    }

    return { move: move, leave: hide };
  }

  return finish(series, xy, axis, plot, axis.ticks.map(function (tick) { return Math.round(yOf(tick)); }), false, marks, labels, hover, cross);
}
