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
 */
export var PALETTE = [
  'var(--chart-1, #215CAF)', 'var(--chart-2, #007894)', 'var(--chart-3, #00C9A7)', 'var(--chart-4, #DE4437)',
  'var(--chart-5, #F69C3D)', 'var(--chart-6, #0d3a6e)', 'var(--chart-7, #003d4a)', 'var(--chart-8, #006651)'
];

/** Resolves a container id or element. */
export function resolveContainer(target: string | HTMLElement): HTMLElement | null {
  return typeof target === 'string' ? document.getElementById(target) : target;
}

/** Escapes text for use inside SVG/HTML markup strings. */
export function esc(value: unknown): string {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Number formatter for tick labels and tooltip values (locale-aware, at most 2 decimals). */
export function numberFormatter(locale?: string, custom?: (value: number) => string): (value: number) => string {
  if (custom) return custom;
  var nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return function (value: number) { return nf.format(value); };
}

/**
 * "Nice" axis ticks (steps of 1, 2, 2.5 or 5 × 10ⁿ) covering [min, max].
 * Integer-only data never gets fractional steps.
 */
export function niceTicks(min: number, max: number, count: number, integers: boolean): number[] {
  if (min === max) max = min + 1;
  var rough = (max - min) / Math.max(1, count);
  var power = Math.pow(10, Math.floor(Math.log10(rough)));
  var steps = [1, 2, 2.5, 5, 10];
  var step = power * 10;
  for (var i = 0; i < steps.length; i++) {
    if (power * steps[i] >= rough) { step = power * steps[i]; break; }
  }
  if (integers && step < 1) step = 1;
  if (integers && step % 1 !== 0) step = Math.ceil(step);
  var start = Math.floor(min / step) * step;
  var end = Math.ceil(max / step) * step;
  var ticks: number[] = [];
  for (var v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return ticks;
}

/** True when every value is a whole number. */
export function allIntegers(data: number[][]): boolean {
  for (var s = 0; s < data.length; s++)
    for (var i = 0; i < data[s].length; i++)
      if (data[s][i] % 1 !== 0) return false;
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
  return '<svg xmlns="' + SVG_NS + '" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height +
    '" font-size="' + fontSize + '" class="chart"' +
    (withTable ? ' aria-hidden="true"' : ' role="img"' + (ariaLabel ? ' aria-label="' + esc(ariaLabel) + '"' : '')) + '>';
}

/** Visually hidden data table with the chart's numbers (screen readers, copy, no-CSS). */
export function dataTable(caption: string, head: string[], rows: string[][]): string {
  var html = '<table class="chart-sr">' + (caption ? '<caption>' + esc(caption) + '</caption>' : '') + '<thead><tr>';
  for (var h = 0; h < head.length; h++) html += '<th scope="col">' + esc(head[h]) + '</th>';
  html += '</tr></thead><tbody>';
  for (var r = 0; r < rows.length; r++) {
    html += '<tr><th scope="row">' + esc(rows[r][0]) + '</th>';
    for (var c = 1; c < rows[r].length; c++) html += '<td>' + esc(rows[r][c]) + '</td>';
    html += '</tr>';
  }
  return html + '</tbody></table>';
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
      var w = 0;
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
      var h = (lines.length - 1) * lineH + fontSize + padY * 2 + 2;
      var x: number, y: number;
      if (placement === 'right') {
        x = ax + 8; y = ay - h / 2;
        if (x + w > width - 2) x = ax - w - 8;
      } else {
        x = ax - w / 2; y = ay - h - 8;
        if (y < 2) y = ay + 8;
      }
      x = Math.max(2, Math.min(width - w - 2, x));
      y = Math.max(2, Math.min(height - h - 2, y));
      bg!.setAttribute('width', '' + w);
      bg!.setAttribute('height', '' + h);
      group!.setAttribute('transform', 'translate(' + Math.round(x) + ',' + Math.round(y) + ')');
      group!.removeAttribute('display');
      svgEl.appendChild(group!); // keep on top of indicators
    },
    hide: function () { if (group) group.setAttribute('display', 'none'); }
  };
}

interface ChartState { cleanup?: () => void; observer?: ResizeObserver }

/** Per-container state, so a re-render (new data, resize) replaces old listeners and observers. */
function state(container: HTMLElement): ChartState {
  var c = container as HTMLElement & { __nanochart?: ChartState };
  return c.__nanochart || (c.__nanochart = {});
}

/** Call at the start of every render: drops the previous render's listeners. */
export function resetContainer(container: HTMLElement): void {
  var s = state(container);
  if (s.cleanup) { s.cleanup(); s.cleanup = undefined; }
}

/**
 * Attaches RAF-throttled hover listeners (mouse + touch).
 * Coordinates are converted to SVG units, so a CSS-scaled chart still hits the right mark.
 */
export function attachHoverListeners(
  container: HTMLElement,
  svgEl: SVGSVGElement,
  onUpdate: (mx: number, my: number) => void,
  onLeave: () => void
): void {
  var rafPending = false;
  var lastCX = 0, lastCY = 0;
  var vb = svgEl.viewBox.baseVal;

  function schedule() {
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(function () {
        rafPending = false;
        var r = svgEl.getBoundingClientRect();
        if (!r.width || !r.height) return;
        onUpdate((lastCX - r.left) * (vb.width / r.width), (lastCY - r.top) * (vb.height / r.height));
      });
    }
  }

  function onMouse(e: MouseEvent) { lastCX = e.clientX; lastCY = e.clientY; schedule(); }
  function onTouch(e: TouchEvent) { var t = e.touches[0]; if (!t) return; lastCX = t.clientX; lastCY = t.clientY; schedule(); }

  container.addEventListener('mousemove', onMouse, { passive: true });
  container.addEventListener('mouseleave', onLeave, { passive: true });
  container.addEventListener('touchstart', onTouch, { passive: true });
  container.addEventListener('touchmove', onTouch, { passive: true });
  container.addEventListener('touchend', onLeave, { passive: true });

  state(container).cleanup = function () {
    container.removeEventListener('mousemove', onMouse);
    container.removeEventListener('mouseleave', onLeave);
    container.removeEventListener('touchstart', onTouch);
    container.removeEventListener('touchmove', onTouch);
    container.removeEventListener('touchend', onLeave);
  };
}

/**
 * Watches the container's parent for width changes and re-renders the chart.
 * One observer per container: a re-render with new data replaces the old one,
 * so a later resize never redraws stale data.
 */
export function observeResize(
  container: HTMLElement,
  render: () => void
): void {
  var s = state(container);
  if (s.observer) { s.observer.disconnect(); s.observer = undefined; }
  if (typeof ResizeObserver === 'undefined') return;
  var parent = container.parentElement || container;
  var lastW = parent.clientWidth;
  var ro = new ResizeObserver(function () {
    var newW = parent.clientWidth;
    if (newW && newW !== lastW) {
      lastW = newW;
      render();
    }
  });
  ro.observe(parent);
  s.observer = ro;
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
  /** Render a visually hidden data table with the numbers. Default true. */
  table?: boolean;
  /** Show every n-th category label. Default: automatic, so labels never overlap. */
  labelStep?: number;
  /** Approximate number of value ticks. Default 5. */
  tickCount?: number;
  /** Font size of labels and tooltip in px. Default 12. Font family is inherited from the page. */
  fontSize?: number;
}
