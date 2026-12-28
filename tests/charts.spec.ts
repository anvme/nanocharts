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

test('config values cannot inject markup', async ({ chart }) => {
  const evil = '"/><image class="evil" href="x" onerror="window.pwned=1"/><path d="';
  const found = await chart.evaluate(async evil => {
    let evils = 0;
    const check = () => { evils += document.querySelectorAll('.evil').length; };
    const xy = { data: [[1, 2]], labels: ['a', 'b'] };
    window.NanoLineChart('c', { ...xy, colors: [evil], areaFill: true, areaOpacity: evil, strokeWidth: evil, padding: { left: evil } }); check();
    window.NanoBarChart('c', { ...xy, colors: [evil], padding: { top: evil } }); check();
    window.NanoBarChart('c', { ...xy, colors: [evil], barRadius: 4 }); check();
    window.NanoPieChart('c', { data: [1, 2], labels: ['a', 'b'], colors: [evil] }); check();
    await new Promise(r => setTimeout(r, 200));
    return { evils, pwned: window.pwned };
  }, evil);
  expect(found).toEqual({ evils: 0, pwned: undefined });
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
    expect(tables).toEqual(['table', 'Visits', 'table', 'Visits']);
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
