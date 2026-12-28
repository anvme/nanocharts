import { test, expect } from '@playwright/test';
import { categoryCount, niceTicks, numberFormatter, toNumbers, valueDigits } from '../src/shared';

test.skip(({ browserName }) => browserName !== 'chromium', 'pure functions: one run is enough');

test('niceTicks covers the data with clean, evenly spaced ticks', () => {
  // Deterministic pseudo-random ranges over many magnitudes
  let seed = 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5000; i++) {
    const size = 10 ** Math.floor(rnd() * 580 - 290);
    const min = (rnd() - 0.5) * size, max = min + rnd() * size;
    const ticks = niceTicks(min, max, 5, false);
    const info = `[${min}, ${max}] → ${ticks}`;
    const slack = (ticks[1] - ticks[0]) * 1e-6;
    expect(ticks.length, info).toBeGreaterThan(1);
    expect(ticks.length, info).toBeLessThan(9);
    const step = ticks[1] - ticks[0];
    expect(step, info).toBeGreaterThan(0);
    expect(ticks[ticks.length - 1], info).toBeGreaterThanOrEqual(max - step * 1e-6);
    if (ticks.length === 2 && ticks[0] === min) continue; // too small for even steps: the two end points
    for (let t = 1; t < ticks.length; t++) {
      expect(Number.isFinite(ticks[t]), info).toBe(true);
      expect(Math.abs(ticks[t] - ticks[t - 1] - step), info).toBeLessThan(step * 1e-6);
    }
    expect(ticks[0], info).toBeLessThanOrEqual(min + slack);
    expect(ticks[ticks.length - 1], info).toBeGreaterThanOrEqual(max - slack);
  }
});

test('niceTicks examples', () => {
  expect(niceTicks(0, 12, 5, true)).toEqual([0, 5, 10, 15]);
  expect(niceTicks(0, 3, 5, true)).toEqual([0, 1, 2, 3]);
  expect(niceTicks(-0.35, 0.12, 5, false)).toEqual([-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2]);
  expect(niceTicks(5, 5, 5, true)).toEqual([5, 6]);
  expect(niceTicks(1e14, 1e14 + 1, 5, true)).toEqual([1e14, 1e14 + 1]);
  expect(niceTicks(1e-323, 2e-323, 5, false)).toEqual([1e-323, 2e-323]);
  expect(niceTicks(2.5e-100, 1.26e-99, 5, false)).toEqual([2.5e-100, 1.26e-99]);
  expect(niceTicks(0, 1, 1e9, false).length).toBeLessThan(250);
  expect(niceTicks(1, 1.00000000000101, 11000, false).length).toBeLessThan(250);
});

test('helpers', () => {
  expect(toNumbers([1, '2', null, undefined, '', 'x', Infinity], 8)).toEqual([1, 2, NaN, NaN, NaN, NaN, NaN, NaN]);
  expect(categoryCount([[1], [1, 2, 3]], ['a', 'b'])).toBe(2);
  expect([1000, 1, 0.25, 0.001, 1e-30].map(valueDigits)).toEqual([2, 2, 2, 4, 20]);
  expect(numberFormatter('de-DE')(1234.567)).toBe('1.234,57');
  expect(numberFormatter('en-US', undefined, 4)(0.00123)).toBe('0.0012');
});
