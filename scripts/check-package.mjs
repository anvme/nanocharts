// Installs the packed package into an empty project and uses it the way consumers do.
// Usage: node scripts/check-package.mjs <package.tgz> [paths to TypeScript packages]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [tarball, ...typescript] = process.argv.slice(2);
const dir = mkdtempSync(join(tmpdir(), 'nanocharts-'));
writeFileSync(join(dir, 'package.json'), '{ "private": true, "type": "module" }');
execFileSync('npm', ['install', '--no-audit', '--no-fund', resolve(tarball)], { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' });

const root = join(dir, 'node_modules/@anvme/nanocharts');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const charts = ['NanoBarChart', 'NanoLineChart', 'NanoPieChart', 'NanoScatterChart'];

// Every path the package promises exists
const paths = value => (typeof value === 'string' ? [value] : Object.values(value).flatMap(paths));
for (const path of [pkg.main, pkg.module, pkg.types, pkg.jsdelivr, pkg.unpkg, ...paths(pkg.exports)])
  assert.ok(existsSync(join(root, path)), `missing ${path}`);

// ESM and CommonJS, also without a browser
const require = createRequire(join(dir, 'x.js'));
const load = id => import(pathToFileURL(join(dir, 'load.mjs')).href).then(m => m.default(id));
writeFileSync(join(dir, 'load.mjs'), 'export default id => import(id);');
for (const id of ['', '/min', '/bootstrap5', '/bootstrap6', '/tailwind'].map(path => '@anvme/nanocharts' + path)) {
  assert.deepEqual(Object.keys(await load(id)).sort(), charts, id);
  assert.deepEqual(Object.keys(require(id)).sort(), charts, `require ${id}`);
}
await load('@anvme/nanocharts/iife');
await load('@anvme/nanocharts/iife/min');
assert.equal(globalThis.NanoLineChart, undefined);

// The script-tag builds set the globals
const scripts = ['bootstrap5', 'bootstrap6', 'tailwind'].map(name => `nanocharts.${name}.min.js`);
for (const file of ['nanocharts.global.js', 'nanocharts.min.global.js', ...scripts]) {
  const window = {};
  new Function('window', readFileSync(join(root, 'dist', file), 'utf8'))(window);
  assert.deepEqual(Object.keys(window).sort(), charts, file);
}

// The builds for a framework carry their styles
for (const [name, sign] of [['bootstrap5', '--bs-blue'], ['bootstrap6', '--bs-blue-600'], ['tailwind', '--color-blue-600']])
  for (const file of [`${name}.js`, `${name}.cjs`, `nanocharts.${name}.min.js`]) {
    const code = readFileSync(join(root, 'dist', file), 'utf8');
    assert.ok(code.includes('@layer nanocharts') && code.includes(sign), `${file} has no styles`);
  }

if (typescript.length) {
  writeFileSync(join(dir, 'use.ts'), `
import { NanoLineChart, NanoPieChart, type ChartHandle, type LineChartConfig } from '@anvme/nanocharts';
import * as min from '@anvme/nanocharts/min';
import '@anvme/nanocharts/iife';
import '@anvme/nanocharts/style.css';
import '@anvme/nanocharts/style.min.css';
import { NanoBarChart, NanoScatterChart } from '@anvme/nanocharts/bootstrap5';
NanoScatterChart('c', { data: [[[1, 2], [3, null]]], referenceLine: { value: 'median' }, referenceZone: [{ from: 1 }] }).destroy();
NanoBarChart('c', { data: [[1], [2]], labels: ['a'], seriesTypes: ['bar', 'line'], legend: { value: 'last' }, tooltip: 'all', stacked: 'percent', stackGap: 1 }).destroy();
NanoBarChart('c', { data: [[1]], labels: ['a'] }).destroy();
const config: LineChartConfig = { data: [[1, null, undefined, 3]], labels: ['a', 'b', 'c', 'd'], formatTooltip: (l, v) => [l, v.toFixed(1)] };
const chart: ChartHandle = NanoLineChart('c', config);
chart.destroy();
min.NanoBarChart(document.body, { data: [[1]], labels: ['a'], barRadius: 4 }).destroy();
window.NanoPieChart('c', { data: [1], labels: ['a'] }).destroy();
// @ts-expect-error labels are required
NanoPieChart('c', { data: [1] });
`);
  writeFileSync(join(dir, 'use.cts'), `
import charts = require('@anvme/nanocharts');
import min = require('@anvme/nanocharts/min');
const chart: charts.ChartHandle = charts.NanoLineChart('c', { data: [[1]], labels: ['a'] });
chart.destroy();
min.NanoPieChart('c', { data: [1], labels: ['a'] }).destroy();
// @ts-expect-error labels are required
charts.NanoBarChart('c', { data: [[1]] });
`);
  for (const compiler of typescript) for (const [module, moduleResolution] of [['nodenext', 'nodenext'], ['esnext', 'bundler']])
    execFileSync(process.execPath, [resolve(compiler, 'bin/tsc'), '--noEmit', '--noUncheckedSideEffectImports', '--strict', '--skipLibCheck', 'false', '--target', 'es2020',
      '--lib', 'es2020,dom', '--module', module, '--moduleResolution', moduleResolution, 'use.ts', ...(module === 'nodenext' ? ['use.cts'] : [])], { cwd: dir, stdio: 'inherit' });
}
console.log(`package ok on Node ${process.version}${typescript.length ? ', types ok' : ''}`);
