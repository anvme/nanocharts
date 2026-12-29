// Entry of the script-tag (IIFE) builds: exposes the charts as globals.
/// <reference path="./script-types.d.ts" />
import { NanoBarChart, NanoLineChart, NanoPieChart, NanoScatterChart } from './index';

if (typeof window !== 'undefined') { // may be imported on a server
  window.NanoLineChart = NanoLineChart;
  window.NanoBarChart = NanoBarChart;
  window.NanoPieChart = NanoPieChart;
  window.NanoScatterChart = NanoScatterChart;
}
