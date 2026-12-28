// Types for the script-tag builds (published as nanocharts.global.d.ts): the functions are globals.
import type {
  NanoLineChart as LineChart, NanoBarChart as BarChart, NanoPieChart as PieChart
} from './index.js';

declare global {
  var NanoLineChart: typeof LineChart;
  var NanoBarChart: typeof BarChart;
  var NanoPieChart: typeof PieChart;
}
export {};
