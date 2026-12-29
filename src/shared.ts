export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Text shown in the hover tooltip: one string per line (the first line is bold when there are several). */
export type TooltipLines = string[];

export var SVG_NS: string = 'http://www.w3.org/2000/svg';

/**
 * Default series palette. Each colour is a CSS custom property with a fallback,
 * so a page can retheme charts from CSS (`--chart-1`…`--chart-8`) without passing `colors`.
 * The builds for Bootstrap and Tailwind set `--nc-1`…`--nc-8` to the framework's own colours; one that is
 * missing in a custom build falls back to ours.
 * The fallbacks have at least 3:1 contrast on both light and dark backgrounds, and neighbours stay
 * distinguishable with colour-vision deficiency, so one set works in both modes.
 */
var PALETTE: string[] = [
  'var(--chart-1, var(--nc-1, #3273D6))', 'var(--chart-2, var(--nc-2, #00917A))',
  'var(--chart-3, var(--nc-3, #DE4437))', 'var(--chart-4, var(--nc-4, #0086A8))',
  'var(--chart-5, var(--nc-5, #C26A00))', 'var(--chart-6, var(--nc-6, #8A5FD6))',
  'var(--chart-7, var(--nc-7, #5F8A00))', 'var(--chart-8, var(--nc-8, #C9478F))'
];

/** Colours from the config, or the default palette. */
export function palette(colors: string[] | undefined): string[] {
  return colors && colors.length ? colors : PALETTE;
}

/** Escapes text for use inside SVG/HTML markup strings. */
export function esc(value: unknown): string {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** `count` numbers from a series. Anything missing or not finite becomes NaN, which charts treat as a gap. */
export function toNumbers(values: ArrayLike<unknown>, count: number): number[] {
  var out: number[] = [];
  for (var i = 0; i < count; i++) {
    var v = values[i];
    var n = v === null || v === undefined || v === '' ? NaN : Number(v);
    out.push(isFinite(n) ? n : NaN);
  }
  return out;
}

/** The labels to draw. A missing one is empty. */
export function readLabels(labels: string[], count: number): string[] {
  var out: string[] = [];
  for (var i = 0; i < count; i++) out.push(labels[i] === undefined || labels[i] === null ? '' : labels[i]);
  return out;
}

/** Number of categories to draw: those that have a label and at least one series long enough to reach them. */
export function categoryCount(data: ArrayLike<unknown>[], labels: string[]): number {
  var longest = 0;
  for (var s = 0; s < data.length; s++) longest = Math.max(longest, data[s].length);
  return Math.min(longest, labels.length);
}

/** A numeric option as a finite number of at least `min`, or its default. Config may come from untyped JSON. */
export function num(value: unknown, fallback: number, min: number): number {
  var n = value === null || value === undefined ? NaN : Number(value);
  return isFinite(n) && n >= min ? n : fallback;
}

/** Decimals needed to tell apart values that are `step` apart (at least 2). */
export function valueDigits(step: number): number {
  return Math.max(2, Math.min(20, Math.ceil(-Math.log10(step)) + 1));
}

/**
 * Number formatter for tick labels, tooltip and table (locale-aware, at most `digits` decimals).
 * Values too small for that keep three significant digits, so 0.001 next to 1 doesn't read as 0;
 * extreme values use scientific notation, with more decimals where values `step` apart would look the same.
 */
export function numberFormatter(locale?: string, custom?: (value: number) => string, digits?: number, step?: number): (value: number) => string {
  if (custom) return custom;
  var decimals = digits || 2;
  var small = Math.pow(10, 1 - decimals);
  var plain = new Intl.NumberFormat(locale, { maximumFractionDigits: decimals });
  var others: { [digits: string]: Intl.NumberFormat } = {}; // creating one is slow: only when needed, and once
  return function (value: number) {
    var size = Math.abs(value);
    if (size && (size < 1e-6 || size >= 1e21)) {
      var places = step ? Math.max(2, Math.min(15, Math.ceil(Math.log10(size / step)) + 1 || 2)) : 2;
      return (others[places] = others[places] || new Intl.NumberFormat(locale, { notation: 'scientific', maximumFractionDigits: places })).format(value);
    }
    return size && size < small
      ? (others.small = others.small || new Intl.NumberFormat(locale, { maximumSignificantDigits: 3 })).format(value)
      : plain.format(value);
  };
}

/**
 * Sum of finite numbers, divided by `parts`. Keeps what plain adding loses to rounding. Infinite only if the
 * result itself is too large for a number.
 */
export function sum(values: number[], parts?: number): number {
  function add(factor: number): number { // Neumaier
    var total = 0, lost = 0;
    for (var i = 0; i < values.length; i++) {
      var value = values[i] * factor, next = total + value;
      lost += Math.abs(total) >= Math.abs(value) ? total - next + value : value - next + total;
      total = next;
    }
    return (total + lost) / (parts === undefined ? 1 : parts); // no values and no parts: NaN
  }
  var result = add(1), scale = Math.pow(2, 60);
  return isFinite(result) ? result : add(1 / scale) * scale;
}

/** The most decimals any of the values has, or -1 if one is written with an exponent. */
export function decimalsOf(values: number[]): number {
  var decimals = 0;
  for (var i = 0; i < values.length; i++) {
    if (values[i] % 1 === 0) continue;
    var digits = String(values[i]);
    if (digits.indexOf('e') >= 0) return -1;
    decimals = Math.max(decimals, digits.length - digits.indexOf('.') - 1);
  }
  return decimals;
}

/** The sum with no more decimals than the values have: 0.1 + 0.2 is 0.3, and what cancels out is 0. */
export function exactSum(values: number[]): number {
  var total = sum(values), decimals = decimalsOf(values);
  return decimals >= 0 && Math.abs(total) < 1e21 ? +total.toFixed(Math.min(100, decimals)) + 0 : total; // + 0: never -0
}

/** An option that must be a number (or a number as text): NaN for anything else. */
export function real(value: unknown): number {
  var n = typeof value === 'number' || typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return isFinite(n) ? n : NaN;
}

/** Formats a share (0–1) as a percentage. */
export function percentFormatter(locale?: string): (share: number) => string {
  var format = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 });
  return function (share) { return format.format(share); };
}

/** Where `value` lies between `min` and `max` (0–1), also when `max - min` is too large for a number. */
export function ratio(value: number, min: number, max: number): number {
  return isFinite(max - min) ? (value - min) / (max - min) : (value / 2 - min / 2) / (max / 2 - min / 2);
}

/**
 * "Nice" axis ticks (steps of 1, 2, 2.5 or 5 × 10ⁿ) covering [min, max].
 * Integer-only data never gets fractional steps. Always returns at least two rising, finite numbers.
 */
export function niceTicks(min: number, max: number, count: number, integers: boolean): number[] {
  count = Math.max(1, Math.min(100, count));
  // Equal values, or a spread that is only floating-point noise (0.3 vs 0.1 + 0.2): show a visible range
  var scale = Math.max(Math.abs(min), Math.abs(max));
  if (max - min <= scale * 2.3e-16 * 4 * count) max = min + (scale < 1 ? scale || 1 : Math.max(1, scale * 1e-9));
  if (max === Infinity) { max = Number.MAX_VALUE; min = max / 2; }

  var rough = max / count - min / count;
  var power = Math.pow(10, Math.floor(Math.log10(rough)));
  var steps = [1, 2, 2.5, 5, 10];
  var step = power * 10;
  for (var i = 0; i < steps.length; i++) {
    if (integers && power * steps[i] % 1 !== 0) continue;
    if (power * steps[i] >= rough) { step = power * steps[i]; break; }
  }
  if (integers && step < 1) step = 1;

  // Round to the step's own decimals, so formatValue never sees 0.30000000000000004 or -0
  var decimals = Math.max(0, Math.min(100, 1 - Math.floor(Math.log10(step))));
  var first = Math.floor(min / step);
  var stepCount = Math.min(2 * count + 2, Math.ceil(max / step) - first); // bounded: never loops forever
  var ticks: number[] = [];
  for (var k = 0; k <= stepCount; k++) {
    var tick = Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, (first + k) * step));
    ticks.push(+tick.toFixed(decimals) || 0);
    if (k && !(ticks[k] > ticks[k - 1])) return [min, max]; // too small or too large for even steps
  }
  // At the edge of what a number can hold, rounding may miss the data
  var slack = step * 1e-6, end = ticks.length - 1;
  return end > 0 && ticks[0] <= min + slack && ticks[end] >= max - slack ? ticks : [min, max];
}

/** True when every value is a whole number (gaps are ignored). */
export function allIntegers(data: number[][]): boolean {
  for (var s = 0; s < data.length; s++)
    for (var i = 0; i < data[s].length; i++)
      if (isFinite(data[s][i]) && data[s][i] % 1 !== 0) return false;
  return true;
}

var measureCtx: CanvasRenderingContext2D | null = null;

/**
 * Returns a text-width function using the container's font family (canvas measureText:
 * no DOM writes, no reflow). Used for auto padding, label thinning and tooltip sizing.
 */
export function textMeasurer(container: HTMLElement, fontSize: number): (text: string, bold?: boolean) => number {
  var family = getComputedStyle(container).fontFamily || 'system-ui, sans-serif';
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  return function (text: string, bold?: boolean) {
    if (!measureCtx) return String(text).length * fontSize * 0.6;
    measureCtx.font = (bold ? '600 ' : '400 ') + fontSize + 'px ' + family;
    return Math.ceil(measureCtx.measureText(text).width);
  };
}

/** Max width of a list of strings. */
export function maxWidth(texts: string[], measure: (t: string) => number): number {
  var w = 0;
  for (var i = 0; i < texts.length; i++) { var m = measure(texts[i]); if (m > w) w = m; }
  return w;
}

/** Show every n-th category label so neighbours don't overlap. */
export function labelStep(labels: string[], slot: number, measure: (t: string) => number, forced?: number): number {
  var every = Math.round(num(forced, 0, 1));
  if (every) return every;
  if (!(slot > 0)) return 1;
  // Measure only labels that would be drawn: start with the closest spacing possible, widen until they fit
  var gap = 12;
  for (var step = Math.max(1, Math.ceil(gap / slot)); ;) {
    var widest = 0;
    for (var i = 0; i < labels.length; i += step) widest = Math.max(widest, measure(labels[i]));
    var needed = Math.ceil((widest + gap) / slot);
    if (!(needed > step)) return step;
    step = needed;
  }
}

/** SVG <text> markup. */
export function svgText(x: number, y: number, cls: string, anchor: string, text: string, dy?: string): string {
  return '<text x="' + x + '" y="' + y + '" class="' + cls + '"' + (anchor !== 'start' ? ' text-anchor="' + anchor + '"' : '') +
    (dy ? ' dy="' + dy + '"' : '') + '>' + esc(text) + '</text>';
}

/** Opening <svg> tag. Hidden from assistive tech when a data table follows. */
export function svgOpen(width: number, height: number, fontSize: number, ariaLabel: string, withTable: boolean): string {
  return '<svg xmlns="' + SVG_NS + '" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height +
    '" font-size="' + fontSize + '" class="chart"' +
    (withTable ? ' aria-hidden="true"' : ' role="img"' + (ariaLabel ? ' aria-label="' + esc(ariaLabel) + '"' : '')) + '>';
}

/**
 * Above this many rows the hidden table is left out unless asked for. It costs about 5 KB of memory per row in
 * every browser, and listening to that many numbers helps nobody: the chart's name has a summary instead.
 */
var MAX_TABLE_ROWS = 50;

/** Whether to render the hidden data table: as configured, or automatically by size. */
export function useTable(table: boolean | undefined, rows: number): boolean {
  return table === undefined || table === null ? rows <= MAX_TABLE_ROWS : table !== false;
}

/** Accessible name of a chart without a table: each series with its range and number of values. */
export function summary(names: string[], data: number[][], format: (value: number, s: number) => string): string {
  var parts: string[] = [];
  for (var s = 0; s < data.length; s++) {
    var lo = Infinity, hi = -Infinity, n = 0;
    for (var i = 0; i < data[s].length; i++) {
      var v = data[s][i];
      if (isNaN(v)) continue;
      n++;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    parts.push(names[s] + ': ' + (n ? (lo === hi ? format(lo, s) : format(lo, s) + ' – ' + format(hi, s)) + ' (' + n + ')' : '–'));
  }
  return parts.join(', ');
}

/**
 * Visually hidden data table with the chart's numbers (screen readers, copy, no-CSS).
 * `foot`: rows of a name and one value for the whole chart.
 * The hiding class is on a wrapper: a <table> ignores a 1px width/height and would stretch the page.
 */
export function dataTable(caption: string, head: string[], rows: string[][], foot?: string[][]): string {
  var html = '<div class="chart-sr"><table>' + (caption ? '<caption>' + esc(caption) + '</caption>' : '') + '<thead><tr>';
  for (var h = 0; h < head.length; h++) html += '<th scope="col">' + esc(head[h]) + '</th>';
  html += '</tr></thead><tbody>';
  for (var r = 0; r < rows.length; r++) {
    html += '<tr><th scope="row">' + esc(rows[r][0]) + '</th>';
    for (var c = 1; c < rows[r].length; c++) html += '<td>' + esc(rows[r][c]) + '</td>';
    html += '</tr>';
  }
  html += '</tbody>';
  if (foot && foot.length) {
    html += '<tfoot>';
    for (var f = 0; f < foot.length; f++)
      html += '<tr><th scope="row">' + esc(foot[f][0]) + '</th><td colspan="' + (head.length - 1) + '">' + esc(foot[f][1]) + '</td></tr>';
    html += '</tfoot>';
  }
  return html + '</table></div>';
}

/** The text, shortened to fit into `room`. In "name: value" the name is shortened, not the value. */
export function fit(line: string, room: number, measure: (text: string, bold?: boolean) => number, bold?: boolean): string {
  line = String(line);
  if (measure(line, bold) <= room) return line;
  var colon = line.lastIndexOf(': ');
  var tail = colon > 0 ? line.slice(colon) : '';
  if (tail && measure('…' + tail, bold) > room) {
    if (measure(tail.slice(2), bold) <= room) return tail.slice(2); // the value alone
    tail = '';
  }
  var end = 0; // the longest beginning that fits
  for (var step = line.length - tail.length; step >= 1; step = step >> 1)
    while (end + step <= line.length - tail.length && measure(line.slice(0, end + step) + '…' + tail, bold) <= room) end += step;
  return end || measure('…' + tail, bold) <= room ? line.slice(0, end) + '…' + tail : '';
}

export interface Tooltip {
  /** Show lines near (ax, ay): above the point, or to the right of it ('right', for horizontal bars). */
  show(lines: TooltipLines, ax: number, ay: number, placement?: 'above' | 'right'): void;
  hide(): void;
}

/**
 * Tooltip drawn inside the SVG (a rounded rect + text lines), positioned with attributes only —
 * no inline styles, so it works under a strict Content-Security-Policy and never overflows the chart.
 */
export function svgTooltip(svgEl: SVGSVGElement, width: number, height: number, fontSize: number,
  measure: (text: string, bold?: boolean) => number): Tooltip {
  var group: SVGGElement | null = null;
  var bg: SVGRectElement | null = null;
  var text: SVGTextElement | null = null;
  var padX = 8, padY = 6, lineH = Math.round(fontSize * 1.4);
  var shown = '', w = 0, h = 0; // `shown`: the lines drawn now

  function ensure() {
    if (group) return;
    group = document.createElementNS(SVG_NS, 'g') as SVGGElement;
    group.setAttribute('class', 'chart-tooltip');
    group.setAttribute('display', 'none');
    bg = document.createElementNS(SVG_NS, 'rect') as SVGRectElement;
    bg.setAttribute('class', 'chart-tooltip-bg');
    bg.setAttribute('rx', '4');
    text = document.createElementNS(SVG_NS, 'text') as SVGTextElement;
    text.setAttribute('class', 'chart-tooltip-text');
    group.appendChild(bg);
    group.appendChild(text);
    svgEl.appendChild(group);
  }

  function hide() { if (group) group.setAttribute('display', 'none'); }

  return {
    show: function (lines: TooltipLines, ax: number, ay: number, placement?: 'above' | 'right') {
      if (!lines.length) return hide();
      ensure();
      var key = JSON.stringify(lines);
      if (key !== shown) { // same text: only move the tooltip
        shown = key;
        w = 0;
        var bold = lines.length > 1;
        while (text!.firstChild) text!.removeChild(text!.firstChild);
        for (var i = 0; i < lines.length; i++) {
          var span = document.createElementNS(SVG_NS, 'tspan');
          span.setAttribute('x', '' + padX);
          span.setAttribute('y', '' + Math.round(padY + i * lineH + fontSize * 0.9));
          if (i === 0 && bold) span.setAttribute('font-weight', '600');
          var line = fit(String(lines[i]), width - 2 * padX - 4, measure, i === 0 && bold);
          span.textContent = line;
          text!.appendChild(span);
          var lw = measure(line, i === 0 && bold);
          if (lw > w) w = lw;
        }
        w += padX * 2;
        h = (lines.length - 1) * lineH + fontSize + padY * 2 + 2;
        bg!.setAttribute('width', '' + w);
        bg!.setAttribute('height', '' + h);
      }
      var x: number, y: number;
      if (placement === 'right') {
        x = ax + 8; y = ay - h / 2;
        if (x + w > width - 2) x = ax - w - 8;
      } else {
        x = ax - w / 2; y = ay - h - 8;
        if (y < 2) y = ay + 16; // below, clear of the hover dot
      }
      x = Math.max(2, Math.min(width - w - 2, x));
      y = Math.max(2, Math.min(height - h - 2, y));
      group!.setAttribute('transform', 'translate(' + Math.round(x) + ',' + Math.round(y) + ')');
      group!.removeAttribute('display');
      if (svgEl.lastChild !== group) svgEl.appendChild(group!); // keep on top of indicators
    },
    hide: hide
  };
}

/** Returned by every chart function. */
export interface ChartHandle {
  /** Removes the chart, its listeners and its resize observer. Does nothing if another chart has replaced it. */
  destroy(): void;
}

var policy: { createHTML(markup: string): string } | null | undefined;

/**
 * Marks our own markup as trusted, for pages that enforce Trusted Types. All user text in it is escaped.
 * If the page doesn't allow the policy, the plain string is used and the browser decides.
 */
function trusted(markup: string): string {
  if (policy === undefined) {
    policy = null;
    var types = (window as any).trustedTypes;
    try {
      if (types) policy = types.createPolicy('nanocharts', { createHTML: function (s: string) { return s; } });
    } catch (e) { /* not allowed, or a second copy of the library */ }
  }
  return policy ? policy.createHTML(markup) : markup;
}

/**
 * A handle that lets go of its chart: once the chart is removed or replaced, a handle that is still
 * kept somewhere holds on to nothing. Outside `mount`, or it would share the scope of the whole chart.
 */
function createHandle(): { handle: ChartHandle; run?: () => void } {
  var link: { handle: ChartHandle; run?: () => void } = { handle: { destroy: function () { if (link.run) link.run(); } } };
  return link;
}

var styles = '';

/** Called by the builds for one framework: their styles are part of the script. */
export function useStyles(css: string): void { styles = css; }

type StyleRoot = (Document | ShadowRoot) & { __nanocharts?: CSSStyleSheet };

/**
 * Makes the styles available where the chart is: in the document, and in its shadow root if it has one.
 * A constructed stylesheet needs no <style> element, so a strict Content-Security-Policy allows it.
 */
function adoptStyles(el: HTMLElement): void {
  if (!styles) return;
  var doc = el.ownerDocument as StyleRoot & Document;
  var root = el.getRootNode() as StyleRoot;
  var roots: StyleRoot[] = root !== doc && 'host' in root ? [doc, root] : [doc];
  roots.forEach(function (target) {
    if (!('adoptedStyleSheets' in target)) { // Safari before 16.4
      if (doc.querySelector('style[data-nanocharts]')) return;
      var tag = doc.createElement('style');
      tag.setAttribute('data-nanocharts', '');
      tag.textContent = styles;
      doc.head.appendChild(tag);
      return;
    }
    var sheet = doc.__nanocharts;
    if (!sheet) {
      sheet = doc.__nanocharts = new (doc.defaultView as Window & typeof globalThis).CSSStyleSheet();
      sheet.replaceSync(styles);
    }
    // Checked for every chart: other code may have replaced the list
    if (target.adoptedStyleSheets.indexOf(sheet) < 0) target.adoptedStyleSheets = target.adoptedStyleSheets.concat(sheet);
  });
}

/** What a chart draws. Built completely, including user callbacks, before the page is touched. */
export interface Drawing {
  svg: string;
  /** Hidden data table markup, or ''. */
  table: string;
  /** Starts the hover behaviour on the inserted SVG. */
  hover?: (svg: SVGSVGElement) => HoverHandlers;
}

/** Pointer position in SVG units, and the pointer leaving. */
export interface HoverHandlers { move: (x: number, y: number) => void; leave: () => void }

/** Handle for a container that doesn't exist. */
var NO_CHART: ChartHandle = { destroy: function () {} };

/** The container remembers its current chart by that chart's release function. */
type Host = HTMLElement & { __nanochart?: () => void };

/** Width available to the chart: without the container's padding. */
function contentWidth(el: HTMLElement): number {
  var style = getComputedStyle(el);
  return Math.max(0, el.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
}

/**
 * Puts a chart into its container and keeps it there: replaces the previous chart, redraws on resize,
 * attaches hover. `draw` runs first; it may call user code that throws, destroys this chart or draws another
 * one into the same container, so nothing on the page changes until it has returned and this chart is
 * still the current one.
 *
 * Observes the container itself, not its parent: a removed chart stops redrawing and can be garbage-collected.
 * With `lazy`, a chart far outside the viewport waits until it is scrolled near. Only for charts whose
 * height doesn't depend on the width, so the late redraw never moves the page.
 */
export function mount(target: string | HTMLElement, configWidth: unknown, fallbackWidth: number, lazy: boolean,
  draw: (container: HTMLElement, width: number) => Drawing | null): ChartHandle {
  var found = typeof target === 'string' ? document.getElementById(target) : target;
  if (!found) return NO_CHART;
  var el: Host = found;
  adoptStyles(el);
  var previous = el.__nanochart;
  var fixed = num(configWidth, 0, 1);
  var width = fixed || contentWidth(el);
  var svg: Element | null = null, table = '';
  var drawn = width, failed = 0; // widths of the chart on the page, and of the last one that could not be drawn
  var stopped = false, visible = true, dirty = false;
  var stopHover: (() => void) | undefined;
  var ro: ResizeObserver | undefined, io: IntersectionObserver | undefined;

  var link = createHandle();

  function release() {
    stopped = true;
    link.run = undefined;
    if (stopHover) stopHover();
    if (ro) ro.disconnect();
    if (io) io.disconnect();
    if (previous) { previous(); previous = undefined; }
  }

  function render() {
    var drawing = draw(el, Math.floor(width) || fallbackWidth);
    if (el.__nanochart !== release) return; // destroyed or replaced by a callback

    if (!drawing) {
      el.textContent = '';
      svg = null;
    } else if (svg && svg.parentNode === el && drawing.table === table) {
      // Same numbers: replace only the SVG and keep the table, which is most of the nodes
      var before = svg.previousSibling;
      svg.outerHTML = trusted(drawing.svg);
      svg = (before ? before.nextSibling : el.firstChild) as Element;
    } else {
      el.innerHTML = trusted(drawing.svg + drawing.table);
      svg = el.firstElementChild;
      table = drawing.table;
    }
    // Only now: if anything above throws, the old chart is still complete
    if (previous) { previous(); previous = undefined; }
    if (stopHover) { stopHover(); stopHover = undefined; }
    if (drawing && drawing.hover) stopHover = attachHover(el, svg as SVGSVGElement, drawing.hover(svg as SVGSVGElement));
  }

  function redraw() {
    if (stopped) return;
    dirty = false;
    // The redraw may change the container's own height (square pies). Pause until the next frame,
    // or the browser reports "ResizeObserver loop completed with undelivered notifications".
    ro!.unobserve(el);
    requestAnimationFrame(function () { if (!stopped) ro!.observe(el); });
    try {
      render();
      drawn = width;
    } catch (error) {
      // Observing starts again with a notification: try this width once more, then wait for another one
      if (failed !== width) { failed = width; width = drawn; }
      throw error;
    }
  }

  link.run = function () {
    if (el.__nanochart !== release) return;
    release();
    el.__nanochart = undefined;
    el.textContent = '';
  };
  el.__nanochart = release;
  try {
    render();
  } catch (error) {
    if (el.__nanochart === release) el.__nanochart = previous; // the previous chart stays
    throw error;
  }

  if (svg && !fixed && !stopped && typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(function (entries) {
      var now = entries[entries.length - 1].contentRect.width;
      if (stopped || !now || Math.abs(now - width) < 1) return;
      var wasHidden = !width;
      width = now;
      if (visible || wasHidden) redraw(); else dirty = true;
    });
    ro.observe(el);
    if (lazy && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(function (entries) {
        visible = entries[entries.length - 1].isIntersecting;
        if (visible && dirty) redraw();
      }, { rootMargin: '200px' });
      io.observe(el);
    }
  }

  return link.handle;
}

/**
 * Attaches RAF-throttled hover listeners (mouse + touch).
 * Coordinates are converted to SVG units, so a scaled or letterboxed chart still hits the right mark.
 */
function attachHover(container: HTMLElement, svgEl: SVGSVGElement, handlers: HoverHandlers): () => void {
  var frame = 0;
  var lastCX = 0, lastCY = 0;

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(function () {
      frame = 0;
      var m = svgEl.getScreenCTM();
      var det = m ? m.a * m.d - m.b * m.c : 0;
      if (!m || !det) return; // not rendered
      var x = lastCX - m.e, y = lastCY - m.f;
      try {
        handlers.move((m.d * x - m.c * y) / det, (m.a * y - m.b * x) / det);
      } catch (error) { // from the user's formatter: don't leave the previous values on the page
        handlers.leave();
        throw error;
      }
    });
  }

  // A move from the same frame must not bring the tooltip back after the pointer has left
  function cancel() { if (frame) { cancelAnimationFrame(frame); frame = 0; } }
  function leave() { cancel(); handlers.leave(); }

  function onMouse(e: MouseEvent) { lastCX = e.clientX; lastCY = e.clientY; schedule(); }
  function onTouch(e: TouchEvent) { var t = e.touches[0]; if (!t) return; lastCX = t.clientX; lastCY = t.clientY; schedule(); }

  container.addEventListener('mousemove', onMouse, { passive: true });
  container.addEventListener('mouseleave', leave, { passive: true });
  container.addEventListener('touchstart', onTouch, { passive: true });
  container.addEventListener('touchmove', onTouch, { passive: true });
  container.addEventListener('touchend', leave, { passive: true });
  container.addEventListener('touchcancel', leave, { passive: true }); // the touch became a scroll

  return function () {
    cancel();
    container.removeEventListener('mousemove', onMouse);
    container.removeEventListener('mouseleave', leave);
    container.removeEventListener('touchstart', onTouch);
    container.removeEventListener('touchmove', onTouch);
    container.removeEventListener('touchend', leave);
    container.removeEventListener('touchcancel', leave);
  };
}

/** Options shared by the line and bar charts. */
export interface AxisOptions {
  /** BCP 47 locale for numbers (ticks, tooltip, table). Defaults to the browser's. */
  locale?: string;
  /** Formats a value for ticks, tooltip and table. Overrides `locale`. */
  formatValue?: (value: number) => string;
  /** Custom tooltip text: return one string per line, or an empty array for no tooltip. */
  formatTooltip?: (label: string, value: number, seriesIndex: number) => TooltipLines;
  /** Series names (tooltip, data table). */
  seriesLabels?: string[];
  /** Accessible name: caption of the hidden data table, or the SVG's aria-label when `table` is false. */
  ariaLabel?: string;
  /** Render a visually hidden data table with the numbers. Default: up to 50 rows; `true` forces it. */
  table?: boolean;
  /** Show every n-th category label. Default: automatic, so labels never overlap. */
  labelStep?: number;
  /** Approximate number of value ticks. Default 5. */
  tickCount?: number;
  /** Font size of labels and tooltip in px. Default 12. Font family is inherited from the page. */
  fontSize?: number;
}
