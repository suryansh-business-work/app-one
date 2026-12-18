/** Charts as text: jsdom has no canvas, and a test reads the figures. */
import type { ChartData } from 'chart.js';

const Chart = ({ data }: Readonly<{ data: ChartData }>) => <output>{JSON.stringify([data.labels, ...data.datasets.map((set) => set.data)])}</output>;

export { Chart as Bar, Chart as Doughnut, Chart as Line };
