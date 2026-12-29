// The names above a chart: series of a legend, reference lines and zones. Each has a small mark in front.
import { esc, fit, svgText } from './shared';

export interface Key {
  mark: 'line' | 'dash' | 'square' | 'dot' | 'zone' | 'none';
  text: string;
  /** Number under the name. */
  value?: string;
  color: string;
  /** Set by `placeKeys`. */
  row?: number;
  x?: number;
}

var GAP = 6, BETWEEN = 16;

function markWidth(key: Key): number { return key.mark === 'line' || key.mark === 'dash' ? 21 : key.mark === 'none' ? -GAP : 10; }

/**
 * Places the names in as few rows as fit into `width` and returns the number of lines: a row with numbers has two. `taken`: width used at the
 * left of the first row. `align`: 1 = right, 0.5 = centred. Names that need more than `most` lines are replaced by "+3".
 */
export function placeKeys(keys: Key[], width: number, taken: number, align: number, most: number, measure: (text: string, bold?: boolean) => number): number {
  var all = keys.slice(), lines = place(keys, width, taken, align, measure);
  // Everything after the last line at once, then one by one until "+3" fits too
  while (keys.length && lines > most) {
    var kept = keys.filter(function (key) { return key.mark !== 'none' && key.row! + (key.value ? 2 : 1) <= most; }).length;
    keys.length = Math.min(kept, keys.length - (keys[keys.length - 1].mark === 'none' ? 2 : 1));
    if (!keys.length) {
      var numbers = all.some(function (key) { return !!key.value; });
      if (numbers) { // names alone need half of the room
        all.forEach(function (key) { key.value = undefined; keys.push(key); });
        return placeKeys(keys, width, taken, align, most, measure);
      }
      keys.push({ mark: 'none', text: '+' + all.length, color: '' });
      lines = place(keys, width, taken, align, measure);
      if (lines > most) keys.length = lines = 0;
      return lines;
    }
    keys.push({ mark: 'none', text: '+' + (all.length - keys.length), color: '' });
    lines = place(keys, width, taken, align, measure);
  }
  return lines;
}

function place(keys: Key[], width: number, taken: number, align: number, measure: (text: string, bold?: boolean) => number): number {
  var row = 0, lines = 1, used = 0, first = 0; // `first`: index of the first name in this row
  function shift(end: number) { for (var k = first; k < end; k++) keys[k].x = Math.round(keys[k].x! + (width - used) * align); }
  keys.forEach(function (key, i) {
    key.text = fit(key.text, width - markWidth(key) - GAP, measure);
    if (key.value) key.value = fit(key.value, width - markWidth(key) - GAP, measure, true);
    var size = markWidth(key) + GAP + Math.max(measure(key.text), key.value ? measure(key.value, true) : 0);
    var x = i > first ? used + BETWEEN : 0;
    if ((i > first || taken) && taken + x + size > width) {
      shift(i);
      row += lines;
      lines = 1;
      first = i;
      x = taken = 0;
    }
    key.x = x;
    key.row = row;
    if (key.value) lines = 2;
    used = x + size;
  });
  shift(keys.length);
  return keys.length ? row + lines : 0;
}

export function drawKeys(keys: Key[], fontSize: number): string {
  return keys.map(function (key) {
    var x = key.x!, y = fontSize + key.row! * (fontSize + 8), middle = Math.round(y - fontSize * 0.35), color = esc(key.color);
    var path = key.mark === 'line' ? 'M' + (x + 2) + ',' + middle + 'h17" fill="none" stroke="' + color + '" stroke-width="3" stroke-linecap="round'
      : key.mark === 'dash' ? 'M' + x + ',' + middle + 'h21" fill="none" stroke="' + color + '" stroke-width="2" stroke-dasharray="5 3" shape-rendering="crispEdges'
      : key.mark === 'dot' ? 'M' + (x + 5) + ',' + middle + 'h0" fill="none" stroke="' + color + '" stroke-width="9" stroke-linecap="round'
      : 'M' + x + ',' + (middle - 5) + 'h10v10h-10Z" fill="' + color + (key.mark === 'zone' ? '" fill-opacity="0.15" stroke="' + color : '');
    return (key.mark === 'none' ? '' : '<path class="chart-key" d="' + path + '"/>') + svgText(x + markWidth(key) + GAP, y, 'chart-tick', 'start', key.text) +
      (key.value ? '<text x="' + (x + markWidth(key) + GAP) + '" y="' + Math.round(y + fontSize * 1.35) + '" class="chart-title">' + esc(key.value) + '</text>' : '');
  }).join('');
}
