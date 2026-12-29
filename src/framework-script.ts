/// <reference path="./script-types.d.ts" />
// The same as a script-tag (IIFE) build: exposes the charts as globals.
import { NanoBarChart, NanoLineChart, NanoPieChart, NanoScatterChart } from './index';
import { useStyles } from './shared';

/** Filled in by tsdown.config.ts. */
declare const __STYLES__: string;

// Not through framework.ts: bundlers would take only the charts from it and drop this call
useStyles(__STYLES__);

if (typeof window !== 'undefined') { // may be imported on a server
  window.NanoLineChart = NanoLineChart;
  window.NanoBarChart = NanoBarChart;
  window.NanoPieChart = NanoPieChart;
  window.NanoScatterChart = NanoScatterChart;
}
