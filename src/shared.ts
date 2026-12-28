export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Text shown in the hover tooltip: one string per line (the first line is bold when there are several). */
export type TooltipLines = string[];

export var SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Default series palette. Each colour is a CSS custom property with a fallback,
 * so a page can retheme charts from CSS (`--chart-1`…`--chart-8`) without passing `colors`.
 * The fallbacks have at least 3:1 contrast on both light and dark backgrounds, and neighbours stay
 * distinguishable with colour-vision deficiency, so one set works in both modes.
 */
export var PALETTE = [
  'var(--chart-1, #3273D6)', 'var(--chart-2, #00917A)', 'var(--chart-3, #DE4437)', 'var(--chart-4, #0086A8)',
  'var(--chart-5, #C26A00)', 'var(--chart-6, #8A5FD6)', 'var(--chart-7, #5F8A00)', 'var(--chart-8, #C9478F)'
];

/** Resolves a container id or element. */
export function resolveContainer(target: string | HTMLElement): HTMLElement | null {
  return typeof target === 'string' ? document.getElementById(target) : target;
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

/** Number of categories to draw: those that have a label and at least one series long enough to reach them. */
export function categoryCount(data: ArrayLike<unknown>[], labels: string[]): number {
  var longest = 0;
  for (var s = 0; s < data.length; s++) longest = Math.max(longest, data[s].length);
  return Math.min(longest, labels.length);
}

/** Decimals needed to tell apart values that are `step` apart (at least 2). */
export function valueDigits(step: number): number {
  return Math.max(2, Math.min(20, Math.ceil(-Math.log10(step)) + 1));
}

/** Number formatter for tick labels and tooltip values (locale-aware, at most `digits` decimals). */
export function numberFormatter(locale?: string, custom?: (value: number) => string, digits?: number): (value: number) => string {
  if (custom) return custom;
  var nf = new Intl.NumberFormat(locale, { maximumFractionDigits: digits || 2 });
  return function (value: number) { return nf.format(value); };
}

/**
 * "Nice" axis ticks (steps of 1, 2, 2.5 or 5 × 10ⁿ) covering [min, max].
 * Integer-only data never gets fractional steps.
 */
export function niceTicks(min: number, max: number, count: number, integers: boolean): number[] {
  // Equal values, or a spread that is only floating-point noise (0.3 vs 0.1 + 0.2): use a visible range,
  // large enough that every tick is a distinct number.
  var scale = Math.max(Math.abs(min), Math.abs(max));
  if (!(max - min > scale * 1e-12)) max = min + Math.max(1, scale * 1e-9);
  var rough = (max - min) / Math.max(1, count);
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
  // Count in whole steps: adding `step` to a large value may not change it, which would loop forever
  var last = Math.ceil(max / step);
  var ticks: number[] = [];
  for (var k = Math.floor(min / step); k <= last; k++) ticks.push(+(k * step).toFixed(decimals) || 0);
  return ticks;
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
    if (!measureCtx) return text.length * fontSize * 0.6;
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
  if (forced && forced > 0) return forced;
  var needed = maxWidth(labels, measure) + 12;
  return slot > 0 ? Math.max(1, Math.ceil(needed / slot)) : 1;
}

/** SVG <text> markup. */
export function svgText(x: number, y: number, cls: string, anchor: string, text: string, dy?: string): string {
  return '<text x="' + x + '" y="' + y + '" class="' + cls + '"' + (anchor !== 'start' ? ' text-anchor="' + anchor + '"' : '') +
    (dy ? ' dy="' + dy + '"' : '') + '>' + esc(text) + '</text>';
}

/** Opening <svg> tag. Hidden from assistive tech when a data table follows. */
export function svgOpen(width: number, height: number, fontSize: number, ariaLabel: string, withTable: boolean): string {
  return '<svg xmlns="' + SVG_NS + '" width="' + esc(width) + '" height="' + esc(height) + '" viewBox="0 0 ' + esc(width) + ' ' + esc(height) +
    '" font-size="' + esc(fontSize) + '" class="chart"' +
    (withTable ? ' aria-hidden="true"' : ' role="img"' + (ariaLabel ? ' aria-label="' + esc(ariaLabel) + '"' : '')) + '>';
}

/** Above this many rows the hidden table is left out unless asked for: it would dominate the render time. */
var MAX_TABLE_ROWS = 500;

/** Whether to render the hidden data table: as configured, or automatically by size. */
export function useTable(table: boolean | undefined, rows: number): boolean {
  return table === undefined || table === null ? rows <= MAX_TABLE_ROWS : table !== false;
}

/**
 * Visually hidden data table with the chart's numbers (screen readers, copy, no-CSS).
 * The hiding class is on a wrapper: a <table> ignores a 1px width/height and would stretch the page.
 */
export function dataTable(caption: string, head: string[], rows: string[][]): string {
  var html = '<div class="chart-sr"><table>' + (caption ? '<caption>' + esc(caption) + '</caption>' : '') + '<thead><tr>';
  for (var h = 0; h < head.length; h++) html += '<th scope="col">' + esc(head[h]) + '</th>';
  html += '</tr></thead><tbody>';
  for (var r = 0; r < rows.length; r++) {
    html += '<tr><th scope="row">' + esc(rows[r][0]) + '</th>';
    for (var c = 1; c < rows[r].length; c++) html += '<td>' + esc(rows[r][c]) + '</td>';
    html += '</tr>';
  }
  return html + '</tbody></table></div>';
}

/**
 * Tooltip drawn inside the SVG (a rounded rect + text lines), positioned with attributes only —
 * no inline styles, so it works under a strict Content-Security-Policy and never overflows the chart.
 */
export function svgTooltip(svgEl: SVGSVGElement, width: number, height: number, fontSize: number,
  measure: (text: string, bold?: boolean) => number) {
  var group: SVGGElement | null = null;
  var bg: SVGRectElement | null = null;
  var text: SVGTextElement | null = null;
  var padX = 8, padY = 6, lineH = Math.round(fontSize * 1.4);
  var shown = '', w = 0, h = 0;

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

  return {
    /** Show lines near (ax, ay): above the point, or to the right of it ('right', for horizontal bars). */
    show: function (lines: TooltipLines, ax: number, ay: number, placement?: 'above' | 'right') {
      ensure();
      var key = lines.join('\n');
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
          span.textContent = lines[i];
          text!.appendChild(span);
          var lw = measure(lines[i], i === 0 && bold);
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
    hide: function () { if (group) group.setAttribute('display', 'none'); }
  };
}

/** Returned by every chart function. */
export interface ChartHandle {
  /** Removes the chart, its listeners and its resize observer. Does nothing if another chart has replaced it. */
  destroy(): void;
}

interface ChartState { cleanup?: () => void; stop?: () => void; resizing?: boolean; handle?: ChartHandle }

/** Per-container state, so a re-render (new data, resize) replaces old listeners and observers. */
function state(container: HTMLElement): ChartState {
  var c = container as HTMLElement & { __nanochart?: ChartState };
  return c.__nanochart || (c.__nanochart = {});
}

/** Handle for a container that doesn't exist. */
export var NO_CHART: ChartHandle = { destroy: function () {} };

/**
 * Call at the start of every render: drops the previous render's listeners.
 * A new chart also drops the old resize observer (it would redraw the old data);
 * a resize redraw of the same chart keeps its observer and handle.
 */
export function resetContainer(container: HTMLElement): ChartHandle {
  var s = state(container);
  if (s.cleanup) { s.cleanup(); s.cleanup = undefined; }
  if (s.resizing && s.handle) return s.handle;
  if (s.stop) { s.stop(); s.stop = undefined; }
  var handle: ChartHandle = {
    destroy: function () {
      if (s.handle !== handle) return;
      s.handle = undefined;
      if (s.cleanup) { s.cleanup(); s.cleanup = undefined; }
      if (s.stop) { s.stop(); s.stop = undefined; }
      container.innerHTML = '';
    }
  };
  s.handle = handle;
  return handle;
}

/**
 * Single DOM write. A resize redraw replaces only the SVG: the numbers haven't changed,
 * so the hidden table (most of the nodes) stays as it is.
 */
export function writeChart(container: HTMLElement, svgMarkup: string, table: (() => string) | null): void {
  var old = container.firstElementChild;
  if (state(container).resizing && old && old.tagName.toLowerCase() === 'svg') old.outerHTML = svgMarkup;
  else container.innerHTML = svgMarkup + (table ? table() : '');
}

/**
 * Attaches RAF-throttled hover listeners (mouse + touch).
 * Coordinates are converted to SVG units, so a scaled or letterboxed chart still hits the right mark.
 */
export function attachHoverListeners(
  container: HTMLElement,
  svgEl: SVGSVGElement,
  onUpdate: (mx: number, my: number) => void,
  onLeave: () => void
): void {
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
      onUpdate((m.d * x - m.c * y) / det, (m.a * y - m.b * x) / det);
    });
  }

  // A move from the same frame must not bring the tooltip back after the pointer has left
  function cancel() { if (frame) { cancelAnimationFrame(frame); frame = 0; } }
  function leave() { cancel(); onLeave(); }

  function onMouse(e: MouseEvent) { lastCX = e.clientX; lastCY = e.clientY; schedule(); }
  function onTouch(e: TouchEvent) { var t = e.touches[0]; if (!t) return; lastCX = t.clientX; lastCY = t.clientY; schedule(); }

  container.addEventListener('mousemove', onMouse, { passive: true });
  container.addEventListener('mouseleave', leave, { passive: true });
  container.addEventListener('touchstart', onTouch, { passive: true });
  container.addEventListener('touchmove', onTouch, { passive: true });
  container.addEventListener('touchend', leave, { passive: true });
  container.addEventListener('touchcancel', leave, { passive: true }); // the touch became a scroll

  state(container).cleanup = function () {
    cancel();
    container.removeEventListener('mousemove', onMouse);
    container.removeEventListener('mouseleave', leave);
    container.removeEventListener('touchstart', onTouch);
    container.removeEventListener('touchmove', onTouch);
    container.removeEventListener('touchend', leave);
    container.removeEventListener('touchcancel', leave);
  };
}

/**
 * Watches the container for width changes and re-renders the chart.
 * Observes the container itself, not its parent: a removed chart stops redrawing and can be garbage-collected.
 * With `lazy`, a chart far outside the viewport waits until it is scrolled near. Only for charts whose
 * height doesn't depend on the width, so the late redraw never moves the page.
 */
export function observeResize(container: HTMLElement, render: () => void, lazy: boolean): void {
  var s = state(container);
  if (s.stop || typeof ResizeObserver === 'undefined') return;
  var lastW = container.clientWidth;
  var visible = true, dirty = false, stopped = false;
  var io: IntersectionObserver | null = null;

  function redraw() {
    dirty = false;
    // The redraw may change the container's own height (square pies). Pause until the next frame,
    // or the browser reports "ResizeObserver loop completed with undelivered notifications".
    ro.unobserve(container);
    requestAnimationFrame(function () { if (!stopped) ro.observe(container); });
    s.resizing = true;
    try { render(); } finally { s.resizing = false; }
  }

  var ro = new ResizeObserver(function () {
    var newW = container.clientWidth;
    if (!newW || newW === lastW) return;
    var wasHidden = !lastW;
    lastW = newW;
    if (visible || wasHidden) redraw(); else dirty = true;
  });
  ro.observe(container);

  if (lazy && typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver(function (entries) {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible && dirty) redraw();
    }, { rootMargin: '200px' });
    io.observe(container);
  }

  s.stop = function () {
    stopped = true;
    ro.disconnect();
    if (io) io.disconnect();
  };
}

/** Options shared by the line and bar charts. */
export interface AxisOptions {
  /** BCP 47 locale for numbers (ticks, tooltip, table). Defaults to the browser's. */
  locale?: string;
  /** Formats a value for ticks, tooltip and table. Overrides `locale`. */
  formatValue?: (value: number) => string;
  /** Custom tooltip text: return one string per line. */
  formatTooltip?: (label: string, value: number, seriesIndex: number) => TooltipLines;
  /** Series names (tooltip, data table). */
  seriesLabels?: string[];
  /** Accessible name: caption of the hidden data table, or the SVG's aria-label when `table` is false. */
  ariaLabel?: string;
  /** Render a visually hidden data table with the numbers. Default: up to 500 rows; `true` forces it. */
  table?: boolean;
  /** Show every n-th category label. Default: automatic, so labels never overlap. */
  labelStep?: number;
  /** Approximate number of value ticks. Default 5. */
  tickCount?: number;
  /** Font size of labels and tooltip in px. Default 12. Font family is inherited from the page. */
  fontSize?: number;
}
