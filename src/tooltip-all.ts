// The card with every series of a category (`tooltip: 'all'`), and the mark at that category.
import type { Plot, Series, ValueAxis } from './axes';
import { formatOf, sharesOf } from './axes';
import { exactSum, fit, SVG_NS, sum } from './shared';

interface Row { name: string; value: string; /** 0–1 of the stack; NaN = not part of it. */ share: number; color: string; bold: boolean }

/** Where the hovered category is: a band along the category axis, or a line when both ends are the same. */
export interface Place {
  from: number;
  to: number;
  /** How far the card is from the middle of the category, px. */
  away: number;
  /** Points of the other lines: x, y, colour. */
  dots?: [number, number, string][];
}

export interface AllTooltip {
  /** Shows category `i` with series `active` in bold. (x, y) is the pointer: the card keeps clear of it. */
  show(active: number, i: number, place: Place, x: number, y: number): void;
  /** The pointer has moved within the same mark. */
  move(x: number, y: number): void;
  hide(): void;
}

/** Height of the strip that shows how a stack is made up, with the space around it. */
var STRIP = 9;

var OTHER = 'var(--chart-zero-line, var(--nc-zero))', TEXT = 'var(--chart-tooltip-color, var(--nc-title))';

/**
 * As many rows as fit into `room` px, at most `limit`: the largest values and the active one; the others share the last row.
 * `total` is '' without a stack, `more` the number of series that are not shown at all.
 */
function read(series: Series, axis: ValueAxis, active: number, i: number, room: number, lineHeight: number, limit: number): { rows: Row[]; total: string; strip: boolean; more: number } {
  var shown: number[] = [];
  series.data.forEach(function (values, s) { if (!isNaN(values[i])) shown.push(s); });
  function valueOf(s: number): number { return series.data[s][i]; }
  var stack = shown.filter(series.stacked), values = stack.map(valueOf);
  var total = exactSum(values), share = sharesOf(values);
  var whole = total > 0 && values.every(function (value) { return value >= 0; });
  function shareOf(s: number): number { // the same numbers as in the drawing and the table
    return !series.stacked(s) ? NaN : series.shares ? series.shares[s][i] / 100 : whole ? share(valueOf(s)) : NaN;
  }

  // The strip needs space too: not at the cost of names in a very low chart
  var withStrip = Math.floor((room - STRIP) / lineHeight) - 1, strip = whole && withStrip >= Math.min(3, shown.length, limit);
  var rows = Math.min(limit, Math.max(1, strip ? withStrip : Math.floor(room / lineHeight) - 1));
  var left: number[] = [];
  if (shown.length > rows) {
    var largest = shown.slice().sort(function (a, b) {
      return (b === active ? 1 : 0) - (a === active ? 1 : 0) || Math.abs(valueOf(b)) - Math.abs(valueOf(a));
    }).slice(0, Math.max(1, rows - 1));
    left = shown.filter(function (s) { return largest.indexOf(s) < 0; });
    shown = shown.filter(function (s) { return largest.indexOf(s) >= 0; });
  }
  var out: Row[] = shown.map(function (s) {
    return { name: series.names[s], value: formatOf(series, axis, s)(valueOf(s)), share: shareOf(s), color: series.colors[s % series.colors.length], bold: s === active };
  });
  var rest = exactSum(left.map(valueOf));
  if (left.length && rows > 1)
    out.push({
      name: '+' + left.length, value: left.every(series.stacked) && isFinite(rest) ? axis.format(rest) : '',
      share: left.some(series.stacked) ? sum(left.filter(series.stacked).map(shareOf)) : NaN, color: OTHER, bold: false
    });
  return { rows: out, total: stack.length && isFinite(total) ? axis.format(total) : '', strip: strip, more: rows > 1 ? 0 : left.length };
}

export function allTooltip(svg: SVGSVGElement, series: Series, axis: ValueAxis, plot: Plot, horizontal: boolean): AllTooltip {
  var percent = series.percent || String; // String: never used, there are no shares
  var fontSize = series.fontSize, measure = series.measure;
  var padX = 10, padY = series.height < 80 ? 4 : 8, lineHeight = Math.round(fontSize * 1.5), pill = 3, gap = 12;
  var mark: Element | undefined, spots: Element | undefined, card: Element | undefined;
  var place: Place, width = 0, height = 0;

  function add(parent: Element, name: string, attributes: { [name: string]: string | number }, text?: string): Element {
    var el = document.createElementNS(SVG_NS, name);
    for (var key in attributes) el.setAttribute(key, '' + attributes[key]);
    if (text) el.textContent = text;
    return parent.appendChild(el);
  }

  /** Where the card is clear of the pointer: beside the category, or above or below a horizontal one. Null if nowhere. */
  function spot(x: number, y: number, any?: boolean): number[] | null {
    var maxLeft = series.width - width - 2, maxTop = series.height - height - 2, middle = (place.from + place.to) / 2;
    function fits(at: number[]): boolean { return at[0] >= 2 && at[0] <= maxLeft && at[1] >= 2 && at[1] <= maxTop; }
    function inside(at: number[]): number[] { return [Math.max(2, Math.min(maxLeft, at[0])), Math.max(2, Math.min(maxTop, at[1]))]; }
    function clear(at: number[]): boolean { return x < at[0] - 4 || x > at[0] + width + 4 || y < at[1] - 4 || y > at[1] + height + 4; }
    var top = inside([0, plot.top + 4])[1], left = inside([x - width / 2, 0])[0];
    var wanted = horizontal
      ? [[left, place.from - height - 4], [left, place.to + 4]]
      : [[middle + place.away, top], [middle - place.away - width, top]];
    var beside = inside(wanted[0]);
    return wanted.filter(fits).concat([[x + 24, beside[1]], [x - 24 - width, beside[1]], [beside[0], y - 24 - height], [beside[0], y + 24]].map(inside))
      .find(clear) || (any ? beside : null);
  }

  /** What the card shows, and its size. Calls the user's formatter. */
  function layout(active: number, i: number, limit: number, wide: boolean) {
    var now = read(series, axis, active, i, series.height - 4 - 2 * padY + 2, lineHeight, limit), rows = now.rows;
    // Bold widths, so that the card keeps its size when another row becomes bold
    function column(get: (row: Row) => string): number { return rows.reduce(function (w, row) { return Math.max(w, get(row) ? measure(get(row), true) : 0); }, 0); }
    var room = series.width - 4;
    var values = Math.min(column(function (row) { return row.value; }), room - 2 * padX - pill - 7);
    var shares = series.percent && wide ? column(function (row) { return isNaN(row.share) ? '' : percent(row.share); }) : 0;
    var fixed = 2 * padX + pill + 7 + gap + values;
    var names = column(function (row) { return row.name; });
    // Space beside a category in the middle, the worst case: the same for all, so that the card doesn't change while moving
    var beside = horizontal ? room : series.width / 2 - place.away - 4;
    if (beside < fixed + 3 * fontSize) beside = room; // very wide bars: there is no space beside them
    if (fixed + gap + shares + names > beside) shares = 0; // names before percentages: the strip shows those
    if (shares) fixed += gap + shares;
    names = Math.max(0, Math.min(names, room - fixed, Math.max(beside - fixed, 3 * fontSize)));
    var inner = wide ? Math.min(room, Math.max(beside, fixed + names)) - 2 * padX : fixed + names - 2 * padX; // for the title and the total
    var total = fit(now.total, inner, measure, true), totalWidth = total ? measure(total, true) + gap : 0;
    var title = totalWidth + fontSize > inner ? '' : fit(series.labels[i] + (now.more ? ' +' + now.more : ''), inner - totalWidth, measure, true);
    width = Math.min(room, Math.max(fixed + names, measure(title, true) + totalWidth + 2 * padX));
    var first = padY + lineHeight + (now.strip ? STRIP : 0);
    height = first + rows.length * lineHeight + padY - 2;
    return { rows: rows, strip: now.strip, values: values, shares: shares, names: names, total: total, title: title, first: first };
  }

  var shown: [number, number] = [0, 0];

  function show(active: number, i: number, where: Place, px: number, py: number) {
    // Everything that calls the user's formatter comes first: if it throws, nothing has changed
    place = where;
    var view = layout(active, i, Infinity, true), at = spot(px, py);
    // No place where the pointer doesn't cover it: narrower, then lower
    if (!at) { view = layout(active, i, Infinity, false); at = spot(px, py); }
    for (var limit = view.rows.length - 1; !at && limit > 0; limit--) { view = layout(active, i, limit, false); at = spot(px, py); }
    if (!at) { view = layout(active, i, Infinity, true); at = spot(px, py, true); }
    shown = [active, i];
    var rows = view.rows, strip = view.strip, values = view.values, shares = view.shares, names = view.names, first = view.first;
    var inner = width - 2 * padX;

    // The mark: behind the data, so that it never changes its colours
    if (!mark) {
      mark = document.createElementNS(SVG_NS, 'g');
      mark.setAttribute('class', 'chart-marker');
      svg.insertBefore(mark, svg.querySelector('.chart-bar, .chart-area, .chart-series'));
    }
    mark.textContent = '';
    var from = Math.round(place.from), size = Math.round(place.to) - from;
    if (size) add(mark, 'path', { d: horizontal ? 'M' + plot.left + ',' + from + 'H' + plot.right + 'v' + size + 'H' + plot.left + 'Z' : 'M' + from + ',' + plot.top + 'h' + size + 'V' + plot.bottom + 'h' + -size + 'Z', fill: TEXT, 'fill-opacity': 0.08 });
    else add(mark, 'path', { d: horizontal ? 'M' + plot.left + ',' + from + 'H' + plot.right : 'M' + from + ',' + plot.top + 'V' + plot.bottom, stroke: OTHER, 'shape-rendering': 'crispEdges' });
    mark.removeAttribute('display');

    if (!card) card = add(svg, 'g', { 'class': 'chart-tooltip chart-card' });
    card.textContent = '';
    if (place.dots) {
      if (!spots) spots = document.createElementNS(SVG_NS, 'g');
      svg.insertBefore(spots, svg.querySelector('.chart-indicator, .chart-tooltip')); // below the dot of the nearest line
      spots.textContent = '';
      place.dots.forEach(function (dot) {
        add(spots!, 'circle', { 'class': 'chart-spot', cx: dot[0], cy: dot[1], r: 3.5, fill: dot[2], stroke: 'var(--chart-indicator-stroke, var(--nc-surface))', 'stroke-width': 1.5 });
      });
      spots.removeAttribute('display');
    }
    add(card, 'rect', {
      'class': 'chart-card-bg', x: 0.5, y: 0.5, width: width - 1, height: height - 1, rx: 8, fill: 'var(--chart-tooltip-bg, var(--nc-surface))', stroke: OTHER
    });
    function write(text: string, x: number, y: number, bold: boolean, end?: boolean) {
      var attributes: { [name: string]: string | number } = { x: x, y: Math.round(y + fontSize), fill: TEXT };
      if (bold) attributes['font-weight'] = 600;
      if (end) attributes['text-anchor'] = 'end';
      if (text) add(card!, 'text', attributes, text);
    }
    write(view.total, width - padX, padY, true, true);
    write(view.title, padX, padY, true);

    // How the stack is made up, as one thin strip
    var x = padX;
    if (strip) rows.forEach(function (row) {
      if (!(row.share > 0)) return;
      add(card!, 'rect', { x: x, y: padY + lineHeight, width: Math.max(0.5, row.share * inner - 1), height: 4, fill: row.color });
      x += row.share * inner;
    });
    rows.forEach(function (row, r) {
      var y = first + r * lineHeight, end = width - padX;
      add(card!, 'rect', { x: padX, y: Math.round(y + fontSize * 0.65 - fontSize * 0.45), width: pill, height: Math.round(fontSize * 0.9), rx: 1.5, fill: row.color });
      if (shares) { write(isNaN(row.share) ? '' : percent(row.share), end, y, row.bold, true); end -= shares + gap; }
      write(fit(row.value, values, measure, row.bold), end, y, row.bold, true);
      write(fit(row.name, names, measure, row.bold), padX + pill + 7, y, row.bold);
    });

    move(at!);
    card.removeAttribute('display');
    svg.appendChild(card); // on top of the hover marks
  }

  function move(at: number[]) { card!.setAttribute('transform', 'translate(' + Math.round(at[0]) + ',' + Math.round(at[1]) + ')'); }

  return {
    show: show,
    move: function (x, y) {
      var at = spot(x, y);
      if (at) move(at); else show(shown[0], shown[1], place, x, y); // needs another size here
    },
    hide: function () {
      if (spots) spots.setAttribute('display', 'none');
      if (mark) mark.setAttribute('display', 'none');
      if (card) card.setAttribute('display', 'none');
    }
  };
}
