/** Charts as lists of their labels: jsdom cannot draw them (the shared package tests the drawing itself). */
import type { ChartData } from 'chart.js';

const Chart = ({ data }: Readonly<{ data: ChartData }>) => <ul aria-label="Chart">{(data.labels as string[]).map((l) => <li key={l}>{l}</li>)}</ul>;

export const Line = Chart;
export const Bar = Chart;
export const Doughnut = Chart;
export const PolarArea = Chart;
