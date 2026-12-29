import { test as base, expect, type Page } from '@playwright/test';

// Run against another build with NANO_JS / NANO_CSS (e.g. to check that a test catches an old bug).
const JS = process.env.NANO_JS || 'dist/nanocharts.global.js';
const CSS = process.env.NANO_CSS || 'dist/style.css';

declare global {
  interface Window { NanoLineChart: any; NanoBarChart: any; NanoPieChart: any; NanoScatterChart: any; [key: string]: any }
}

/** A page with an empty 600px chart container (#c). Any page error fails the test. */
const test = base.extend<{ chart: Page }>({
  chart: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setContent('<!DOCTYPE html><body style="margin:0"><div id="p" style="width:600px"><div id="c"></div></div></body>');
    await page.addStyleTag({ path: CSS });
    await page.addScriptTag({ path: JS });
    await use(page);
    expect(errors).toEqual([]);
  },
});

/** Lets resize observers and animation frames run. */
const settle = (page: Page) => page.evaluate(() => new Promise<void>(done =>
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30)))));

const setWidth = async (page: Page, id: string, width: number) => {
  await page.evaluate(([id, width]) => { document.getElementById(id as string)!.style.width = width + 'px'; }, [id, width] as const);
  await settle(page);
};

const tooltip = async (page: Page) => {
  await settle(page);
  return page.locator('.chart-tooltip:not([display]) tspan').allTextContents();
};

const svgWidth = (page: Page) => page.evaluate(() => Number(document.querySelector('#c svg')!.getAttribute('width')));

test.describe('axis ticks', () => {
  for (const [name, values] of Object.entries({
    'floating-point noise': [0.3, 0.1 + 0.2],
    'more noise': [3.3, 1.1 * 3],
    'huge integers': [1e16, 1e16 + 2],
    'huge constant': [1e17, 1e17],
    'negative huge constant': [-1e17, -1e17],
    'zeros': [0, 0],
  })) {
    test(`does not hang on ${name}`, async ({ chart }) => {
      const ticks = await chart.evaluate(v => {
        window.NanoLineChart('c', { data: [v], labels: ['a', 'b'], formatValue: String });
        return [...document.querySelectorAll('text[text-anchor=end]')].map(t => Number(t.textContent));
      }, values);
      expect(ticks.length).toBeGreaterThan(1);
      expect(ticks.length).toBeLessThan(15);
      expect(new Set(ticks).size).toBe(ticks.length);
      expect(ticks[0]).toBeLessThanOrEqual(Math.min(...values));
      expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(Math.max(...values));
    });
  }

  test('keeps nice steps for ordinary data', async ({ chart }) => {
    const ticks = await chart.evaluate(() => {
      window.NanoLineChart('c', { data: [[5, 12, 8, 20, 25]], labels: ['a', 'b', 'c', 'd', 'e'], locale: 'en-US' });
      return [...document.querySelectorAll('text[text-anchor=end]')].map(t => t.textContent);
    });
    expect(ticks).toEqual(['5', '10', '15', '20', '25']);
  });
});

test('hidden data table does not stretch the page', async ({ chart }) => {
  const r = await chart.evaluate(() => {
    const labels = Array.from({ length: 1000 }, (_, i) => 'd' + i);
    window.NanoLineChart('c', { data: [labels.map((_, i) => i)], labels, table: true });
    const box = document.querySelector('.chart-sr')!.getBoundingClientRect();
    return { rows: document.querySelectorAll('.chart-sr tbody tr').length, page: document.documentElement.scrollHeight, w: box.width, h: box.height };
  });
  expect(r).toEqual({ rows: 1000, page: 800, w: 1, h: 1 });
});

test.describe('resize', () => {
  for (const type of ['Line', 'Bar', 'Pie']) {
    test(`${type}: follows its container, reusing one observer`, async ({ chart }) => {
      await chart.evaluate(type => {
        const Native = window.ResizeObserver;
        window.made = 0;
        window.ResizeObserver = class extends Native { constructor(cb: ResizeObserverCallback) { super(cb); window.made++; } };
        window['Nano' + type + 'Chart']('c', { data: type === 'Pie' ? [1, 2] : [[1, 2]], labels: ['a', 'b'], height: 300 });
      }, type);
      await settle(chart);
      for (const w of [500, 400, 700]) {
        await setWidth(chart, 'p', w);
        expect(await svgWidth(chart)).toBe(w);
      }
      expect(await chart.evaluate(() => window.made)).toBe(1);
    });
  }

  for (const type of ['Line', 'Pie']) {
    test(`${type}: no "ResizeObserver loop" errors`, async ({ chart }) => {
      await chart.evaluate(type => {
        window.loops = 0;
        window.addEventListener('error', e => { if (/ResizeObserver/.test(e.message)) window.loops++; });
        window['Nano' + type + 'Chart']('c', { data: type === 'Pie' ? [1, 2] : [[1, 2]], labels: ['a', 'b'] });
      }, type);
      await settle(chart);
      for (const w of [500, 400, 700]) await setWidth(chart, 'p', w);
      expect(await svgWidth(chart)).toBe(700);
      expect(await chart.evaluate(() => window.loops)).toBe(0);
    });
  }

  test('reacts when only the container changes', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'] }); });
    await settle(chart);
    await setWidth(chart, 'c', 300);
    expect(await svgWidth(chart)).toBe(300);
  });

  for (const css of ['display:flex', 'display:grid']) {
    test(`shrinks and grows as a direct child of ${css}`, async ({ chart }) => {
      await chart.evaluate(css => {
        document.getElementById('p')!.style.cssText = 'width:600px;' + css;
        document.getElementById('c')!.style.flex = '1';
        window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'] });
      }, css);
      await settle(chart);
      for (const w of [400, 700]) {
        await setWidth(chart, 'p', w);
        expect(await svgWidth(chart)).toBe(w);
      }
    });
  }

  test('sizes itself when a hidden container is shown', async ({ chart }) => {
    await chart.evaluate(() => {
      document.getElementById('p')!.style.cssText = 'display:none;width:450px';
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'] });
    });
    await settle(chart);
    await chart.evaluate(() => { document.getElementById('p')!.style.display = 'block'; });
    await settle(chart);
    expect(await svgWidth(chart)).toBe(450);
  });

  test('does not bring back old data after a fixed-width or empty render', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['OLD', 'b'] });
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['NEW', 'b'], width: 400 });
    });
    await settle(chart);
    await setWidth(chart, 'p', 500);
    await expect(chart.locator('#c svg')).toContainText('NEW');

    await chart.evaluate(() => {
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['OLD', 'b'] });
      window.NanoLineChart('c', { data: [], labels: [] });
    });
    await settle(chart);
    await setWidth(chart, 'p', 450);
    await expect(chart.locator('#c')).toBeEmpty();
  });
});

test.describe('lifecycle', () => {
  test('a removed chart stops redrawing', async ({ chart }) => {
    await chart.evaluate(() => {
      window.calls = 0;
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'], formatValue: (v: number) => { window.calls++; return String(v); } });
    });
    await settle(chart);
    await chart.evaluate(() => { document.getElementById('c')!.remove(); window.calls = 0; });
    await setWidth(chart, 'p', 500);
    await setWidth(chart, 'p', 400);
    expect(await chart.evaluate(() => window.calls)).toBe(0);
  });

  test('removed charts are garbage-collected', async ({ chart, browserName }) => {
    test.skip(browserName !== 'chromium', 'needs a way to force garbage collection');
    await chart.evaluate(() => {
      window.refs = [];
      for (let i = 0; i < 50; i++) {
        const el = document.createElement('div');
        document.getElementById('p')!.appendChild(el);
        window.NanoLineChart(el, { data: [[1, 2]], labels: ['a', 'b'] });
        window.refs.push(new WeakRef(el));
      }
    });
    await settle(chart);
    await chart.evaluate(() => { document.getElementById('p')!.innerHTML = ''; });
    await settle(chart);
    const cdp = await chart.context().newCDPSession(chart);
    await cdp.send('HeapProfiler.collectGarbage');
    await settle(chart);
    await cdp.send('HeapProfiler.collectGarbage');
    expect(await chart.evaluate(() => window.refs.filter((r: any) => r.deref()).length)).toBeLessThanOrEqual(1);
  });

  for (const type of ['Line', 'Bar', 'Pie']) {
    test(`${type}: destroy() removes the chart, even after a resize`, async ({ chart }) => {
      await chart.evaluate(type => {
        window.h = window['Nano' + type + 'Chart']('c', { data: type === 'Pie' ? [1, 2] : [[1, 2]], labels: ['a', 'b'], height: 300 });
      }, type);
      await settle(chart);
      await setWidth(chart, 'p', 500);
      await chart.evaluate(() => { window.h.destroy(); window.h.destroy(); });
      await setWidth(chart, 'p', 400);
      await chart.mouse.move(200, 100);
      await settle(chart);
      await expect(chart.locator('#c')).toBeEmpty();
    });
  }

  test('an old handle does not destroy the chart that replaced it', async ({ chart }) => {
    await chart.evaluate(() => {
      const old = window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'] });
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['NEW', 'b'] });
      old.destroy();
      window.NanoLineChart('missing-id', { data: [[1, 2]], labels: ['a', 'b'] }).destroy();
    });
    await expect(chart.locator('#c svg')).toContainText('NEW');
  });
});

test.describe('config values cannot inject markup', () => {
  const evil = '12"/><image class="evil" href="x" onerror="window.pwned=1"/><path d="';
  // Each option alone, so one invalid value can't hide the element another one ends up in
  const cases: [string, string, Record<string, unknown>, string][] = [
    ...['colors', 'areaOpacity', 'strokeWidth', 'fontSize', 'width', 'height', 'labelStep', 'tickCount', 'ariaLabel', 'xLabel', 'yLabel']
      .map(o => ['Line', o, { [o]: o === 'colors' ? [evil] : evil }, '.chart-series, .chart-area'] as [string, string, Record<string, unknown>, string]),
    ...['left', 'top', 'right', 'bottom'].map(o => ['Line', 'padding.' + o, { padding: { [o]: evil } }, '.chart-series'] as [string, string, Record<string, unknown>, string]),
    ...['colors', 'barRadius', 'barGap', 'fontSize', 'height'].map(o => ['Bar', o, { [o]: o === 'colors' ? [evil] : evil }, '.chart-bar'] as [string, string, Record<string, unknown>, string]),
    ...['colors', 'donutWidth', 'fontSize', 'width', 'height'].map(o => ['Pie', o, { donut: true, [o]: o === 'colors' ? [evil] : evil }, '.chart-slice'] as [string, string, Record<string, unknown>, string]),
  ];
  for (const [type, option, extra, target] of cases) {
    test(`${type}: ${option}`, async ({ chart }) => {
      const found = await chart.evaluate(async ({ type, extra, target }) => {
        window['Nano' + type + 'Chart']('c', { data: type === 'Pie' ? [1, 2] : [[1, 2]], labels: ['a', 'b'], xLabel: 'x', yLabel: 'y', areaFill: true, table: false, ...extra });
        await new Promise(r => setTimeout(r, 50));
        return { drawn: document.querySelectorAll(target).length > 0, evils: document.querySelectorAll('.evil').length, pwned: window.pwned, broken: /NaN|undefined|Infinity/.test(document.getElementById('c')!.innerHTML) };
      }, { type, extra, target });
      expect(found).toEqual({ drawn: true, evils: 0, pwned: undefined, broken: false });
    });
  }
});

test.describe('bar hover reports the bar under the pointer', () => {
  const cases = [
    { name: 'grouped', data: [[100], [5]], config: {}, at: [0.5, 0.95], expected: 'first: 100' },
    { name: 'grouped horizontal', data: [[100], [5]], config: { horizontal: true }, at: [0.05, 0.5], expected: 'first: 100' },
    { name: 'stacked', data: [[95], [5]], config: { stacked: true }, at: [0.5, 0.08], expected: 'first: 95' },
    { name: 'stacked horizontal', data: [[95], [5]], config: { stacked: true, horizontal: true }, at: [0.92, 0.5], expected: 'first: 95' },
    { name: 'stacked negative', data: [[-95], [-5]], config: { stacked: true }, at: [0.5, 0.92], expected: 'first: -95' },
  ];
  for (const c of cases) {
    test(c.name, async ({ chart }) => {
      await chart.evaluate(({ data, config }) => {
        window.NanoBarChart('c', { data, labels: ['x'], seriesLabels: ['first', 'second'], barGap: 0.6, formatValue: String, ...config });
      }, c);
      const box = (await chart.locator('.chart-bar').first().boundingBox())!;
      await chart.mouse.move(box.x + box.width * c.at[0], box.y + box.height * c.at[1]);
      expect(await tooltip(chart)).toEqual(['x', c.expected]);
      // and the small bar still reports itself
      const small = (await chart.locator('.chart-bar').nth(1).boundingBox())!;
      await chart.mouse.move(small.x + small.width / 2, small.y + small.height / 2);
      expect((await tooltip(chart))[1]).toContain('second');
    });
  }
});

const seriesPath = (page: Page, n = 0) => page.locator('.chart-series').nth(n).getAttribute('d');
const cells = (page: Page) => page.locator('.chart-sr td').allTextContents();
const yTicks = (page: Page) => page.evaluate(() => [...document.querySelectorAll('text[text-anchor=end]')].map(t => t.textContent));

test.describe('tooltip goes away', () => {
  const move = (page: Page, then: string) => page.evaluate(then => {
    window.NanoLineChart('c', { data: [[1, 2, 3]], labels: ['a', 'b', 'c'] });
    const c = document.getElementById('c')!;
    c.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 150 }));
    if (then) c.dispatchEvent(new Event(then));
  }, then);

  test('is shown on hover', async ({ chart }) => {
    await move(chart, '');
    expect(await tooltip(chart)).toEqual(['b', '2']);
  });
  for (const event of ['mouseleave', 'touchend', 'touchcancel']) {
    test(`on ${event}, even in the same frame as the last move`, async ({ chart }) => {
      await move(chart, event);
      expect(await tooltip(chart)).toEqual([]);
    });
    test(`on ${event} after it was shown`, async ({ chart }) => {
      await move(chart, '');
      await settle(chart);
      await chart.evaluate(event => { document.getElementById('c')!.dispatchEvent(new Event(event)); }, event);
      expect(await tooltip(chart)).toEqual([]);
    });
  }
});

test.describe('hover position', () => {
  for (const [name, css] of [
    ['scaled down by max-width', 'width:400px'],
    ['CSS transform', 'width:800px;transform:scale(.5);transform-origin:0 0'],
    ['scrolled page', 'width:800px;margin-top:900px'],
  ]) {
    test(`is right when the chart is: ${name}`, async ({ chart }) => {
      await chart.evaluate(css => {
        document.getElementById('p')!.style.cssText = css;
        const flat = (v: number) => [v, v, v];
        window.NanoLineChart('c', { data: [flat(100), flat(90), flat(0)], labels: ['a', 'b', 'c'], seriesLabels: ['top', 'middle', 'bottom'], width: 800 });
        document.getElementById('c')!.scrollIntoView();
      }, css);
      const lines = await chart.evaluate(() => [...document.querySelectorAll('.chart-series')].map(e => {
        const r = e.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }));
      const found: string[] = [];
      for (const { x, y } of lines) {
        await chart.mouse.move(x, y);
        found.push((await tooltip(chart))[1]);
      }
      expect(found).toEqual(['top: 100', 'middle: 90', 'bottom: 0']);
    });
  }
});

test('hover works on the outer half of a line at the edge of the plot', async ({ chart }) => {
  await chart.evaluate(() => { window.NanoLineChart('c', { data: [[1, 2, 1]], labels: ['a', 'b', 'c'] }); });
  const [x, y] = (await chart.locator('.chart-series').getAttribute('d'))!.match(/L([\d.]+),([\d.]+)/)!.slice(1).map(Number);
  await chart.mouse.move(x, y - 2);
  expect(await tooltip(chart)).toEqual(['b', '2']);
});

test('a tooltip below the point does not cover the hover dot', async ({ chart }) => {
  await chart.evaluate(() => { window.NanoLineChart('c', { data: [[1, 2, 1]], labels: ['a', 'b', 'c'] }); });
  const [x, y] = (await chart.locator('.chart-series').getAttribute('d'))!.match(/L([\d.]+),([\d.]+)/)!.slice(1).map(Number);
  await chart.mouse.move(x, y);
  await settle(chart);
  const dot = (await chart.locator('.chart-indicator').boundingBox())!, tip = (await chart.locator('.chart-tooltip-bg').boundingBox())!;
  expect(tip.y).toBeGreaterThanOrEqual(dot.y + dot.height - 1);
});

test.describe('missing values', () => {
  for (const [name, gap] of [['null', null], ['undefined', undefined], ['NaN', NaN], ['Infinity', Infinity]] as const) {
    test(`line: ${name} leaves a gap`, async ({ chart }) => {
      await chart.evaluate(gap => {
        window.NanoLineChart('c', { data: [[10, 20, gap, 20, 10]], labels: ['a', 'b', 'c', 'd', 'e'], areaFill: true });
      }, gap);
      expect((await seriesPath(chart))!.match(/M/g)).toHaveLength(2);
      expect((await chart.locator('.chart-area').getAttribute('d'))!.match(/Z/g)).toHaveLength(2);
      expect(await yTicks(chart)).toEqual(['10', '12', '14', '16', '18', '20']);
      expect(await cells(chart)).toEqual(['10', '20', '–', '20', '10']);
      await chart.mouse.move(307, 150);
      expect(await tooltip(chart)).toEqual([]);
    });
  }

  for (const smooth of [false, true]) {
    test(`line: leading and trailing gaps, lone point (smooth: ${smooth})`, async ({ chart }) => {
      await chart.evaluate(smooth => {
        window.NanoLineChart('c', { data: [[null, 5, null, 7, 9, 8, null]], labels: [...'abcdefg'], smooth });
      }, smooth);
      const d = (await seriesPath(chart))!;
      expect(d).not.toMatch(/NaN|undefined|Infinity/);
      expect(d).toMatch(/^M[\d.]+,[\d.]+h0M/);
    });
  }

  test('line: hover picks a series that has a value', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoLineChart('c', { data: [[1, null, 1], [9, 9, 9]], labels: ['a', 'b', 'c'], seriesLabels: ['one', 'two'] });
    });
    await chart.mouse.move(305, 310);
    expect(await tooltip(chart)).toEqual(['b', 'two: 9']);
  });

  test('line and bar: nothing but gaps', async ({ chart }) => {
    for (const type of ['Line', 'Bar']) {
      await chart.evaluate(type => { window['Nano' + type + 'Chart']('c', { data: [[null, null]], labels: ['a', 'b'] }); }, type);
      expect(await chart.locator('#c svg').innerHTML()).not.toMatch(/NaN|undefined|Infinity/);
      await chart.mouse.move(300, 150);
      expect(await tooltip(chart)).toEqual([]);
    }
  });

  test('bar: no bar, and the rest of a stack is unaffected', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoBarChart('c', { data: [[null, 5], [3, 5]], labels: ['a', 'b'], stacked: true });
    });
    await expect(chart.locator('.chart-bar')).toHaveCount(3);
    expect(await chart.locator('#c svg').innerHTML()).not.toMatch(/NaN|undefined/);
    expect(await cells(chart)).toEqual(['–', '3', '5', '5']);
  });

  test('labels and data of different lengths', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoLineChart('c', { data: [[1, 2], [1, 2, 3, 99]], labels: ['a', 'b', 'c'] });
    });
    expect(await chart.locator('.chart-sr tbody tr').count()).toBe(3);
    expect(await yTicks(chart)).not.toContain('100');
    for (const type of ['Line', 'Bar', 'Pie']) {
      await chart.evaluate(type => { window['Nano' + type + 'Chart']('c', { data: type === 'Pie' ? [1, 2] : [[1, 2]], labels: [] }); }, type);
      await expect(chart.locator('#c')).toBeEmpty();
    }
  });
});

test.describe('numbers', () => {
  test('small values get enough decimals', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoLineChart('c', { data: [[0.001, 0.0025, 0.005]], labels: ['a', 'b', 'c'], locale: 'en-US' }); });
    expect(await yTicks(chart)).toEqual(['0.001', '0.002', '0.003', '0.004', '0.005']);
    expect(await cells(chart)).toEqual(['0.001', '0.0025', '0.005']);
    await chart.evaluate(() => { window.NanoPieChart('c', { data: [0.001, 0.003], labels: ['a', 'b'], locale: 'en-US' }); });
    expect(await cells(chart)).toEqual(['0.001', '25%', '0.003', '75%']);
  });

  test('formatValue gets clean numbers', async ({ chart }) => {
    for (const values of [[-0.35, 0.12], [0.1, 0.7], [-0.03, 0.02], [1.1, 3.3]]) {
      await chart.evaluate(v => {
        window.NanoLineChart('c', { data: [v], labels: ['a', 'b'], formatValue: (n: number) => (Object.is(n, -0) ? 'minus zero' : String(n)) });
      }, values);
      for (const tick of await yTicks(chart)) expect(tick).toMatch(/^-?\d+(\.\d{1,3})?$/);
    }
  });

  test('integer axes use steps of 1, 2 or 5', async ({ chart }) => {
    for (const max of [3, 7, 11, 12, 23, 24, 110, 1200]) {
      const step = await chart.evaluate(max => {
        const t: number[] = [];
        window.NanoBarChart('c', { data: [[max]], labels: ['a'], table: false, formatValue: (n: number) => { t.push(n); return String(n); } });
        return t[1] - t[0];
      }, max);
      expect(String(step), `max ${max}`).toMatch(/^(1|2|25|5)0*$/);
    }
  });
});

test.describe('pie', () => {
  test('negative and missing values have no slice', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoPieChart('c', { data: [10, -5, 10, null, NaN], labels: [...'abcde'], locale: 'en-US' }); });
    await expect(chart.locator('.chart-slice')).toHaveCount(2);
    expect(await cells(chart)).toEqual(['10', '50%', '-5', '0%', '10', '50%', '–', '–', '–', '–']);
  });

  test('a label that is not drawn does not shrink the pie', async ({ chart }) => {
    const radius = (label: string) => chart.evaluate(label => {
      window.NanoPieChart('c', { data: [98, 2], labels: ['A', label], height: 300 });
      return document.querySelector('.chart-slice')!.getBoundingClientRect().width;
    }, label);
    expect(await radius('A very long label that is never drawn on the chart')).toBe(await radius('B'));
  });

  test('tooltip follows the pointer and changes with the slice', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoPieChart('c', { data: [50, 50], labels: ['right', 'left'], height: 300, locale: 'en-US' }); });
    await chart.mouse.move(330, 120);
    expect(await tooltip(chart)).toEqual(['right', '50 (50%)']);
    const at = () => chart.locator('.chart-tooltip').getAttribute('transform');
    const before = await at();
    await chart.mouse.move(340, 150);
    expect(await tooltip(chart)).toEqual(['right', '50 (50%)']);
    expect(await at()).not.toBe(before);
    await chart.mouse.move(270, 150);
    expect(await tooltip(chart)).toEqual(['left', '50 (50%)']);
  });
});

test.describe('drawing', () => {
  test('stacked bars: the outermost visible segment is rounded on each side', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoBarChart('c', { data: [[5, 5, -5], [3, 3, 4], [2, 0, -2]], labels: ['a', 'b', 'c'], stacked: true, barRadius: 6, colors: ['#000001', '#000002', '#000003'] });
    });
    const fills = await chart.locator('.chart-bar-round').evaluateAll(els => els.map(e => e.getAttribute('fill')).sort());
    expect(fills).toEqual(['#000002', '#000002', '#000003', '#000003']);
  });

  test('bars beyond 32,767 px stay in place', async ({ chart }) => {
    const x = await chart.evaluate(() => {
      const n = 1000;
      window.NanoBarChart('c', { data: [Array(n).fill(5)], labels: Array(n).fill('a'), width: 40000 });
      const bars = document.querySelectorAll('.chart-bar');
      return Number(bars[n - 1].getAttribute('x'));
    });
    expect(x).toBeGreaterThan(39000);
  });

  test('lines keep one decimal', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoLineChart('c', { data: [Array.from({ length: 60 }, (_, i) => 50 + 3 * Math.sin(i / 9))], labels: Array(60).fill('a'), smooth: true });
    });
    const d = (await seriesPath(chart))!;
    expect(d).toMatch(/\d\.\d/);
    expect(d).not.toMatch(/\.\d{2}/);
  });

  test('default colours have 3:1 contrast on light and dark backgrounds', async ({ chart }) => {
    const low = await chart.evaluate(() => {
      window.NanoLineChart('c', { data: Array.from({ length: 8 }, (_, i) => [i, i]), labels: ['a', 'b'] });
      const lum = (rgb: string) => {
        const [r, g, b] = rgb.match(/\d+/g)!.slice(0, 3).map(v => Number(v) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const colours = [...document.querySelectorAll('.chart-series')].map(e => getComputedStyle(e).stroke);
      return colours.filter(c => contrast(lum(c), 1) < 3 || contrast(lum(c), lum('rgb(33, 37, 41)')) < 3);
    });
    expect(low).toEqual([]);
  });

  test('series colours can be themed with --chart-N', async ({ chart }) => {
    await chart.addStyleTag({ content: ':root { --chart-1: rgb(1, 2, 3) }' });
    await chart.evaluate(() => { window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'] }); });
    expect(await chart.locator('.chart-series').evaluate(e => getComputedStyle(e).stroke)).toBe('rgb(1, 2, 3)');
  });
});

test.describe('performance', () => {
  for (const type of ['Line', 'Bar']) {
    test(`${type}: moving within one point changes nothing in the DOM`, async ({ chart }) => {
      await chart.evaluate(type => {
        window['Nano' + type + 'Chart']('c', { data: [[1, 2, 3]], labels: ['a', 'b', 'c'] });
      }, type);
      await chart.mouse.move(300, 150);
      expect((await tooltip(chart))[0]).toBe('b');
      await chart.evaluate(() => {
        window.changes = 0;
        new MutationObserver(l => { window.changes += l.length; }).observe(document.getElementById('c')!, { subtree: true, childList: true, attributes: true });
      });
      for (let i = 1; i < 6; i++) { await chart.mouse.move(300 + i, 150 + i); await settle(chart); }
      expect(await chart.evaluate(() => window.changes)).toBe(0);
      expect((await tooltip(chart))[0]).toBe('b');
    });
  }

  test('a resize keeps the hidden table', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'] });
      window.table = document.querySelector('.chart-sr');
    });
    await settle(chart);
    await setWidth(chart, 'p', 400);
    expect(await svgWidth(chart)).toBe(400);
    expect(await chart.evaluate(() => window.table === document.querySelector('.chart-sr') && document.querySelectorAll('#c > *').length === 2)).toBe(true);
    await chart.mouse.move(200, 150);
    expect((await tooltip(chart)).length).toBe(2); // hover works on the new SVG
  });

  test('the hidden table is left out above 50 rows, unless forced', async ({ chart }) => {
    const tables = await chart.evaluate(() => [[50, undefined], [51, undefined], [51, true], [5, false]].map(([n, table]) => {
      window.NanoLineChart('c', { data: [Array(n).fill(1)], labels: Array(n).fill('a'), seriesLabels: ['Visits'], table });
      return document.querySelector('.chart-sr') ? 'table' : document.querySelector('#c svg')!.getAttribute('aria-label');
    }));
    expect(tables).toEqual(['table', 'Visits: 1 (51)', 'table', 'Visits: 1 (5)']);
  });

  test('a chart far off-screen is redrawn only when scrolled near', async ({ chart }) => {
    await chart.evaluate(() => {
      document.getElementById('p')!.style.marginTop = '3000px';
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'] });
    });
    await settle(chart);
    await setWidth(chart, 'p', 400);
    expect(await svgWidth(chart)).toBe(600);
    await chart.evaluate(() => { document.getElementById('c')!.scrollIntoView(); });
    await settle(chart);
    expect(await svgWidth(chart)).toBe(400);
  });
});

test.describe('callbacks', () => {
  /** Draws a chart whose formatValue runs `window.during` once it is set, then resizes it. */
  const resizeWith = async (page: Page, during: string) => {
    await page.evaluate(() => {
      window.h = window.NanoLineChart('c', {
        data: [[1, 2, 3]], labels: ['a', 'b', 'c'],
        formatValue: (v: number) => { const f = window.during; window.during = null; if (f) f(); return String(v); },
      });
    });
    await settle(page);
    await page.evaluate(code => { window.during = new Function(code); }, during);
    await page.evaluate(() => { document.getElementById('p')!.style.width = '500px'; });
    await settle(page);
  };

  test('destroy() during a redraw removes the chart for good', async ({ chart }) => {
    await resizeWith(chart, 'window.h.destroy()');
    await setWidth(chart, 'p', 400);
    await expect(chart.locator('#c')).toBeEmpty();
  });

  test('another chart drawn during a redraw replaces this one', async ({ chart }) => {
    await resizeWith(chart, 'NanoPieChart("c", { data: [1, 2], labels: ["a", "b"], width: 300 })');
    await setWidth(chart, 'p', 400);
    await expect(chart.locator('.chart-slice')).toHaveCount(2);
    await expect(chart.locator('.chart-series')).toHaveCount(0);
    await chart.evaluate(() => { window.h.destroy(); });
    await expect(chart.locator('.chart-slice')).toHaveCount(2);
  });

  test('another chart drawn during the first render replaces this one', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoBarChart('c', { data: [[1, 2]], labels: ['a', 'b'] });
      let done = false;
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'], formatValue: (v: number) => {
        if (!done) { done = true; window.NanoPieChart('c', { data: [1, 2], labels: ['a', 'b'], width: 300 }); }
        return String(v);
      } });
    });
    await settle(chart);
    await setWidth(chart, 'p', 400);
    await expect(chart.locator('.chart-slice')).toHaveCount(2);
    await expect(chart.locator('#c svg')).toHaveCount(1);
  });

  test('an exception during a new render keeps the previous chart working', async ({ chart }) => {
    const threw = await chart.evaluate(() => {
      window.NanoLineChart('c', { data: [[1, 2, 3]], labels: ['OLD', 'b', 'c'] });
      try { window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'], formatValue: () => { throw new Error('x'); } }); } catch { return true; }
    });
    expect(threw).toBe(true);
    await settle(chart);
    await setWidth(chart, 'p', 500);
    expect(await svgWidth(chart)).toBe(500);
    await chart.mouse.move(250, 150);
    expect(await tooltip(chart)).toEqual(['b', '2']);
  });

  test('a late observer callback does not revive a destroyed chart', async ({ chart }) => {
    const html = await chart.evaluate(async () => {
      const callbacks: any[] = [];
      const Native = window.IntersectionObserver;
      window.IntersectionObserver = class { constructor(cb: any) { callbacks.push(cb); } observe() {} disconnect() {} } as any;
      const h = window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'] });
      const wait = () => new Promise(r => setTimeout(r, 80));
      callbacks[0]([{ isIntersecting: false }]);
      await wait();
      document.getElementById('p')!.style.width = '400px';
      await wait();
      h.destroy();
      callbacks[0]([{ isIntersecting: true }]);
      window.IntersectionObserver = Native;
      return document.getElementById('c')!.innerHTML;
    });
    expect(html).toBe('');
  });
});

test('an exception during a redraw keeps the old chart and its hover', async ({ page }) => {
  await page.setContent('<!DOCTYPE html><body style="margin:0"><div id="p" style="width:600px"><div id="c"></div></div></body>');
  await page.addStyleTag({ path: CSS });
  await page.addScriptTag({ path: JS });
  await page.evaluate(() => {
    window.NanoLineChart('c', { data: [[1, 2, 3]], labels: ['a', 'b', 'c'], formatValue: (v: number) => { if (window.boom) throw new Error('x'); return String(v); } });
  });
  await settle(page);
  await page.evaluate(() => { window.boom = true; });
  await setWidth(page, 'p', 500);
  await page.evaluate(() => { window.boom = false; });
  expect(await svgWidth(page)).toBe(600);
  await page.mouse.move(250, 120);
  expect(await tooltip(page)).toEqual(['b', '2']);
  await setWidth(page, 'p', 480); // the next width works again
  expect(await svgWidth(page)).toBe(480);
});

test.describe('padding of the container', () => {
  for (const type of ['Line', 'Bar', 'Pie']) for (const sizing of ['content-box', 'border-box']) {
    test(`${type}: the chart fits the content width (${sizing})`, async ({ chart }) => {
      const width = () => chart.evaluate(() => {
        const c = document.getElementById('c')!, s = getComputedStyle(c);
        const svg = c.querySelector('svg')!;
        return { attr: Number(svg.getAttribute('width')), shown: Math.round(svg.getBoundingClientRect().width), content: c.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) };
      });
      await chart.evaluate(({ type, sizing }) => {
        document.getElementById('c')!.style.cssText = `padding:0 40px 0 20px;border:3px solid;box-sizing:${sizing}`;
        window['Nano' + type + 'Chart']('c', { data: type === 'Pie' ? [1, 2] : [[1, 2]], labels: ['a', 'b'] });
      }, { type, sizing });
      expect(await width()).toEqual({ attr: 534, shown: 534, content: 534 });
      await settle(chart);
      await setWidth(chart, 'p', 400);
      expect(await width()).toEqual({ attr: 334, shown: 334, content: 334 });
      await chart.evaluate(() => { document.getElementById('c')!.style.paddingRight = '20px'; });
      await settle(chart);
      expect((await width()).attr).toBe(354);
    });
  }

  test('fractional widths and hidden padded containers', async ({ chart }) => {
    const r = await chart.evaluate(async () => {
      const wait = () => new Promise(r => setTimeout(r, 80));
      let draws = 0;
      const p = document.getElementById('p')!;
      p.style.width = '500.6px';
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'], formatTooltip: () => [], formatValue: (v: number) => { if (v === 1) draws++; return String(v); } });
      const first = draws;
      await wait();
      const redrawn = draws !== first;
      p.style.cssText = 'display:none;width:300px';
      document.getElementById('c')!.style.padding = '0 30px';
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'] });
      const hidden = document.querySelector('#c svg')!.getAttribute('width');
      p.style.display = 'block';
      await wait();
      return { redrawn, hidden, shown: document.querySelector('#c svg')!.getAttribute('width') };
    });
    expect(r).toEqual({ redrawn: false, hidden: '600', shown: '240' });
  });
});

test.describe('extreme numbers', () => {
  for (const values of [[-1e308, 1e308], [1e301, 1e301], [Number.MAX_VALUE, Number.MAX_VALUE], [1e-323, 2e-323], [0, 1e-102], [5e-324, 5e-324]]) {
    for (const type of ['Line', 'Bar']) test(`${type}: ${values}`, async ({ chart }) => {
      const html = await chart.evaluate(({ values, type }) => {
        window['Nano' + type + 'Chart']('c', { data: [values, values], labels: ['a', 'b'], stacked: true });
        return document.querySelector('#c svg')!.innerHTML;
      }, { values, type });
      expect(html).not.toMatch(/NaN|Infinity|undefined/);
      expect((await yTicks(chart)).length).toBeGreaterThan(1);
    });
  }

  test('neighbouring large integers stay apart', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoLineChart('c', { data: [[1e14, 1e14 + 1]], labels: ['a', 'b'] }); });
    const [y1, y2] = [...(await seriesPath(chart))!.matchAll(/,([\d.]+)/g)].map(m => Number(m[1]));
    expect(y1 - y2).toBeGreaterThan(200);
  });

  test('pie keeps the proportions of huge values', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoPieChart('c', { data: [1e308, 1e308], labels: ['a', 'b'], locale: 'en-US' }); });
    await expect(chart.locator('.chart-slice')).toHaveCount(2);
    expect(await cells(chart)).toEqual(['1E308', '50%', '1E308', '50%']);
  });

  test('small values next to large ones do not read as 0', async ({ chart }) => {
    const read = (type: string, data: unknown) => chart.evaluate(({ type, data }) => {
      window['Nano' + type + 'Chart']('c', { data, labels: ['a', 'b'], locale: 'en-US' });
      return document.querySelector('.chart-sr td')!.textContent;
    }, { type, data });
    expect(await read('Line', [[0.001, 0.001]])).toBe('0.001');
    expect(await read('Bar', [[0.00123, 1]])).toBe('0.00123');
    expect(await read('Pie', [0.001, 0.1])).toBe('0.001');
    expect(await read('Bar', [[1e-9, 1]])).toBe('1E-9');
    expect(await read('Bar', [[0, 1]])).toBe('0');
  });
});

test.describe('more details', () => {
  test('strokeWidth is applied', async ({ chart }) => {
    const width = (strokeWidth?: number) => chart.evaluate(strokeWidth => {
      window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'], strokeWidth });
      return getComputedStyle(document.querySelector('.chart-series')!).strokeWidth;
    }, strokeWidth);
    expect(await width(10)).toBe('10px');
    expect(await width()).toBe('2.5px');
  });

  test('labels beyond the data do not affect the layout', async ({ chart }) => {
    const svg = (type: string, extra: string[], horizontal: boolean) => chart.evaluate(({ type, extra, horizontal }) => {
      window['Nano' + type + 'Chart']('c', { data: [[1, 2, 3, 4]], labels: ['a', 'b', 'c', 'd', ...extra], horizontal });
      return document.querySelector('#c svg')!.outerHTML;
    }, { type, extra, horizontal });
    for (const [type, horizontal] of [['Line', false], ['Bar', false], ['Bar', true]] as const)
      expect(await svg(type, ['W'.repeat(200)], horizontal)).toBe(await svg(type, [], horizontal));
  });

  test('data changed in place: a resize updates the chart and the table', async ({ chart }) => {
    await chart.evaluate(() => {
      window.cfg = { data: [[1, 2]], labels: ['a', 'b'] };
      window.NanoLineChart('c', window.cfg);
    });
    await settle(chart);
    await chart.evaluate(() => { window.cfg.data[0][1] = 90; });
    await setWidth(chart, 'p', 400);
    expect(await cells(chart)).toEqual(['1', '90']);
    expect(await yTicks(chart)).toContain('100');
  });

  test('a resize leaves other nodes in the container alone', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoLineChart('c', { data: [[1, 2]], labels: ['a', 'b'] }); });
    await settle(chart);
    await chart.evaluate(() => { document.getElementById('c')!.insertAdjacentHTML('afterbegin', '<i id="note">x</i>'); });
    await setWidth(chart, 'p', 400);
    await expect(chart.locator('#note')).toHaveCount(1);
    await expect(chart.locator('#c svg')).toHaveCount(1);
    expect(await svgWidth(chart)).toBe(400);
  });

  test('tooltip lines: empty hides, a line break is not two lines', async ({ chart }) => {
    await chart.evaluate(() => {
      const lines = [['A', 'B'], ['A\nB'], []];
      window.NanoLineChart('c', { data: [[1, 1, 1]], labels: ['a', 'b', 'c'], formatTooltip: (_l: string, _v: number, _s: number) => lines[window.i] });
    });
    const at = async (i: number, x: number) => { await chart.evaluate(i => { window.i = i; }, i); await chart.mouse.move(x, 150); return (await tooltip(chart)).length; };
    // The points themselves: where the plot starts depends on the width of the font
    const [left, middle, right] = [...(await seriesPath(chart))!.matchAll(/[ML]([\d.]+)/g)].map(m => Number(m[1]));
    expect([await at(0, left), await at(1, middle), await at(2, right)]).toEqual([2, 1, 0]);
  });

  test('a pie with hundreds of slices draws them all', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoPieChart('c', { data: Array(700).fill(1), labels: Array.from({ length: 700 }, (_, i) => 's' + i) }); });
    await expect(chart.locator('.chart-slice')).toHaveCount(700);
    expect(await chart.locator('#c svg').getAttribute('aria-label')).toContain('(700)');
  });

  test('without a table the accessible name has the range and count of each series', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoLineChart('c', { data: [[3, null, 9], [1, 1, 1]], labels: ['a', 'b', 'c'], seriesLabels: ['X', 'Y'], table: false, locale: 'en-US' }); });
    expect(await chart.locator('#c svg').getAttribute('aria-label')).toBe('X: 3 – 9 (2), Y: 1 (3)');
  });
});

test.describe('edge cases', () => {
  test('an empty colour list uses the default colours', async ({ chart }) => {
    for (const type of ['Line', 'Bar', 'Pie']) {
      const html = await chart.evaluate(type => {
        window['Nano' + type + 'Chart']('c', { data: type === 'Pie' ? [1, 2] : [[1, 2]], labels: ['a', 'b'], colors: [] });
        return document.querySelector('#c svg')!.innerHTML;
      }, type);
      expect(html).toContain('--chart-1');
      expect(html).not.toContain('undefined');
    }
  });

  test('a chart narrower than its labels is not mirrored', async ({ chart }) => {
    const xs = await chart.evaluate(() => {
      window.NanoLineChart('c', { data: [[1, 2, 3]], labels: ['a very long label', 'b', 'another very long label'], width: 60, height: 20 });
      return [...document.querySelector('.chart-series')!.getAttribute('d')!.matchAll(/[ML]([-\d.]+)/g)].map(m => Number(m[1]));
    });
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });

  test('a nearly complete pie slice is drawn', async ({ chart }) => {
    for (const donut of [false, true]) for (const small of [1e-3, 1e-5, 1e-7]) {
      const box = await chart.evaluate(({ donut, small }) => {
        window.NanoPieChart('c', { data: [small, 1], labels: ['a', 'b'], width: 120, height: 120, donut, donutWidth: 10, showLabels: false });
        const r = document.querySelectorAll('.chart-slice')[1].getBoundingClientRect();
        return [Math.round(r.width), Math.round(r.height)];
      }, { donut, small });
      expect(box).toEqual([100, 100]);
    }
  });

  test('crossing the 50-row limit while resizing switches table and accessible name', async ({ chart }) => {
    const state = () => chart.evaluate(() => [!!document.querySelector('.chart-sr'), document.querySelector('#c svg')!.getAttribute('role')]);
    await chart.evaluate(() => {
      window.cfg = { data: [Array(50).fill(1)], labels: Array(60).fill('a') };
      window.NanoLineChart('c', window.cfg);
    });
    expect(await state()).toEqual([true, null]);
    await settle(chart);
    await chart.evaluate(() => { window.cfg.data[0].push(1); });
    await setWidth(chart, 'p', 500);
    expect(await state()).toEqual([false, 'img']);
    await chart.evaluate(() => { window.cfg.data[0].pop(); });
    await setWidth(chart, 'p', 400);
    expect(await state()).toEqual([true, null]);
  });
});

test('a formatTooltip that throws once works on the next move', async ({ page }) => {
  await page.setContent('<!DOCTYPE html><body style="margin:0"><div id="c" style="width:600px"></div></body>');
  await page.addScriptTag({ path: JS });
  for (const type of ['Line', 'Bar', 'Pie']) {
    await page.evaluate(type => {
      let thrown = false;
      window['Nano' + type + 'Chart']('c', { data: type === 'Pie' ? [1] : [[1, 2, 3]], labels: type === 'Pie' ? ['a'] : ['a', 'b', 'c'], height: 300,
        formatTooltip: () => { if (!thrown) { thrown = true; throw new Error('once'); } return ['ok']; } });
    }, type);
    await page.mouse.move(300, 150);
    await settle(page);
    await page.mouse.move(301, 151);
    expect(await tooltip(page), type).toEqual(['ok']);
    await page.mouse.move(0, 700);
  }
});

test.describe('dense lines', () => {
  type Column = { min: number; max: number };
  /** Draws 10,000 points and returns the drawn y range per half pixel, next to the range of the data itself. */
  const compare = (page: Page, extra: object = {}) => page.evaluate(extra => {
    const n = 10000;
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const values = Array.from({ length: n }, (_, i) => 50 + 30 * Math.sin(i / 700) + rnd() * 8) as (number | null)[];
    values[1234] = 99.5; // one-point spikes
    values[7777] = 0.5;
    for (let i = 4000; i < 4500; i++) values[i] = null;
    window.NanoLineChart('c', { data: [values, values.map(v => v === null ? null : 100 - v)], labels: values.map((_, i) => 'd' + i), table: false, ...extra });
    const path = document.querySelector('.chart-series')!.getAttribute('d')!;
    const drawn: Record<string, Column> = {};
    let x = 0;
    for (const [, c, a, b] of path.matchAll(/([MLV])([\d.]+)(?:,([\d.]+))?/g)) {
      if (c !== 'V') x = Math.round(Number(a) * 2) / 2;
      const y = Number(c === 'V' ? a : b), col = drawn[x] || (drawn[x] = { min: y, max: y });
      col.min = Math.min(col.min, y); col.max = Math.max(col.max, y);
    }
    return { path, drawn, length: path.length };
  }, extra);

  test('keep the highest and lowest value of every column, spikes and gaps', async ({ chart }) => {
    const dense = await compare(chart);
    // An area is always drawn from the full data; its last two points only close the shape
    await compare(chart, { areaFill: true });
    const full = { path: (await chart.locator('.chart-area').first().getAttribute('d'))!, length: 0 };
    full.length = full.path.length;
    const reference: Record<string, Column> = {};
    for (const [, x, y] of full.path.replace(/L[^L]+L[^L]+Z/g, '').matchAll(/[ML]([\d.]+),([\d.]+)/g)) {
      const key = String(Math.round(Number(x) * 2) / 2), v = Number(y), col = reference[key] || (reference[key] = { min: v, max: v });
      col.min = Math.min(col.min, v); col.max = Math.max(col.max, v);
    }
    expect(Object.keys(reference).length).toBeGreaterThan(900);
    expect(dense.drawn).toEqual(reference);
    expect(dense.path.match(/M/g)).toHaveLength(2);
    expect(dense.length).toBeLessThan(full.length / 3);
  });

  test('look the same as all points drawn', async ({ chart, browserName }) => {
    test.skip(browserName !== 'chromium', 'one renderer is enough for a pixel comparison');
    await chart.evaluate(() => {
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const values = Array.from({ length: 10000 }, (_, i) => 90 - i / 130 + rnd() * 9);
      window.NanoLineChart('c', { data: [values], labels: values.map(String), table: false, areaFill: true });
      const svg = document.querySelector('#c svg')!;
      const [, left, right] = svg.querySelector('.chart-grid')!.getAttribute('d')!.match(/M([\d.]+),[\d.]+H([\d.]+)/)!.map(Number);
      const ticks = [...svg.querySelectorAll('text[text-anchor=end]')].map(t => [Number(t.textContent), Number(t.getAttribute('y'))]);
      const [v0, y0] = ticks[0], [v1, y1] = ticks[ticks.length - 1];
      window.full = 'M' + values.map((v, i) => (left + i * (right - left) / 9999).toFixed(1) + ',' + (y0 + (v - v0) / (v1 - v0) * (y1 - y0)).toFixed(1)).join('L');
    });
    const thin = await chart.locator('#c').screenshot();
    await chart.evaluate(() => { document.querySelector('.chart-series')!.setAttribute('d', window.full); });
    const full = await chart.locator('#c').screenshot();
    const changed = await chart.evaluate(async images => {
      const [a, b] = await Promise.all(images.map(async src => {
        const image = new Image(); image.src = 'data:image/png;base64,' + src; await image.decode();
        const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      }));
      let n = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) n++;
      return n / (a.length / 4);
    }, [thin.toString('base64'), full.toString('base64')]);
    expect(changed).toBeLessThan(0.005);
  });

  test('hover still reports the original points', async ({ chart }) => {
    await chart.evaluate(() => {
      const values = Array.from({ length: 10000 }, (_, i) => i);
      window.NanoLineChart('c', { data: [values], labels: values.map(v => 'p' + v), formatValue: String });
    });
    const [left, right] = await chart.evaluate(() => document.querySelector('.chart-grid')!.getAttribute('d')!.match(/M([\d.]+),[\d.]+H([\d.]+)/)!.slice(1).map(Number));
    for (const x of [100, 300, 500]) {
      await chart.mouse.move(x, 170);
      const expected = String(Math.round((x - left) / (right - left) * 9999));
      expect(await tooltip(chart)).toEqual(['p' + expected, expected]);
    }
  });
});

test.describe('Trusted Types', () => {
  /** A page that enforces Trusted Types. Scripts come from files, as inline script text is a protected sink too. */
  const open = async (page: Page, allow: string, scripts = '<script src="/lib.js"></script>') => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('http://trusted.localhost/**', route => route.request().url().endsWith('keep.js')
      ? route.fulfill({ body: 'window.first = window.NanoLineChart;', contentType: 'text/javascript' })
      : route.request().url().endsWith('.js')
      ? route.fulfill({ path: JS, contentType: 'text/javascript' })
      : route.fulfill({
        contentType: 'text/html',
        headers: { 'content-security-policy': `require-trusted-types-for 'script'; trusted-types ${allow}` },
        body: '<!DOCTYPE html><body style="margin:0"><div id="p" style="width:600px"><div id="c"></div></div>' + scripts,
      }));
    await page.goto('http://trusted.localhost/');
    return errors;
  };
  const drawAll = (page: Page) => page.evaluate(() => ['Line', 'Bar', 'Pie'].map(type => {
    try {
      window.h = window['Nano' + type + 'Chart']('c', { data: type === 'Pie' ? [1, 2] : [[1, 2]], labels: ['a', 'b'] });
      return document.querySelectorAll('#c svg').length;
    } catch (e) { return (e as Error).name; }
  }));

  test('charts draw, resize and are removed when the policy is allowed', async ({ page }) => {
    const errors = await open(page, 'nanocharts');
    expect(await drawAll(page)).toEqual([1, 1, 1]);
    await settle(page);
    await setWidth(page, 'p', 400);
    expect(await svgWidth(page)).toBe(400);
    await page.evaluate(() => { window.h.destroy(); window.NanoLineChart('c', { data: [], labels: [] }); });
    await expect(page.locator('#c')).toBeEmpty();
    expect(errors).toEqual([]);
  });

  for (const [allow, second] of [["nanocharts 'allow-duplicates'", 1], ['nanocharts', 'TypeError']] as const) {
    test(`two copies of the library with trusted-types ${allow}`, async ({ page }) => {
      await open(page, allow, '<script src="/lib.js"></script><script src="/keep.js"></script><script src="/lib.js"></script>');
      const drawn = await page.evaluate(() => {
        if (window.first === window.NanoLineChart) return 'only one copy';
        return [window.first, window.NanoLineChart].map(draw => {
          try { draw('c', { data: [[1, 2]], labels: ['a', 'b'] }); return document.querySelectorAll('#c svg').length; } catch (e) { return (e as Error).name; }
        });
      });
      expect(drawn).toEqual([1, second]);
    });
  }

  test('a refused policy throws and leaves the page alone', async ({ page }) => {
    await open(page, 'other');
    expect(await drawAll(page)).toEqual(['TypeError', 'TypeError', 'TypeError']);
    await expect(page.locator('#c')).toBeEmpty();
  });
});

test('category labels never overlap, however many there are', async ({ chart }) => {
  for (const type of ['Line', 'Bar']) for (const n of [5, 40, 300, 5000]) {
    const { gaps, count } = await chart.evaluate(({ type, n }) => {
      let measured = 0;
      const labels = Array.from({ length: n }, (_, i) => (i % 7 ? 'd' : 'A longer label ') + i);
      const native = CanvasRenderingContext2D.prototype.measureText;
      CanvasRenderingContext2D.prototype.measureText = function (t) { measured++; return native.call(this, t); };
      window['Nano' + type + 'Chart']('c', { data: [labels.map((_, i) => i)], labels, table: false });
      CanvasRenderingContext2D.prototype.measureText = native;
      const boxes = [...document.querySelectorAll('#c text[dy="0.71em"]')].map(t => t.getBoundingClientRect());
      return { gaps: boxes.slice(1).map((b, i) => b.left - boxes[i].right), count: measured };
    }, { type, n });
    expect(gaps.length, `${type} ${n}`).toBeGreaterThan(1);
    expect(Math.min(...gaps), `${type} ${n}`).toBeGreaterThan(0);
    if (n === 5000) expect(count).toBeLessThan(200);
  }
});

test.describe('found in the last review', () => {
  test('a slice of exactly 5% keeps its label', async ({ chart }) => {
    for (const data of [[35, 30, 20, 10, 5], [0.35, 0.3, 0.2, 0.1, 0.05], [1, 19]]) {
      await chart.evaluate(data => { window.NanoPieChart('c', { data, labels: data.map((_, i) => 's' + i), table: false }); }, data);
      await expect(chart.locator('#c text')).toHaveCount(data.length);
    }
  });

  test('a large slice does not cover a small one', async ({ chart }) => {
    for (const donut of [false, true]) {
      await chart.evaluate(donut => { window.NanoPieChart('c', { data: [1, 999], labels: ['a', 'b'], width: 600, showLabels: false, donut }); }, donut);
      const inside = await chart.evaluate(() => [...document.querySelectorAll<SVGPathElement>('.chart-slice')].map(p => {
        const at = (x: number, y: number) => { const q = p.ownerSVGElement!.createSVGPoint(); q.x = x; q.y = y; return p.isPointInFill(q); };
        return [at(300.8, 12), at(300, 588), at(12, 300), at(588, 300)];
      }));
      expect(inside).toEqual([[true, false, false, false], [false, true, true, true]]);
    }
  });

  test('a single slice is a full circle or ring', async ({ chart }) => {
    for (const donut of [false, true]) {
      const inside = await chart.evaluate(donut => {
        window.NanoPieChart('c', { data: [5], labels: ['a'], width: 200, showLabels: false, donut, donutWidth: 30 });
        const p = document.querySelector<SVGPathElement>('.chart-slice')!;
        return [[100, 12], [188, 100], [100, 188], [12, 100], [100, 100]].map(([x, y]) => { const q = p.ownerSVGElement!.createSVGPoint(); q.x = x; q.y = y; return p.isPointInFill(q); });
      }, donut);
      expect(inside).toEqual([true, true, true, true, !donut]);
    }
  });

  test('an area fill of dense data keeps its size', async ({ chart }) => {
    // 5 and 10 points per period, at widths where periods line up with pixels and where they don't
    for (const [period, high, count, smooth] of [[10, 4, 10001, false], [10, 6, 10001, true], [5, 1, 10001, false], [4, 1, 10001, true], [3, 1, 10001, false], [5, 1, 100001, false]] as const)
      for (const width of count > 10001 ? [168] : [508, 408, 407, 409, 308]) {
      const filled = await chart.evaluate(({ period, high, width, count, smooth }) => {
        const values = Array.from({ length: count }, (_, i) => (i % period < high ? 100 : 0));
        window.NanoLineChart('c', { data: [values], labels: values.map(String), width, height: 208, showTicks: false, areaFill: true, smooth, strokeWidth: 0, table: false });
        const d = document.querySelector('.chart-area')!.getAttribute('d')!;
        let x = 0;
        const p = [...d.matchAll(/([MLV])([\d.]+)(?:,([\d.]+))?/g)].map(([, c, a, b]) => (c === 'V' ? [x, Number(a)] : [x = Number(a), Number(b)]));
        const box = document.querySelector('.chart-grid')!.getBoundingClientRect();
        return Math.abs(p.reduce((sum, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return sum + x * v - u * y; }, 0) / 2) / (box.width * box.height);
      }, { period, high, width, count, smooth });
      expect(Math.abs(filled - high / period), `${high} of ${period} points high, width ${width}: ${filled}`).toBeLessThan(0.03);
    }
  });

  test('a smooth line stays inside the plot', async ({ chart }) => {
    for (const data of [[0, 100, 100, 0], [100, 0, 0, 100]]) {
      const [line, grid] = await chart.evaluate(data => {
        window.NanoLineChart('c', { data: [data], labels: ['a', 'b', 'c', 'd'], smooth: true });
        return ['.chart-series', '.chart-grid'].map(q => { const b = document.querySelector<SVGPathElement>(q)!.getBBox(); return [b.y, b.y + b.height]; });
      }, data);
      expect(line[0]).toBeGreaterThanOrEqual(grid[0] - 0.5);
      expect(line[1]).toBeLessThanOrEqual(grid[1] + 0.5);
    }
  });

  test('horizontal bars: the table names the axes the right way round', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoBarChart('c', { horizontal: true, data: [[85, 72]], labels: ['JS', 'Python'], xLabel: 'Popularity', yLabel: 'Language' }); });
    expect(await chart.locator('.chart-sr thead th').allTextContents()).toEqual(['Language', 'Popularity']);
  });

  test('without a table a pie is described by its largest slices', async ({ chart }) => {
    const name = (data: unknown[]) => chart.evaluate(data => {
      window.NanoPieChart('c', { data, labels: data.map((_, i) => 's' + i), table: false, locale: 'en-US' });
      return document.querySelector('#c svg')!.getAttribute('aria-label');
    }, data);
    expect(await name([...Array(10).fill(null), 1, 3])).toBe('s11 75%, s10 25%');
    expect(await name([0, 0])).toBe('–');
  });

  test('hover on narrow bars reports the bar under the pointer', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoBarChart('c', { data: [Array.from({ length: 90 }, (_, i) => i + 1)], labels: Array.from({ length: 90 }, (_, i) => 'p' + i), width: 300, showTicks: false, formatValue: String });
    });
    const bars = await chart.locator('.chart-bar').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.bottom]; }));
    const wrong: string[] = [];
    for (let i = 5; i < 90; i += 4) for (const x of [bars[i][0] + 0.25, bars[i][1] - 0.25]) {
      await chart.mouse.move(x, bars[i][2] - 1);
      const [label] = await tooltip(chart);
      if (label !== 'p' + i) wrong.push(`${x}: ${label} instead of p${i}`);
    }
    expect(wrong).toEqual([]);
  });

  test('a kept handle does not keep a removed chart in memory', async ({ chart, browserName }) => {
    test.skip(browserName !== 'chromium', 'needs a way to force garbage collection');
    await chart.evaluate(() => {
      window.handles = []; window.refs = [];
      for (let i = 0; i < 20; i++) {
        const el = document.createElement('div');
        document.body.appendChild(el);
        const h = window.NanoLineChart(el, { data: [[1, 2]], labels: ['a', 'b'] });
        window.handles.push(h); window.refs.push(new WeakRef(el));
        h.destroy(); el.remove();
      }
    });
    const cdp = await chart.context().newCDPSession(chart);
    for (let i = 0; i < 2; i++) { await settle(chart); await cdp.send('HeapProfiler.collectGarbage'); }
    expect(await chart.evaluate(() => window.refs.filter((r: any) => r.deref()).length)).toBeLessThanOrEqual(1);
  });

  test('labels with holes, numbers as labels, and no canvas', async ({ chart }) => {
    const errors = await chart.evaluate(() => {
      const out: string[] = [];
      const draw = (name: string, f: () => void) => { try { f(); if (/undefined|NaN/.test(document.getElementById('c')!.innerHTML)) out.push(name + ': bad text'); } catch (e) { out.push(name + ': ' + e); } };
      for (const type of ['Line', 'Bar', 'Pie']) {
        const data = type === 'Pie' ? [1, 2, 3] : [[1, 2, 3]];
        draw(type + ' holes', () => window['Nano' + type + 'Chart']('c', { data, labels: new Array(3) }));
        draw(type + ' numbers', () => window['Nano' + type + 'Chart']('c', { data, labels: [2025, 2026, 2027] }));
      }
      return out;
    });
    expect(errors).toEqual([]);
  });

  test('works where canvas is not available', async ({ page }) => {
    await page.setContent('<!DOCTYPE html><div id="c" style="width:600px"></div>');
    await page.evaluate(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    await page.addScriptTag({ path: JS });
    await page.evaluate(() => { for (const type of ['Line', 'Bar']) window['Nano' + type + 'Chart']('c', { data: [[10, 20]], labels: [2025, 2026] }); });
    await expect(page.locator('.chart-bar')).toHaveCount(2);
  });

  test('pie: the highlight matches the tooltip after a formatter threw', async ({ page }) => {
    await page.setContent('<!DOCTYPE html><body style="margin:0"><div id="c" style="width:300px"></div></body>');
    await page.addScriptTag({ path: JS });
    await page.evaluate(() => {
      window.NanoPieChart('c', { data: [1, 1], labels: ['right', 'left'], showLabels: false, formatTooltip: (l: string) => { if (l === 'left') throw new Error('x'); return [l]; } });
    });
    for (const x of [200, 100, 200]) { await page.mouse.move(x, 150); await settle(page); }
    expect(await tooltip(page)).toEqual(['right']);
    const same = await page.evaluate(() => document.querySelector('path.chart-indicator')!.getAttribute('d') === document.querySelector('.chart-slice')!.getAttribute('d'));
    expect(same).toBe(true);
  });

  test('value labels of horizontal bars and long tooltips stay inside the chart', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoBarChart('c', { horizontal: true, width: 240, data: [[-1000000, 1000000]], labels: ['A', 'B'], locale: 'en-US', formatTooltip: () => ['Estimated monthly operating costs by region, December 2026', '12,345 kWh'] });
    });
    await chart.mouse.move(120, 100);
    expect((await tooltip(chart))[0]).toMatch(/^Estimated.*…$/);
    const outside = await chart.evaluate(() => [...document.querySelectorAll('#c text, .chart-tooltip-bg')].filter(e => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > 241; }).map(e => e.textContent));
    expect(outside).toEqual([]);
  });
});

test.describe('labels and hover in tight spaces', () => {
  test('hover prefers the bar the pointer is inside of', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoBarChart('c', { width: 300, showTicks: false, barGap: 0, data: [[100, 25, 100]], labels: ['A', 'B', 'C'], formatValue: String }); });
    // The attribute, not the bounding box: WebKit reports crisp-edged bars a pixel wider
    const x = Number(await chart.locator('.chart-bar').nth(2).getAttribute('x'));
    await chart.mouse.move(x + 0.25, 50);
    expect(await tooltip(chart)).toEqual(['C', '100']);
  });

  test('a long series name is shortened, not the value', async ({ chart }) => {
    await chart.evaluate(() => {
      window.NanoBarChart('c', { width: 180, data: [[12345], [1]], labels: ['x'], seriesLabels: ['Estimated monthly operating costs', 'Actual costs'], formatValue: String });
    });
    const bar = (await chart.locator('.chart-bar').first().boundingBox())!;
    await chart.mouse.move(bar.x + 5, bar.y + 50);
    expect((await tooltip(chart))[1]).toMatch(/^Est.*…: 12345$/);
  });

  test('value labels of horizontal bars do not overlap', async ({ chart }) => {
    for (const [width, max] of [[240, 1e6], [300, 1e9], [600, 100]]) {
      const gaps = await chart.evaluate(([width, max]) => {
        window.NanoBarChart('c', { horizontal: true, width, data: [[-max, max]], labels: ['A', 'B'], locale: 'en-US' });
        const b = [...document.querySelectorAll('#c text[dy="0.71em"]')].map(t => t.getBoundingClientRect());
        return b.slice(1).map((r, i) => r.left - b[i].right);
      }, [width, max]);
      expect(gaps.length).toBeGreaterThan(0);
      expect(Math.min(...gaps)).toBeGreaterThan(0);
    }
  });

  test('pie labels do not overlap or leave the chart', async ({ chart }) => {
    const cases = [
      { data: [48, 5, 5, 42], labels: ['Online', 'Wholesale', 'Retail', 'Partners'] },
      { data: Array(18).fill(1), labels: Array.from({ length: 18 }, (_, i) => 'Category ' + i) },
      { data: [90, 5, 5], labels: ['Most', 'Small one', 'Small two'] },
    ];
    for (const c of cases) for (const [width, height] of [[280, 280], [500, 250]]) {
      const r = await chart.evaluate(({ c, width, height }) => {
        window.NanoPieChart('c', { ...c, width, height });
        const svg = document.querySelector('#c svg')!.getBoundingClientRect();
        const b = [...document.querySelectorAll('#c text')].map(t => t.getBoundingClientRect());
        let overlaps = 0;
        b.forEach((p, i) => b.slice(i + 1).forEach(q => { if (p.left < q.right && q.left < p.right && p.top + 3 < q.bottom && q.top + 3 < p.bottom) overlaps++; }));
        return { overlaps, outside: b.filter(p => p.top < svg.top - 2 || p.bottom > svg.bottom + 3).length, count: b.length, slice: document.querySelector('.chart-slice')!.parentElement!.querySelector('path')!.getAttribute('d')!.match(/A([\d.]+)/)![1] };
      }, { c, width, height });
      expect(r, JSON.stringify([c.labels[1], width, height])).toMatchObject({ overlaps: 0, outside: 0 });
      // With a wide font the labels may not fit beside the smaller pie: then it is large, without them
      expect(r.count > 1 || (width === 280 && Number(r.slice) > 100), JSON.stringify([c.labels[1], width, r])).toBe(true);
    }
  });
});

test.describe('tight spaces, continued', () => {
  test('grouped bars of a pixel each: hover reports the bar the pointer is inside of', async ({ chart }) => {
    const wrong = await chart.evaluate(async () => {
      window.NanoBarChart('c', { width: 180, showTicks: false, data: [Array(90).fill(25), Array(90).fill(100)], labels: Array.from({ length: 90 }, (_, i) => 'p' + i), formatValue: String });
      const out: string[] = [];
      const bars = [...document.querySelectorAll('.chart-bar')].slice(90);
      for (let i = 0; i < 90; i += 3) {
        const x = Number(bars[i].getAttribute('x')) + 0.5;
        // Fractional positions, which synthetic events keep in every browser that supports them
        document.getElementById('c')!.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: 50 }));
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const text = [...document.querySelectorAll('.chart-tooltip:not([display]) tspan')].map(t => t.textContent).join('/');
        if (!text.endsWith('Series 2: 100')) out.push(x + ' ' + text);
      }
      return out;
    });
    expect(wrong).toEqual([]);
  });

  test('a horizontal value axis keeps both end labels when they fit', async ({ chart }) => {
    await chart.evaluate(() => { window.NanoBarChart('c', { horizontal: true, width: 200, data: [[1e9, 5e8]], labels: ['North America', 'Europe'], locale: 'en-US' }); });
    const labels = await chart.locator('#c text[dy="0.71em"]').allTextContents();
    expect([labels[0], labels[labels.length - 1]]).toEqual(['0', '1,000,000,000']);
  });

  test('a tooltip that has no room for the name keeps the value', async ({ chart }) => {
    await chart.evaluate(() => {
      // Just wide enough for the number, whatever the font
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = '400 12px ' + getComputedStyle(document.getElementById('c')!).fontFamily;
      const width = Math.ceil(ctx.measureText('1,234,567,890.12').width) + 22;
      window.NanoBarChart('c', { width, showTicks: false, data: [[1234567890.12]], labels: ['Jan'], seriesLabels: ['Gross annual operating revenue'], locale: 'en-US' });
    });
    await chart.mouse.move(50, 200);
    expect((await tooltip(chart))[1]).toMatch(/1,234,567,890\.12$/);
  });
});

test('bars thinner than a pixel: hover reports the one drawn on top', async ({ chart }) => {
  const wrong = await chart.evaluate(async () => {
    const n = 240;
    // Mouse events have whole pixels; a chart at a half-pixel offset still sees positions like 3.5
    document.getElementById('p')!.style.marginLeft = '0.5px';
    window.NanoBarChart('c', { width: 320, showTicks: false, data: [Array(n).fill(25), Array(n).fill(100)], labels: Array.from({ length: n }, (_, i) => 'D' + (i + 1)), formatValue: String });
    const bars = [...document.querySelectorAll('.chart-bar')].map(b => ['x', 'y', 'width', 'height'].map(a => Number(b.getAttribute(a))));
    const out: string[] = [];
    let checked = 0;
    for (let x = 3.5; x < 316; x += 4) for (const y of [100, 300]) {
      let top = -1;
      bars.forEach(([bx, by, w, h], i) => { if (x >= bx && x < bx + w && y >= by && y < by + h) top = i; });
      if (top < 0) continue;
      checked++;
      document.getElementById('c')!.dispatchEvent(new MouseEvent('mousemove', { clientX: x + 0.5, clientY: y }));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const text = [...document.querySelectorAll('.chart-tooltip:not([display]) tspan')].map(t => t.textContent).join('/');
      const expected = `D${top % n + 1}/Series ${Math.floor(top / n) + 1}: ${top < n ? 25 : 100}`;
      if (text !== expected) out.push(`${x},${y}: ${text} instead of ${expected}`);
    }
    if (checked < 100) out.push(`only ${checked} positions checked`);
    return out;
  });
  expect(wrong).toEqual([]);
});

test('value labels of a very low chart do not overlap', async ({ chart }) => {
  for (const type of ['Line', 'Bar']) for (const height of [60, 90, 350]) {
    const ys = await chart.evaluate(({ type, height }) => {
      window['Nano' + type + 'Chart']('c', { width: 320, height, yLabel: 'Sales', data: [[1, 30, 49]], labels: ['a', 'b', 'c'] });
      return [...document.querySelectorAll('#c text[text-anchor=end]')].map(t => Number(t.getAttribute('y')));
    }, { type, height });
    const gaps = ys.slice(1).map((y, i) => ys[i] - y);
    if (height > 60) expect(gaps.length, `${type} ${height}`).toBeGreaterThan(0);
    for (const gap of gaps) expect(gap, `${type} ${height}`).toBeGreaterThanOrEqual(12);
  }
});

test.describe('reference lines', () => {
  /** Draws a chart and returns its reference lines: where they are, as a value read off the axis, and their text. */
  const draw = (page: Page, type: string, config: object) => page.evaluate(([type, config]) => {
    window['Nano' + type + 'Chart']('c', { labels: ['a', 'b', 'c', 'd'], locale: 'en-US', ...(config as object) });
    const horizontal = (config as any).horizontal;
    const number = (t: Element) => Number(t.textContent!.replace(/,/g, ''));
    const at = horizontal ? 'x' : 'y';
    const ticks = [...document.querySelectorAll(horizontal ? '.chart-tick[text-anchor=middle]' : '.chart-tick[text-anchor=end]')]
      .map(t => ({ value: number(t), at: Number(t.getAttribute(at)) }));
    const first = ticks[0], last = ticks[ticks.length - 1];
    return {
      top: last.value,
      values: [...document.querySelectorAll('.chart-reference')].map(p => {
        const [x, y] = p.getAttribute('d')!.slice(1).split(/[,HV]/).map(Number);
        return first.value + ((horizontal ? x : y) - first.at) / (last.at - first.at) * (last.value - first.value);
      }),
      texts: [...document.querySelectorAll('.chart-key + text')].map(t => t.textContent),
      colours: [...document.querySelectorAll('.chart-reference')].map(p => getComputedStyle(p).stroke),
      foot: [...document.querySelectorAll('.chart-sr tfoot tr')].map(r => r.textContent),
      name: document.querySelector('#c svg')!.getAttribute('aria-label'),
    };
  }, [type, config] as const);

  for (const type of ['Line', 'Bar'])
    test(`${type}: the average skips missing values`, async ({ chart }) => {
      const r = await draw(chart, type, { data: [[10, null, 20, 60]], referenceLine: { value: 'average' } });
      expect(r.values).toHaveLength(1);
      expect(r.values[0]).toBeCloseTo(30, 0);
      expect(r.texts).toEqual(['Average: 30']);
      expect(r.foot).toEqual(['Average30']);
    });

  test('average of another series, of stack totals, and of one series of a stack', async ({ chart }) => {
    const data = [[10, 20, 30, 40], [5, 5, 5, null]];
    expect((await draw(chart, 'Bar', { data, referenceLine: { value: 'average', series: 1 } })).texts).toEqual(['Average: 5']);
    const total = await draw(chart, 'Bar', { data, stacked: true, referenceLine: { value: 'average' } });
    expect(total.texts).toEqual(['Average: 28.75']);
    expect(total.values[0]).toBeCloseTo(28.75, 0);
    expect((await draw(chart, 'Bar', { data, stacked: true, referenceLine: { value: 'average', series: 0 } })).texts).toEqual(['Average: 25']);
  });

  test('horizontal bars: the line is vertical, at its value', async ({ chart }) => {
    const r = await draw(chart, 'Bar', { data: [[10, 20, 30, 40]], horizontal: true, referenceLine: { value: 25, label: 'Goal' } });
    expect(r.values[0]).toBeCloseTo(25, 0);
    expect(r.texts).toEqual(['Goal: 25']);
  });

  test('the axis grows to include a number outside the data, above and below', async ({ chart }) => {
    const r = await draw(chart, 'Line', { data: [[10, 20, 15, 12]], referenceLine: [{ value: 55, label: 'Limit' }, { value: -20 }] });
    expect(r.top).toBeGreaterThanOrEqual(55);
    expect(r.values[0]).toBeCloseTo(55, 0);
    expect(r.values[1]).toBeCloseTo(-20, 0);
    expect(r.texts).toEqual(['Limit: 55', '-20']);
    expect(r.foot).toEqual(['Limit55', 'Reference line-20']);
  });

  test('unusable values draw nothing, an empty label only the line', async ({ chart }) => {
    const data = [[1, 2, 3, 4], [null, null, null, null]];
    const bad = [{ value: NaN }, { value: Infinity }, { value: null }, {}, { value: 'x' }, { value: 'average', series: 1 }, { value: 'average', series: 9 }];
    expect((await draw(chart, 'Line', { data, referenceLine: bad })).values).toEqual([]);
    const silent = await draw(chart, 'Line', { data, referenceLine: { value: 2, label: '' } });
    expect(silent.values).toHaveLength(1);
    expect(silent.texts).toEqual([]);
  });

  test('a custom format gets a rounded average, tiny averages keep their digits', async ({ chart }) => {
    const third = await draw(chart, 'Line', { data: [[1, 1, 2]], labels: ['a', 'b', 'c'], formatValue: undefined, referenceLine: { value: 'average' } });
    expect(third.texts).toEqual(['Average: 1.33']);
    const text = await chart.evaluate(() => {
      window.NanoLineChart('c', { data: [[1, 1, 2]], labels: ['a', 'b', 'c'], formatValue: (v: number) => v + ' ms', referenceLine: { value: 'average' } });
      return document.querySelector('.chart-key + text')!.textContent;
    });
    expect(text).toBe('Average: 1.333 ms');
    expect((await draw(chart, 'Line', { data: [[-1, 1, 0.004, 0]], referenceLine: { value: 'average' } })).texts).toEqual(['Average: 0.001']);
  });

  test('huge values do not overflow', async ({ chart }) => {
    const r = await draw(chart, 'Line', { data: [[1.7e308, 1.7e308, 1.7e308, 1.5e308]], referenceLine: { value: 'average' } });
    expect(r.values).toHaveLength(1);
    expect(r.texts[0]).toBe('Average: 1.65E308');
  });

  test('colour: --chart-reference, or per line', async ({ chart }) => {
    await chart.addStyleTag({ content: ':root { --chart-reference: rgb(1, 2, 3) }' });
    const r = await draw(chart, 'Bar', { data: [[1, 2, 3, 4]], referenceLine: [{ value: 2 }, { value: 3, color: 'rgb(4, 5, 6)' }] });
    expect(r.colours).toEqual(['rgb(1, 2, 3)', 'rgb(4, 5, 6)']);
  });

  test('without a table the accessible name includes the lines', async ({ chart }) => {
    const r = await draw(chart, 'Line', { data: [[1, 2, 3, 4]], table: false, referenceLine: { value: 'average' } });
    expect(r.name).toBe('Value: 1 – 4 (4), Average: 2.5');
  });

  test('names and colours are escaped', async ({ chart }) => {
    const evil = '"><img class="evil" src=x onerror="window.pwned=1">';
    await draw(chart, 'Bar', { data: [[1, 2, 3, 4]], referenceLine: { value: 2, label: evil, color: evil } });
    expect(await chart.evaluate(() => ({ evils: document.querySelectorAll('.evil').length, pwned: window.pwned }))).toEqual({ evils: 0, pwned: undefined });
  });

  for (const width of [600, 260, 120])
    test(`names overlap nothing and stay inside a chart of ${width}px`, async ({ chart }) => {
      await setWidth(chart, 'p', width);
      for (const type of ['Line', 'Bar'])
        for (const horizontal of type === 'Bar' ? [false, true] : [false]) {
          await draw(chart, type, {
            data: [[10, 20, 30, 40]], horizontal, yLabel: 'Orders per day', xLabel: 'Day',
            referenceLine: [{ value: 'average' }, { value: 35, label: 'Target for this quarter' }, { value: 45, label: 'Limit' }],
          });
          const problems = await chart.evaluate(() => {
            // Firefox adds 3px at both sides of a text's box: use the text's own length
            const box = (e: Element) => {
              const r = e.getBoundingClientRect(), half = e instanceof SVGTextElement ? e.getComputedTextLength() / 2 : r.width / 2;
              return { left: (r.left + r.right) / 2 - half, right: (r.left + r.right) / 2 + half, top: r.top, bottom: r.bottom };
            };
            const out: string[] = [], svg = box(document.querySelector('#c svg')!);
            const names = [...document.querySelectorAll('.chart-key + text')], all = [...document.querySelectorAll('#c text')];
            for (const n of names) { // WebKit draws some fonts up to 3px wider than it measures them
              const a = box(n);
              if (a.left < svg.left - 1 || a.right > svg.right + 4 || a.top < svg.top - 3) out.push('outside: ' + n.textContent);
              for (const other of all) {
                const b = box(other);
                if (other !== n && a.left - 20 < b.right && b.left < a.right && a.top + 2 < b.bottom - 2 && b.top + 2 < a.bottom - 2) out.push(n.textContent + ' on ' + other.textContent);
              }
            }
            return names.length === 3 ? out : ['missing names'];
          });
          expect(problems, `${type} ${horizontal}`).toEqual([]);
        }
    });

  test('hover works as before, on top of the line', async ({ chart }) => {
    await draw(chart, 'Bar', { data: [[10, 20, 30, 40]], referenceLine: { value: 'average' } });
    const bar = (await chart.locator('.chart-bar').nth(3).boundingBox())!;
    await chart.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    expect(await tooltip(chart)).toEqual(['d', '40']);
    expect(await chart.evaluate(() => document.querySelector('#c svg')!.lastElementChild!.getAttribute('class'))).toBe('chart-tooltip');
  });
});

test('reference lines: median, minimum and maximum', async ({ chart }) => {
  const texts = (data: unknown[], extra = {}) => chart.evaluate(([data, extra]) => {
    window.NanoBarChart('c', { data, labels: ['a', 'b', 'c', 'd'], locale: 'en-US', referenceLine: ['median', 'min', 'max'].map(value => ({ value })), ...(extra as object) });
    return [...document.querySelectorAll('.chart-key + text')].map(t => t.textContent);
  }, [data, extra] as const);
  expect(await texts([[100, 9, null, 20]])).toEqual(['Median: 20', 'Minimum: 9', 'Maximum: 100']);
  expect(await texts([[4, 1, 10, 3]])).toEqual(['Median: 3.5', 'Minimum: 1', 'Maximum: 10']);
  expect(await texts([[4, 1, 10, 3], [1, 1, 1, 1]], { stacked: true })).toEqual(['Median: 4.5', 'Minimum: 2', 'Maximum: 11']);
  expect(await texts([[null, null, null, null]])).toEqual([]);
});

test.describe('zones', () => {
  const zone = (page: Page, config: object) => page.evaluate(config => {
    window.NanoLineChart('c', { data: [[10, 20, 30, 40]], labels: ['a', 'b', 'c', 'd'], locale: 'en-US', ...(config as object) });
    const box = (e: Element) => { const b = (e as SVGGraphicsElement).getBBox(); return [b.x, b.y, b.width, b.height].map(Math.round); };
    const ticks = Object.fromEntries([...document.querySelectorAll('.chart-tick[text-anchor=end]')].map(t => [t.textContent, Number(t.getAttribute('y'))]));
    return {
      ticks, boxes: [...document.querySelectorAll('.chart-zone')].map(box),
      texts: [...document.querySelectorAll('.chart-key + text')].map(t => t.textContent),
      foot: [...document.querySelectorAll('.chart-sr tfoot tr')].map(r => r.textContent),
      below: !!document.querySelector('.chart-zone ~ .chart-grid ~ .chart-series'),
    };
  }, config);

  test('covers its values, below the grid and the data', async ({ chart }) => {
    const r = await zone(chart, { referenceZone: { from: 20, to: 30, label: 'Normal' } });
    expect(r.boxes).toHaveLength(1);
    expect(r.boxes[0][1]).toBe(r.ticks['30']);
    expect(r.boxes[0][3]).toBe(r.ticks['20'] - r.ticks['30']);
    expect(r.texts).toEqual(['Normal: 20 – 30']);
    expect(r.foot).toEqual(['Normal20 – 30']);
    expect(r.below).toBe(true);
  });

  test('open ends reach the edge, swapped ends are put right, the axis grows', async ({ chart }) => {
    const r = await zone(chart, { referenceZone: [{ from: 30 }, { to: 20 }, { from: 80, to: 60 }, {}, { from: NaN, to: null }, { from: 'x' }] });
    const top = Math.min(...Object.values(r.ticks) as number[]), bottom = Math.max(...Object.values(r.ticks) as number[]);
    expect(r.ticks['80']).toBe(top);
    expect(r.boxes.map(b => [b[1], b[1] + b[3]])).toEqual([[top, expect.any(Number)], [expect.any(Number), bottom], [top, expect.any(Number)]]);
    expect(r.texts).toEqual(['≥ 30', '≤ 20', '60 – 80']);
  });

  test('horizontal bars: the zone runs along the value axis', async ({ chart }) => {
    const r = await chart.evaluate(() => {
      window.NanoBarChart('c', { data: [[10, 20]], labels: ['a', 'b'], horizontal: true, referenceZone: { from: 5, to: 10, label: '' } });
      const at = (v: string) => Number([...document.querySelectorAll('.chart-tick[text-anchor=middle]')].find(t => t.textContent === v)!.getAttribute('x'));
      const b = (document.querySelector('.chart-zone') as SVGGraphicsElement).getBBox();
      return { left: b.x - at('5'), right: b.x + b.width - at('10'), keys: document.querySelectorAll('.chart-key').length };
    });
    expect(r).toEqual({ left: 0, right: 0, keys: 0 });
  });
});

test.describe('legend', () => {
  test('is off unless asked for', async ({ chart }) => {
    await chart.evaluate(() => window.NanoLineChart('c', { data: [[1, 2], [3, 4]], labels: ['a', 'b'] }));
    expect(await chart.locator('.chart-key').count()).toBe(0);
  });

  test('names every series in its colour, for all chart types', async ({ chart }) => {
    const r = await chart.evaluate(() => {
      const colors = ['rgb(1, 1, 1)', 'rgb(2, 2, 2)'], seriesLabels = ['North', 'South'], labels = ['a', 'b'], legend = true;
      const read = () => [...document.querySelectorAll('.chart-key')].map(k => {
        const s = getComputedStyle(k);
        return k.nextElementSibling!.textContent + ' ' + (s.fill === 'none' ? s.stroke : s.fill);
      });
      const out: any = {};
      window.NanoLineChart('c', { data: [[1, 2], [3, 4]], labels, colors, seriesLabels, legend }); out.line = read();
      window.NanoBarChart('c', { data: [[1, 2], [3, 4]], labels, colors, seriesLabels, legend }); out.bar = read();
      window.NanoScatterChart('c', { data: [[[1, 2]], [[3, 4]]], colors, seriesLabels, legend }); out.scatter = read();
      window.NanoPieChart('c', { data: [1, 2, 0], labels: ['North', 'South', 'None'], colors, legend }); out.pie = read();
      return out;
    });
    const names = ['North rgb(1, 1, 1)', 'South rgb(2, 2, 2)'];
    expect(r).toEqual({ line: names, bar: names, scatter: names, pie: names });
  });

  for (const width of [600, 200])
    test(`wraps, and overlaps nothing in ${width}px`, async ({ chart }) => {
      await setWidth(chart, 'p', width);
      const problems = await chart.evaluate(() => {
        const names = ['Search engines', 'Direct', 'Newsletter', 'A partner with a really long name that never ends', 'Social media', 'Other'];
        const out: string[] = [];
        const check = (type: string) => {
          const svg = document.querySelector('#c svg')!.getBoundingClientRect();
          const boxes = [...document.querySelectorAll('#c text')].map(t => {
            const r = t.getBoundingClientRect(), half = (t as SVGTextElement).getComputedTextLength() / 2, middle = (r.left + r.right) / 2;
            return { t: t.textContent, key: t.previousElementSibling?.classList.contains('chart-key'), l: middle - half, r: middle + half, y: r.top + 2, b: r.bottom - 2 };
          });
          const keys = boxes.filter(b => b.key);
          if (keys.length !== names.length) out.push(type + ': ' + keys.length + ' names');
          for (const k of keys) {
            if (k.l < svg.left + 10 || k.r > svg.right + 1) out.push(type + ' outside: ' + k.t);
            for (const o of boxes) if (o !== k && k.l - 14 < o.r && o.l < k.r && k.y < o.b && o.y < k.b) out.push(`${type}: ${k.t} on ${o.t}`);
          }
          // The drawing starts below the names
          const top = Math.min(...[...document.querySelectorAll('.chart-grid, .chart-slice')].map(e => e.getBoundingClientRect().top));
          if (Math.max(...keys.map(k => k.b)) > top) out.push(type + ': names on the drawing');
        };
        const data = names.map((_, i) => [i + 1, i + 3]), base = { labels: ['a', 'b'], seriesLabels: names, legend: true, yLabel: 'Visits' };
        window.NanoLineChart('c', { ...base, data }); check('line');
        window.NanoBarChart('c', { ...base, data, horizontal: true }); check('bar');
        window.NanoScatterChart('c', { ...base, data: data.map(d => [d]) }); check('scatter');
        window.NanoPieChart('c', { data: names.map((_, i) => i + 3), labels: names, legend: true, showLabels: false }); check('pie');
        window.NanoPieChart('c', { data: names.map((_, i) => i + 3), labels: names, legend: true, showLabels: false, height: 260 }); check('pie with a height');
        return out;
      });
      expect(problems).toEqual([]);
    });

  test('a pie keeps its size: the legend makes the chart higher', async ({ chart }) => {
    const r = await chart.evaluate(() => [false, true].map(legend => {
      window.NanoPieChart('c', { data: [1, 2], labels: ['a', 'b'], legend, showLabels: false });
      return Math.round((document.querySelector('svg') as SVGSVGElement).height.baseVal.value - document.querySelector('.chart-slice')!.parentElement!.clientWidth);
    }));
    expect(r).toEqual([0, 20]);
  });
});

test.describe('scatter chart', () => {
  const data = [[[1, 10], [2, 30], [4, 20]], [[3, 40], [null, 5], [5, null], [2.5, NaN]]];

  test('draws every complete point at its place', async ({ chart }) => {
    const r = await chart.evaluate(data => {
      window.NanoScatterChart('c', { data, xLabel: 'Age', yLabel: 'Height', locale: 'en-US' });
      const xs = [...document.querySelectorAll('.chart-tick[text-anchor=middle]')].map(t => [Number(t.textContent), Number(t.getAttribute('x'))]);
      const ys = [...document.querySelectorAll('.chart-tick[text-anchor=end]')].map(t => [Number(t.textContent), Number(t.getAttribute('y'))]);
      const value = (ticks: number[][], at: number) => {
        const [a, b] = [ticks[0], ticks[ticks.length - 1]];
        return Math.round((a[0] + (at - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) * 10) / 10;
      };
      return {
        points: [...document.querySelectorAll('.chart-points')].map(p => p.getAttribute('d')!.split('M').slice(1).map(m => {
          const [x, y] = m.replace('h0', '').split(',').map(Number);
          return [value(xs, x), value(ys, y)];
        })),
        rows: [...document.querySelectorAll('.chart-sr tr')].map(r => [...r.children].map(c => c.textContent).join(' ')),
      };
    }, data);
    expect(r.points).toEqual([[[1, 10], [2, 30], [4, 20]], [[3, 40]]]);
    expect(r.rows).toEqual([' Age Height', 'Series 1 1 10', 'Series 1 2 30', 'Series 1 4 20', 'Series 2 3 40']);
  });

  test('hover shows the nearest point, and nothing far from all of them', async ({ chart }) => {
    await chart.evaluate(data => window.NanoScatterChart('c', { data, xLabel: 'Age', yLabel: 'Height', formatX: (v: number) => v + ' y' }), data);
    const at = await chart.evaluate(() => document.querySelectorAll('.chart-points')[1].getAttribute('d')!.slice(1).replace('h0', '').split(',').map(Number));
    await chart.mouse.move(at[0] + 6, at[1] + 6);
    expect(await tooltip(chart)).toEqual(['Series 2', 'Age: 3 y', 'Height: 40']);
    await chart.mouse.move(at[0] + 40, at[1] + 60);
    expect(await tooltip(chart)).toEqual([]);
  });

  test('custom tooltip, reference line and zone', async ({ chart }) => {
    const r = await chart.evaluate(data => {
      window.NanoScatterChart('c', { data, locale: 'en-US', formatTooltip: (x: number, y: number, s: number) => [`${x}|${y}|${s}`], referenceLine: { value: 'average' }, referenceZone: { from: 50 } });
      return { keys: [...document.querySelectorAll('.chart-key + text')].map(t => t.textContent), at: document.querySelector('.chart-points')!.getAttribute('d')!.slice(1).split('h0')[0].split(',').map(Number) };
    }, data);
    expect(r.keys).toEqual(['≥ 50', 'Average: 20']);
    await chart.mouse.move(r.at[0], r.at[1]);
    expect(await tooltip(chart)).toEqual(['1|10|0']);
  });

  test('nothing to draw, one point, equal and huge values', async ({ chart }) => {
    const r = await chart.evaluate(() => [[], [[]], [[[null, 1]]], [[[5, 5]]], [[[5, 5], [5, 5]]], [[[-1.7e308, 1e-300], [1.7e308, 1.7e308]]]].map(data => {
      window.NanoScatterChart('c', { data });
      return [document.querySelectorAll('.chart-points').length, /NaN|Infinity|undefined/.test(document.getElementById('c')!.innerHTML)];
    }));
    expect(r).toEqual([[0, false], [0, false], [0, false], [1, false], [1, false], [1, false]]);
  });

  test('many points: few nodes, and a name with both ranges instead of a table', async ({ chart }) => {
    const r = await chart.evaluate(() => {
      window.NanoScatterChart('c', { data: [Array.from({ length: 5000 }, (_, i) => [i, i % 100])], xLabel: 'Age', yLabel: 'Height', locale: 'en-US' });
      return { nodes: document.querySelectorAll('#c *').length < 30, name: document.querySelector('#c svg')!.getAttribute('aria-label') };
    });
    expect(r).toEqual({ nodes: true, name: 'Age: 0 – 4,999, Height: 0 – 99 (5000)' });
  });

  test('follows its container and can be destroyed', async ({ chart }) => {
    await chart.evaluate(data => { window.h = window.NanoScatterChart('c', { data }); }, data);
    await setWidth(chart, 'p', 420);
    expect(await svgWidth(chart)).toBe(420);
    await chart.evaluate(() => window.h.destroy());
    expect(await chart.locator('#c *').count()).toBe(0);
  });

  test('text is escaped', async ({ chart }) => {
    const n = await chart.evaluate(() => {
      const evil = '"><img class="evil" src=x>';
      window.NanoScatterChart('c', { data: [[[1, 2]]], xLabel: evil, yLabel: evil, colors: [evil], seriesLabels: [evil], legend: true, formatX: () => evil, pointRadius: evil, referenceZone: { from: 1, label: evil, color: evil } });
      return document.querySelectorAll('.evil').length;
    });
    expect(n).toBe(0);
  });
});

test.describe('bars with a line', () => {
  const config = { data: [[10, 20, 30, 40], [5, 5, 5, 5], [35, null, 45, 25]], labels: ['a', 'b', 'c', 'd'], seriesTypes: ['bar', 'bar', 'line'], seriesLabels: ['A', 'B', 'Trend'], locale: 'en-US' };
  const read = (page: Page, extra = {}) => page.evaluate(config => {
    window.NanoBarChart('c', config);
    const line = document.querySelector('.chart-series')!.getAttribute('d')!;
    return {
      line, points: line.split(/[ML]/).slice(1).map(p => p.replace('h0', '').split(',').map(Number)),
      bars: [...document.querySelectorAll('.chart-bar')].map(b => { const r = (b as SVGGraphicsElement).getBBox(); return [r.x, r.y, r.width, r.height]; }),
      keys: [...document.querySelectorAll('.chart-key + text')].map(t => t.textContent),
    };
  }, { ...config, ...extra });

  test('the line runs through the middle of the categories, with a gap; the bars share the space', async ({ chart }) => {
    const r = await read(chart);
    expect(r.bars).toHaveLength(8);
    expect(r.line).toMatch(/^M[\d.,]+h0M[\d.,]+h0L[\d.,]+$/);
    // Category c: both bars side by side, the point where they meet
    expect(Math.abs(r.bars[2][0] + r.bars[2][2] - r.points[1][0])).toBeLessThanOrEqual(2);
    expect(Math.abs(r.bars[6][0] - r.points[1][0])).toBeLessThanOrEqual(2);
    expect(r.points[1][1]).toBeLessThan(r.bars[3][1]); // 45 is above the highest bar, 40
  });

  test('is not part of the stack', async ({ chart }) => {
    const r = await read(chart, { stacked: true, legend: true, referenceLine: { value: 'average' } });
    expect(r.keys).toEqual(['A', 'B', 'Trend', 'Average: 30']);
    expect(Math.abs(r.points[1][1] - r.bars[7][1])).toBeLessThanOrEqual(1); // 45 = 40 + 5 of the next category
  });

  test('horizontal: the line runs down', async ({ chart }) => {
    const r = await read(chart, { horizontal: true });
    expect(r.points[2][1]).toBeGreaterThan(r.points[1][1]);
    expect(r.points[1][0]).toBeGreaterThan(r.points[2][0]); // 45 is further right than 25
  });

  test('hover reports the point near the pointer, else the bar', async ({ chart }) => {
    const r = await read(chart);
    await chart.mouse.move(r.points[2][0], r.points[2][1] + 3);
    expect(await tooltip(chart)).toEqual(['d', 'Trend: 25']);
    expect(await chart.locator('circle.chart-indicator:not([display])').count()).toBe(1);
    await chart.mouse.move(r.bars[3][0] + 5, r.bars[3][1] + r.bars[3][3] - 5);
    expect(await tooltip(chart)).toEqual(['d', 'A: 40']);
    expect(await chart.locator('circle.chart-indicator:not([display])').count()).toBe(0);
  });

  test('only lines', async ({ chart }) => {
    const r = await read(chart, { seriesTypes: ['line', 'line', 'line'], stacked: true, referenceLine: { value: 'average' } });
    expect(r.bars).toEqual([]);
    await chart.mouse.move(r.points[0][0], 200);
    expect((await tooltip(chart))[0]).toBe('a');
  });
});

const STACK = { data: [[10, 20, 30], [30, 20, 10], [60, null, 40]], labels: ['a', 'b', 'c'], seriesLabels: ['A', 'B', 'C'], locale: 'en-US', stacked: true };
/** Rows of the tooltip with all series: the texts of one line, joined. Bold ones start with "*". */
const allRows = async (page: Page) => {
  await settle(page);
  return page.evaluate(() => {
    const rows: { [y: string]: string[] } = {};
    for (const t of document.querySelectorAll('.chart-tooltip:not([display]) text')) (rows[t.getAttribute('y')!] ||= []).push(t.textContent!);
    const bold = new Set([...document.querySelectorAll('.chart-tooltip text[font-weight]')].map(t => t.getAttribute('y')));
    return Object.keys(rows).map(Number).sort((a, b) => a - b).map(y => (bold.has('' + y) ? '*' : '') + rows[y].reverse().join(' '));
  });
};
const hoverBar = async (page: Page, n: number) => {
  const box = (await page.locator('.chart-bar').nth(n).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
};

test.describe('tooltip with all series', () => {
  test('stacked bars: total, values and shares, the hovered part in bold, a line at the category', async ({ chart }) => {
    await chart.evaluate(c => window.NanoBarChart('c', { ...c, tooltip: 'all' }), STACK);
    await hoverBar(chart, 3); // series B of category a
    expect(await allRows(chart)).toEqual(['*a 100', 'A 10 10%', '*B 30 30%', 'C 60 60%']);
    const r = await chart.evaluate(() => {
      const box = (document.querySelectorAll('.chart-bar')[3] as SVGGraphicsElement).getBBox(), m = (document.querySelector('.chart-marker') as SVGGraphicsElement).getBBox();
      return { off: Math.abs(m.x + m.width / 2 - (box.x + box.width / 2)), wide: m.width > box.width, behind: !!document.querySelector('.chart-marker ~ .chart-bar') && !document.querySelector('.chart-bar ~ .chart-marker'), last: document.querySelector('#c svg')!.lastElementChild!.getAttribute('class') };
    });
    expect(r.off).toBeLessThanOrEqual(1);
    expect([r.wide, r.behind, r.last]).toEqual([true, true, 'chart-tooltip chart-card']);
    // The strip under the title is made up like the stack
    const strip = await chart.evaluate(() => [...document.querySelectorAll('.chart-card rect[height="4"]')].map(s => Number(s.getAttribute('width')) + 1));
    expect(strip.map(w => Math.round(w / strip[0]))).toEqual([1, 3, 6]);
    await hoverBar(chart, 1); // category b: C is missing
    expect(await allRows(chart)).toEqual(['*b 40', '*A 20 50%', 'B 20 50%']);
    await chart.mouse.move(700, 700);
    expect(await allRows(chart)).toEqual([]);
    expect(await chart.locator('.chart-marker:not([display])').count()).toBe(0);
  });

  for (const width of [600, 340]) test(`the box is beside the hovered bar, wherever that is in ${width}px`, async ({ chart }) => {
    await setWidth(chart, 'p', width);
    await chart.evaluate(c => window.NanoBarChart('c', { ...c, tooltip: 'all', labels: ['a', 'b', 'c', 'd', 'e'], data: [[100000, 200000, 300000, 400000, 500000], [90000, 80000, 70000, 60000, 50000]], seriesLabels: ['Tokens', 'A long name for a series'] }), STACK);
    for (const n of [0, 1, 2, 3, 4]) {
      await hoverBar(chart, n);
      await settle(chart);
      const bar = (await chart.locator('.chart-bar').nth(n).boundingBox())!, box = (await chart.locator('.chart-card-bg').boundingBox())!;
      expect(box.x >= bar.x + bar.width || box.x + box.width <= bar.x).toBe(true);
    }
  });

  test('lines: no total, no shares; gaps are left out', async ({ chart }) => {
    await chart.evaluate(c => window.NanoLineChart('c', { ...c, tooltip: 'all' }), STACK);
    const x = await chart.evaluate(() => Number(document.querySelectorAll('.chart-tick[text-anchor=middle]')[1].getAttribute('x')));
    await chart.mouse.move(x, 100);
    const rows = await allRows(chart);
    expect(rows.map(r => r.replace('*', ''))).toEqual(['b', 'A 20', 'B 20']);
    expect(await chart.locator('.chart-spot').count()).toBe(1); // the other line; the nearest has the usual dot
  });

  test('horizontal bars, a line series, negative values', async ({ chart }) => {
    await chart.evaluate(c => window.NanoBarChart('c', { ...c, tooltip: 'all', horizontal: true, seriesTypes: ['bar', 'bar', 'line'] }), STACK);
    await hoverBar(chart, 0);
    expect(await allRows(chart)).toEqual(['*a 40', '*A 10 25%', 'B 30 75%', 'C 60']);
    const marker = (await chart.locator('.chart-marker').boundingBox())!;
    expect(marker.width).toBeGreaterThan(marker.height);
    await chart.evaluate(c => window.NanoBarChart('c', { ...c, data: [[10, 1, 1], [-4, 1, 1]], tooltip: 'all' }), STACK);
    await hoverBar(chart, 0);
    expect(await allRows(chart)).toEqual(['*a 6', '*A 10', 'B -4']);
  });

  test('more series than fit: the largest and the hovered one, the rest together', async ({ chart }) => {
    const draw = (stacked: boolean) => chart.evaluate(stacked => {
      const data = Array.from({ length: 20 }, (_, s) => [s + 1, 1]);
      window.NanoBarChart('c', { data, labels: ['a', 'b'], seriesLabels: data.map((_, s) => 'S' + (s + 1)), height: 160, stacked, tooltip: 'all', showTicks: false, locale: 'en-US' });
    }, stacked);
    await draw(true);
    await hoverBar(chart, 2 * 5); // series 7: one part is less than half a pixel and not drawn
    let rows = await allRows(chart);
    expect(rows).toEqual(['*a 210', '*S7 7 3.3%', 'S17 17 8.1%', 'S18 18 8.6%', 'S19 19 9%', 'S20 20 9.5%', '+15 129 61.4%']);
    await draw(false);
    await hoverBar(chart, 2 * 5);
    rows = await allRows(chart);
    expect(rows).toHaveLength(7);
    expect(rows[6]).toBe('+15');
  });

  for (const [width, height] of [[600, 350], [220, 200], [120, 120]])
    test(`stays inside a chart of ${width} × ${height}, and texts don't overlap`, async ({ chart }) => {
      await setWidth(chart, 'p', width);
      await chart.evaluate(([c, height]) => window.NanoBarChart('c', { ...(c as object), height, tooltip: 'all', seriesLabels: ['A', 'A rather long name for one series of this chart', 'C'] }), [STACK, height] as const);
      for (const n of [0, 2]) {
        await hoverBar(chart, n);
        await settle(chart);
        const problems = await chart.evaluate(() => {
          const out: string[] = [], svg = document.querySelector('#c svg')!.getBoundingClientRect(), box = document.querySelector('.chart-card-bg')!.getBoundingClientRect();
          if (box.left < svg.left || box.right > svg.right || box.top < svg.top || box.bottom > svg.bottom) out.push('box outside');
          const texts = [...document.querySelectorAll('.chart-tooltip text')].map(t => {
            const r = t.getBoundingClientRect(), half = (t as SVGTextElement).getComputedTextLength() / 2, middle = (r.left + r.right) / 2;
            return { t: t.textContent, y: t.getAttribute('y'), l: middle - half, r: middle + half };
          });
          for (const a of texts) {
            if (a.l < box.left || a.r > box.right) out.push('text outside: ' + a.t);
            for (const b of texts) if (a !== b && a.y === b.y && a.l < b.r && b.l < a.r) out.push(a.t + ' on ' + b.t);
          }
          return texts.length ? out : ['nothing shown'];
        });
        expect(problems).toEqual([]);
      }
    });

  test('text is not markup, and the default tooltip is unchanged', async ({ chart }) => {
    const evil = '<img class="evil" src=x>';
    await chart.evaluate(([c, evil]) => window.NanoBarChart('c', { ...(c as object), tooltip: 'all', labels: [evil, evil, evil], seriesLabels: [evil, evil, evil], colors: [evil] }), [STACK, evil] as const);
    await hoverBar(chart, 0);
    expect((await allRows(chart)).length).toBeGreaterThan(3);
    expect(await chart.locator('.evil').count()).toBe(0);
    await chart.evaluate(c => window.NanoBarChart('c', c), STACK);
    await hoverBar(chart, 0);
    expect(await tooltip(chart)).toEqual(['a', 'A: 10']);
    expect(await chart.locator('.chart-marker').count()).toBe(0);
  });
});

test.describe('numbers in the legend', () => {
  const read = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.chart-key + text')].map(t => {
    const next = t.nextElementSibling;
    return t.textContent + (next?.classList.contains('chart-title') && next.getAttribute('x') === t.getAttribute('x') ? ' ' + next.textContent : '');
  }));

  test('last value (gaps skipped) and total', async ({ chart }) => {
    const config = { ...STACK, data: [[0.1, 0.2, null], [1, 2, 3], [null, null, null]], stacked: false, formatValue: undefined };
    await chart.evaluate(c => window.NanoLineChart('c', { ...c, legend: { value: 'last' } }), config);
    expect(await read(chart)).toEqual(['A 0.2', 'B 3', 'C']);
    await chart.evaluate(c => window.NanoBarChart('c', { ...c, legend: { value: 'total' }, formatValue: String }), config);
    expect(await read(chart)).toEqual(['A 0.3', 'B 6', 'C']);
    await chart.evaluate(c => window.NanoBarChart('c', { ...c, legend: {} }), config);
    expect(await read(chart)).toEqual(['A', 'B', 'C']);
  });

  test('pie: value or percentage', async ({ chart }) => {
    for (const [value, expected] of [['value', ['a 1', 'b 3']], ['percent', ['a 25%', 'b 75%']]] as const) {
      await chart.evaluate(value => window.NanoPieChart('c', { data: [1, 3], labels: ['a', 'b'], locale: 'en-US', legend: { value } }), value);
      expect(await read(chart)).toEqual(expected);
    }
  });

  for (const width of [600, 180])
    test(`the numbers cover nothing in ${width}px`, async ({ chart }) => {
      await setWidth(chart, 'p', width);
      const problems = await chart.evaluate(c => {
        const out: string[] = [];
        const check = (type: string) => {
          const texts = [...document.querySelectorAll('#c text')].map(t => {
            const r = t.getBoundingClientRect(), half = (t as SVGTextElement).getComputedTextLength() / 2, middle = (r.left + r.right) / 2;
            return { t: t.textContent, l: middle - half, r: middle + half, y: r.top + 2, b: r.bottom - 2 };
          });
          for (const a of texts) for (const b of texts) if (a !== b && a.l < b.r && b.l < a.r && a.y < b.b && b.y < a.b) out.push(`${type}: ${a.t} on ${b.t}`);
          const top = Math.min(...[...document.querySelectorAll('.chart-grid, .chart-slice')].map(e => e.getBoundingClientRect().top));
          for (const k of document.querySelectorAll('.chart-key + text + .chart-title')) if (k.getBoundingClientRect().bottom - 2 > top) out.push(type + ' on the drawing: ' + k.textContent);
        };
        const config = { ...c, seriesLabels: ['Tokens, NFTs', 'Trading', 'Dev tools'], yLabel: 'Sales', legend: { value: 'total' }, referenceLine: { value: 'average' } };
        window.NanoBarChart('c', config); check('bar');
        window.NanoLineChart('c', config); check('line');
        window.NanoPieChart('c', { data: [1, 2, 3], labels: config.seriesLabels, showLabels: false, legend: { value: 'percent' } }); check('pie');
        return out;
      }, STACK);
      expect(problems).toEqual([]);
    });
});

test.describe('bars stacked to 100%', () => {
  const read = (page: Page, config: object) => page.evaluate(config => {
    window.NanoBarChart('c', config);
    const ticks = [...document.querySelectorAll('.chart-tick[text-anchor=end]')];
    return {
      ticks: ticks.map(t => t.textContent), bottom: Number(ticks[0].getAttribute('y')), top: Number(ticks[ticks.length - 1].getAttribute('y')),
      bars: [...document.querySelectorAll('.chart-bar')].map(b => { const r = (b as SVGGraphicsElement).getBBox(); return { x: r.x, y: r.y, h: r.height }; }),
      keys: [...document.querySelectorAll('.chart-key + text')].map(t => t.textContent),
      cells: [...document.querySelectorAll('.chart-sr tbody td')].map(t => t.textContent),
    };
  }, config);

  test('every bar fills the axis, parts have their share, the table keeps the values', async ({ chart }) => {
    const r = await read(chart, { ...STACK, stacked: 'percent' });
    expect(r.ticks).toEqual(['0%', '20%', '40%', '60%', '80%', '100%']);
    const heights = new Map<number, number>();
    for (const b of r.bars) heights.set(b.x, (heights.get(b.x) || 0) + b.h);
    expect([...heights.values()]).toEqual([1, 1, 1].map(() => r.bottom - r.top));
    expect(Math.abs(r.bars[0].h - (r.bottom - r.top) / 10)).toBeLessThanOrEqual(1);
    expect(r.cells).toEqual(['10 (10%)', '30 (30%)', '60 (60%)', '20 (50%)', '20 (50%)', '–', '30 (37.5%)', '10 (12.5%)', '40 (50%)']);
    await hoverBar(chart, 0);
    expect(await tooltip(chart)).toEqual(['a', 'A: 10 (10%)']);
  });

  test('thirds, huge, negative and empty categories', async ({ chart }) => {
    const labels = ['a', 'b'];
    expect((await read(chart, { data: [[0.1, 1], [0.1, 1], [0.1, 1]], labels, stacked: 'percent', locale: 'en-US' })).ticks.pop()).toBe('100%');
    const huge = await read(chart, { data: [[1.7e308, 1], [1.7e308, 1]], labels, stacked: 'percent', locale: 'en-US' });
    expect(huge.bars[0].h).toBe(huge.bars[1].h);
    const negative = await read(chart, { data: [[3, 1], [-1, 1]], labels, stacked: 'percent', locale: 'en-US' });
    expect(negative.ticks[0]).toMatch(/^-/);
    expect(Math.abs(negative.bars[0].h - 3 * negative.bars[2].h)).toBeLessThanOrEqual(3);
    expect((await read(chart, { data: [[0, null], [0, null]], labels, stacked: 'percent' })).bars).toEqual([]);
  });

  test('reference lines, zones and calculated lines are percentages; formatValue is for the values', async ({ chart }) => {
    const r = await read(chart, { ...STACK, stacked: 'percent', formatValue: (undefined), legend: { value: 'total' }, referenceLine: [{ value: 50, label: 'Half' }, { value: 'max', series: 0, label: 'Most A' }], referenceZone: { from: 80 } });
    expect(r.keys).toEqual(['A', 'B', 'C', '≥ 80%', 'Half: 50%', 'Most A: 50%']);
  });

  test('horizontal', async ({ chart }) => {
    await chart.evaluate(c => window.NanoBarChart('c', { ...c, stacked: 'percent', horizontal: true }), STACK);
    const ends = await chart.evaluate(() => [...document.querySelectorAll('.chart-bar')].slice(-2).map(b => { const r = (b as SVGGraphicsElement).getBBox(); return r.x + r.width; })); // series C, in a and c
    expect(ends).toHaveLength(2);
    expect(ends[0]).toBe(ends[1]);
  });
});

test.describe('gaps between the parts of a stack', () => {
  const parts = (page: Page, config: object) => page.evaluate(config => {
    window.NanoBarChart('c', { ...config, seriesTypes: undefined });
    return [...document.querySelectorAll('.chart-bar')].map(b => { const r = (b as SVGGraphicsElement).getBBox(); return [r.x, r.y, r.width, r.height]; });
  }, config);

  test('the outer ends stay, the parts are apart, and there is none by default', async ({ chart }) => {
    const without = await parts(chart, STACK), gap = await parts(chart, { ...STACK, stackGap: 2 });
    expect(gap.map(p => p[1])).toEqual(without.map(p => p[1]));
    expect(without[0][1] - (without[3][1] + without[3][3])).toBe(0);
    expect(gap[0][1] - (gap[3][1] + gap[3][3])).toBe(2);
    expect(gap[0][3]).toBe(without[0][3]); // the lowest part starts at zero
  });

  test('horizontal, negative and tiny parts', async ({ chart }) => {
    const h = await parts(chart, { ...STACK, horizontal: true, stackGap: 2 });
    expect(h[3][0] - (h[0][0] + h[0][2])).toBe(2);
    const n = await parts(chart, { data: [[-10], [-10], [-0.1]], labels: ['a'], stacked: true, stackGap: 3 });
    expect(n[1][1] - (n[0][1] + n[0][3])).toBe(3);
    expect(n[2][3]).toBeGreaterThanOrEqual(1);
  });
});

// Found by reviews of 1.2.0
test.describe('new options, difficult input', () => {
  /** Draws a chart with categories A, B… and returns the texts above it. */
  const draw = (page: Page, type: string, data: unknown, options: object = {}) => page.evaluate(([type, data, options]) => {
    window['Nano' + type + 'Chart']('c', { data, labels: [...'ABCDEFGH'], locale: 'en-US', ...(options as object) });
    return [...document.querySelectorAll('.chart-key + text')].map(t => t.textContent + (t.nextElementSibling?.classList.contains('chart-title') ? ' ' + t.nextElementSibling.textContent : ''));
  }, [type, data, options] as const);
  const average = { referenceLine: { value: 'average' } }, total = { legend: { value: 'total' } };

  test('sums and averages are exact, and do not overflow on the way', async ({ chart }) => {
    expect(await draw(chart, 'Line', [[1234567890123]], total)).toEqual(['Value 1,234,567,890,123']);
    expect(await draw(chart, 'Line', [[Number.MAX_SAFE_INTEGER]], total)).toEqual(['Value 9,007,199,254,740,991']);
    expect(await draw(chart, 'Line', [[0.1, 0.2]], total)).toEqual(['Value 0.3']);
    expect(await draw(chart, 'Line', [[1e308, 1e308, -1e308]], total)).toEqual(['Value 1E308']);
    expect(await draw(chart, 'Line', [[1, 2, -2, -1]], average)).toEqual(['Average: 0']);
    expect(await draw(chart, 'Line', [[1e15, 1, -1e15]], average)).toEqual(['Average: 0.33']);
    expect(await draw(chart, 'Bar', [[1e308], [1e308], [-1e308]], { ...average, stacked: true })).toEqual(['Average: 1E308']);
    expect(await draw(chart, 'Line', [[5e-324, 5e-324]], { referenceLine: { value: 'median' } })).not.toEqual(['Median: 0']);
  });

  test('with bars stacked to 100%, lines are percentages everywhere', async ({ chart }) => {
    const options = { stacked: 'percent', seriesTypes: ['bar', 'bar', 'line'], legend: { value: 'last' }, tooltip: 'all', seriesLabels: ['Sales', 'Costs', 'Goal'] };
    const r = await chart.evaluate(options => {
      window.NanoBarChart('c', { data: [[30], [70], [50]], labels: ['A'], locale: 'en-US', formatValue: (v: number) => '$' + v, ...options });
      return { keys: [...document.querySelectorAll('.chart-key + text + .chart-title')].map(t => t.textContent), cells: [...document.querySelectorAll('.chart-sr td')].map(t => t.textContent) };
    }, options);
    expect(r).toEqual({ keys: ['$30', '$70', '50%'], cells: ['$30 (30%)', '$70 (70%)', '50%'] });
    await hoverBar(chart, 0);
    expect((await allRows(chart)).map(row => row.replace('*', ''))).toEqual(['A $100', 'Sales $30 30%', 'Costs $70 70%', 'Goal 50%']);
  });

  test('the axis of bars stacked to 100% always covers 0–100%', async ({ chart }) => {
    await draw(chart, 'Bar', [[0], [0]], { stacked: 'percent', referenceLine: { value: 50 } });
    expect(await chart.locator('.chart-tick[text-anchor=end]').allTextContents()).toEqual(['0%', '20%', '40%', '60%', '80%', '100%']);
  });

  test('hover on bars with a line: only what is near the pointer', async ({ chart }) => {
    const options = { height: 208, showTicks: false, seriesTypes: ['bar', 'line'], labels: ['A'] };
    await draw(chart, 'Bar', [[10], [5]], options);
    await chart.mouse.move(100, 104); // in the bar, as high as the point but 200px away
    expect(await tooltip(chart)).toEqual(['A', 'Series 1: 10']);
    await chart.mouse.move(300, 104);
    expect(await tooltip(chart)).toEqual(['A', 'Series 2: 5']);
    await draw(chart, 'Bar', [[10, 10], [0, 10]], { ...options, labels: ['A', 'B'], width: 604 });
    await chart.mouse.move(362, 64); // on the line, between its points
    expect(await tooltip(chart)).toEqual(['B', 'Series 2: 10']);
  });

  test('a long legend leaves at least half of the height to the data', async ({ chart }) => {
    await setWidth(chart, 'p', 120);
    const names = [...'ABCDEFGH'].map(n => 'Department ' + n);
    for (const type of ['Line', 'Bar', 'Pie']) {
      const texts = await draw(chart, type, type === 'Pie' ? [1, 2, 3, 4, 5, 6, 7, 8] : names.map((_, i) => [i + 1, 8 - i]),
        { height: 140, seriesLabels: names, labels: type === 'Pie' ? names : ['A', 'B'], showLabels: false, legend: { value: type === 'Pie' ? 'percent' : 'last' } });
      expect(texts.length).toBeLessThan(8);
      const r = await chart.evaluate(() => {
        const svg = document.querySelector('#c svg')!.getBoundingClientRect();
        const marks = [...document.querySelectorAll('.chart-bar, .chart-series, .chart-slice')].map(m => m.getBoundingClientRect());
        return { bottom: Math.max(...marks.map(m => m.bottom)) <= svg.bottom + 3, more: [...document.querySelectorAll('#c svg text')].some(t => /^\+\d$/.test(t.textContent!)) };
      });
      expect(r, type).toEqual({ bottom: true, more: true });
    }
  });

  test('scatter: many series cost no more than many points', async ({ chart }) => {
    const slots = await chart.evaluate(() => {
      const push = Array.prototype.push, map = Array.prototype.map;
      let made = 0;
      Array.prototype.map = function (this: unknown[], ...a: any) { made += this.length; return map.apply(this, a) as any; };
      try { window.NanoScatterChart('c', { data: Array.from({ length: 2000 }, (_, i) => [[i, i % 50]]), table: false }); } finally { Array.prototype.map = map; Array.prototype.push = push; }
      return made;
    });
    expect(slots).toBeLessThan(100_000); // 2000 × 2000 is 4 million
  });

  test('scatter: tick labels of a tiny chart, and large points clear of the labels', async ({ chart }) => {
    await chart.evaluate(() => window.NanoScatterChart('c', { data: [[[0, 0], [100, 100]]], width: 80, tickCount: 100, padding: { left: 28, right: 12 } }));
    expect(await chart.locator('.chart-tick[text-anchor=middle]').count()).toBeLessThan(3);
    const r = await chart.evaluate(() => {
      window.NanoScatterChart('c', { data: [[[0, 0], [10, 10]]], pointRadius: 30 });
      const [x, y] = document.querySelector('.chart-points')!.getAttribute('d')!.slice(1).split('h')[0].split(',').map(Number);
      const label = document.querySelector('.chart-tick[text-anchor=middle]')!, value = document.querySelector('.chart-tick[text-anchor=end]')!;
      return { below: Number(label.getAttribute('y')) - y, left: x - Number(value.getAttribute('x')) };
    });
    expect(r.below).toBeGreaterThanOrEqual(30);
    expect(r.left).toBeGreaterThanOrEqual(30);
  });

  test('values that make no sense are ignored', async ({ chart }) => {
    for (const options of [{ referenceLine: [null] }, { referenceZone: [null, 5] }, { referenceLine: { value: '' } }, { referenceLine: { value: 'min', series: -2 } },
      { referenceLine: { value: 'min', series: 'length' } }, { legend: 'false' }, { legend: [] }, { legend: 1 }, { seriesTypes: { 0: 'line' } }, { seriesTypes: 'line' }]) {
      expect(await draw(chart, 'Bar', [[1, 2]], options), JSON.stringify(options)).toEqual([]);
      expect(await chart.locator('.chart-bar').count()).toBe(2);
    }
    expect(await draw(chart, 'Bar', [[10, 20], [12, 24]], { seriesTypes: ['line', 'line'], stacked: true, ...average })).toEqual(['Average: 15']);
  });

  test('a very long name is shortened quickly', async ({ chart }) => {
    const calls = await chart.evaluate(() => {
      const native = CanvasRenderingContext2D.prototype.measureText;
      let calls = 0;
      CanvasRenderingContext2D.prototype.measureText = function (text) { calls++; return native.call(this, text); };
      window.NanoLineChart('c', { data: [[5]], labels: ['a'], seriesLabels: ['w'.repeat(10000)], legend: true });
      return calls;
    });
    expect(calls).toBeLessThan(80);
    expect(await chart.locator('.chart-key + text').textContent()).toMatch(/^w{20,}…$/);
  });

  test('the gap of a stack is between visible parts only', async ({ chart }) => {
    await draw(chart, 'Bar', [[0.01], [100]], { height: 208, stacked: true, stackGap: 4, showTicks: false, labels: ['A'] });
    expect(await chart.evaluate(() => { const b = (document.querySelector('.chart-bar') as SVGGraphicsElement).getBBox(); return b.y + b.height; })).toBe(204);
  });

  test('card: huge values, numbers as labels, long values, low charts, hidden lines', async ({ chart }) => {
    await draw(chart, 'Bar', [[1.7e308, 1, 1], [1.7e308, 1, 1]], { stacked: 'percent', tooltip: 'all' });
    await hoverBar(chart, 0);
    expect((await allRows(chart)).map(r => r.replace('*', ''))).toEqual(['A', 'Series 1 1.7E308 50%', 'Series 2 1.7E308 50%']);
    await draw(chart, 'Bar', [[1, 1, 1], [2, 2, 2]], { height: 80, showTicks: false, tooltip: 'all', labels: [0, 20251231235959, 2] });
    await hoverBar(chart, 0);
    expect((await allRows(chart)).map(r => r.replace('*', ''))).toEqual(['0', 'Series 1 1', 'Series 2 2']);
    await hoverBar(chart, 1);
    expect((await allRows(chart))[0]).toBe('*20251231235959');
    await draw(chart, 'Bar', [[50, 1, 1], [40, 1, 1], [10, 1, 1], [5, 1, 1]], { height: 105, showTicks: false, stacked: true, tooltip: 'all', seriesTypes: ['bar', 'bar', 'bar', 'line'] });
    await hoverBar(chart, 0);
    await settle(chart);
    const strip = await chart.evaluate(() => {
      const parts = [...document.querySelectorAll('.chart-card rect[height="4"]')].map(p => Number(p.getAttribute('width')) + 1), box = Number(document.querySelector('.chart-card-bg')!.getAttribute('width'));
      return Math.abs(parts.reduce((a, b) => a + b, 0) - (box + 1 - 20));
    });
    expect(strip).toBeLessThan(2); // the whole stack
    for (const height of [48, 200]) {
      await setWidth(chart, 'p', 120);
      await chart.evaluate(height => window.NanoBarChart('c', { data: [[1]], labels: ['A'], height, showTicks: false, tooltip: 'all', legend: { value: 'last' }, formatValue: () => 'W'.repeat(30) }), height);
      await hoverBar(chart, 0);
      await settle(chart);
      const outside = await chart.evaluate(() => {
        const svg = document.querySelector('#c svg')!.getBoundingClientRect();
        return [...document.querySelectorAll('.chart-card-bg, .chart-key')].filter(e => { const r = e.getBoundingClientRect(); return r.left < svg.left - 1 || r.right > svg.right + 1 || r.bottom > svg.bottom + 1; }).length;
      });
      expect(outside, '' + height).toBe(0);
    }
  });

  test('the card is never under the pointer, also while it moves along a bar', async ({ chart }) => {
    const covered = () => chart.evaluate(([x, y]) => {
      const r = document.querySelector('.chart-card:not([display]) .chart-card-bg')!.getBoundingClientRect();
      return window.at[0] > r.left && window.at[0] < r.right && window.at[1] > r.top && window.at[1] < r.bottom;
    }, [0, 0]);
    const check = async (points: number[][]) => {
      for (const [x, y] of points) {
        await chart.mouse.move(x, y);
        await settle(chart);
        await chart.evaluate(at => { window.at = at; }, [x, y]);
        expect(await covered(), `${x},${y}`).toBe(false);
      }
    };
    await setWidth(chart, 'p', 320);
    await draw(chart, 'Bar', [[10]], { height: 208, horizontal: true, showTicks: false, tooltip: 'all', labels: ['A'] });
    await check([[270, 104], [200, 104], [120, 100], [40, 60], [160, 180]]);
    await draw(chart, 'Bar', [[1, 1, 1], [1, 1, 1]], { height: 300, stacked: true, tooltip: 'all', labels: ['a', 'W'.repeat(60), 'c'] });
    await check([[60, 40], [180, 40], [180, 200], [290, 30]]);
    await draw(chart, 'Bar', [[3, 4, 5], [1, 2, 3]], { height: 300, horizontal: true, stacked: true, tooltip: 'all' });
    await check([[100, 40], [150, 140], [250, 250]]);
  });

  test('lines at the same place: the dot of the nearest one is on top', async ({ chart }) => {
    await draw(chart, 'Line', [[20, 10], [20, 5]], { height: 208, showTicks: false, tooltip: 'all', labels: ['A', 'B'] });
    await chart.mouse.move(7, 7);
    await settle(chart);
    expect(await chart.evaluate(() => !!document.querySelector('.chart-spot') && [...document.querySelectorAll('#c svg circle')].pop()!.classList.contains('chart-indicator'))).toBe(true);
  });

  test('sums at the limit of what a number can hold', async ({ chart }) => {
    const M = Number.MAX_VALUE;
    expect(await draw(chart, 'Bar', [[1e308, 0], [1e308, 0]], { ...average, stacked: true })).toEqual(['Average: 1E308']);
    expect(await draw(chart, 'Line', [[M, M, -M]], total)).toEqual(['Value 1.8E308']);
    expect(await draw(chart, 'Line', [[M, M, M]], average)).toEqual(['Average: 1.8E308']);
    expect(await draw(chart, 'Line', [[M, M]], total)).toEqual(['Value ∞']);
    for (const value of ['last', 'total']) {
      const text = await chart.evaluate(value => {
        window.NanoLineChart('c', { data: [[123456789012345.5]], labels: ['a'], legend: { value }, formatValue: String });
        return document.querySelector('.chart-key + text + .chart-title')!.textContent;
      }, value);
      expect(text).toBe('123456789012345.5');
    }
    await draw(chart, 'Bar', [[1e308], [1e308], [1e308]], { height: 95, showTicks: false, stacked: 'percent', tooltip: 'all', labels: ['A'] });
    await hoverBar(chart, 0);
    expect((await allRows(chart)).join()).not.toContain('∞');
  });

  test('value labels of horizontal bars: one long label in the middle does not cover the others', async ({ chart }) => {
    await chart.evaluate(() => window.NanoBarChart('c', { data: [[10]], labels: ['A'], width: 145, horizontal: true, tickCount: 10, padding: { left: 25, right: 25 },
      formatValue: (x: number) => x === 5 ? 'W'.repeat(16) : String.fromCharCode(65 + x) }));
    const labels = await chart.locator('.chart-tick[text-anchor=middle]').evaluateAll(all => all.map(t => {
      const half = (t as SVGTextElement).getComputedTextLength() / 2, x = Number(t.getAttribute('x'));
      return [x - half, x + half];
    }));
    expect(labels.length).toBeGreaterThan(1);
    for (let i = 1; i < labels.length; i++) expect(labels[i][0]).toBeGreaterThan(labels[i - 1][1]);
  });

  test('hover on the dot of a line in categories of one pixel', async ({ chart }) => {
    await chart.evaluate(() => {
      const line = Array(300).fill(null);
      line[0] = 5;
      window.NanoBarChart('c', { data: [Array(300).fill(10), line], labels: Array.from({ length: 300 }, (_, i) => 'c' + i), width: 304, height: 208, showTicks: false, seriesTypes: ['bar', 'line'] });
    });
    await chart.mouse.move(3, 104);
    expect(await tooltip(chart)).toEqual(['c0', 'Series 2: 5']);
  });

  test('100% without any bars, and in the accessible name', async ({ chart }) => {
    expect(await draw(chart, 'Bar', [[30, 40], [50, 60]], { stacked: 'percent', seriesTypes: ['line', 'line'], legend: { value: 'last' }, ...average })).toEqual(['Series 1 40%', 'Series 2 60%', 'Average: 35%']);
    await draw(chart, 'Bar', [[1, 1], [9, 1]], { stacked: 'percent', table: false, labels: ['A', 'B'], seriesLabels: ['X', 'Y'] });
    expect(await chart.locator('#c svg').getAttribute('aria-label')).toBe('X (10% – 50%): 1 (2), Y (50% – 90%): 1 – 9 (2)');
  });

  test('reference values must be numbers', async ({ chart }) => {
    for (const options of [{ referenceLine: { value: true } }, { referenceLine: { value: [] } }, { referenceLine: { value: [4] } }, { referenceZone: { from: false, to: true } }])
      expect(await draw(chart, 'Bar', [[1, 2]], options), JSON.stringify(options)).toEqual([]);
    expect(await draw(chart, 'Bar', [[1, 2]], { referenceLine: { value: '1.5' } })).toEqual(['1.5']);
  });

  test('a legend without room for its numbers shows names, or how many there are', async ({ chart }) => {
    expect(await draw(chart, 'Bar', [[1], [2]], { width: 360, height: 60, showTicks: false, legend: { value: 'last' } })).toEqual(['Series 1', 'Series 2']);
    await draw(chart, 'Bar', [[1], [2]], { width: 60, height: 60, showTicks: false, legend: true, seriesLabels: ['A long name', 'Another long name'], labels: ['A'] });
    expect(await chart.locator('#c svg text').allTextContents()).toEqual(['+2']);
  });

  test('card in very low and narrow charts: inside, nothing overlaps, hidden series are counted', async ({ chart }) => {
    const problems = (at: number[]) => chart.evaluate(([x, y]) => {
      const svg = document.querySelector('#c svg')!.getBoundingClientRect(), box = document.querySelector('.chart-card-bg')!.getBoundingClientRect(), out: string[] = [];
      if (box.left < svg.left || box.right > svg.right || box.top < svg.top || box.bottom > svg.bottom) out.push('outside');
      if (x > box.left && x < box.right && y > box.top && y < box.bottom) out.push('under the pointer');
      const texts = [...document.querySelectorAll('.chart-card text')].map(t => {
        const r = t.getBoundingClientRect(), half = (t as SVGTextElement).getComputedTextLength() / 2, m = (r.left + r.right) / 2;
        return { t: t.textContent, y: t.getAttribute('y'), l: m - half, r: m + half };
      });
      for (const a of texts) for (const b of texts) if (a !== b && a.y === b.y && a.l < b.r && b.l < a.r) out.push(a.t + ' on ' + b.t);
      return out;
    }, at);
    const hover = async (x: number, y: number) => { await chart.mouse.move(x, y); await settle(chart); return problems([x, y]); };
    const base = { width: 320, stacked: true, showTicks: false, tooltip: 'all', labels: ['A'] };
    await draw(chart, 'Bar', [[1], [1]], { ...base, height: 100, horizontal: true });
    expect(await hover(160, 50)).toEqual([]);
    await draw(chart, 'Bar', [[1], [-1]], { ...base, height: 80 });
    expect((await hover(150, 50)).filter(p => p !== 'under the pointer')).toEqual([]);
    expect(await allRows(chart)).toHaveLength(3);
    await draw(chart, 'Bar', [[1], [2]], { ...base, height: 48 });
    expect((await hover(20, 23)).filter(p => p !== 'under the pointer')).toEqual([]);
    expect((await allRows(chart))[0]).toContain('A +1');
    await chart.evaluate(() => window.NanoBarChart('c', { data: [[1]], labels: ['A'], width: 121, showTicks: false, tooltip: 'all', legend: { value: 'last' }, formatValue: () => 'W'.repeat(30) }));
    expect((await hover(60, 125)).filter(p => p !== 'under the pointer')).toEqual([]);
  });
});

test('card: after an exception in formatValue the next move tries again, and nothing old is shown', async ({ page }) => {
  await page.setContent('<!DOCTYPE html><body style="margin:0"><div id="c" style="width:604px"></div></body>');
  await page.addStyleTag({ path: CSS });
  await page.addScriptTag({ path: JS });
  await page.evaluate(() => {
    let once = true;
    window.NanoBarChart('c', { data: [[1, 3], [2.25, 1]], labels: ['A', 'B'], height: 208, showTicks: false, stacked: true, tooltip: 'all', table: false, ariaLabel: 'x',
      formatValue: (v: number) => { if (v === 2.25 && once) { once = false; throw Error('once'); } return String(v); } });
  });
  await page.mouse.move(500, 120);
  expect((await allRows(page))[0]).toBe('*B 4');
  await page.mouse.move(150, 120);
  await settle(page);
  expect(await page.locator('.chart-card:not([display]), .chart-marker:not([display])').count()).toBe(0);
  await page.mouse.move(150, 119);
  expect((await allRows(page))[0]).toBe('*A 3.25');
});

test('a wrong locale leaves the previous chart working', async ({ page }) => {
  await page.setContent('<!DOCTYPE html><body style="margin:0"><div id="c" style="width:600px"></div></body>');
  await page.addScriptTag({ path: JS });
  const r = await page.evaluate(() => {
    const draw = (type: string, extra: object) => { try { window['Nano' + type + 'Chart']('c', { data: [[3, 5]], labels: ['a', 'b'], formatValue: String, ...extra }); return 'ok'; } catch { return 'throws'; } };
    draw('Line', {});
    const before = document.querySelector('#c svg');
    return [draw('Bar', { stacked: true, tooltip: 'all', locale: 'en_US' }), document.querySelector('#c svg') === before, draw('Line', { tooltip: 'all', locale: 'en_US' })];
  });
  expect(r).toEqual(['throws', true, 'ok']);
});

test('a redraw that fails once is tried again at the same width, one that always fails is not repeated forever', async ({ page }) => {
  await page.setContent('<!DOCTYPE html><body style="margin:0"><div id="p" style="width:600px"><div id="c"></div></div></body>');
  await page.addScriptTag({ path: JS });
  await page.evaluate(() => {
    window.left = 0; window.failures = 0;
    window.NanoLineChart('c', { data: [[1, 2, 3]], labels: ['a', 'b', 'c'], formatValue: (v: number) => { if (window.left > 0) { window.left--; window.failures++; throw new Error('x'); } return String(v); } });
    window.left = 1;
  });
  await setWidth(page, 'p', 320);
  await settle(page);
  expect(await svgWidth(page)).toBe(320);
  await page.evaluate(() => { window.left = Infinity; window.failures = 0; });
  await setWidth(page, 'p', 500);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.failures)).toBe(2);
});

test.describe('found by the review from the ground up', () => {
  const draw = (page: Page, type: string, config: object) => page.evaluate(([type, config]) => {
    window['Nano' + type + 'Chart']('c', { labels: ['A', 'B', 'C'], locale: 'en-US', ...(config as object) });
    return [...document.querySelectorAll('.chart-key + text')].map(t => t.textContent);
  }, [type, config] as const);

  for (const how of ['one', 'all'])
    test(`bars with a line: a category without values has no tooltip, one with only a point has its own (${how})`, async ({ chart }) => {
      const base = { width: 600, height: 208, showTicks: false, tooltip: how };
      await draw(chart, 'Bar', { ...base, data: [[10, null, 20], [1, null, 7]], seriesTypes: ['bar', 'line'] });
      await chart.mouse.move(300, 100);
      await settle(chart);
      expect(await chart.locator('.chart-tooltip:not([display])').count()).toBe(0);
      await draw(chart, 'Bar', { ...base, width: 304, data: [[10, null, 10], [5, null, 5], [null, 10, null]], seriesLabels: ['X', 'Y', 'Z'], seriesTypes: ['bar', 'line', 'line'] });
      await chart.mouse.move(152, 154);
      expect(how === 'all' ? await allRows(chart) : await tooltip(chart)).toEqual(how === 'all' ? ['*B', '*Z 10'] : ['B', 'Z: 10']);
    });

  test('bars with a line, categories of a pixel: exactly on a point', async ({ chart }) => {
    await chart.evaluate(() => {
      const line = Array(300).fill(null);
      line[0] = 5; line[1] = 10;
      window.NanoBarChart('c', { data: [Array(300).fill(10), line], labels: Array.from({ length: 300 }, (_, i) => 'c' + i), width: 304, height: 208, showTicks: false, seriesTypes: ['bar', 'line'] });
    });
    await chart.mouse.move(3, 104);
    expect(await tooltip(chart)).toEqual(['c0', 'Series 2: 5']);
  });

  test('calculated lines show the same number as the data', async ({ chart }) => {
    const all = ['min', 'average', 'median', 'max'].map(value => ({ value, label: value }));
    expect(await draw(chart, 'Line', { data: [[0, 1.005, 10]], referenceLine: [{ value: 'median' }, { value: 1.005 }] })).toEqual(['Median: 1.01', '1.01']);
    expect(await draw(chart, 'Bar', { data: [[0.305, 0.305]], referenceLine: all })).toEqual(['min: 0.31', 'average: 0.31', 'median: 0.31', 'max: 0.31']);
    const texts = await chart.evaluate(all => {
      const percent = (v: number) => (v * 100).toFixed(1) + '%', read = () => [...document.querySelectorAll('.chart-key + text')].map(t => t.textContent);
      window.NanoBarChart('c', { data: [[0.305, 0.305]], labels: ['a', 'b'], formatValue: percent, referenceLine: all });
      const equal = read();
      window.NanoLineChart('c', { data: [[0.1, 0.125, 0.9]], labels: ['a', 'b', 'c'], formatValue: percent, referenceLine: { value: 'median' } });
      return [...equal, ...read()];
    }, all);
    expect(texts).toEqual(['min: 30.5%', 'average: 30.5%', 'median: 30.5%', 'max: 30.5%', 'Median: 12.5%']);
  });

  test('amounts that cancel out are 0', async ({ chart }) => {
    for (const data of [[[19.99], [4.99], [-24.98]], [[0.1], [0.2], [-0.3]]]) {
      expect(await draw(chart, 'Bar', { data, stacked: true, tooltip: 'all', referenceLine: { value: 'average' } })).toEqual(['Average: 0']);
      await hoverBar(chart, 0);
      expect((await allRows(chart))[0]).toBe('*A 0');
    }
  });

  test('percentages are the same in the table, both tooltips and the card', async ({ chart }) => {
    for (const [x, y, px, py] of [[1, 79, '1.3%', '98.8%'], [27, 53, '33.8%', '66.3%'], [37, 43, '46.3%', '53.8%'], [1, 7, '12.5%', '87.5%']] as const) {
      const base = { width: 600, data: [[x], [y]], labels: ['A'], seriesLabels: ['X', 'Y'], stacked: 'percent' };
      await draw(chart, 'Bar', base);
      expect(await chart.locator('.chart-sr td').allTextContents()).toEqual([`${x} (${px})`, `${y} (${py})`]);
      await hoverBar(chart, 1);
      expect(await tooltip(chart)).toEqual(['A', `Y: ${y} (${py})`]);
      for (const stacked of ['percent', true]) {
        await draw(chart, 'Bar', { ...base, stacked, tooltip: 'all' });
        await hoverBar(chart, 1);
        expect((await allRows(chart)).slice(1)).toEqual([`X ${x} ${px}`, `*Y ${y} ${py}`]);
      }
    }
  });

  test('extreme values that differ look different', async ({ chart }) => {
    for (const data of [[1e-7, 1.001e-7], [1e21, 1.001e21]]) {
      await draw(chart, 'Line', { data: [data], labels: ['A', 'B'] });
      const ticks = await chart.locator('.chart-tick[text-anchor=end]').allTextContents(), cells = await chart.locator('.chart-sr td').allTextContents();
      expect(new Set(ticks).size).toBe(ticks.length);
      expect(new Set(cells).size).toBe(2);
    }
  });

  test('number formatters are created once', async ({ chart }) => {
    const made = await chart.evaluate(() => {
      const Native = Intl.NumberFormat;
      let made = 0;
      (Intl as any).NumberFormat = function (...a: any) { made++; return new Native(...a); };
      try { window.NanoLineChart('c', { data: Array.from({ length: 8 }, () => [...Array(49).fill(0.001), 5]), labels: Array.from({ length: 50 }, (_, i) => 'd' + i) }); } finally { (Intl as any).NumberFormat = Native; }
      return made;
    });
    expect(made).toBeLessThan(5);
  });

  test('horizontal bars: long names leave at least a quarter of the width to the bars', async ({ chart }) => {
    for (const width of [120, 320]) {
      await draw(chart, 'Bar', { width, horizontal: true, labels: ['Customer acquisition cost (USD) and everything else in December', 'Revenue'], data: [[10, 20]] });
      const bars = await chart.locator('.chart-bar').evaluateAll(all => all.map(b => { const r = (b as SVGGraphicsElement).getBBox(); return [r.x + r.width, r.width]; }));
      expect(bars[1][0]).toBeLessThanOrEqual(width);
      expect(bars[1][1]).toBeGreaterThan(width / 6);
      expect(await chart.locator('.chart-tick').filter({ hasText: '…' }).count()).toBe(1);
      expect(await chart.locator('.chart-sr th[scope=row]').first().textContent()).toContain('December'); // in full
    }
  });

  test('small pies: labels inside or left out, and donuts keep their hole', async ({ chart }) => {
    for (const width of [120, 200, 320]) for (const donut of [false, true]) {
      await draw(chart, 'Pie', { width, data: [40, 25, 20, 15], labels: ['Desktop', 'Mobile', 'Tablet', 'Other'], donut, donutWidth: 50 });
      const r = await chart.evaluate(() => {
        const svg = document.querySelector('#c svg')!.getBoundingClientRect();
        return {
          outside: [...document.querySelectorAll('#c svg text')].filter(t => { const b = t.getBoundingClientRect(), half = (t as SVGTextElement).getComputedTextLength() / 2, m = (b.left + b.right) / 2; return m - half < svg.left - 1 || m + half > svg.right + 1; }).length,
          radii: [...new Set([...document.querySelector('.chart-slice')!.getAttribute('d')!.matchAll(/A([\d.]+),/g)].map(m => Number(m[1])))],
        };
      });
      expect(r.outside, `${width}`).toBe(0);
      expect(r.radii).toHaveLength(donut ? 2 : 1);
      expect(r.radii[0]).toBeGreaterThanOrEqual(20);
    }
  });

  test('horizontal bars of less than a pixel: the mark is horizontal', async ({ chart }) => {
    await chart.evaluate(() => window.NanoBarChart('c', { width: 320, height: 200, horizontal: true, data: [Array(400).fill(10)], labels: Array.from({ length: 400 }, (_, i) => 'd' + i), tooltip: 'all' }));
    await chart.mouse.move(100, 16);
    await settle(chart);
    const mark = (await chart.locator('.chart-marker').boundingBox())!;
    expect(mark.width).toBeGreaterThan(200);
    expect(mark.height).toBeLessThan(6); // Firefox adds the width of a line
  });

  test('the table and the summary say what is measured', async ({ chart }) => {
    const config = { data: [[6, 2], [9, 4]], labels: ['Mon', 'Tue'], seriesLabels: ['Paris', 'London'], xLabel: 'Day', yLabel: 'Temperature (°C)' };
    await draw(chart, 'Line', config);
    expect(await chart.locator('.chart-sr caption').textContent()).toBe('Temperature (°C)');
    await draw(chart, 'Line', { ...config, table: false });
    expect(await chart.locator('#c svg').getAttribute('aria-label')).toBe('Temperature (°C) – Paris: 2 – 6 (2), London: 4 – 9 (2)');
    await draw(chart, 'Line', { ...config, ariaLabel: 'Mine' });
    expect(await chart.locator('.chart-sr caption').textContent()).toBe('Mine');
    await draw(chart, 'Line', { ...config, data: [[6, 2]], seriesLabels: undefined });
    expect(await chart.locator('.chart-sr caption').count()).toBe(0); // the column is called that already
  });

  test('scatter: the table has one row per point and three columns, however many series', async ({ chart }) => {
    await chart.evaluate(() => window.NanoScatterChart('c', { data: Array.from({ length: 300 }, (_, i) => [[i, i + 1]]), table: true }));
    expect(await chart.locator('.chart-sr td').count()).toBe(600);
  });

  test('a stack of very many series', async ({ chart }) => {
    const text = await chart.evaluate(() => {
      window.NanoBarChart('c', { data: Array.from({ length: 150000 }, () => [1]), labels: ['A'], stacked: true, referenceLine: { value: 'average' }, table: false, ariaLabel: 'x', hover: false });
      return document.querySelector('.chart-key + text')!.textContent;
    });
    expect(text).toMatch(/150.000/);
  });

  test('card: 79, 80 and 81px high show the same rows', async ({ chart }) => {
    for (const height of [79, 80, 81]) {
      await draw(chart, 'Bar', { data: [[10], [5]], labels: ['A'], seriesLabels: ['Sales', 'Goal'], seriesTypes: ['bar', 'line'], width: 320, height, stacked: true, showTicks: false, tooltip: 'all' });
      await chart.mouse.move(160, 40);
      expect((await allRows(chart)).length, '' + height).toBe(3);
    }
  });

  test('touch: the card appears where the finger is, never under it, follows it, and goes away', async ({ chart }) => {
    const touch = (type: string, x: number, y: number) => chart.evaluate(([type, x, y]) => {
      const event = new Event(type as string, { bubbles: true });
      Object.defineProperty(event, 'touches', { value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] });
      document.querySelector('#c svg')!.dispatchEvent(event);
    }, [type, x, y] as const);
    const names = ['Electronics', 'Computers', 'Desktops', 'Phones', 'Cases', 'Adapters'];
    for (const width of [320, 600]) for (const [labels, height] of [[['Dec'], 160], [['Oct', 'Nov', 'Dec'], 200]] as const) {
      await draw(chart, 'Bar', { width, height, labels, data: names.map((_, i) => labels.map(() => 10 + i)), seriesLabels: names, stacked: true, tooltip: 'all' });
      for (const [i, part] of [0.5, 0.3, 0.75, 0.52].entries()) {
        const x = width * part, y = height / 2;
        await touch(i ? 'touchmove' : 'touchstart', x, y);
        await settle(chart);
        const card = (await chart.locator('.chart-card:not([display]) .chart-card-bg').boundingBox())!;
        expect(x > card.x && x < card.x + card.width && y > card.y && y < card.y + card.height, `${width} ${labels.length} ${part}`).toBe(false);
        expect(card.x >= 0 && card.x + card.width <= width && card.y >= 0 && card.y + card.height <= height).toBe(true);
      }
      await touch('touchend', 0, 0);
      expect(await chart.locator('.chart-card:not([display])').count()).toBe(0);
    }
  });
});
