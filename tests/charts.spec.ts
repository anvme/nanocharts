import { test as base, expect, type Page } from '@playwright/test';

// Run against another build with NANO_JS / NANO_CSS (e.g. to check that a test catches an old bug).
const JS = process.env.NANO_JS || 'dist/nanocharts.global.js';
const CSS = process.env.NANO_CSS || 'dist/style.css';

declare global {
  interface Window { NanoLineChart: any; NanoBarChart: any; NanoPieChart: any; [key: string]: any }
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

  test('the hidden table is left out above 500 rows, unless forced', async ({ chart }) => {
    const tables = await chart.evaluate(() => [[500, undefined], [501, undefined], [501, true], [5, false]].map(([n, table]) => {
      window.NanoLineChart('c', { data: [Array(n).fill(1)], labels: Array(n).fill('a'), seriesLabels: ['Visits'], table });
      return document.querySelector('.chart-sr') ? 'table' : document.querySelector('#c svg')!.getAttribute('aria-label');
    }));
    expect(tables).toEqual(['table', 'Visits: 1 (501)', 'table', 'Visits: 1 (5)']);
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
  await page.mouse.move(250, 120);
  expect(await tooltip(page)).toEqual(['b', '2']);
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
    expect([await at(0, 10), await at(1, 300), await at(2, 590)]).toEqual([2, 1, 0]);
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

  test('crossing the 500-row limit while resizing switches table and accessible name', async ({ chart }) => {
    const state = () => chart.evaluate(() => [!!document.querySelector('.chart-sr'), document.querySelector('#c svg')!.getAttribute('role')]);
    await chart.evaluate(() => {
      window.cfg = { data: [Array(500).fill(1)], labels: Array(600).fill('a') };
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

test('the minified stylesheet has the same rules', async ({ page }) => {
  const rules = async (path: string) => {
    await page.setContent('<!DOCTYPE html>');
    await page.addStyleTag({ path });
    // Custom property values keep their spaces, so compare without them
    return page.evaluate(() => [...document.styleSheets[0].cssRules].map(r => r.cssText.replace(/\s+/g, '')));
  };
  const full = await rules('dist/style.css');
  expect(full.length).toBeGreaterThan(15);
  expect(await rules('dist/style.min.css')).toEqual(full);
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
        return { overlaps, outside: b.filter(p => p.top < svg.top - 2 || p.bottom > svg.bottom + 3).length, count: b.length };
      }, { c, width, height });
      expect(r, JSON.stringify([c.labels[1], width, height])).toMatchObject({ overlaps: 0, outside: 0 });
      expect(r.count).toBeGreaterThan(1);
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
    await chart.evaluate(() => { window.NanoBarChart('c', { width: 105, showTicks: false, data: [[1234567890.12]], labels: ['Jan'], seriesLabels: ['Gross annual operating revenue'], locale: 'en-US' }); });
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
